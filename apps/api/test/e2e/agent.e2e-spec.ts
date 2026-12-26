import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';
import type { AgentPlanner, PlannerStep } from '../../src/modules/agent/planner';
import { AgentRunsService } from '../../src/modules/agent/runs.service';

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
}

describe('Agent E2E', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let owner: TestUser;
  let cashier: TestUser;
  let bizId: string;
  let roleIds: Record<string, string>;

  const http = () => request(app.getHttpServer());

  async function register(label: string): Promise<TestUser> {
    const email = `agent-${label}-${crypto.randomUUID().slice(0, 8)}@vyavora.test`;
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, fullName: label, password: PASSWORD })
      .expect(201);
    return { id: res.body.data.user.id, email, token: res.body.data.accessToken };
  }

  function call(method: 'get' | 'post' | 'patch' | 'put', url: string, user: TestUser = owner) {
    return http()
      [method](`/api/v1${url}`)
      .set({ authorization: `Bearer ${user.token}`, 'x-business-id': bizId });
  }

  async function addMember(label: string, role: string): Promise<TestUser> {
    const user = await register(label);
    await call('post', `/businesses/${bizId}/members/invite`)
      .send({ email: user.email, roleId: roleIds[role] })
      .expect(201);
    const found = await db.withTenant(bizId, async (tx) =>
      tx.execute(sql`SELECT id FROM business_memberships WHERE business_id = ${bizId} AND user_id = ${user.id}`),
    );
    const membershipId = (found.rows as Array<{ id: string }>)[0]!.id;
    await call('patch', `/businesses/${bizId}/members/${membershipId}`).send({ status: 'ACTIVE' }).expect(200);
    return user;
  }

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    await runMigrations(TEST_MIGRATION_DB_URL);
    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();
    db = app.get(DatabaseService);

    owner = await register('owner');
    const biz = await http()
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${owner.token}`)
      .send({
        legalName: 'Agent Traders',
        displayName: 'Agent',
        timezone: 'Asia/Kolkata',
        fiscalYearStartMonth: 4,
      })
      .expect(201);
    bizId = biz.body.data.business.id;

    const roles = await call('get', `/businesses/${bizId}/roles`).expect(200);
    roleIds = Object.fromEntries(
      (roles.body.data.roles as Array<{ id: string; name: string }>).map((r) => [r.name, r.id]),
    );
    cashier = await addMember('cashier', 'CASHIER');
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('read access', () => {
    it('refuses a cashier the figures their role cannot see, and reads nothing for them', async () => {
      for (const text of ['Show trial balance', 'Kitna udhar baki hai', 'Aaj ka kharcha']) {
        const res = await call('post', '/assistant/messages', cashier).send({ text }).expect(201);
        expect(res.body.data.message.componentPayload.restricted).toBe(true);
        expect(res.body.data.message.text).not.toContain('₹');
      }
      const sales = await call('post', '/assistant/messages', cashier).send({ text: "Today's sales" }).expect(201);
      expect(sales.body.data.message.text).toContain('today');
      expect(sales.body.data.message.text).not.toContain('profit');
      expect(sales.body.data.message.componentPayload.profitPaise).toBeNull();
    });

    it('hides restricted figures on the dashboard as null, not zero', async () => {
      const mine = (await call('get', '/commerce/dashboard', cashier).expect(200)).body.data.kpis;
      expect(mine.salesPaise).toBe(0);
      for (const key of ['profitPaise', 'cogsPaise', 'receivablesPaise', 'payablesPaise', 'expensesPaise']) {
        expect(mine[key]).toBeNull();
      }
      const all = (await call('get', '/commerce/dashboard').expect(200)).body.data.kpis;
      expect(all.profitPaise).toBe(0);
    });

    it('keeps one member out of another member’s thread', async () => {
      const mine = await call('post', '/assistant/messages').send({ text: 'Show low stock' }).expect(201);
      const threadId = mine.body.data.threadId as string;
      await call('get', `/assistant/threads/${threadId}/messages`, cashier).expect(404);
      await call('post', '/assistant/messages', cashier).send({ text: 'Show low stock', threadId }).expect(404);
      const history = await call('get', `/assistant/threads/${threadId}/messages`).expect(200);
      expect(history.body.data.messages.map((m: { role: string }) => m.role)).toEqual(['owner', 'agent']);
    });
  });

  describe('tools and prepared actions', () => {
    /** Stands in for the model: returns the scripted steps in order. */
    const script: PlannerStep[] = [];
    let offered: string[] = [];
    let onStep: (() => Promise<void>) | undefined;
    const planner: AgentPlanner = {
      async next({ tools }) {
        offered = tools.map((t) => t.id);
        await onStep?.();
        return script.shift() ?? null;
      },
    };
    let variantId: string;
    let customerId: string;
    let categoryId: string;

    const toolCall = (toolId: string, args: object): PlannerStep => ({ type: 'tool_call', toolId, arguments: args });
    const say = (text: string): PlannerStep => ({ type: 'answer', text });

    async function ask(steps: PlannerStep[], user: TestUser = owner) {
      script.splice(0, script.length, ...steps);
      const res = await call('post', '/assistant/messages', user).send({ text: 'please do it' }).expect(201);
      return res.body.data;
    }

    async function create(url: string, body: object) {
      const res = await call('post', `/commerce/${url}`)
        .set('idempotency-key', crypto.randomUUID())
        .send(body)
        .expect(201);
      return res.body.data;
    }

    const count = async (table: 'sales' | 'expenses' | 'purchase_orders') => {
      const res = await db.withTenant(bizId, (tx) =>
        tx.execute(sql`SELECT COUNT(*)::int AS n FROM ${sql.identifier(table)} WHERE business_id = ${bizId}`),
      );
      return (res.rows[0] as { n: number }).n;
    };

    const prepareExpense = async (amountRupees: string, user: TestUser = owner) => {
      const data = await ask(
        [toolCall('stage_expense_draft', { categoryId, description: `Rent ${amountRupees}`, amountRupees, paymentMode: 'CASH' }), say('Done.')],
        user,
      );
      return data.message.componentPayload.action as { id: string; payloadHash: string; needsSecondApprover: boolean };
    };

    const approve = (action: { id: string; payloadHash: string }, user: TestUser = owner, extra: object = {}) =>
      call('post', `/assistant/actions/${action.id}/approve`, user).send({ payloadHash: action.payloadHash, ...extra });

    beforeAll(async () => {
      process.env['AGENT_POSTING_ENABLED'] = 'true';
      (app.get(AgentRunsService) as unknown as { planner: AgentPlanner }).planner = planner;
      const uom = await create('uoms', { code: 'PCS', name: 'Pieces', dimension: 'COUNT', isBase: true });
      const product = await create('products', {
        name: 'Atta',
        taxRatePercent: '0.0000',
        baseUomId: uom.id,
        variants: [{ sku: 'ATTA-5', name: '5kg', sellingPricePaise: 25000 }],
      });
      variantId = product.variants[0].id;
      const supplier = await create('suppliers', { displayName: 'Mills', creditTermsDays: 15 });
      await create('goods-receipts', {
        supplierId: supplier.id,
        receiptDate: new Date(Date.now() + 19_800_000).toISOString().slice(0, 10),
        lines: [{ variantId, quantity: '50.000000', unitCostPaise: 20000 }],
      });
      customerId = (await create('customers', { displayName: 'Ramesh', creditLimitPaise: 1_000_000 })).id;
      categoryId = (await create('expense-categories', { code: 'RENT', name: 'Rent' })).id;
    });

    it('offers only the tools the role allows, and refuses one that was not offered', async () => {
      const before = await count('expenses');
      const data = await ask(
        [toolCall('get_receivables_ageing', {}), say('Customers owe ₹5,00,000.')],
        cashier,
      );
      expect(offered).toContain('create_sale_draft');
      expect(offered).not.toContain('get_receivables_ageing');
      expect(offered).not.toContain('stage_expense_draft');
      expect(data.message.text).not.toContain('5,00,000');
      expect(data.message.text).toContain('does not have access');
      await ask([toolCall('stage_expense_draft', { categoryId, description: 'x', amountRupees: '1', paymentMode: 'CASH' })], cashier);
      expect(await count('expenses')).toBe(before);
    });

    it('refuses bad arguments and unknown tools, and never shows an amount the records did not give', async () => {
      const bad = await ask([toolCall('get_sales_summary', { businessId: crypto.randomUUID() }), toolCall('run_sql', {})]);
      expect(bad.message.text).not.toContain('₹');
      const invented = await ask([toolCall('get_sales_summary', {}), say('Sales were ₹99,999.')]);
      expect(invented.message.text).toMatch(/Net sales on .* are ₹0 /);
      expect(invented.message.componentId).toBe('SalesChart');
    });

    it('prepares a sale without posting it, then posts it once however often it is approved', async () => {
      const before = await count('sales');
      const data = await ask([
        toolCall('create_sale_draft', { customerId, lines: [{ variantId, quantity: '2' }], tenderType: 'CASH' }),
        say('The sale has been recorded.'),
      ]);
      const action = data.message.componentPayload.action;
      expect(action.amountPaise).toBe(50000);
      expect(data.message.text).toContain('waiting for approval');
      expect(data.message.text).not.toContain('The sale has been recorded');
      expect(await count('sales')).toBe(before);

      await approve({ id: action.id, payloadHash: 'tampered' }).expect(409);
      const results = await Promise.all([approve(action), approve(action)]);
      expect(results.map((r) => r.status).filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
      expect(await count('sales')).toBe(before + 1);
      const again = await approve(action).expect(200);
      expect(again.body.data.status).toBe('SUCCEEDED');
      expect(again.body.data.result.entityType).toBe('sale');

      // An interrupted run of the posting step: the same key returns the same sale.
      await db.withTenant(bizId, (tx) =>
        tx.execute(sql`UPDATE agent_actions SET status = 'UNKNOWN' WHERE id = ${action.id}`),
      );
      const retried = await approve(action).expect(200);
      expect(retried.body.data.result.entityId).toBe(again.body.data.result.entityId);
      expect(await count('sales')).toBe(before + 1);
    });

    it('stops an approval when the price has changed since it was prepared', async () => {
      const data = await ask([toolCall('create_sale_draft', { lines: [{ variantId, quantity: '1' }], tenderType: 'CASH' })]);
      const action = data.message.componentPayload.action;
      await db.withTenant(bizId, (tx) =>
        tx.execute(sql`UPDATE product_variants SET selling_price_paise = 26000 WHERE id = ${variantId}`),
      );
      const res = await approve(action).expect(409);
      expect(res.body.error.message).toContain('changed');
      const after = await call('get', `/assistant/actions/${action.id}`).expect(200);
      expect(after.body.data.status).toBe('EXPIRED');
    });

    it('needs someone else above the limit, and the authority to do it by hand', async () => {
      const big = await prepareExpense('15000');
      expect(big.needsSecondApprover).toBe(true);
      await approve(big, cashier).expect(404);
      // No second person can approve yet, so the owner must use their authenticator.
      const solo = await approve(big).expect(403);
      expect(solo.body.error.message).toContain('authenticator');
      const accountant = await addMember('accountant', 'ACCOUNTANT');
      const self = await approve(big).expect(403);
      expect(self.body.error.message).toContain('someone else');
      const done = await approve(big, accountant).expect(200);
      expect(done.body.data.status).toBe('SUCCEEDED');
    });

    it('can be rejected once, and a changed policy cancels what was waiting', async () => {
      const rejected = await prepareExpense('100');
      await call('post', `/assistant/actions/${rejected.id}/reject`).send({}).expect(200);
      await approve(rejected).expect(409);

      const waiting = await prepareExpense('200');
      await call('put', `/businesses/${bizId}/policies`)
        .send({ policyKey: 'agent.autonomy', value: { enabled: false } })
        .expect(200);
      await approve(waiting).expect(409);
      await ask([say('ok')]);
      expect(offered).toContain('get_sales_summary');
      expect(offered).not.toContain('create_sale_draft');

      // Forbidding one kind of action leaves the others.
      await call('put', `/businesses/${bizId}/policies`)
        .send({ policyKey: 'agent.autonomy', value: { actions: { SALE: { mode: 'PROHIBITED' } } } })
        .expect(200);
      await ask([say('ok')]);
      expect(offered).not.toContain('create_sale_draft');
      expect(offered).toContain('stage_expense_draft');
      await approve(await prepareExpense('250')).expect(200);
      await call('put', `/businesses/${bizId}/policies`)
        .send({ policyKey: 'agent.autonomy', value: {} })
        .expect(200);
    });

    it('stores the run as replayable events, private to the person who asked', async () => {
      script.splice(0, script.length, toolCall('get_sales_summary', {}), say('Here you go.'));
      const started = await call('post', '/assistant/runs').send({ text: 'sales?' }).expect(202);
      const { runId } = started.body.data;
      const stream = await call('get', `/assistant/runs/${runId}/events`).expect(200);
      expect(stream.headers['content-type']).toContain('text/event-stream');
      const types = [...stream.text.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]!).type);
      expect(types[0]).toBe('RUN_STARTED');
      expect(types).toContain('TOOL_CALL_RESULT');
      expect(types.at(-1)).toBe('RUN_FINISHED');
      const rest = await call('get', `/assistant/runs/${runId}/events?after=${types.length - 1}`).expect(200);
      expect(rest.text.match(/^data: /gm)).toHaveLength(1);
      await call('get', `/assistant/runs/${runId}`, cashier).expect(404);
      await call('get', `/assistant/runs/${runId}/events`, cashier).expect(404);
    });

    it('posts nothing while posting is switched off', async () => {
      const action = await prepareExpense('300');
      const before = await count('expenses');
      process.env['AGENT_POSTING_ENABLED'] = 'false';
      await approve(action).expect(409);
      process.env['AGENT_POSTING_ENABLED'] = 'true';
      expect(await count('expenses')).toBe(before);
    });

    it('hides actions and runs from another business', async () => {
      const action = await prepareExpense('400');
      const outsider = await register('outsider');
      const other = await http()
        .post('/api/v1/businesses')
        .set('authorization', `Bearer ${outsider.token}`)
        .send({ legalName: 'Other', displayName: 'Other', timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 })
        .expect(201);
      const as = (url: string) =>
        http()
          .get(`/api/v1${url}`)
          .set({ authorization: `Bearer ${outsider.token}`, 'x-business-id': other.body.data.business.id });
      await as(`/assistant/actions/${action.id}`).expect(404);
      expect((await as('/assistant/actions').expect(200)).body.data.actions).toHaveLength(0);
    });

    it('stops a run when the member loses access part way through', async () => {
      const leaver = await addMember('leaver', 'ACCOUNTANT');
      script.splice(0, script.length, toolCall('get_receivables_ageing', {}), say('ok'));
      onStep = async () => {
        onStep = undefined;
        await db.withTenant(bizId, (tx) =>
          tx.execute(sql`UPDATE business_memberships SET status = 'SUSPENDED' WHERE business_id = ${bizId} AND user_id = ${leaver.id}`),
        );
      };
      await call('post', '/assistant/messages', leaver).send({ text: 'udhar?' }).expect(403);
    });
  });
});
