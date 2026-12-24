import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import * as jwt from 'jsonwebtoken';
import * as OTPAuth from 'otpauth';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';
import {
  ACCOUNTING_BOOTSTRAP_HOOK,
  type AccountingBootstrapHook,
} from '../../src/modules/business/business.tokens';
import { OWNER_SUMMARY_PROVIDER, type OwnerSummaryProvider } from '../../src/modules/business/business.tokens';
import {
  BusinessScopeGuard,
  JwtAuthGuard,
  PermissionsGuard,
  StepUpGuard,
} from '../../src/modules/identity/guards';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const TEST_APP_DB_URL =
  process.env['DATABASE_TEST_URL'] ??
  'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
const TEST_MIGRATION_DB_URL =
  process.env['DATABASE_TEST_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test';
const TEST_JWT_SECRET = 'test-jwt-secret-for-identity-tenancy-e2e-min-32-chars';
const TEST_STEP_UP_SECRET = 'test-step-up-secret-for-identity-tenancy-e2e-32ch';

interface AuthPayload {
  user: {
    id: string;
    email: string;
    fullName: string;
    status: string;
  };
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

describe('Identity, MFA Step-Up, Multi-Tenancy, RBAC & Policies E2E', () => {
  let app: INestApplication;
  let db: DatabaseService;

  const runSuffix = crypto.randomUUID().slice(0, 8);
  const userAEmail = `owner-a-${runSuffix}@vyavora.test`;
  const userBEmail = `owner-b-${runSuffix}@vyavora.test`;
  const userCEmail = `staff-c-${runSuffix}@vyavora.test`;
  const password = 'StrongPassword#2026';

  let userA: AuthPayload;
  let userB: AuthPayload;
  let userC: AuthPayload;
  let totpSecretBase32: string;
  let businessAId: string;
  let businessA2Id: string;
  let businessBId: string;
  let memberCMembershipId: string;
  let customRoleId: string;

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    process.env['STEP_UP_SECRET'] = TEST_STEP_UP_SECRET;

    await runMigrations(TEST_MIGRATION_DB_URL);

    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();

    db = app.get(DatabaseService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('exports DI guards and optional integration tokens', () => {
    expect(JwtAuthGuard).toBeDefined();
    expect(BusinessScopeGuard).toBeDefined();
    expect(PermissionsGuard).toBeDefined();
    expect(StepUpGuard).toBeDefined();
    expect(typeof ACCOUNTING_BOOTSTRAP_HOOK).toBe('symbol');
    expect(typeof OWNER_SUMMARY_PROVIDER).toBe('symbol');
    // Type-level smoke check for hook/provider interfaces
    const _hook: AccountingBootstrapHook | undefined = undefined;
    const _provider: OwnerSummaryProvider | undefined = undefined;
    expect(_hook).toBeUndefined();
    expect(_provider).toBeUndefined();
  });

  it('POST /api/v1/auth/register creates Argon2id user, never exposes passwordHash, creates session & tokens', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userAEmail,
        password,
        fullName: 'Aarav Mehta',
        phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
      })
      .expect(201);

    expect(res.body.data.user).toBeDefined();
    expect(res.body.data.user.email).toBe(userAEmail);
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.user.password_hash).toBeUndefined();
    expect(res.body.data.passwordHash).toBeUndefined();
    expect(typeof res.body.data.sessionId).toBe('string');
    expect(typeof res.body.data.accessToken).toBe('string');
    expect(typeof res.body.data.refreshToken).toBe('string');
    expect(res.body.data.expiresInSeconds).toBeGreaterThan(0);

    userA = res.body.data as AuthPayload;

    // Verify stored hash is Argon2id in PostgreSQL
    const dbUser = await db.withSystemTx(async (tx) => {
      const r = await tx.execute<{ password_hash: string }>(sql`
        SELECT password_hash FROM users WHERE id = ${userA.user.id}
      `);
      return r.rows[0];
    });
    expect(dbUser?.password_hash).toMatch(/^\$argon2id\$/);

    // Duplicate email rejected with 409 CONFLICT
    const dup = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userAEmail,
        password,
        fullName: 'Duplicate User',
      })
      .expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');

    // Register User B and User C
    const resB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userBEmail,
        password,
        fullName: 'Bhavna Shah',
      })
      .expect(201);
    userB = resB.body.data as AuthPayload;

    const resC = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userCEmail,
        password,
        fullName: 'Chetan Verma',
      })
      .expect(201);
    userC = resC.body.data as AuthPayload;
  });

  it('POST /api/v1/auth/login rejects bad password with 401 UNAUTHORIZED and succeeds with valid password', async () => {
    const bad = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password: 'WrongPassword!1',
      })
      .expect(401);
    expect(bad.body.error.code).toBe('UNAUTHORIZED');

    const ok = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userAEmail,
        password,
      })
      .expect(200);
    expect(ok.body.data.user.id).toBe(userA.user.id);
    expect(ok.body.data.user.passwordHash).toBeUndefined();
    expect(typeof ok.body.data.accessToken).toBe('string');
    expect(typeof ok.body.data.refreshToken).toBe('string');
  });

  it('POST /api/v1/auth/refresh rotates token; reusing rotated token revokes entire session family', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: userAEmail, password })
      .expect(200);

    const token1 = loginRes.body.data.refreshToken as string;

    // First rotation: token1 -> token2
    const rot1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: token1 })
      .expect(200);
    const token2 = rot1.body.data.refreshToken as string;
    expect(token2).not.toBe(token1);

    // Second rotation: token2 -> token3
    const rot2 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: token2 })
      .expect(200);
    const token3 = rot2.body.data.refreshToken as string;
    expect(token3).not.toBe(token2);

    // Reuse already-rotated token1 -> 401 UNAUTHORIZED AND revokes entire family
    const reuse = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: token1 })
      .expect(401);
    expect(reuse.body.error.code).toBe('UNAUTHORIZED');

    // Even the newest token3 in the same family must now be rejected
    const newestAfterRevoke = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: token3 })
      .expect(401);
    expect(newestAfterRevoke.body.error.code).toBe('UNAUTHORIZED');

    // Access token from revoked session family must also be rejected
    await request(app.getHttpServer())
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${rot2.body.data.accessToken as string}`)
      .expect(401);
  });

  it('supports GET /sessions, DELETE /sessions/:sessionId, and POST /logout', async () => {
    const login1 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: userAEmail, password })
      .expect(200);
    const login2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: userAEmail, password })
      .expect(200);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    const ids = (listRes.body.data.sessions as Array<{ id: string }>).map((s) => s.id);
    expect(ids).toContain(login1.body.data.sessionId);
    expect(ids).toContain(login2.body.data.sessionId);

    // Revoke login1 session
    await request(app.getHttpServer())
      .delete(`/api/v1/auth/sessions/${login1.body.data.sessionId as string}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login1.body.data.refreshToken })
      .expect(401);

    // Logout login2 session
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login2.body.data.accessToken as string}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login2.body.data.refreshToken })
      .expect(401);
  });

  it('enrolls TOTP (AES-256-GCM encrypted at rest), verifies code, and issues 5m stepUpToken', async () => {
    const setupRes = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/totp/setup')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(201);

    expect(typeof setupRes.body.data.factorId).toBe('string');
    expect(typeof setupRes.body.data.otpauthUri).toBe('string');
    expect(typeof setupRes.body.data.secret).toBe('string');
    totpSecretBase32 = setupRes.body.data.secret as string;

    // Secret must be encrypted at rest (never stored plaintext!)
    const factorRow = await db.withSystemTx(async (tx) => {
      const r = await tx.execute<{ secret_encrypted: string; verified_at: Date | null }>(sql`
        SELECT secret_encrypted, verified_at FROM mfa_factors WHERE id = ${setupRes.body.data.factorId}
      `);
      return r.rows[0];
    });
    expect(factorRow?.secret_encrypted).toBeDefined();
    expect(factorRow?.secret_encrypted).not.toContain(totpSecretBase32);
    expect(factorRow?.verified_at).toBeNull();

    const totp = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(totpSecretBase32),
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    const badCode = totp.generate() === '000000' ? '111111' : '000000';

    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/totp/verify')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ code: badCode })
      .expect(401);

    const validCode = totp.generate();
    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/totp/verify')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ code: validCode })
      .expect(200);
    expect(verifyRes.body.data.verified).toBe(true);

    // Step-up rejects bad TOTP code
    await request(app.getHttpServer())
      .post('/api/v1/auth/step-up')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        action: 'accounting.periods.reopen',
        method: 'totp',
        credential: badCode,
      })
      .expect(401);

    // Step-up issues 5m JWT bound to userId + actionScope
    const stepUpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        action: 'accounting.periods.reopen',
        method: 'totp',
        credential: totp.generate(),
      })
      .expect(200);

    expect(typeof stepUpRes.body.data.stepUpToken).toBe('string');
    expect(stepUpRes.body.data.actionScope).toBe('accounting.periods.reopen');
    expect(stepUpRes.body.data.expiresInSeconds).toBe(300);

    const decoded = jwt.verify(
      stepUpRes.body.data.stepUpToken as string,
      TEST_STEP_UP_SECRET,
    ) as jwt.JwtPayload;
    expect(decoded.sub).toBe(userA.user.id);
    expect(decoded['scope']).toBe('accounting.periods.reopen');
    expect((decoded.exp ?? 0) - (decoded.iat ?? 0)).toBe(300);

    // Verify StepUpGuard enforces missing, wrong scope, wrong user, and accepts valid token
    const stepUpGuard = app.get(StepUpGuard);
    const makeCtx = (headerValue: string | undefined, userId: string, scope: string) => {
      const reqObj = {
        auth: {
          userId,
          email: userAEmail,
          sessionId: userA.sessionId,
          stepUpVerifiedScopes: undefined as string[] | undefined,
        },
        header: (name: string) =>
          name.toLowerCase() === 'x-step-up-token' ? headerValue : undefined,
      };
      return {
        reqObj,
        ctx: {
          getHandler: () => {
            const fn = () => undefined;
            Reflect.defineMetadata('vyavora:step_up_scope', scope, fn);
            return fn;
          },
          getClass: () => class DummyController {},
          switchToHttp: () => ({
            getRequest: () => reqObj,
          }),
        } as unknown as Parameters<StepUpGuard['canActivate']>[0],
      };
    };

    expect(() =>
      stepUpGuard.canActivate(makeCtx(undefined, userA.user.id, 'accounting.periods.reopen').ctx),
    ).toThrow(/STEP_UP_REQUIRED|X-Step-Up-Token/i);

    expect(() =>
      stepUpGuard.canActivate(
        makeCtx(stepUpRes.body.data.stepUpToken as string, userA.user.id, 'other.action').ctx,
      ),
    ).toThrow(/scope|match/i);

    expect(() =>
      stepUpGuard.canActivate(
        makeCtx(stepUpRes.body.data.stepUpToken as string, userB.user.id, 'accounting.periods.reopen').ctx,
      ),
    ).toThrow(/user|match/i);

    const validCase = makeCtx(
      stepUpRes.body.data.stepUpToken as string,
      userA.user.id,
      'accounting.periods.reopen',
    );
    expect(stepUpGuard.canActivate(validCase.ctx)).toBe(true);
    expect(validCase.reqObj.auth.stepUpVerifiedScopes).toContain('accounting.periods.reopen');
  });

  it('POST /api/v1/businesses seeds RBAC catalog, predefined roles, OWNER membership, and audit event', async () => {
    const createA = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        legalName: 'Vyavora Kirana Pvt Ltd',
        displayName: 'Vyavora Kirana',
        baseCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        gstin: '27AAPFU0939F1ZV',
        pan: 'AAPFU0939F',
      })
      .expect(201);

    businessAId = createA.body.data.business.id as string;
    expect(createA.body.data.business.baseCurrency).toBe('INR');
    expect(createA.body.data.membership.status).toBe('ACTIVE');

    // Create a second business for User A (to test separate consolidated summary slots)
    const createA2 = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        legalName: 'Vyavora Hardware LLP',
        displayName: 'Vyavora Hardware',
      })
      .expect(201);
    businessA2Id = createA2.body.data.business.id as string;

    // Create Business B for User B
    const createB = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({
        legalName: 'Beta Distributors Pvt Ltd',
        displayName: 'Beta Distributors',
      })
      .expect(201);
    businessBId = createB.body.data.business.id as string;

    // Verify predefined roles exist in Business A
    const rolesRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}/roles`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    const roleNames = (rolesRes.body.data.roles as Array<{ name: string }>).map((r) => r.name);
    expect(roleNames).toEqual(
      expect.arrayContaining(['OWNER', 'MANAGER', 'ACCOUNTANT', 'CASHIER', 'VIEWER']),
    );

    // Verify audit event recorded inside tenant
    const auditRows = await db.withTenant(businessAId, async (tx) => {
      const r = await tx.execute<{ action: string; actor_id: string }>(sql`
        SELECT action, actor_id FROM audit_events
        WHERE business_id = ${businessAId} AND action = 'BUSINESS_CREATED'
      `);
      return r.rows;
    });
    expect(auditRows.length).toBeGreaterThanOrEqual(1);
    expect(auditRows[0]?.actor_id).toBe(userA.user.id);
  });

  it('GET /api/v1/businesses lists ONLY active memberships via list_user_businesses', async () => {
    const listA = await request(app.getHttpServer())
      .get('/api/v1/businesses')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    const idsA = (listA.body.data.businesses as Array<{ id: string }>).map((b) => b.id);
    expect(idsA).toContain(businessAId);
    expect(idsA).toContain(businessA2Id);
    expect(idsA).not.toContain(businessBId);
  });

  it('enforces cross-tenant isolation via URL :businessId and X-Business-Id (403 TENANT_SCOPE_FORBIDDEN)', async () => {
    const getForbidden = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(403);
    expect(getForbidden.body.error.code).toBe('TENANT_SCOPE_FORBIDDEN');

    const patchForbidden = await request(app.getHttpServer())
      .patch(`/api/v1/businesses/${businessBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ displayName: 'Hijacked' })
      .expect(403);
    expect(patchForbidden.body.error.code).toBe('TENANT_SCOPE_FORBIDDEN');

    const headerMismatch = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('X-Business-Id', businessBId)
      .expect(403);
    expect(headerMismatch.body.error.code).toBe('TENANT_SCOPE_FORBIDDEN');

    // User A can GET and PATCH Business A
    const patchOk = await request(app.getHttpServer())
      .patch(`/api/v1/businesses/${businessAId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('X-Business-Id', businessAId)
      .send({ displayName: 'Vyavora Kirana Main' })
      .expect(200);
    expect(patchOk.body.data.business.displayName).toBe('Vyavora Kirana Main');
  });

  it('supports custom roles, member invite, role update, and immediate revocation', async () => {
    // Create custom role
    const roleRes = await request(app.getHttpServer())
      .post(`/api/v1/businesses/${businessAId}/roles`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        name: 'AUDITOR',
        description: 'Read-only external auditor',
        permissions: ['business.read', 'accounting.accounts.read', 'accounting.reports.read'],
      })
      .expect(201);
    customRoleId = roleRes.body.data.role.id as string;
    expect(roleRes.body.data.role.isSystem).toBe(false);
    expect(roleRes.body.data.role.permissions).toEqual(
      expect.arrayContaining(['business.read', 'accounting.reports.read']),
    );

    // Invite User C with custom AUDITOR role
    const inviteRes = await request(app.getHttpServer())
      .post(`/api/v1/businesses/${businessAId}/members/invite`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        email: userCEmail,
        roleId: customRoleId,
      })
      .expect(201);
    memberCMembershipId = inviteRes.body.data.membership.id as string;

    // List members
    const membersRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}/members`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    const memberEmails = (membersRes.body.data.members as Array<{ email: string }>).map((m) => m.email);
    expect(memberEmails).toEqual(expect.arrayContaining([userAEmail, userCEmail]));

    // User C can read Business A, but CANNOT update Business A (lacks business.manage)
    await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}`)
      .set('Authorization', `Bearer ${userC.accessToken}`)
      .expect(200);
    const forbiddenUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/businesses/${businessAId}`)
      .set('Authorization', `Bearer ${userC.accessToken}`)
      .send({ displayName: 'Should Fail' })
      .expect(403);
    expect(forbiddenUpdate.body.error.code).toBe('FORBIDDEN');

    // Update User C to VIEWER role then revoke membership
    const rolesRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}/roles`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    const viewerRole = (rolesRes.body.data.roles as Array<{ id: string; name: string }>).find(
      (r) => r.name === 'VIEWER',
    );
    expect(viewerRole).toBeDefined();

    await request(app.getHttpServer())
      .patch(`/api/v1/businesses/${businessAId}/members/${memberCMembershipId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ roleIds: [viewerRole!.id] })
      .expect(200);

    // Revoke membership
    await request(app.getHttpServer())
      .patch(`/api/v1/businesses/${businessAId}/members/${memberCMembershipId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ status: 'REVOKED' })
      .expect(200);

    // Revoking immediately blocks subsequent requests with 403 TENANT_SCOPE_FORBIDDEN
    const afterRevoke = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}`)
      .set('Authorization', `Bearer ${userC.accessToken}`)
      .expect(403);
    expect(afterRevoke.body.error.code).toBe('TENANT_SCOPE_FORBIDDEN');

    // Revoked business no longer appears in User C's active business list
    const listC = await request(app.getHttpServer())
      .get('/api/v1/businesses')
      .set('Authorization', `Bearer ${userC.accessToken}`)
      .expect(200);
    expect((listC.body.data.businesses as Array<{ id: string }>).map((b) => b.id)).not.toContain(
      businessAId,
    );
  });

  it('versions business policies without deleting prior versions', async () => {
    const v1 = await request(app.getHttpServer())
      .put(`/api/v1/businesses/${businessAId}/policies`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        policyKey: 'accounting.backdating',
        value: { allowDays: 7, requireStepUpBeyondDays: 30 },
      })
      .expect(200);
    expect(v1.body.data.policy.version).toBe(1);
    expect(v1.body.data.policy.isActive).toBe(true);

    const v2 = await request(app.getHttpServer())
      .put(`/api/v1/businesses/${businessAId}/policies`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        policyKey: 'accounting.backdating',
        value: { allowDays: 3, requireStepUpBeyondDays: 14 },
      })
      .expect(200);
    expect(v2.body.data.policy.version).toBe(2);
    expect(v2.body.data.policy.isActive).toBe(true);

    // Default GET returns only active version
    const activeRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}/policies`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    const activePolicies = activeRes.body.data.policies as Array<{
      policyKey: string;
      version: number;
      isActive: boolean;
      configJson: Record<string, unknown>;
    }>;
    const backdatingActive = activePolicies.filter((p) => p.policyKey === 'accounting.backdating');
    expect(backdatingActive).toHaveLength(1);
    expect(backdatingActive[0]?.version).toBe(2);

    // History retains v1 with isActive = false
    const historyRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${businessAId}/policies?includeHistory=true`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    const history = (
      historyRes.body.data.policies as Array<{ policyKey: string; version: number; isActive: boolean }>
    ).filter((p) => p.policyKey === 'accounting.backdating');
    expect(history).toHaveLength(2);
    const row1 = history.find((p) => p.version === 1);
    const row2 = history.find((p) => p.version === 2);
    expect(row1?.isActive).toBe(false);
    expect(row2?.isActive).toBe(true);
  });

  it('GET /api/v1/owner/consolidated-summary returns separate per-business slots and rejects unauthorized IDs', async () => {
    const okRes = await request(app.getHttpServer())
      .get(`/api/v1/owner/consolidated-summary?businessIds=${businessAId},${businessA2Id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    expect(okRes.body.data.consolidatedMode).toBe('SEPARATE_PER_BUSINESS');
    expect(okRes.body.data.currency).toBe('INR');
    expect(okRes.body.data.businesses).toHaveLength(2);
    const summaryIds = (okRes.body.data.businesses as Array<{ businessId: string }>).map(
      (b) => b.businessId,
    );
    expect(summaryIds).toEqual(expect.arrayContaining([businessAId, businessA2Id]));

    // Strictly reject if any unauthorized business ID is included
    const forbidden = await request(app.getHttpServer())
      .get(`/api/v1/owner/consolidated-summary?businessIds=${businessAId},${businessBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(403);
    expect(forbidden.body.error.code).toBe('TENANT_SCOPE_FORBIDDEN');
  });
});
