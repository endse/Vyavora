import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, type Api, type Shop, type TestUser, short, startApi, totp } from './support';

/** One test per Phase 1 requirement in Docs/02 not already proven by the other specs. */
describe('Phase 1 requirements', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let other: Shop;
  let cashier: TestUser;
  let call: ReturnType<Api['as']>;

  const party = async (kind: 'customers' | 'suppliers', body: object = {}, on = call) =>
    (await on('post', `/commerce/${kind}`).send({ displayName: `Party ${short()}`, ...body }).expect(201)).body.data
      .id as string;

  const invoice = (counterpartyId: string, totalPaise: number, invoiceDate: string, extra: object = {}) =>
    call('post', '/accounting/subledger/invoices').send({
      subledgerType: 'AR',
      counterpartyId,
      invoiceNumber: `INV-${short()}`,
      invoiceDate,
      totalPaise,
      ...extra,
    });

  const receipt = (customerId: string, amountPaise: number, receiptDate: string, extra: object = {}) =>
    call('post', '/accounting/subledger/receipts').send({
      customerId,
      cashBankAccountId: shop.accounts['1010'],
      amountPaise,
      receiptDate,
      ...extra,
    });

  const journal = (lines: Array<[string, number, number]>, entryDate = '2026-05-10') =>
    call('post', '/accounting/journals').send({
      entryDate,
      description: 'test entry',
      lines: lines.map(([code, debitPaise, creditPaise]) => ({
        accountId: shop.accounts[code],
        debitPaise,
        creditPaise,
      })),
    });

  /** Net debit balance of an account. */
  async function balance(code: string, asOf = '2027-03-31'): Promise<number> {
    const tb = (await call('get', `/reports/trial-balance?asOf=${asOf}`).expect(200)).body.data;
    expect(tb.isBalanced).toBe(true);
    const row = tb.accounts.find((a: { code: string }) => a.code === code);
    return row.debitBalancePaise - row.creditBalancePaise;
  }

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('req-owner');
    shop = await api.createShop(owner, 'Req Traders');
    other = await api.createShop(owner, 'Req Wholesale');
    cashier = await api.addMember(owner, shop, 'req-cashier', shop.roleIds['CASHIER']!);
    call = api.as(owner, shop.id);
  });

  afterAll(async () => {
    await api?.app.close();
  });

  describe('identity and tenancy', () => {
    it('FR-IDENT-001/002: one owner runs two businesses with separate books, codes and parties', async () => {
      const list = (await api.as(owner)('get', '/businesses').expect(200)).body.data.businesses;
      expect(list.map((b: { id: string }) => b.id)).toEqual(expect.arrayContaining([shop.id, other.id]));
      expect(shop.accounts['1010']).not.toBe(other.accounts['1010']);
      await call('patch', `/businesses/${shop.id}`).send({ gstin: '27AAPFU0939F1ZV', pan: 'AAPFU0939F' }).expect(200);
      const second = await api.as(owner, other.id)('get', `/businesses/${other.id}`).expect(200);
      expect(second.body.data.business?.gstin ?? second.body.data.gstin ?? null).toBeNull();
    });

    it('FR-IDENT-002: a business id cannot be changed', async () => {
      await call('patch', `/businesses/${shop.id}`).send({ id: crypto.randomUUID(), displayName: 'Req Traders' });
      await call('get', `/businesses/${shop.id}`).expect(200);
    });

    it('FR-IDENT-003/005: refuses missing, malformed, mismatched and unassigned business scope', async () => {
      const bare = api.as(cashier);
      expect((await bare('get', '/accounting/accounts')).status).toBe(403);
      expect((await api.as(cashier, 'not-a-uuid')('get', '/accounting/accounts')).status).toBe(403);
      expect((await api.as(cashier, other.id)('get', '/accounting/accounts')).status).toBe(403);
      expect((await call('get', `/businesses/${other.id}`)).status).toBe(403);
      expect((await api.http().get('/api/v1/accounting/accounts').set('x-business-id', shop.id)).status).toBe(401);
    });

    it('FR-IDENT-003: a record id from another business reads as not found', async () => {
      const inv = await invoice(await party('customers'), 1_000, '2026-05-02').expect(201);
      const theirs = api.as(owner, other.id);
      await theirs('get', `/accounting/subledger/documents/${inv.body.data.document.id}`).expect(404);
      await theirs('get', `/accounting/journals/${inv.body.data.journal.id}`).expect(404);
      await theirs('post', `/accounting/subledger/documents/${inv.body.data.document.id}/reverse`)
        .send({ reason: 'no' })
        .expect(404);
    });

    it('FR-IDENT-004/006: owner reads one, selected or all businesses, each labelled and never merged', async () => {
      const all = (await api.as(owner)('get', '/owner/consolidated-summary').expect(200)).body.data;
      const one = (await api.as(owner)('get', `/owner/consolidated-summary?businessIds=${other.id}`).expect(200)).body
        .data;
      expect(all.businesses).toHaveLength(2);
      expect(one.businesses).toHaveLength(1);
      for (const b of all.businesses) {
        expect(b.businessId).toBeTruthy();
        expect(b.displayName).toBeTruthy();
      }
    });
  });

  describe('sign-in and access', () => {
    it('FR-AUTH-001: signs in with a mobile number, however it is written', async () => {
      const digits = `9${String(crypto.randomInt(1e8, 1e9))}`;
      const user = await api.register('req-phone', { phone: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` });
      for (const phone of [digits, `0${digits}`, `+91-${digits}`]) {
        const res = await api.http().post('/api/v1/auth/login').send({ phone, password: PASSWORD }).expect(200);
        expect(res.body.data.user.id).toBe(user.id);
      }
      await api.http().post('/api/v1/auth/login').send({ phone: digits, password: 'wrong' }).expect(401);
      await api.http().post('/api/v1/auth/login').send({ password: PASSWORD }).expect(400);
      // The same number written another way is still the same number.
      await api
        .http()
        .post('/api/v1/auth/register')
        .send({ email: `x-${short()}@vyavora.test`, fullName: 'x', password: PASSWORD, phone: digits })
        .expect(409);
    });

    it('FR-AUTH-002: alerts on a new device, a locked account and a replayed session token', async () => {
      const user = await api.register('req-alerts');
      const signIn = (agent: string, password = PASSWORD) =>
        api.http().post('/api/v1/auth/login').set('user-agent', agent).send({ email: user.email, password });
      const kinds = async () =>
        (await api.as(user)('get', '/auth/alerts').expect(200)).body.data.alerts.map((a: { kind: string }) => a.kind);

      expect(await kinds()).toEqual([]);
      await signIn('Phone A').expect(200);
      await signIn('Phone A').expect(200);
      expect(await kinds()).toEqual(['NEW_DEVICE_LOGIN']);

      const session = (await signIn('Phone A').expect(200)).body.data;
      const refresh = () => api.http().post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken });
      await refresh().expect(200);
      await refresh().expect(401);
      expect(await kinds()).toContain('SESSION_TOKEN_REUSED');

      for (let i = 0; i < 5; i += 1) await signIn('Phone B', 'wrong').expect(401);
      const alerts = (await api.as(user)('get', '/auth/alerts').expect(200)).body.data.alerts;
      expect(alerts.filter((a: { kind: string }) => a.kind === 'ACCOUNT_LOCKED')).toHaveLength(1);

      // Alerts belong to one person, and stay as evidence once acknowledged.
      await api.as(owner)('post', `/auth/alerts/${alerts[0].id}/acknowledge`).expect(404);
      await api.as(user)('post', `/auth/alerts/${alerts[0].id}/acknowledge`).expect(200);
      const after = (await api.as(user)('get', '/auth/alerts').expect(200)).body.data.alerts;
      expect(after).toHaveLength(alerts.length);
      expect(after[0].acknowledgedAt).toBeTruthy();
    });

    it('FR-AUTH-003: a step-up token works only for its own action and its own user', async () => {
      const manager = await api.register('req-stepup');
      const theirs = await api
        .as(manager)('post', '/auth/step-up')
        .send({ action: 'accounting.periods.reopen', method: 'password', credential: PASSWORD })
        .expect(200);
      const wrongAction = await api
        .as(owner)('post', '/auth/step-up')
        .send({ action: 'something.else', method: 'password', credential: PASSWORD })
        .expect(200);
      const periods = (await call('get', '/accounting/periods').expect(200)).body.data;
      const target = periods.find((p: { startDate: string }) => p.startDate === '2026-04-01');
      for (const token of [theirs.body.data.stepUpToken, wrongAction.body.data.stepUpToken]) {
        expect(token).toBeTruthy();
        await call('post', `/accounting/periods/${target.id}/reopen`, { 'x-step-up-token': token })
          .send({ reason: 'try' })
          .expect(403);
      }
    });

    it('FR-AUTH-004/005: a custom role gives exactly what it lists, in its own business only', async () => {
      const role = await call('post', `/businesses/${shop.id}/roles`)
        .send({ name: `Reader ${short()}`, permissions: ['business.read', 'accounting.reports.read'] })
        .expect(201);
      const roleId = role.body.data.role?.id ?? role.body.data.id;
      const reader = api.as(await api.addMember(owner, shop, 'req-reader', roleId), shop.id);
      await reader('get', '/reports/trial-balance').expect(200);
      await reader('get', '/accounting/journals').expect(403);
      await reader('post', '/accounting/journals').send({}).expect(403);
      await reader('patch', `/businesses/${shop.id}`).send({ displayName: 'x' }).expect(403);
    });
  });

  describe('parties', () => {
    it('FR-REL-002: a document must name a customer or supplier of the same business', async () => {
      const foreign = await party('customers', {}, api.as(owner, other.id));
      const supplier = await party('suppliers');
      await invoice(foreign, 1_000, '2026-05-02').expect(404);
      await invoice(crypto.randomUUID(), 1_000, '2026-05-02').expect(404);
      await invoice(supplier, 1_000, '2026-05-02').expect(404);
      await receipt(foreign, 1_000, '2026-05-02').expect(404);
      await call('post', '/accounting/subledger/payments')
        .send({
          supplierId: crypto.randomUUID(),
          cashBankAccountId: shop.accounts['1010'],
          amountPaise: 100,
          paymentDate: '2026-05-02',
        })
        .expect(404);
    });

    it('lists every customer once across pages, even when many were created together', async () => {
      await api.db.withTenant(shop.id, (tx) =>
        tx.execute(sql`
          WITH accounts AS (INSERT INTO customer_accounts (identity_state)
            SELECT 'UNCLAIMED' FROM generate_series(1, 30) RETURNING id)
          INSERT INTO business_customers (business_id, customer_account_id, display_name, created_at)
          SELECT ${shop.id}, id, 'Bulk', NOW() + (row_number() OVER ()) * INTERVAL '10 microseconds' FROM accounts`),
      );
      const seen: string[] = [];
      let cursor = '';
      do {
        const page = await call('get', `/commerce/customers/paginated?q=bulk&limit=7${cursor}`).expect(200);
        seen.push(...page.body.data.customers.map((c: { id: string }) => c.id));
        cursor = page.body.meta.pagination.nextCursor ? `&cursor=${page.body.meta.pagination.nextCursor}` : '';
      } while (cursor);
      expect(seen).toHaveLength(30);
      expect(new Set(seen).size).toBe(30);
    });
  });

  describe('receivables', () => {
    it('FR-AR-001: a balance comes from posted documents and cannot be edited', async () => {
      const customer = await party('customers');
      await invoice(customer, 11_800, '2026-05-03').expect(201);
      await receipt(customer, 5_000, '2026-05-04', { allocationStrategy: 'OLDEST_FIRST' }).expect(201);
      await call('patch', `/commerce/customers/${customer}`).send({ displayName: 'Same', outstandingPaise: 0 });
      const detail = (await call('get', `/commerce/customers/${customer}`).expect(200)).body.data.customer;
      expect(detail.outstandingPaise).toBe(6_800);
    });

    it('FR-AR-002: a receipt settles named invoices, never more than each one owes', async () => {
      const customer = await party('customers');
      const a = (await invoice(customer, 1_000, '2026-05-03').expect(201)).body.data.document.id;
      const b = (await invoice(customer, 2_000, '2026-05-04').expect(201)).body.data.document.id;
      await receipt(customer, 1_500, '2026-05-05', { allocations: [{ invoiceId: a, amountPaise: 1_500 }] }).expect(409);
      await receipt(customer, 1_500, '2026-05-05', { allocations: [{ invoiceId: b, amountPaise: 1_500 }] }).expect(201);
      const left = async (id: string) =>
        (await call('get', `/accounting/subledger/documents/${id}`).expect(200)).body.data.remainingPaise;
      expect(await left(a)).toBe(1_000);
      expect(await left(b)).toBe(500);
    });

    it('FR-AR-002: money cannot settle an invoice dated after it was received', async () => {
      const customer = await party('customers');
      const id = (await invoice(customer, 1_000, '2026-05-20').expect(201)).body.data.document.id;
      await receipt(customer, 1_000, '2026-05-10', { allocations: [{ invoiceId: id, amountPaise: 1_000 }] }).expect(400);
    });

    it('FR-AR-003/004: an advance is applied no earlier than it was received', async () => {
      const customer = await party('customers');
      const inv = (await invoice(customer, 1_000, '2026-05-01').expect(201)).body.data.document.id;
      await receipt(customer, 1_000, '2026-06-15').expect(201);
      const apply = (extra: object = {}) =>
        call('post', '/accounting/subledger/advances/apply').send({
          customerId: customer,
          invoiceId: inv,
          amountPaise: 400,
          ...extra,
        });
      await apply({ appliedDate: '2026-05-01' }).expect(409);
      expect((await apply().expect(201)).body.data.journal.entryDate).toBe('2026-06-15');
    });

    it('FR-AR-004: refunds only an unused advance, with authority, and keeps the evidence', async () => {
      const customer = await party('customers');
      await receipt(customer, 5_000, '2026-06-01').expect(201);
      const body = {
        customerId: customer,
        cashBankAccountId: shop.accounts['1010'],
        amountPaise: 3_000,
        refundDate: '2026-06-05',
        reason: 'Order cancelled',
      };
      const refund = (over: object = {}, who = call, key = crypto.randomUUID()) =>
        who('post', '/accounting/subledger/advances/refund', { 'idempotency-key': key }).send({ ...body, ...over });

      await refund({}, api.as(cashier, shop.id)).expect(403);
      await refund({ reason: '' }).expect(400);
      await refund({ amountPaise: 5_001 }).expect(409);
      await refund({ refundDate: '2026-05-30' }).expect(409);

      const cash = await balance('1010');
      const advances = await balance('2200');
      const key = crypto.randomUUID();
      const first = (await refund({}, call, key).expect(201)).body.data;
      const again = (await refund({}, call, key).expect(201)).body.data;
      expect(again.refund.id).toBe(first.refund.id);
      expect(first.advanceRemainingPaise).toBe(2_000);
      expect(await balance('1010')).toBe(cash - 3_000);
      expect(await balance('2200')).toBe(advances + 3_000);
      await refund().expect(409);
      expect(first.journal.description).toContain('Order cancelled');
    });
  });

  describe('ledger and reports', () => {
    it('FR-ACC-002: refuses one-sided lines, inactive accounts and dates that do not exist', async () => {
      const code = `9${crypto.randomInt(100, 999)}`;
      const acc = await call('post', '/accounting/accounts').send({ code, name: 'Old', type: 'EXPENSE' }).expect(201);
      shop.accounts[code] = acc.body.data.id;
      await call('patch', `/accounting/accounts/${acc.body.data.id}`).send({ isActive: false }).expect(200);
      await journal([[code, 100, 0], ['1010', 0, 100]]).expect(400);
      await journal([['5200', 100, 100], ['1010', 0, 0]]).expect(400);
      await journal([['5200', 100, 0], ['1010', 0, 100]], '2026-02-30').expect(400);
      await journal([['5200', 100, 0], ['1010', 0, 100]], '2031-05-01').expect(400);
    });

    it('FR-ACC-004: keeps very large amounts exact to the paisa', async () => {
      const big = 9_007_199_254_740; // about ₹9,007 crore
      const before = await balance('3100');
      await journal([['1020', big + 1, 0], ['3100', 0, big + 1]]).expect(201);
      expect((await balance('3100')) - before).toBe(-(big + 1));
      await journal([['1020', Number.MAX_SAFE_INTEGER + 1, 0], ['3100', 0, Number.MAX_SAFE_INTEGER + 1]]).expect(400);
    });

    it('FR-ACC-005: a credit sale is income at once on accrual, and only when paid on cash basis', async () => {
      const pl = async (basis: string, from: string, to: string) =>
        (await call('get', `/reports/profit-loss?from=${from}&to=${to}&basis=${basis}`).expect(200)).body.data;
      const customer = await party('customers');
      const inv = (await invoice(customer, 10_000, '2026-08-10').expect(201)).body.data.document.id;
      await receipt(customer, 10_000, '2026-09-10', { allocations: [{ invoiceId: inv, amountPaise: 10_000 }] }).expect(201);
      expect((await pl('ACCRUAL', '2026-08-01', '2026-08-31')).totalIncomePaise).toBe(10_000);
      expect((await pl('CASH', '2026-08-01', '2026-08-31')).totalIncomePaise).toBe(0);
      expect((await pl('ACCRUAL', '2026-09-01', '2026-09-30')).totalIncomePaise).toBe(0);
      const cash = await pl('CASH', '2026-09-01', '2026-09-30');
      expect(cash.totalIncomePaise).toBe(10_000);
      expect(cash.reconciliation.reconciles).toBe(true);
    });

    it('FR-ACC-006: ageing puts each open invoice in its bucket and agrees with the ledger', async () => {
      const report = (await call('get', '/reports/ageing?type=AR&asOf=2026-12-31').expect(200)).body.data;
      expect(report.totalOutstandingPaise).toBe(await balance('1100', '2026-12-31'));
      const sum = Object.values(report.buckets as Record<string, number>).reduce((a, b) => a + b, 0);
      expect(sum).toBe(report.totalOutstandingPaise);
      const customer = await party('customers');
      const id = (await invoice(customer, 700, '2026-10-01', { dueDate: '2026-10-31' }).expect(201)).body.data.document.id;
      const bucketOn = async (asOf: string) =>
        (await call('get', `/reports/ageing?type=AR&asOf=${asOf}`).expect(200)).body.data.items.find(
          (i: { documentId: string }) => i.documentId === id,
        ).bucket;
      expect(await bucketOn('2026-11-30')).toBe('0-30');
      expect(await bucketOn('2026-12-01')).toBe('31-60');
      expect(await bucketOn('2026-12-31')).toBe('61-90');
      expect(await bucketOn('2027-01-30')).toBe('90+');
    });

    it('FR-ACC-006: balance sheet, cash flow and general ledger agree with the trial balance', async () => {
      const bs = (await call('get', '/reports/balance-sheet?asOf=2027-03-31').expect(200)).body.data;
      expect(bs.isBalanced).toBe(true);
      const cf = (await call('get', '/reports/cash-flow?from=2026-04-01&to=2027-03-31').expect(200)).body.data;
      expect(cf.closingCashPaise).toBe((await balance('1010')) + (await balance('1020')) + (await balance('1030')));
      expect(cf.operatingCashPaise + cf.investingCashPaise + cf.financingCashPaise).toBe(cf.netChangeInCashPaise);
      const gl = (
        await call('get', `/reports/general-ledger?accountId=${shop.accounts['1100']}&from=2026-04-01&to=2027-03-31`).expect(200)
      ).body.data;
      expect(gl.closingBalancePaise).toBe(await balance('1100'));
    });

    it('answers a bad date or id with a clear refusal, not a server error', async () => {
      for (const url of [
        '/reports/trial-balance?asOf=garbage',
        '/reports/balance-sheet?asOf=2026-13-40',
        '/reports/profit-loss?from=2026-02-30&to=2026-03-01',
        '/reports/cash-flow?from=x&to=y',
        '/reports/ageing?type=AR&asOf=nope',
        '/accounting/journals?from=nope',
        '/commerce/customers/not-a-uuid',
      ]) {
        const res = await call('get', url);
        expect([url, res.status]).toEqual([url, 400]);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('GST foundation', () => {
    it('FR-GST-001: splits tax by place of supply and refuses parts that do not add up', async () => {
      const customer = await party('customers');
      const before = { c: await balance('2310'), s: await balance('2320'), i: await balance('2330') };
      await invoice(customer, 11_800, '2026-07-01', { taxPaise: 1_800 }).expect(201);
      await invoice(customer, 11_800, '2026-07-02', { taxPaise: 1_800, igstPaise: 1_800 }).expect(201);
      expect(await balance('2310')).toBe(before.c - 900);
      expect(await balance('2320')).toBe(before.s - 900);
      expect(await balance('2330')).toBe(before.i - 1_800);
      await invoice(customer, 11_800, '2026-07-03', { taxPaise: 1_800, cgstPaise: 100, sgstPaise: 100 }).expect(400);
      await invoice(customer, 11_800, '2026-07-03', { cgstPaise: 900, sgstPaise: 900, igstPaise: 900 }).expect(400);
      await invoice(customer, 11_800, '2026-07-03', { cgstPaise: 900, sgstPaise: 100 }).expect(400);
    });

    it('FR-GST-001: sales and purchase registers list each document and agree with the ledger', async () => {
      const supplier = await party('suppliers');
      await call('post', '/accounting/subledger/invoices')
        .send({
          subledgerType: 'AP',
          counterpartyId: supplier,
          invoiceNumber: `B-${short()}`,
          invoiceDate: '2026-07-04',
          totalPaise: 5_900,
          taxPaise: 900,
        })
        .expect(201);
      const customer = await party('customers');
      const wrong = await invoice(customer, 2_360, '2026-07-05', { taxPaise: 360 }).expect(201);
      await call('post', `/accounting/subledger/documents/${wrong.body.data.document.id}/reverse`)
        .send({ reason: 'Wrong customer' })
        .expect(201);
      const register = async (type: string) =>
        (await call('get', `/reports/gst-register?type=${type}&from=2026-07-01&to=2026-07-31`).expect(200)).body.data;
      const sales = await register('SALES');
      expect(sales.totals).toEqual({
        taxablePaise: 20_000, cgstPaise: 900, sgstPaise: 900, igstPaise: 1_800, totalPaise: 23_600,
      });
      // The cancelled invoice and its reversal both stay visible.
      expect(sales.entries).toHaveLength(4);
      expect(sales.entries[0]).toMatchObject({ entryDate: '2026-07-01', taxablePaise: 10_000, partyName: expect.any(String) });
      const purchases = await register('PURCHASE');
      expect(purchases.totals).toEqual({
        taxablePaise: 5_000, cgstPaise: 450, sgstPaise: 450, igstPaise: 0, totalPaise: 5_900,
      });
      await call('get', '/reports/gst-register?type=OTHER').expect(400);
      await api.as(cashier, shop.id)('get', '/reports/gst-register?type=SALES').expect(403);
    });

    it('FR-GST-001: registers cover shop sales, returns, supplier bills and expenses', async () => {
      const own = await api.createShop(owner, 'GST Shop');
      const on = api.as(owner, own.id);
      const post = async (url: string, body: object) =>
        (await on('post', `/commerce/${url}`).send(body).expect(201)).body.data;
      const day = '2026-09-05';
      const uom = await post('uoms', { code: 'PCS', name: 'Pieces', isBase: true });
      const supplierId = await party('suppliers', { displayName: 'Mills', gstin: '27AAPFU0939F1ZV' }, on);
      const customerId = await party('customers', { displayName: 'Sita' }, on);
      const product = await post('products', {
        name: 'Rice', hsnSac: '1006', taxRatePercent: '18', baseUomId: uom.id,
        variants: [{ sku: short(), name: 'Std', sellingPricePaise: 10_000 }],
      });
      const variantId = product.variants[0].id as string;
      const lines = [{ variantId, quantity: '10.000000', unitCostPaise: 1_000 }];
      const grn = await post('goods-receipts', { supplierId, receiptDate: day, lines });
      const bill = await post('supplier-bills', {
        supplierId, supplierInvoiceNumber: 'M-77', billDate: day, grnId: grn.id, subtotalPaise: 10_000, taxPaise: 1_800,
      });
      await post('purchase-returns', {
        supplierId, billId: bill.id, returnDate: day, reason: 'Torn', taxPaise: 180,
        lines: [{ ...lines[0], quantity: '1.000000' }],
      });
      // Sent back before any bill: never a purchase for GST.
      const unbilled = await post('goods-receipts', { supplierId, receiptDate: day, lines });
      await post('purchase-returns', { supplierId, grnId: unbilled.id, returnDate: day, reason: 'Late', lines });
      const category = await post('expense-categories', { code: 'RENT', name: 'Rent' });
      await post('expenses', {
        expenseDate: day, categoryId: category.id, supplierId, description: 'Rent', taxMode: 'INTRASTATE',
        subtotalPaise: 5_000, taxPaise: 900,
      });
      const sale = await post('sales', {
        saleDate: day, taxMode: 'INTRASTATE', customerId,
        lines: [{ variantId, quantity: '2.000000', unitPricePaise: 10_000 }],
        tenders: [{ tenderType: 'CASH', amountPaise: 13_600 }, { tenderType: 'CREDIT', amountPaise: 10_000 }],
      });
      await post(`sales/${sale.id}/returns`, {
        returnDate: day, reason: 'Extra', lines: [{ saleLineId: sale.lines[0].id, quantity: '1.000000', disposition: 'RESTOCK' }],
      });

      const register = async (type: string) =>
        (await on('get', `/reports/gst-register?type=${type}&from=2026-09-01&to=2026-09-30`).expect(200)).body.data;
      const sales = await register('SALES');
      expect(sales.entries.map((e: { totalPaise: number }) => e.totalPaise)).toEqual([23_600, -11_800]);
      expect(sales.entries.every((e: { partyName: string }) => e.partyName === 'Sita')).toBe(true);
      expect(sales.totals).toEqual({
        taxablePaise: 10_000, cgstPaise: 900, sgstPaise: 900, igstPaise: 0, totalPaise: 11_800,
      });
      const purchases = await register('PURCHASE');
      expect(purchases.entries.map((e: { totalPaise: number }) => e.totalPaise)).toEqual([11_800, -1_180, 5_900]);
      expect(purchases.entries[0]).toMatchObject({ supplierInvoiceNumber: 'M-77', partyGstin: '27AAPFU0939F1ZV' });
      expect(purchases.totals.taxablePaise).toBe(14_000);
      expect([sales.unlistedTaxPaise, purchases.unlistedTaxPaise]).toEqual([0, 0]);

      // Tax posted by hand has no document behind it, and the register says so.
      await on('post', '/accounting/journals')
        .send({
          entryDate: day,
          description: 'Tax by hand',
          lines: [
            { accountId: own.accounts['1010'], debitPaise: 50, creditPaise: 0 },
            { accountId: own.accounts['2310'], debitPaise: 0, creditPaise: 50 },
          ],
        })
        .expect(201);
      expect((await register('SALES')).unlistedTaxPaise).toBe(50);
    });
  });

  describe('period close', () => {
    const periodOf = async (startDate: string) =>
      (await call('get', '/accounting/periods').expect(200)).body.data.find(
        (p: { startDate: string }) => p.startDate === startDate,
      );

    it('FR-CLOSE-003: money paid ahead to a supplier is not reported as a payables difference', async () => {
      const supplier = await party('suppliers');
      await call('post', '/accounting/subledger/payments')
        .send({ supplierId: supplier, cashBankAccountId: shop.accounts['1010'], amountPaise: 500, paymentDate: '2026-11-05' })
        .expect(201);
      const period = await periodOf('2026-11-01');
      const list = (await call('get', `/accounting/periods/${period.id}/close-checklist`).expect(200)).body.data;
      const status = Object.fromEntries(list.checks.map((c: { code: string; status: string }) => [c.code, c.status]));
      expect(status['PAYABLES_RECONCILED']).toBe('PASS');
      expect(status['RECEIVABLES_RECONCILED']).toBe('PASS');
    });

    it('FR-CLOSE-001/002: only an authorised role closes; reopening needs step-up and a reason, and is audited', async () => {
      const period = await periodOf('2026-04-01');
      await api.as(cashier, shop.id)('post', `/accounting/periods/${period.id}/close`).send({}).expect(403);
      await call('post', `/accounting/periods/${period.id}/close`).send({ notes: 'April done' }).expect(200);
      await journal([['5200', 100, 0], ['1010', 0, 100]], '2026-04-15').expect(409);
      const customer = await party('customers');
      await invoice(customer, 100, '2026-04-15').expect(409);
      await receipt(customer, 100, '2026-04-15').expect(409);

      const reopen = (token: string | null, body: object) =>
        call('post', `/accounting/periods/${period.id}/reopen`, token ? { 'x-step-up-token': token } : {}).send(body);
      await reopen(null, { reason: 'late bill' }).expect(403);
      const step = await call('post', '/auth/step-up')
        .send({ action: 'accounting.periods.reopen', method: 'password', credential: PASSWORD })
        .expect(200);
      const token = step.body.data.stepUpToken as string;
      await reopen(token, {}).expect(400);
      await reopen(token, { reason: 'late bill' }).expect(200);
      await invoice(customer, 100, '2026-04-15').expect(201);
      const audit = await call('get', `/businesses/${shop.id}/audit-events?action=period.reopened`).expect(200);
      expect(JSON.stringify(audit.body.data)).toContain('late bill');
    });
  });

  it('FR-DATA: an authenticator secret and password hash never leave the server', async () => {
    const user = await api.register('req-secret');
    const setup = await api.as(user)('post', '/auth/mfa/totp/setup').expect(201);
    await api.as(user)('post', '/auth/mfa/totp/verify').send({ code: totp(setup.body.data.secret) }).expect(200);
    const bodies = await Promise.all(['/auth/mfa', '/auth/sessions'].map((u) => api.as(user)('get', u).expect(200)));
    const text = JSON.stringify(bodies.map((b) => b.body));
    expect(text).not.toContain(setup.body.data.secret);
    expect(text).not.toMatch(/argon2|refreshTokenHash/i);
  });
});
