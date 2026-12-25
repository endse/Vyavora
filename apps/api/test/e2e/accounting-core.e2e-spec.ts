import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import * as OTPAuth from 'otpauth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';
import {
  accountingPeriods,
  auditEvents,
  chartOfAccounts,
  documentSequences,
  journalEntries,
  outboxEvents,
  periodCloseRuns,
  periodReopenRequests,
  subledgerDocuments,
} from '../../src/database/schema';
import { AccountingBootstrapService } from '../../src/modules/accounting/accounting-bootstrap.service';
import { ReportsService } from '../../src/modules/accounting/reports.service';
import { getIndianFiscalYear } from '../../src/modules/accounting/sequence.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const TEST_APP_DB_URL =
  process.env['DATABASE_TEST_URL'] ??
  'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
const TEST_MIGRATION_DB_URL =
  process.env['DATABASE_TEST_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test';

describe('Accounting Core M1 E2E (Real PostgreSQL 17 + RLS + Triggers + JWT/RBAC/Step-Up)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let bootstrap: AccountingBootstrapService;
  let reportsService: ReportsService;

  let bizAId: string;
  let bizBId: string;
  let actorAId: string;
  let actorBId: string;
  let tokenA: string;
  let tokenB: string;
  let totpSecretA: string;
  let customerId: string;
  let supplierId: string;

  let accountsByCodeA: Record<string, string> = {};
  let accountsByCodeB: Record<string, string> = {};
  let periodsA: Array<{ id: string; code: string; startDate: string; endDate: string; status: string }> = [];
  let cashBankAccountIdA: string;

  function generateTotp(secretBase32: string): string {
    return new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secretBase32),
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    }).generate();
  }

  function authHeaders(opts?: {
    businessId?: string;
    userId?: string;
    idempotencyKey?: string;
    stepUpScopes?: string[];
    stepUpToken?: string;
  }): Record<string, string> {
    const isB = opts?.userId === actorBId;
    const headers: Record<string, string> = {
      authorization: `Bearer ${isB ? tokenB : tokenA}`,
      'x-business-id': opts?.businessId ?? bizAId,
    };
    if (opts?.idempotencyKey) {
      headers['idempotency-key'] = opts.idempotencyKey;
    }
    if (opts?.stepUpToken) {
      headers['x-step-up-token'] = opts.stepUpToken;
    }
    return headers;
  }

  async function createParty(kind: 'customers' | 'suppliers'): Promise<string> {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/commerce/${kind}`)
      .set(authHeaders())
      .send({ displayName: 'Party' })
      .expect(201);
    return res.body.data.id as string;
  }

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    await runMigrations(TEST_MIGRATION_DB_URL);

    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();

    db = app.get(DatabaseService);
    bootstrap = app.get(AccountingBootstrapService);
    reportsService = app.get(ReportsService);


    // Register real User A & B with Argon2id + JWT access tokens
    const nonce = crypto.randomUUID().slice(0, 8);
    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `acct-a-${nonce}@vyavora.test`,
        fullName: 'Accountant A',
        password: 'StrongPassword#123',
      })
      .expect(201);
    actorAId = regA.body.data.user.id as string;
    tokenA = regA.body.data.accessToken as string;

    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `acct-b-${nonce}@vyavora.test`,
        fullName: 'Accountant B',
        password: 'StrongPassword#123',
      })
      .expect(201);
    actorBId = regB.body.data.user.id as string;
    tokenB = regB.body.data.accessToken as string;

    // Enroll TOTP MFA for User A so period reopen tests real step-up tokens
    const setupRes = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/totp/setup')
      .set('authorization', `Bearer ${tokenA}`)
      .expect(201);
    totpSecretA = setupRes.body.data.secret as string;
    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/totp/verify')
      .set('authorization', `Bearer ${tokenA}`)
      .send({ code: generateTotp(totpSecretA) })
      .expect(200);

    // Create Business A & B via real API (triggers ACCOUNTING_BOOTSTRAP_HOOK inside same DB tx!)
    const bizARes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${tokenA}`)
      .send({
        legalName: 'Sharma Traders Pvt Ltd',
        displayName: 'Sharma Traders',
        timezone: 'Asia/Kolkata',
        fiscalYearStartMonth: 4,
      })
      .expect(201);
    bizAId = bizARes.body.data.business.id as string;

    const bizBRes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${tokenB}`)
      .send({
        legalName: 'Verma Wholesale LLP',
        displayName: 'Verma Wholesale',
        timezone: 'Asia/Kolkata',
        fiscalYearStartMonth: 4,
      })
      .expect(201);
    bizBId = bizBRes.body.data.business.id as string;

    customerId = await createParty('customers');
    supplierId = await createParty('suppliers');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('0. Unit: computes Indian FY (Apr-Mar) accurately', () => {
    expect(getIndianFiscalYear('2026-04-01', 4)).toBe('2026-27');
    expect(getIndianFiscalYear('2026-12-20', 4)).toBe('2026-27');
    expect(getIndianFiscalYear('2027-03-31', 4)).toBe('2026-27');
    expect(getIndianFiscalYear('2026-03-31', 4)).toBe('2025-26');
  });

  it('1. Starter Indian Retail/Wholesale CoA, 12 Apr-Mar FY periods, and document_sequences are seeded idempotently', async () => {
    // Call bootstrap a second time to verify idempotency
    await db.withTenant(bizAId, async (tx) => {
      await bootstrap.seedForNewBusiness(tx, bizAId, 4, actorAId, '2026-12-20');
    });

    const accountsRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/accounts')
      .set(authHeaders())
      .expect(200);

    const expectedCodes = [
      '1010', '1020', '1030', '1100', '1200',
      '1310', '1320', '1330',
      '2100', '2150', '2200',
      '2310', '2320', '2330',
      '3100', '3150', '3200',
      '4100', '4200',
      '5100', '5200', '5300', '5400',
      '5210', '5220', '5230', '5240', '5250', '5260', '5270', '5280', '5290',
    ];

    const list: Array<{ id: string; code: string; name: string; accountType: string; normalBalance: string }> =
      accountsRes.body.data ?? accountsRes.body;
    for (const acc of list) {
      accountsByCodeA[acc.code] = acc.id;
    }
    for (const code of expectedCodes) {
      expect(accountsByCodeA[code], `Missing starter CoA code ${code}`).toBeDefined();
    }
    expect(list.length).toBe(expectedCodes.length);

    // Fetch Biz B accounts for cross-tenant test
    const accountsResB = await request(app.getHttpServer())
      .get('/api/v1/accounting/accounts')
      .set(authHeaders({ businessId: bizBId, userId: actorBId }))
      .expect(200);
    for (const acc of accountsResB.body.data ?? accountsResB.body) {
      accountsByCodeB[acc.code] = acc.id;
    }

    // Verify 12 monthly FY 2026-27 periods (Apr 2026 - Mar 2027)
    const periodsRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/periods')
      .set(authHeaders())
      .expect(200);

    periodsA = periodsRes.body.data ?? periodsRes.body;
    expect(periodsA).toHaveLength(12);
    expect(periodsA[0]?.startDate).toBe('2026-04-01');
    expect(periodsA[0]?.endDate).toBe('2026-04-30');
    expect(periodsA[11]?.startDate).toBe('2027-03-01');
    expect(periodsA[11]?.endDate).toBe('2027-03-31');
    expect(periodsA.every((p) => p.status === 'OPEN')).toBe(true);

    // Verify document_sequences initialized
    const seqRows = await db.withTenant(bizAId, async (tx) =>
      tx
        .select()
        .from(documentSequences)
        .where(eq(documentSequences.businessId, bizAId)),
    );
    expect(seqRows.length).toBeGreaterThanOrEqual(4);
    expect(seqRows.some((s) => s.docType === 'JRN' && s.fiscalYear === '2026-27')).toBe(true);
  });

  it('2. Unbalanced journal is rejected with 400 UNBALANCED_JOURNAL and 0 rows written', async () => {
    const beforeCount = await db.withTenant(bizAId, async (tx) => {
      const rows = await tx.select().from(journalEntries);
      return rows.length;
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-12-10',
        description: 'Unbalanced entry test',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeA['1010'], debitPaise: 50000, creditPaise: 0 },
          { accountId: accountsByCodeA['4100'], debitPaise: 0, creditPaise: 40000 },
        ],
      })
      .expect(400);

    expect(res.body.error.code).toBe('UNBALANCED_JOURNAL');

    const afterCount = await db.withTenant(bizAId, async (tx) => {
      const rows = await tx.select().from(journalEntries);
      return rows.length;
    });
    expect(afterCount).toBe(beforeCount);
  });

  it('3. Float paise is rejected with 400 VALIDATION_ERROR', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-12-10',
        description: 'Float paise test',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeA['1010'], debitPaise: 100.5, creditPaise: 0 },
          { accountId: accountsByCodeA['4100'], debitPaise: 0, creditPaise: 100.5 },
        ],
      })
      .expect(400);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('4. Cross-business accountId in journal line is rejected (400/404) with 0 rows written', async () => {
    const beforeCount = await db.withTenant(bizAId, async (tx) => {
      const rows = await tx.select().from(journalEntries);
      return rows.length;
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-12-10',
        description: 'Cross-tenant account probe',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeB['1010'], debitPaise: 20000, creditPaise: 0 },
          { accountId: accountsByCodeA['4100'], debitPaise: 0, creditPaise: 20000 },
        ],
      });

    expect([400, 404]).toContain(res.status);

    const afterCount = await db.withTenant(bizAId, async (tx) => {
      const rows = await tx.select().from(journalEntries);
      return rows.length;
    });
    expect(afterCount).toBe(beforeCount);
  });

  it('5. Valid balanced journal posts atomically with monotonic JRN/2026-27/000001, 000002 + outbox + audit', async () => {
    const res1 = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-12-01',
        description: 'Owner capital infusion',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeA['1020'], debitPaise: 500000, creditPaise: 0, memo: 'Bank deposit' },
          { accountId: accountsByCodeA['3100'], debitPaise: 0, creditPaise: 500000, memo: 'Capital introduced' },
        ],
      })
      .expect(201);

    expect(res1.body.data.entryNumber).toBe('JRN/2026-27/000001');
    expect(res1.body.data.status).toBe('POSTED');
    expect(res1.body.data.lines).toHaveLength(2);

    const res2 = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-12-02',
        description: 'Cash sale for testing reversal',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeA['1010'], debitPaise: 25000, creditPaise: 0 },
          { accountId: accountsByCodeA['4100'], debitPaise: 0, creditPaise: 25000 },
        ],
      })
      .expect(201);

    expect(res2.body.data.entryNumber).toBe('JRN/2026-27/000002');

    const { outbox, audit } = await db.withTenant(bizAId, async (tx) => {
      const ob = await tx
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, res1.body.data.id));
      const au = await tx
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityId, res1.body.data.id));
      return { outbox: ob, audit: au };
    });

    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.eventType).toBe('accounting.journal.posted.v1');
    expect(audit).toHaveLength(1);
  });

  it('6. Idempotent retry returns exact same response (1 journal, 1 outbox); different payload returns 409 IDEMPOTENCY_CONFLICT', async () => {
    const key = `jrn-idem-${crypto.randomUUID()}`;
    const payload = {
      entryDate: '2026-12-03',
      description: 'Idempotent expense entry',
      currency: 'INR',
      lines: [
        { accountId: accountsByCodeA['5200'], debitPaise: 15000, creditPaise: 0 },
        { accountId: accountsByCodeA['1020'], debitPaise: 0, creditPaise: 15000 },
      ],
    };

    const first = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders({ idempotencyKey: key }))
      .send(payload)
      .expect(201);

    const second = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders({ idempotencyKey: key }))
      .send(payload)
      .expect(201);

    expect(second.body.data.id).toBe(first.body.data.id);
    expect(second.body.data.entryNumber).toBe(first.body.data.entryNumber);

    const obCount = await db.withTenant(bizAId, async (tx) => {
      const rows = await tx
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, first.body.data.id));
      return rows.length;
    });
    expect(obCount).toBe(1);

    const conflict = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders({ idempotencyKey: key }))
      .send({
        ...payload,
        description: 'Tampered payload',
      })
      .expect(409);

    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('7. Reversal creates linked compensating entry, marks original REVERSED, emits event, rejects double reversal', async () => {
    const orig = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-12-04',
        description: 'Erroneous bank fee',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeA['5200'], debitPaise: 12000, creditPaise: 0 },
          { accountId: accountsByCodeA['1020'], debitPaise: 0, creditPaise: 12000 },
        ],
      })
      .expect(201);

    const rev = await request(app.getHttpServer())
      .post(`/api/v1/accounting/journals/${orig.body.data.id}/reverse`)
      .set(authHeaders())
      .send({ reason: 'Posted in error' })
      .expect(201);

    expect(rev.body.data.reversalJournal.reversalOfEntryId).toBe(orig.body.data.id);
    expect(rev.body.data.originalJournal.status).toBe('REVERSED');
    expect(rev.body.data.originalJournal.reversedByEntryId).toBe(rev.body.data.reversalJournal.id);

    // Check outbox event
    const ob = await db.withTenant(bizAId, async (tx) =>
      tx
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, rev.body.data.reversalJournal.id)),
    );
    expect(ob).toHaveLength(1);
    expect(ob[0]?.eventType).toBe('accounting.journal.reversed.v1');

    // Reversing already-reversed entry -> 409 CONFLICT
    const doubleRev = await request(app.getHttpServer())
      .post(`/api/v1/accounting/journals/${orig.body.data.id}/reverse`)
      .set(authHeaders())
      .send({ reason: 'Duplicate reversal attempt' })
      .expect(409);

    expect(doubleRev.body.error.code).toBe('CONFLICT');

    // Verify original lines net to 0 on 5200 between entryDate 2026-12-04 and 2026-12-04
    const glRes = await request(app.getHttpServer())
      .get(`/api/v1/reports/general-ledger?accountId=${accountsByCodeA['5200']}&from=2026-12-04&to=2026-12-04`)
      .set(authHeaders())
      .expect(200);
    expect(glRes.body.data.closingBalancePaise - glRes.body.data.openingBalancePaise).toBe(0);
  });

  it('8. Period close blocks posting; reopen requires step-up (403 STEP_UP_REQUIRED) and logs audit + outbox', async () => {
    const aprilPeriod = periodsA.find((p) => p.startDate === '2026-04-01')!;

    await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${aprilPeriod.id}/close`)
      .set(authHeaders())
      .send({ notes: 'Month end close' })
      .expect(200);

    const closeRuns = await db.withTenant(bizAId, async (tx) =>
      tx.select().from(periodCloseRuns).where(eq(periodCloseRuns.periodId, aprilPeriod.id)),
    );
    expect(closeRuns).toHaveLength(1);

    // Posting into closed period -> 409 CLOSED_PERIOD
    const blocked = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set(authHeaders())
      .send({
        entryDate: '2026-04-15',
        description: 'Backdated posting attempt',
        currency: 'INR',
        lines: [
          { accountId: accountsByCodeA['1010'], debitPaise: 5000, creditPaise: 0 },
          { accountId: accountsByCodeA['4100'], debitPaise: 0, creditPaise: 5000 },
        ],
      })
      .expect(409);

    expect(blocked.body.error.code).toBe('CLOSED_PERIOD');

    // Reopen without step-up -> 403 STEP_UP_REQUIRED
    const denied = await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${aprilPeriod.id}/reopen`)
      .set(authHeaders())
      .send({ reason: 'Audit adjustment' })
      .expect(403);

    expect(denied.body.error.code).toBe('STEP_UP_REQUIRED');

    // Obtain a real TOTP step-up token bound to 'accounting.periods.reopen'
    const stepUpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up')
      .set('authorization', `Bearer ${tokenA}`)
      .send({
        action: 'accounting.periods.reopen',
        method: 'totp',
        credential: generateTotp(totpSecretA),
      })
      .expect(200);
    const stepUpToken = stepUpRes.body.data.stepUpToken as string;

    // Reopen with real TOTP step-up token + reason -> 200
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${aprilPeriod.id}/reopen`)
      .set(authHeaders({ stepUpToken }))
      .send({ reason: 'CA approved audit adjustment' })
      .expect(200);

    const { reopenReqs, reopenOutbox } = await db.withTenant(bizAId, async (tx) => {
      const rr = await tx
        .select()
        .from(periodReopenRequests)
        .where(eq(periodReopenRequests.periodId, aprilPeriod.id));
      const ob = await tx
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, aprilPeriod.id));
      return { reopenReqs: rr, reopenOutbox: ob };
    });

    expect(reopenReqs).toHaveLength(1);
    expect(reopenReqs[0]?.stepUpVerified).toBe(true);
    expect(reopenOutbox.some((e) => e.eventType === 'accounting.period.reopened.v1')).toBe(true);
  });

  it('12. Cash/Bank/Clearing account registration (POST/GET /api/v1/accounting/cash-bank-accounts)', async () => {
    const bankRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/cash-bank-accounts')
      .set(authHeaders())
      .send({
        type: 'BANK',
        name: 'HDFC Current Account',
        ledgerAccountId: accountsByCodeA['1020'],
        currency: 'INR',
        bankName: 'HDFC Bank',
        accountNumberLast4: '4321',
        ifscCode: 'HDFC0001234',
      })
      .expect(201);

    cashBankAccountIdA = bankRes.body.data.id;
    expect(bankRes.body.data.accountKind).toBe('BANK');

    await request(app.getHttpServer())
      .post('/api/v1/accounting/cash-bank-accounts')
      .set(authHeaders())
      .send({
        type: 'CLEARING',
        name: 'Razorpay Settlement Clearing',
        ledgerAccountId: accountsByCodeA['1030'],
        currency: 'INR',
      })
      .expect(201);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/cash-bank-accounts')
      .set(authHeaders())
      .expect(200);

    const list = listRes.body.data ?? listRes.body;
    expect(list).toHaveLength(2);
  });

  it('9. AR Invoice (₹1,180 = 118000 paise) + partial receipt (₹500 = 50000 paise) leaves 68000 derived AR balance', async () => {
    const invRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/invoices')
      .set(authHeaders())
      .send({
        subledgerType: 'AR',
        counterpartyId: customerId,
        invoiceNumber: 'INV-2026-001',
        invoiceDate: '2026-11-10',
        dueDate: '2026-11-25',
        totalPaise: 118000,
        taxPaise: 18000,
        currency: 'INR',
        memo: 'GST taxable sale',
      })
      .expect(201);

    expect(invRes.body.data.document.totalPaise).toBe(118000);
    expect(invRes.body.data.document.remainingPaise).toBe(118000);

    // Partial receipt of ₹500
    const rcptRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/receipts')
      .set(authHeaders())
      .send({
        customerId,
        cashBankAccountId: cashBankAccountIdA,
        amountPaise: 50000,
        receiptDate: '2026-12-05',
        allocations: [{ invoiceId: invRes.body.data.document.id, amountPaise: 50000 }],
        reference: 'UPI-12345',
      })
      .expect(201);

    expect(rcptRes.body.data.advanceDocument).toBeNull();

    const docCheck = await request(app.getHttpServer())
      .get(`/api/v1/accounting/subledger/documents/${invRes.body.data.document.id}`)
      .set(authHeaders())
      .expect(200);

    expect(docCheck.body.data.allocatedPaise).toBe(50000);
    expect(docCheck.body.data.remainingPaise).toBe(68000);
  });

  it('10. Customer overpayment (150000 vs 100000 AR) credits 2200 Customer Advances (NOT revenue), then applies advance to later invoice', async () => {
    const cust2 = await createParty('customers');
    const inv1 = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/invoices')
      .set(authHeaders())
      .send({
        subledgerType: 'AR',
        counterpartyId: cust2,
        invoiceNumber: 'INV-2026-002',
        invoiceDate: '2026-12-06',
        dueDate: '2026-12-20',
        totalPaise: 100000,
        taxPaise: 0,
        currency: 'INR',
      })
      .expect(201);

    const overpayRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/receipts')
      .set(authHeaders())
      .send({
        customerId: cust2,
        cashBankAccountId: cashBankAccountIdA,
        amountPaise: 150000,
        receiptDate: '2026-12-07',
        allocations: [{ invoiceId: inv1.body.data.document.id, amountPaise: 100000 }],
        reference: 'NEFT-OVERPAY',
      })
      .expect(201);

    expect(overpayRes.body.data.advanceDocument).toBeTruthy();
    expect(overpayRes.body.data.advanceDocument.docType).toBe('ADVANCE');
    expect(overpayRes.body.data.advanceDocument.totalPaise).toBe(50000);

    // Check 2200 Customer Advances journal line was credited 50000 paise
    const advLine = overpayRes.body.data.journal.lines.find(
      (l: { accountId: string; creditPaise: number }) => l.accountId === accountsByCodeA['2200'],
    );
    expect(advLine?.creditPaise).toBe(50000);
    // Ensure 4100 Sales Revenue was NOT touched on receipt
    const revLine = overpayRes.body.data.journal.lines.find(
      (l: { accountId: string }) => l.accountId === accountsByCodeA['4100'],
    );
    expect(revLine).toBeUndefined();

    // Create a second invoice for cust2 and apply the 50000 advance
    const inv2 = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/invoices')
      .set(authHeaders())
      .send({
        subledgerType: 'AR',
        counterpartyId: cust2,
        invoiceNumber: 'INV-2026-003',
        invoiceDate: '2026-12-08',
        dueDate: '2026-12-28',
        totalPaise: 80000,
        taxPaise: 0,
        currency: 'INR',
      })
      .expect(201);

    const applyRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/advances/apply')
      .set(authHeaders())
      .send({
        customerId: cust2,
        invoiceId: inv2.body.data.document.id,
        amountPaise: 50000,
        appliedDate: '2026-12-09',
      })
      .expect(201);

    expect(applyRes.body.data.appliedPaise).toBe(50000);
    expect(applyRes.body.data.invoiceRemainingPaise).toBe(30000);

    // Verify Dr 2200 / Cr 1100
    const drAdv = applyRes.body.data.journal.lines.find(
      (l: { accountId: string; debitPaise: number }) => l.accountId === accountsByCodeA['2200'],
    );
    const crAr = applyRes.body.data.journal.lines.find(
      (l: { accountId: string; creditPaise: number }) => l.accountId === accountsByCodeA['1100'],
    );
    expect(drAdv?.debitPaise).toBe(50000);
    expect(crAr?.creditPaise).toBe(50000);

    // Confirm ADVANCE doc exists in DB
    const advDocs = await db.withTenant(bizAId, async (tx) =>
      tx.select().from(subledgerDocuments).where(eq(subledgerDocuments.docType, 'ADVANCE')),
    );
    expect(advDocs).toHaveLength(1);
  });

  it('11. AP Bill + Supplier Payment + AP allocation & derived payable balance', async () => {
    const billRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/invoices')
      .set(authHeaders())
      .send({
        subledgerType: 'AP',
        counterpartyId: supplierId,
        invoiceNumber: 'BILL-2026-001',
        invoiceDate: '2026-10-01',
        dueDate: '2026-10-15',
        totalPaise: 59000,
        taxPaise: 9000,
        currency: 'INR',
        memo: 'Supplier stock purchase',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/accounting/subledger/payments')
      .set(authHeaders())
      .send({
        supplierId,
        cashBankAccountId: cashBankAccountIdA,
        amountPaise: 25000,
        paymentDate: '2026-12-10',
        allocations: [{ invoiceId: billRes.body.data.document.id, amountPaise: 25000 }],
        reference: 'IMPS-9988',
      })
      .expect(201);

    const checkBill = await request(app.getHttpServer())
      .get(`/api/v1/accounting/subledger/documents/${billRes.body.data.document.id}`)
      .set(authHeaders())
      .expect(200);

    expect(checkBill.body.data.allocatedPaise).toBe(25000);
    expect(checkBill.body.data.remainingPaise).toBe(34000);
  });

  it('13. All reports include freshness metadata and reconcile mathematically', async () => {
    const asOf = '2026-12-31';

    // Trial balance
    const tb = await request(app.getHttpServer())
      .get(`/api/v1/reports/trial-balance?asOf=${asOf}`)
      .set(authHeaders())
      .expect(200);
    expect(tb.body.data.businessId).toBe(bizAId);
    expect(tb.body.data.currency).toBe('INR');
    expect(tb.body.data.asOf).toBe(asOf);
    expect(tb.body.data.generatedAt).toBeTruthy();
    expect(tb.body.data.ledgerSequenceWatermark).toBeGreaterThan(0);
    expect(tb.body.data.totalDebitsPaise).toBe(tb.body.data.totalCreditsPaise);
    expect(tb.body.data.isBalanced).toBe(true);

    // Balance sheet
    const bs = await request(app.getHttpServer())
      .get(`/api/v1/reports/balance-sheet?asOf=${asOf}`)
      .set(authHeaders())
      .expect(200);
    expect(bs.body.data.totalAssetsPaise).toBe(bs.body.data.totalLiabilitiesPaise + bs.body.data.totalEquityWithNetProfitPaise);
    expect(bs.body.data.isBalanced).toBe(true);

    // Profit & Loss: ACCRUAL vs CASH
    const plAccrual = await request(app.getHttpServer())
      .get('/api/v1/reports/profit-loss?from=2026-04-01&to=2026-12-31&basis=ACCRUAL')
      .set(authHeaders())
      .expect(200);
    const plCash = await request(app.getHttpServer())
      .get('/api/v1/reports/profit-loss?from=2026-04-01&to=2026-12-31&basis=CASH')
      .set(authHeaders())
      .expect(200);
    expect(plAccrual.body.data.basis).toBe('ACCRUAL');
    expect(plCash.body.data.basis).toBe('CASH');
    expect(plAccrual.body.data.netProfitPaise).not.toBe(plCash.body.data.netProfitPaise);

    // Cash flow
    const cf = await request(app.getHttpServer())
      .get('/api/v1/reports/cash-flow?from=2026-04-01&to=2026-12-31')
      .set(authHeaders())
      .expect(200);
    expect(cf.body.data.closingCashPaise - cf.body.data.openingCashPaise).toBe(cf.body.data.netChangeInCashPaise);
    expect(cf.body.data.operatingCashPaise + cf.body.data.investingCashPaise + cf.body.data.financingCashPaise).toBe(
      cf.body.data.netChangeInCashPaise,
    );
    // Cash P&L reconciles to net cash movement
    expect(plCash.body.data.netProfitPaise + plCash.body.data.reconciliation.nonOperatingCashPaise).toBe(
      cf.body.data.netChangeInCashPaise,
    );

    // General ledger running balance
    const gl = await request(app.getHttpServer())
      .get(`/api/v1/reports/general-ledger?accountId=${accountsByCodeA['1020']}&from=2026-12-01&to=2026-12-31`)
      .set(authHeaders())
      .expect(200);
    expect(gl.body.data.entries.length).toBeGreaterThan(0);
    const lastEntry = gl.body.data.entries[gl.body.data.entries.length - 1];
    expect(lastEntry.runningBalancePaise).toBe(gl.body.data.closingBalancePaise);

    // Ageing AR & AP
    const arAgeing = await request(app.getHttpServer())
      .get(`/api/v1/reports/ageing?type=AR&asOf=${asOf}`)
      .set(authHeaders())
      .expect(200);
    expect(arAgeing.body.data.totalOutstandingPaise).toBe(68000 + 30000);
    expect(arAgeing.body.data.buckets['0-30'] + arAgeing.body.data.buckets['31-60'] + arAgeing.body.data.buckets['61-90'] + arAgeing.body.data.buckets['90+']).toBe(
      arAgeing.body.data.totalOutstandingPaise,
    );

    const apAgeing = await request(app.getHttpServer())
      .get(`/api/v1/reports/ageing?type=AP&asOf=${asOf}`)
      .set(authHeaders())
      .expect(200);
    expect(apAgeing.body.data.totalOutstandingPaise).toBe(34000);
    expect(apAgeing.body.data.buckets['61-90']).toBe(34000);

    // Owner summary helper
    const summary = await reportsService.getBusinessSummary(bizAId, asOf);
    expect(summary.businessId).toBe(bizAId);
    expect(summary.currency).toBe('INR');
    expect(summary.netProfitPaise).toBe(plAccrual.body.data.netProfitPaise);
    expect(summary.receivablesPaise).toBe(98000);
    expect(summary.payablesPaise).toBe(34000);
  });

  it('14. Enforces cross-module RBAC (CASHIER blocked) and wires live Owner Consolidated Summary', async () => {
    const cashierEmail = `cashier-${crypto.randomUUID().slice(0, 8)}@vyavora.test`;
    const cashierReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: cashierEmail,
        fullName: 'Front Desk Cashier',
        password: 'StrongPassword#123',
      })
      .expect(201);
    const cashierToken = cashierReg.body.data.accessToken as string;

    const rolesRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${bizAId}/roles`)
      .set('authorization', `Bearer ${tokenA}`)
      .expect(200);
    const cashierRole = (rolesRes.body.data.roles as Array<{ id: string; name: string }>).find(
      (r) => r.name === 'CASHIER',
    );
    expect(cashierRole).toBeDefined();

    await request(app.getHttpServer())
      .post(`/api/v1/businesses/${bizAId}/members/invite`)
      .set('authorization', `Bearer ${tokenA}`)
      .send({
        email: cashierEmail,
        roleId: cashierRole!.id,
      })
      .expect(201);

    // CASHIER cannot close periods or read financial reports
    const targetPeriod = periodsA[0]!;
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${targetPeriod.id}/close`)
      .set({ authorization: `Bearer ${cashierToken}`, 'x-business-id': bizAId })
      .send({ notes: 'Should fail' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/reports/trial-balance')
      .set({ authorization: `Bearer ${cashierToken}`, 'x-business-id': bizAId })
      .expect(403);

    // Owner consolidated summary returns live ReportsService metrics for authorized bizAId only
    const consolidated = await request(app.getHttpServer())
      .get(`/api/v1/owner/consolidated-summary?businessIds=${bizAId}`)
      .set('authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(consolidated.body.data.businesses).toHaveLength(1);
    expect(consolidated.body.data.businesses[0].businessId).toBe(bizAId);
    expect(consolidated.body.data.businesses[0].metricsAvailable).toBe(true);
    expect(consolidated.body.data.businesses[0].metrics.receivablesPaise).toBe(98000);
    expect(consolidated.body.data.businesses[0].metrics.payablesPaise).toBe(34000);

    // Rejects requesting unauthorized Business B
    const forbidden = await request(app.getHttpServer())
      .get(`/api/v1/owner/consolidated-summary?businessIds=${bizBId}`)
      .set('authorization', `Bearer ${tokenA}`)
      .expect(403);
    expect(forbidden.body.error.code).toBe('TENANT_SCOPE_FORBIDDEN');
  });
});
