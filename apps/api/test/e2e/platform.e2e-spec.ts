import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { ApiException } from '../../src/common/api.exception';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';
import { IdempotencyService } from '../../src/common/idempotency.service';
import { DOMAIN_EVENTS_QUEUE } from '../../src/common/outbox.constants';
import { OutboxService } from '../../src/common/outbox.service';
import { OutboxWorker } from '../../src/common/outbox.worker';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const TEST_APP_DB_URL =
  process.env['DATABASE_TEST_URL'] ??
  'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
const TEST_MIGRATION_DB_URL =
  process.env['DATABASE_TEST_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test';
const REDIS_HOST = process.env['REDIS_HOST'] ?? 'localhost';
const REDIS_PORT = Number(process.env['REDIS_PORT'] ?? 6379);
const REDIS_PASSWORD = process.env['REDIS_PASSWORD'] ?? 'vyavora_redis_dev';

describe('API Platform E2E (PostgreSQL 17 + RLS + Triggers + Redis 7 BullMQ)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let idempotency: IdempotencyService;
  let outboxService: OutboxService;
  let outboxWorker: OutboxWorker;
  let redisClient: Redis;
  let domainEventsQueue: Queue;

  let bizAId: string;
  let bizBId: string;
  let actorAId: string;
  let actorBId: string;
  let bizACashAccountId: string;
  let bizARevenueAccountId: string;
  let bizBAccountId: string;
  let bizAPeriodId: string;

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    process.env['REDIS_HOST'] = REDIS_HOST;
    process.env['REDIS_PORT'] = String(REDIS_PORT);
    process.env['REDIS_PASSWORD'] = REDIS_PASSWORD;

    // 1. Run SQL migrations as vyavora_migrator against vyavora_test
    await runMigrations(TEST_MIGRATION_DB_URL);

    // 2. Boot NestJS application connected as unprivileged vyavora_app role
    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();

    db = app.get(DatabaseService);
    idempotency = app.get(IdempotencyService);
    outboxService = app.get(OutboxService);
    outboxWorker = app.get(OutboxWorker);

    redisClient = new Redis({
      host: REDIS_HOST,
      port: REDIS_PORT,
      password: REDIS_PASSWORD,
      db: Number(process.env['REDIS_DB'] ?? 0),
      maxRetriesPerRequest: null,
    });
    domainEventsQueue = new Queue(DOMAIN_EVENTS_QUEUE, { connection: redisClient });

    // 3. Seed two isolated businesses, users, open period, and accounts under vyavora_app
    bizAId = crypto.randomUUID();
    bizBId = crypto.randomUUID();
    actorAId = crypto.randomUUID();
    actorBId = crypto.randomUUID();
    bizACashAccountId = crypto.randomUUID();
    bizARevenueAccountId = crypto.randomUUID();
    bizBAccountId = crypto.randomUUID();
    bizAPeriodId = crypto.randomUUID();

    await db.withSystemTx(async (tx) => {
      await tx.execute(sql`
        INSERT INTO users (id, email, full_name, password_hash)
        VALUES
          (${actorAId}, ${`owner-a-${actorAId}@vyavora.test`}, 'Owner A', 'hash-a'),
          (${actorBId}, ${`owner-b-${actorBId}@vyavora.test`}, 'Owner B', 'hash-b')
      `);
    });

    await db.withTenant(bizAId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO businesses (id, legal_name, display_name, base_currency, timezone)
        VALUES (${bizAId}, 'Alpha Kirana Pvt Ltd', 'Alpha Kirana', 'INR', 'Asia/Kolkata')
      `);
      await tx.execute(sql`
        INSERT INTO accounting_periods (id, business_id, code, start_date, end_date, status)
        VALUES (${bizAPeriodId}, ${bizAId}, 'FY26-P09', '2026-12-01', '2026-12-31', 'OPEN')
      `);
      await tx.execute(sql`
        INSERT INTO chart_of_accounts (id, business_id, code, name, account_type, normal_balance)
        VALUES
          (${bizACashAccountId}, ${bizAId}, '1000', 'Cash on Hand', 'ASSET', 'DEBIT'),
          (${bizARevenueAccountId}, ${bizAId}, '4000', 'Sales Revenue', 'INCOME', 'CREDIT')
      `);
    });

    await db.withTenant(bizBId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO businesses (id, legal_name, display_name, base_currency, timezone)
        VALUES (${bizBId}, 'Beta Wholesale LLP', 'Beta Wholesale', 'INR', 'Asia/Kolkata')
      `);
      await tx.execute(sql`
        INSERT INTO chart_of_accounts (id, business_id, code, name, account_type, normal_balance)
        VALUES (${bizBAccountId}, ${bizBId}, '1000', 'Beta Cash', 'ASSET', 'DEBIT')
      `);
    });
  });

  afterAll(async () => {
    if (domainEventsQueue) {
      await domainEventsQueue.close();
    }
    if (redisClient) {
      await redisClient.quit();
    }
    if (app) {
      await app.close();
    }
  });

  it('connects runtime pool as unprivileged vyavora_app (NOSUPERUSER, NOBYPASSRLS)', async () => {
    const result = await db.queryRaw<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(sql`
      SELECT current_user, r.rolsuper, r.rolbypassrls
      FROM pg_roles r
      WHERE r.rolname = current_user
    `);

    expect(result.rows[0]).toEqual({
      current_user: 'vyavora_app',
      rolsuper: false,
      rolbypassrls: false,
    });
  });

  it('GET /api/v1/health returns 200 ok with db/redis up and X-Correlation-Id', async () => {
    const generated = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(generated.body.success).toBe(true);
    expect(generated.body.data).toEqual({
      status: 'ok',
      db: 'up',
      redis: 'up',
    });
    expect(typeof generated.headers['x-correlation-id']).toBe('string');
    expect((generated.headers['x-correlation-id'] as string).length).toBeGreaterThan(8);

    const customCorrId = 'corr-test-123456';
    const echoed = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('X-Correlation-Id', customCorrId)
      .expect(200);
    expect(echoed.headers['x-correlation-id']).toBe(customCorrId);
  });

  it('enforces RLS isolation between Business A and Business B under vyavora_app', async () => {
    const bizARows = await db.withTenant(bizAId, async (tx) => {
      const res = await tx.execute<{ id: string; business_id: string }>(sql`
        SELECT id, business_id FROM chart_of_accounts
        WHERE business_id IN (${bizAId}, ${bizBId})
      `);
      return res.rows;
    });

    expect(bizARows.length).toBeGreaterThanOrEqual(2);
    expect(bizARows.every((row) => row.business_id === bizAId)).toBe(true);
    expect(bizARows.some((row) => row.id === bizBAccountId)).toBe(false);

    const bizBRows = await db.withTenant(bizBId, async (tx) => {
      const res = await tx.execute<{ id: string; business_id: string }>(sql`
        SELECT id, business_id FROM chart_of_accounts
        WHERE business_id IN (${bizAId}, ${bizBId})
      `);
      return res.rows;
    });

    expect(bizBRows.length).toBeGreaterThanOrEqual(1);
    expect(bizBRows.every((row) => row.business_id === bizBId)).toBe(true);
    expect(bizBRows.some((row) => row.id === bizACashAccountId)).toBe(false);

    // Without app.business_id set, RLS must return 0 rows
    const noTenantRows = await db.queryRaw<{ id: string }>(sql`
      SELECT id FROM chart_of_accounts
      WHERE business_id IN (${bizAId}, ${bizBId})
    `);
    expect(noTenantRows.rows).toHaveLength(0);
  });

  it('prevents vyavora_app from updating or deleting audit_events', async () => {
    const auditId = crypto.randomUUID();

    await db.withTenant(bizAId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO audit_events (
          id, business_id, actor_type, actor_id, action, entity_type, entity_id,
          source, correlation_id, metadata_json
        )
        VALUES (
          ${auditId}, ${bizAId}, 'USER', ${actorAId}, 'TEST_CREATED', 'business', ${bizAId},
          'e2e', 'corr-audit-1', '{}'::jsonb
        )
      `);
    });

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          UPDATE audit_events SET action = 'TAMPERED' WHERE id = ${auditId}
        `);
      }),
    ).rejects.toThrow();

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          DELETE FROM audit_events WHERE id = ${auditId}
        `);
      }),
    ).rejects.toThrow();
  });

  it('rejects unbalanced POSTED journal at COMMIT via trg_enforce_balanced_posted_journal', async () => {
    const entryId = crypto.randomUUID();

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          INSERT INTO journal_entries (
            id, business_id, period_id, entry_number, entry_date, status,
            currency, description, source_type, created_by_actor_id, posted_at
          )
          VALUES (
            ${entryId}, ${bizAId}, ${bizAPeriodId}, ${`JE-UNBAL-${entryId.slice(0, 8)}`},
            '2026-12-20', 'POSTED', 'INR', 'Unbalanced test entry', 'MANUAL', ${actorAId}, NOW()
          )
        `);
        await tx.execute(sql`
          INSERT INTO journal_lines (id, business_id, journal_entry_id, line_number, account_id, debit_paise, credit_paise)
          VALUES
            (${crypto.randomUUID()}, ${bizAId}, ${entryId}, 1, ${bizACashAccountId}, 10000, 0),
            (${crypto.randomUUID()}, ${bizAId}, ${entryId}, 2, ${bizARevenueAccountId}, 0, 9000)
        `);
      }),
    ).rejects.toThrow(/balance|debit|credit|trg_enforce_balanced_posted_journal/i);
  });

  it('blocks direct SQL UPDATE and DELETE on posted journal_entries and journal_lines', async () => {
    const entryId = crypto.randomUUID();
    const debitLineId = crypto.randomUUID();
    const creditLineId = crypto.randomUUID();

    await db.withTenant(bizAId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO journal_entries (
          id, business_id, period_id, entry_number, entry_date, status,
          currency, description, source_type, created_by_actor_id, posted_at
        )
        VALUES (
          ${entryId}, ${bizAId}, ${bizAPeriodId}, ${`JE-IMMUT-${entryId.slice(0, 8)}`},
          '2026-12-20', 'POSTED', 'INR', 'Balanced immutable entry', 'MANUAL', ${actorAId}, NOW()
        )
      `);
      await tx.execute(sql`
        INSERT INTO journal_lines (id, business_id, journal_entry_id, line_number, account_id, debit_paise, credit_paise)
        VALUES
          (${debitLineId}, ${bizAId}, ${entryId}, 1, ${bizACashAccountId}, 118000, 0),
          (${creditLineId}, ${bizAId}, ${entryId}, 2, ${bizARevenueAccountId}, 0, 118000)
      `);
    });

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          UPDATE journal_entries SET description = 'Tampered' WHERE id = ${entryId}
        `);
      }),
    ).rejects.toThrow(/immutable|posted/i);

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          DELETE FROM journal_entries WHERE id = ${entryId}
        `);
      }),
    ).rejects.toThrow(/immutable|posted/i);

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          UPDATE journal_lines SET debit_paise = 999999 WHERE id = ${debitLineId}
        `);
      }),
    ).rejects.toThrow(/immutable|posted/i);

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          DELETE FROM journal_lines WHERE id = ${creditLineId}
        `);
      }),
    ).rejects.toThrow(/immutable|posted/i);
  });

  it('enforces composite FK on journal_lines(business_id, account_id) against cross-business accounts', async () => {
    const entryId = crypto.randomUUID();

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`
          INSERT INTO journal_entries (
            id, business_id, period_id, entry_number, entry_date, status,
            currency, description, source_type, created_by_actor_id
          )
          VALUES (
            ${entryId}, ${bizAId}, ${bizAPeriodId}, ${`JE-XFK-${entryId.slice(0, 8)}`},
            '2026-12-20', 'DRAFT', 'INR', 'Cross-business FK test', 'MANUAL', ${actorAId}
          )
        `);
        await tx.execute(sql`
          INSERT INTO journal_lines (id, business_id, journal_entry_id, line_number, account_id, debit_paise, credit_paise)
          VALUES (${crypto.randomUUID()}, ${bizAId}, ${entryId}, 1, ${bizBAccountId}, 1000, 0)
        `);
      }),
    ).rejects.toThrow(/foreign key|violates|23503/i);
  });

  it('IdempotencyService replays identical payload and throws 409 IDEMPOTENCY_CONFLICT on mismatch', async () => {
    const idempotencyKey = `idem-${crypto.randomUUID()}`;
    let handlerCalls = 0;

    const first = await idempotency.execute({
      businessId: bizAId,
      actorId: actorAId,
      idempotencyKey,
      payload: { amountPaise: 50000, note: 'Receipt 1' },
      handler: async () => {
        handlerCalls += 1;
        return { receiptId: 'rcpt-001', amountPaise: 50000 };
      },
    });

    expect(first.replayed).toBe(false);
    expect(first.response).toEqual({ receiptId: 'rcpt-001', amountPaise: 50000 });
    expect(handlerCalls).toBe(1);

    const replay = await idempotency.execute({
      businessId: bizAId,
      actorId: actorAId,
      idempotencyKey,
      payload: { note: 'Receipt 1', amountPaise: 50000 }, // different key order, same canonical payload
      handler: async () => {
        handlerCalls += 1;
        return { receiptId: 'rcpt-002', amountPaise: 50000 };
      },
    });

    expect(replay.replayed).toBe(true);
    expect(replay.response).toEqual({ receiptId: 'rcpt-001', amountPaise: 50000 });
    expect(handlerCalls).toBe(1);

    let thrown: unknown;
    try {
      await idempotency.execute({
        businessId: bizAId,
        actorId: actorAId,
        idempotencyKey,
        payload: { amountPaise: 75000, note: 'Receipt 1' },
        handler: async () => ({ receiptId: 'rcpt-003', amountPaise: 75000 }),
      });
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(ApiException);
    const apiErr = thrown as ApiException;
    expect(apiErr.getStatus()).toBe(409);
    expect(apiErr.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('OutboxService + OutboxWorker delivers committed events to BullMQ and writes 0 rows on rollback', async () => {
    const rolledBackEventId = crypto.randomUUID();
    const committedEventId = crypto.randomUUID();
    const corrId = `corr-${crypto.randomUUID()}`;

    // 1. Rolled-back transaction writes 0 outbox rows
    await expect(
      db.withTenant(bizAId, async (tx) => {
        await outboxService.enqueue(tx, {
          eventId: rolledBackEventId,
          eventType: 'accounting.journal.posted.v1',
          occurredAt: new Date().toISOString(),
          businessId: bizAId,
          actor: { type: 'user', id: actorAId },
          aggregate: { type: 'journal_entry', id: crypto.randomUUID(), version: 1 },
          correlationId: corrId,
          causationId: crypto.randomUUID(),
          data: { totalPaise: 10000 },
        });
        throw new Error('Force rollback');
      }),
    ).rejects.toThrow('Force rollback');

    const rolledBackCheck = await db.withTenant(bizAId, async (tx) => {
      const res = await tx.execute<{ id: string }>(sql`
        SELECT id FROM outbox_events WHERE id = ${rolledBackEventId}
      `);
      return res.rows;
    });
    expect(rolledBackCheck).toHaveLength(0);

    // 2. Committed transaction writes outbox row and worker delivers it with jobId = eventId
    await db.withTenant(bizAId, async (tx) => {
      await outboxService.enqueue(tx, {
        eventId: committedEventId,
        eventType: 'accounting.journal.posted.v1',
        occurredAt: new Date().toISOString(),
        businessId: bizAId,
        actor: { type: 'user', id: actorAId },
        aggregate: { type: 'journal_entry', id: crypto.randomUUID(), version: 1 },
        correlationId: corrId,
        causationId: crypto.randomUUID(),
        data: { totalPaise: 118000 },
      });
    });

    // Drain pending outbox batches until our committed event is delivered (handles
    // accumulated PENDING rows left in shared vyavora_test by earlier E2E suites).
    let deliveredCount = 0;
    let job = await domainEventsQueue.getJob(committedEventId);
    for (let i = 0; i < 400 && !job; i += 1) {
      const count = await outboxWorker.processPendingBatch(100);
      deliveredCount += count;
      job = await domainEventsQueue.getJob(committedEventId);
      if (count === 0) break;
    }
    expect(deliveredCount).toBeGreaterThanOrEqual(1);
    expect(job).toBeDefined();
    expect(job?.id).toBe(committedEventId);
    expect(job?.data).toMatchObject({
      eventId: committedEventId,
      eventType: 'accounting.journal.posted.v1',
      businessId: bizAId,
    });

    const publishedRow = await db.withTenant(bizAId, async (tx) => {
      const res = await tx.execute<{ published_at: Date | null }>(sql`
        SELECT published_at FROM outbox_events WHERE id = ${committedEventId}
      `);
      return res.rows[0];
    });
    expect(publishedRow?.published_at).not.toBeNull();

    // Cleanup test job from Redis queue
    await job?.remove();
  }, 120_000);
});
