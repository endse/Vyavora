import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import * as OTPAuth from 'otpauth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const TEST_APP_DB_URL =
  process.env['DATABASE_TEST_URL'] ??
  'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
const TEST_MIGRATION_DB_URL =
  process.env['DATABASE_TEST_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test';

const PASSWORD = 'StrongPassword#123';

interface TestUser {
  id: string;
  email: string;
  token: string;
  refreshToken: string;
}

describe('Phase 1 hardening E2E', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let owner: TestUser;
  let manager: TestUser;
  let bizId: string;
  let ownerMembershipId: string;
  let managerMembershipId: string;
  let accounts: Record<string, string>;
  let roleIds: Record<string, string>;

  const http = () => request(app.getHttpServer());

  async function register(label: string): Promise<TestUser> {
    const email = `p1-${label}-${crypto.randomUUID().slice(0, 8)}@vyavora.test`;
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, fullName: label, password: PASSWORD })
      .expect(201);
    const { user, accessToken, refreshToken } = res.body.data;
    return { id: user.id, email, token: accessToken, refreshToken };
  }

  function call(
    method: 'get' | 'post' | 'patch' | 'delete',
    url: string,
    user: TestUser = owner,
    headers: Record<string, string> = {},
  ) {
    return http()
      [method](`/api/v1${url}`)
      .set({ authorization: `Bearer ${user.token}`, 'x-business-id': bizId, ...headers });
  }

  const login = (body: Record<string, string>) => http().post('/api/v1/auth/login').send(body);

  const totp = (secret: string) =>
    new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 }).generate();

  function invoice(counterpartyId: string, totalPaise: number, date: string) {
    return call('post', '/accounting/subledger/invoices').send({
      subledgerType: 'AR',
      counterpartyId,
      invoiceNumber: `INV-${crypto.randomUUID().slice(0, 8)}`,
      invoiceDate: date,
      totalPaise,
    });
  }

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    await runMigrations(TEST_MIGRATION_DB_URL);
    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();
    db = app.get(DatabaseService);

    owner = await register('owner');
    manager = await register('manager');
    const biz = await http()
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${owner.token}`)
      .send({
        legalName: 'Hardening Traders',
        displayName: 'Hardening',
        timezone: 'Asia/Kolkata',
        fiscalYearStartMonth: 4,
      })
      .expect(201);
    bizId = biz.body.data.business.id;

    // The specs post into FY 2026-27 whatever the current date is.
    await call('post', '/accounting/periods/open-fiscal-year')
      .send({ referenceDate: '2026-04-01' })
      .expect(200);

    const roles = await call('get', `/businesses/${bizId}/roles`).expect(200);
    roleIds = Object.fromEntries(
      (roles.body.data.roles as Array<{ id: string; name: string }>).map((r) => [r.name, r.id]),
    );
    await call('post', `/businesses/${bizId}/members/invite`)
      .send({ email: manager.email, roleId: roleIds['MANAGER'] })
      .expect(201);

    const members = await db.withTenant(bizId, async (tx) =>
      tx.execute(sql`SELECT id, user_id FROM business_memberships WHERE business_id = ${bizId}`),
    );
    const rows = members.rows as Array<{ id: string; user_id: string }>;
    ownerMembershipId = rows.find((m) => m.user_id === owner.id)!.id;
    managerMembershipId = rows.find((m) => m.user_id === manager.id)!.id;
    await call('patch', `/businesses/${bizId}/members/${managerMembershipId}`).send({
      status: 'ACTIVE',
    });

    const coa = await call('get', '/accounting/accounts').expect(200);
    accounts = Object.fromEntries(
      (coa.body.data as Array<{ id: string; code: string }>).map((a) => [a.code, a.id]),
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('sign-in', () => {
    it('locks an account after five wrong passwords and gives unknown emails the same answer', async () => {
      const user = await register('lockout');
      const unknown = await login({ email: 'nobody@vyavora.test', password: 'x' }).expect(401);
      for (let i = 0; i < 5; i += 1) {
        const res = await login({ email: user.email, password: 'wrong' }).expect(401);
        expect(res.body.error.message).toBe(unknown.body.error.message);
      }
      await login({ email: user.email, password: PASSWORD }).expect(401);

      await db.withSystemTx(async (tx) =>
        tx.execute(
          sql`UPDATE users SET locked_until = NOW() - INTERVAL '1 second' WHERE id = ${user.id}`,
        ),
      );
      await login({ email: user.email, password: 'wrong' }).expect(401);
      await login({ email: user.email, password: PASSWORD }).expect(200);
    });

    it('requires the TOTP code once enrolled, and a code to disable it', async () => {
      const user = await register('mfa');
      const setup = await call('post', '/auth/mfa/totp/setup', user).expect(201);
      const secret = setup.body.data.secret as string;
      await call('post', '/auth/mfa/totp/verify', user).send({ code: totp(secret) }).expect(200);

      const blocked = await login({ email: user.email, password: PASSWORD }).expect(401);
      expect(blocked.body.error.code).toBe('MFA_REQUIRED');
      await login({ email: user.email, password: PASSWORD, totpCode: totp(secret) }).expect(200);

      await call('post', '/auth/mfa/totp/setup', user).expect(409);
      const status = await call('get', '/auth/mfa', user).expect(200);
      expect(status.body.data.totp.enabled).toBe(true);
      await call('post', '/auth/step-up', user)
        .send({ method: 'password', credential: PASSWORD, action: 'period.reopen' })
        .expect(403);

      const right = totp(secret);
      const wrong = right === '000000' ? '111111' : '000000';
      await call('post', '/auth/mfa/totp/disable', user).send({ code: wrong }).expect(401);
      await call('post', '/auth/mfa/totp/disable', user).send({ code: totp(secret) }).expect(200);
      await login({ email: user.email, password: PASSWORD }).expect(200);
    });

    it('refuses to refresh a session of a disabled user', async () => {
      const user = await register('disabled');
      await db.withSystemTx(async (tx) =>
        tx.execute(sql`UPDATE users SET status = 'DISABLED' WHERE id = ${user.id}`),
      );
      await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: user.refreshToken })
        .expect(401);
    });
  });

  describe('access control', () => {
    it('stops a manager from granting or touching OWNER access', async () => {
      const guest = await register('guest');
      await call('post', `/businesses/${bizId}/members/invite`, manager)
        .send({ email: guest.email, roleId: roleIds['OWNER'] })
        .expect(403);
      await call('patch', `/businesses/${bizId}/members/${managerMembershipId}`, manager)
        .send({ roleIds: [roleIds['OWNER']] })
        .expect(403);
      await call('patch', `/businesses/${bizId}/members/${ownerMembershipId}`, manager)
        .send({ status: 'SUSPENDED' })
        .expect(403);
    });

    it('keeps at least one active owner', async () => {
      await call('patch', `/businesses/${bizId}/members/${ownerMembershipId}`)
        .send({ roleIds: [roleIds['MANAGER']] })
        .expect(409);
      await call('get', `/businesses/${bizId}/audit-events`).expect(200);
    });

    it('edits and deletes custom roles but not predefined or assigned ones', async () => {
      const created = await call('post', `/businesses/${bizId}/roles`)
        .send({ name: 'Auditor', permissions: ['accounting.reports.read'] })
        .expect(201);
      const roleId = created.body.data.role.id as string;
      const updated = await call('patch', `/businesses/${bizId}/roles/${roleId}`)
        .send({ name: 'Senior Auditor', permissions: ['accounting.reports.read', 'members.manage'] })
        .expect(200);
      expect(updated.body.data.role.name).toBe('Senior Auditor');
      expect([...updated.body.data.role.permissions].sort()).toEqual([
        'accounting.reports.read',
        'members.manage',
      ]);

      await call('patch', `/businesses/${bizId}/roles/${roleIds['MANAGER']}`)
        .send({ name: 'Boss' })
        .expect(409);
      await call('delete', `/businesses/${bizId}/roles/${roleIds['MANAGER']}`).expect(409);
      await call('delete', `/businesses/${bizId}/roles/${roleId}`).expect(200);
      await call('delete', `/businesses/${bizId}/roles/${roleId}`).expect(404);
    });

    it('pages through audit events for the owner only', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await call(
          'get',
          `/businesses/${bizId}/audit-events?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        ).expect(200);
        seen.push(...(res.body.data as Array<{ id: string }>).map((e) => e.id));
        cursor = res.body.meta.pagination.nextCursor;
      } while (cursor);
      const total = await db.withTenant(bizId, async (tx) =>
        tx.execute(sql`SELECT COUNT(*) AS n FROM audit_events WHERE business_id = ${bizId}`),
      );
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.length).toBe(Number((total.rows[0] as { n: string }).n));

      const filtered = await call(
        'get',
        `/businesses/${bizId}/audit-events?action=ROLE_DELETED`,
      ).expect(200);
      expect(filtered.body.data).toHaveLength(1);
      await call('get', `/businesses/${bizId}/audit-events`, manager).expect(403);
    });
  });

  describe('ledger', () => {
    let customer: string;
    let supplier: string;
    const party = async (kind: 'customers' | 'suppliers') =>
      (await call('post', `/commerce/${kind}`).send({ displayName: 'Party' }).expect(201)).body.data.id as string;

    beforeAll(async () => {
      customer = await party('customers');
      supplier = await party('suppliers');
    });

    it('rejects reserved source types and reversal of a reversal', async () => {
      const body = {
        entryDate: '2026-06-01',
        description: 'Capital',
        currency: 'INR',
        lines: [
          { accountId: accounts['1010'], debitPaise: 1_000_000, creditPaise: 0 },
          { accountId: accounts['3100'], debitPaise: 0, creditPaise: 1_000_000 },
        ],
      };
      await call('post', '/accounting/journals').send({ ...body, sourceType: 'SALE' }).expect(400);
      await call('post', '/accounting/journals').send(body).expect(201);
      const posted = await call('post', '/accounting/journals').send(body).expect(201);
      const reversed = await call('post', `/accounting/journals/${posted.body.data.id}/reverse`)
        .send({ reason: 'Duplicate' })
        .expect(201);
      await call('post', `/accounting/journals/${reversed.body.data.reversalJournal.id}/reverse`)
        .send({ reason: 'Undo' })
        .expect(409);
    });

    it('replays concurrent requests that share an idempotency key', async () => {
      const send = () =>
        call('post', '/accounting/journals', owner, { 'idempotency-key': 'same-key-0001' }).send({
          entryDate: '2026-06-02',
          description: 'Concurrent',
          currency: 'INR',
          lines: [
            { accountId: accounts['1010'], debitPaise: 100, creditPaise: 0 },
            { accountId: accounts['3100'], debitPaise: 0, creditPaise: 100 },
          ],
        });
      const results = await Promise.all([send(), send(), send()]);
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
    });

    it('settles the oldest invoices first and keeps the rest as an advance', async () => {
      const newer = await invoice(customer, 40_000, '2026-06-20').expect(201);
      const older = await invoice(customer, 30_000, '2026-06-05').expect(201);
      const receipt = await call('post', '/accounting/subledger/receipts')
        .send({
          customerId: customer,
          cashBankAccountId: accounts['1010'],
          amountPaise: 50_000,
          receiptDate: '2026-06-25',
          allocationStrategy: 'OLDEST_FIRST',
        })
        .expect(201);
      expect(
        receipt.body.data.allocations.map((a: { targetDocId: string; amountPaise: number }) => [
          a.targetDocId,
          a.amountPaise,
        ]),
      ).toEqual([
        [older.body.data.document.id, 30_000],
        [newer.body.data.document.id, 20_000],
      ]);
      await call('post', `/accounting/subledger/documents/${older.body.data.document.id}/reverse`)
        .send({ reason: 'Too late' })
        .expect(409);
    });

    it('reverses an unpaid invoice in both the ledger and the subledger', async () => {
      const inv = await invoice(customer, 70_000, '2026-06-10').expect(201);
      const { id, journalEntryId } = inv.body.data.document;
      await call('post', `/accounting/journals/${journalEntryId}/reverse`)
        .send({ reason: 'Wrong route' })
        .expect(409);
      const res = await call('post', `/accounting/subledger/documents/${id}/reverse`)
        .send({ reason: 'Entered twice' })
        .expect(201);
      expect(res.body.data.note.docType).toBe('CREDIT_NOTE');
      const ageing = await call('get', '/reports/ageing?type=AR&asOf=2026-06-30').expect(200);
      expect(JSON.stringify(ageing.body)).not.toContain(id);
      await call('post', `/accounting/subledger/documents/${id}/reverse`)
        .send({ reason: 'Again' })
        .expect(409);
    });

    it('scopes bill numbers to the supplier', async () => {
      const bill = (supplierId: string) =>
        call('post', '/accounting/subledger/invoices').send({
          subledgerType: 'AP',
          counterpartyId: supplierId,
          invoiceNumber: 'B-001',
          invoiceDate: '2026-06-11',
          totalPaise: 10_000,
        });
      await bill(supplier).expect(201);
      await bill(await party('suppliers')).expect(201);
      await bill(supplier).expect(409);
    });

    it('updates accounts within safe limits', async () => {
      await call('patch', `/accounting/accounts/${accounts['1010']}`)
        .send({ isActive: false })
        .expect(409);
      const custom = await call('post', '/accounting/accounts')
        .send({ code: '5999', name: 'Misc', type: 'EXPENSE' })
        .expect(201);
      const res = await call('patch', `/accounting/accounts/${custom.body.data.id}`)
        .send({ name: 'Miscellaneous', isActive: false })
        .expect(200);
      expect(res.body.data).toMatchObject({ name: 'Miscellaneous', isActive: false });
    });

    it('computes the close checklist, stores it, and blocks later posting', async () => {
      const periods = (await call('get', '/accounting/periods').expect(200)).body.data as Array<{
        id: string;
        startDate: string;
      }>;
      const june = periods.find((p) => p.startDate === '2026-06-01')!;
      const preview = await call('get', `/accounting/periods/${june.id}/close-checklist`).expect(200);
      const status = Object.fromEntries(
        (preview.body.data.checks as Array<{ code: string; status: string }>).map((c) => [
          c.code,
          c.status,
        ]),
      );
      expect(preview.body.data.canClose).toBe(true);
      expect(status).toMatchObject({
        JOURNALS_BALANCED: 'PASS',
        EARLIER_PERIODS_CLOSED: 'WARN',
        RECEIVABLES_RECONCILED: 'PASS',
        PAYABLES_RECONCILED: 'PASS',
        CASH_BANK_NOT_NEGATIVE: 'PASS',
      });

      await call('post', `/accounting/periods/${june.id}/close`).send({ notes: 'June' }).expect(200);
      const run = await db.withTenant(bizId, async (tx) =>
        tx.execute(
          sql`SELECT checklist_json FROM period_close_runs WHERE period_id = ${june.id}`,
        ),
      );
      const stored = (run.rows[0] as { checklist_json: { systemChecks: unknown[] } }).checklist_json;
      expect(stored.systemChecks).toHaveLength(preview.body.data.checks.length);
      const late = await invoice(customer, 100, '2026-06-30');
      expect(late.body.error.code).toBe('CLOSED_PERIOD');
    });

    it('opens the next fiscal year once', async () => {
      const open = () =>
        call('post', '/accounting/periods/open-fiscal-year').send({ referenceDate: '2028-05-01' });
      expect((await open().expect(200)).body.data.createdPeriods).toHaveLength(12);
      expect((await open().expect(200)).body.data.createdPeriods).toHaveLength(0);
    });
  });
});
