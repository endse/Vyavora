import 'reflect-metadata';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** The jobs on the shop's daily screens: product list, people, prices and the bill itself. */
describe('Shop daily work', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;

  const importList = (rows: object[], extra: object = {}, key: string = crypto.randomUUID()) =>
    call('post', '/commerce/products/import', { 'idempotency-key': key }).send({
      asOfDate: '2026-04-01', costIncludesTax: true, rows, ...extra,
    });
  const row = (extra: object = {}) => ({
    name: `Elbow ${short()}`, hsnSac: '3917', taxRatePercent: '18.0000', unitCode: 'PCS', costPaise: 11800, ...extra,
  });
  const products = async () => (await call('get', '/commerce/products').expect(200)).body.data.products;
  const find = async (name: string) => (await products()).find((p: { name: string }) => p.name === name);
  const sell = (body: object, as = call) =>
    as('post', '/commerce/sales', { 'idempotency-key': crypto.randomUUID() }).send({ saleDate: '2026-05-10', ...body });
  async function balance(code: string) {
    const tb = (await call('get', '/reports/trial-balance?asOf=2027-03-31').expect(200)).body.data;
    expect(tb.isBalanced).toBe(true);
    const account = tb.accounts.find((a: { code: string }) => a.code === code);
    return account.debitBalancePaise - account.creditBalancePaise;
  }

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('daily-owner');
    shop = await api.createShop(owner, `Daily ${short()}`);
    call = api.as(owner, shop.id);
  });
  afterAll(async () => {
    await api.app.close();
  });

  describe('product list', () => {
    it('loads items, units, fractional stock and notes, valuing stock before GST', async () => {
      const [stock, capital] = [await balance('1200'), await balance('3100')];
      const pipe = row({ unitCode: 'MTR', openingQty: '182.500000', costPaise: 1000 });
      const checked = row({ costPaise: 0, reviewNote: 'No rate in the list' });
      const res = await importList([pipe, checked]);
      expect(res.status).toBe(201);
      // 182.5 m at Rs 10 with GST = Rs 1,825; without 18% GST = Rs 1,546.61.
      expect(res.body.data).toMatchObject({ created: 2, skipped: 0, openingStock: { totalCostPaise: 154661, lineCount: 1 } });
      expect((await balance('1200')) - stock).toBe(154661);
      expect((await balance('3100')) - capital).toBe(-154661);

      expect(await find(pipe.name)).toMatchObject({
        unitCode: 'MTR', taxRatePercent: '18.0000', reviewNote: null,
        variants: [{ purchasePricePaise: 847, priceIncludesTax: true, sellingPricePaise: 0, onHandQty: '182.500000' }],
      });
      expect(await find(checked.name)).toMatchObject({ reviewNote: 'No rate in the list', variants: [{ onHandQty: '0.000000' }] });
    });

    it('keeps two items with the same name in one list, but never loads a list twice', async () => {
      const twin = row({ openingQty: '1.000000' });
      const key = crypto.randomUUID();
      const first = await importList([twin, twin], {}, key);
      expect(first.body.data.created).toBe(2);
      expect((await importList([twin, twin], {}, key)).body.data).toEqual(first.body.data);

      expect((await importList([twin])).status).toBe(409);
      const fresh = row();
      const again = await importList([twin, fresh], { skipExisting: true });
      expect(again.body.data).toMatchObject({ created: 1, skipped: 1, openingStock: null });
      expect((await products()).filter((p: { name: string }) => p.name === twin.name)).toHaveLength(2);
    });

    it('loads one of two identical lists sent at the same moment', async () => {
      const rows = [row({ openingQty: '2.000000' }), row()];
      const statuses = (await Promise.all([importList(rows), importList(rows)])).map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409]);
    });

    it('loads nothing when one row is wrong', async () => {
      const good = row();
      expect((await importList([good, row({ costPaise: 0, openingQty: '3.000000' })])).status).toBe(400);
      expect((await importList([good, row({ hsnSac: '39' })])).status).toBe(400);
      expect((await importList([good], { asOfDate: '2099-01-01' })).status).toBe(400);
      expect(await find(good.name)).toBeUndefined();
    });

    it('takes a list of 1,000 items, and only from someone who may change stock', async () => {
      const cashier = await api.addMember(owner, shop, 'daily-cashier', shop.roleIds['CASHIER']!);
      const refused = await api.as(cashier, shop.id)('post', '/commerce/products/import').send({
        asOfDate: '2026-04-01', costIncludesTax: true, rows: [row()],
      });
      expect(refused.status).toBe(403);

      const other = await api.createShop(owner, `Big ${short()}`);
      const rows = Array.from({ length: 1000 }, (_, i) => row({ name: `Item number ${i} ${'x'.repeat(60)}`, openingQty: '1.000000' }));
      const res = await api.as(owner, other.id)('post', '/commerce/products/import').send({
        asOfDate: '2026-04-01', costIncludesTax: true, rows,
      });
      expect(res.body.data).toMatchObject({ created: 1000, openingStock: { totalCostPaise: 10_000_000 } });
    }, 60_000);
  });

  describe('items', () => {
    it('adds an item with a unit name only, and changes its price, unit and note', async () => {
      const added = await call('post', '/commerce/products')
        .send({ name: `Tap ${short()}`, taxRatePercent: '18.0000', unitCode: 'PCS', reviewNote: 'Check', variants: [{ name: 'Standard', sellingPricePaise: 5000, priceIncludesTax: true }] })
        .expect(201);
      const id = added.body.data.id;
      expect(added.body.data.variants[0].sku).toMatch(/^P-/);
      await call('patch', `/commerce/products/${id}`)
        .send({ sellingPricePaise: 6500, purchasePricePaise: 4000, unitCode: 'SET', reviewNote: null })
        .expect(200);
      const detail = (await call('get', `/commerce/products/${id}`).expect(200)).body.data;
      expect(detail).toMatchObject({
        unitCode: 'SET', reviewNote: null, variants: [{ sellingPricePaise: 6500, purchasePricePaise: 4000, priceIncludesTax: true }],
      });
    });

    it('refuses a unit change once there is stock, and an item with no unit at all', async () => {
      const item = row({ openingQty: '5.000000' });
      await importList([item]).expect(201);
      const { id } = await find(item.name);
      await call('patch', `/commerce/products/${id}`).send({ unitCode: 'KGS' }).expect(409);
      await call('patch', `/commerce/products/${id}`).send({ unitCode: 'PCS' }).expect(200);
      await call('post', '/commerce/products')
        .send({ name: 'No unit', taxRatePercent: '18.0000', variants: [{ name: 'Standard', sellingPricePaise: 1 }] })
        .expect(400);
    });
  });

  describe('customers and suppliers', () => {
    it('keeps an address, clears a wrong detail and refuses a bad phone number', async () => {
      for (const kind of ['customers', 'suppliers']) {
        const phone = `98${Date.now().toString().slice(-8)}`;
        const { id } = (await call('post', `/commerce/${kind}`).send({ displayName: `Ravi ${short()}`, phone, address: 'Station Road' }).expect(201)).body.data;
        const saved = await call('patch', `/commerce/${kind}/${id}`).send({ phone: null, address: 'Market Road' }).expect(200);
        expect(saved.body.data).toMatchObject({ phone: null, address: 'Market Road' });
        await call('patch', `/commerce/${kind}/${id}`).send({ phone: 'abc' }).expect(400);
        await call('patch', `/commerce/${kind}/${id}`).send({ gstin: '123' }).expect(400);
      }
    });

    it('prints the saved address on the bill and shows what the customer owes', async () => {
      const item = row({ openingQty: '10.000000', sellingPricePaise: 20000 });
      await importList([item]).expect(201);
      const variantId = (await find(item.name)).variants[0].id;
      const customer = (await call('post', '/commerce/customers')
        .send({ displayName: `Meena ${short()}`, address: 'Tilak Road, Pune', creditLimitPaise: 1_000_000 })
        .expect(201)).body.data;
      const sale = await sell({
        customerId: customer.id,
        lines: [{ variantId, quantity: '2.000000' }],
        tenders: [{ tenderType: 'CASH', amountPaise: 15000 }, { tenderType: 'CREDIT', amountPaise: 25000 }],
      });
      expect(sale.status).toBe(201);
      const listed = (await call('get', '/commerce/customers').expect(200)).body.data.customers.find((c: { id: string }) => c.id === customer.id);
      expect(listed.outstandingPaise).toBe(25000);

      const detail = (await call('get', `/commerce/sales/${sale.body.data.id}`).expect(200)).body.data;
      expect(detail).toMatchObject({
        buyerName: customer.displayName, buyerAddress: 'Tilak Road, Pune',
        lines: [{ description: item.name, unitCode: 'PCS', hsnSac: '3917' }],
      });
      const sales = (await call('get', '/commerce/sales').expect(200)).body.data.sales;
      expect(sales.find((s: { id: string }) => s.id === sale.body.data.id).buyerName).toBe(customer.displayName);
    });

    it('takes a payment off what the customer owes once, matched to a bill or not', async () => {
      const item = row({ openingQty: '10.000000', sellingPricePaise: 20000 });
      await importList([item]).expect(201);
      const variantId = (await find(item.name)).variants[0].id;
      const customer = (await call('post', '/commerce/customers').send({ displayName: `Paying ${short()}` }).expect(201)).body.data;
      const sale = await sell({
        customerId: customer.id,
        lines: [{ variantId, quantity: '2.000000' }],
        tenders: [{ tenderType: 'CREDIT', amountPaise: 40000 }],
      });
      expect(sale.status).toBe(201);
      const accounts = (await call('get', '/accounting/accounts').expect(200)).body.data;
      const till = (await call('post', '/accounting/cash-bank-accounts')
        .send({ type: 'CASH', name: `Till ${short()}`, ledgerAccountId: accounts.find((a: { code: string }) => a.code === '1010').id })
        .expect(201)).body.data;
      const owes = async () => {
        const listed = (await call('get', '/commerce/customers').expect(200)).body.data.customers.find((c: { id: string }) => c.id === customer.id);
        const detail = (await call('get', `/commerce/customers/${customer.id}`).expect(200)).body.data;
        expect(detail.customer.outstandingPaise).toBe(listed.outstandingPaise);
        return listed.outstandingPaise;
      };
      const pay = (amountPaise: number, extra: object) =>
        call('post', '/accounting/subledger/receipts', { 'idempotency-key': crypto.randomUUID() })
          .send({ customerId: customer.id, cashBankAccountId: till.id, receiptDate: '2026-05-11', amountPaise, ...extra })
          .expect(201);

      const dues = async () => (await call('get', '/commerce/dashboard').expect(200)).body.data.kpis.receivablesPaise;
      const before = await dues();
      await pay(10000, { allocations: [] });
      expect(await owes()).toBe(30000);
      expect(await dues()).toBe(before - 10000);
      await pay(35000, { allocationStrategy: 'OLDEST_FIRST' });
      expect(await owes()).toBe(-5000);
      expect(await dues()).toBe(before - 40000);
      // The Rs 400 bill took Rs 350; the unmatched Rs 100 is still an advance and can go back.
      await call('post', '/accounting/subledger/advances/refund', { 'idempotency-key': crypto.randomUUID() })
        .send({ customerId: customer.id, cashBankAccountId: till.id, amountPaise: 5000, refundDate: '2026-05-12', reason: 'Paid too much' })
        .expect(201);
      expect(await owes()).toBe(0);
    });
  });

  describe('billing', () => {
    it('remembers the first price typed, and a later one only when asked', async () => {
      const item = row({ openingQty: '10.000000' });
      await importList([item]).expect(201);
      const variantId = (await find(item.name)).variants[0].id;
      const price = async () => (await find(item.name)).variants[0].sellingPricePaise;
      const at = (unitPricePaise: number, rememberPrice?: boolean) =>
        sell({ lines: [{ variantId, quantity: '1.000000', unitPricePaise, ...(rememberPrice !== undefined && { rememberPrice }) }] });

      const quote = await call('post', '/commerce/sales/quote')
        .send({ saleDate: '2026-05-10', lines: [{ variantId, quantity: '1.000000', unitPricePaise: 15000 }] });
      expect(quote.body.data.totalPaise).toBe(15000);
      expect(await price()).toBe(0);

      expect((await at(15000, false)).status).toBe(201);
      expect(await price()).toBe(0);
      expect((await at(15000)).status).toBe(201);
      expect(await price()).toBe(15000);
      expect((await at(14000)).status).toBe(201);
      expect(await price()).toBe(15000);
      expect((await at(14500, true)).status).toBe(201);
      expect(await price()).toBe(14500);
    });

    it('marks a line below cost and shows the stock left, comparing without GST', async () => {
      const item = row({ openingQty: '4.000000' }); // costs Rs 118 with GST, Rs 100 without
      await importList([item]).expect(201);
      const variantId = (await find(item.name)).variants[0].id;
      const quote = async (unitPricePaise: number) =>
        (await call('post', '/commerce/sales/quote')
          .send({ saleDate: '2026-05-10', lines: [{ variantId, quantity: '2.000000', unitPricePaise }] })).body.data.lines[0];
      expect(await quote(11800)).toMatchObject({ belowCost: false, onHandQty: '4.000000' });
      expect(await quote(11700)).toMatchObject({ belowCost: true });
    });

    it("adds up today's bills by how they were paid", async () => {
      const item = row({ sellingPricePaise: 10000 });
      await importList([item]).expect(201);
      const variantId = (await find(item.name)).variants[0].id;
      const customer = (await call('post', '/commerce/customers').send({ displayName: 'Today', creditLimitPaise: 100000 }).expect(201)).body.data;
      const lines = [{ variantId, quantity: '1.000000' }];
      const before = (await call('get', '/commerce/dashboard').expect(200)).body.data.today;
      expect((await sell({ saleDate: today(), lines })).status).toBe(201);
      expect((await sell({
        saleDate: today(), lines, customerId: customer.id,
        tenders: [{ tenderType: 'UPI', amountPaise: 6000 }, { tenderType: 'CREDIT', amountPaise: 4000 }],
      })).status).toBe(201);
      const after = (await call('get', '/commerce/dashboard').expect(200)).body.data.today;
      expect(after).toMatchObject({
        date: today(), billCount: before.billCount + 2, totalPaise: before.totalPaise + 20000,
        cashPaise: before.cashPaise + 10000, upiPaise: before.upiPaise + 6000, creditPaise: before.creditPaise + 4000,
      });
    });
  });
});
