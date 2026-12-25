import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Api, type Shop, type TestUser, short, startApi } from './support';

const DAY = '2026-06-10';

/** Overlapping requests on real PostgreSQL: more at once than the pool has connections. */
describe('Concurrency', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let uomId: string;
  let supplierId: string;

  const statuses = (rs: Array<{ status: number }>) => {
    const n: Record<number, number> = {};
    for (const r of rs) n[r.status] = (n[r.status] ?? 0) + 1;
    return n;
  };
  const times = <T>(n: number, fn: (i: number) => T) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
  const customer = async () =>
    (await call('post', '/commerce/customers').send({ displayName: `C ${short()}` }).expect(201)).body.data.id as string;
  const invoice = async (counterpartyId: string, totalPaise: number) =>
    (
      await call('post', '/accounting/subledger/invoices')
        .send({ subledgerType: 'AR', counterpartyId, invoiceNumber: `I-${short()}`, invoiceDate: DAY, totalPaise })
        .expect(201)
    ).body.data.document.id as string;
  const receipt = (customerId: string, amountPaise: number, extra: object = {}) =>
    call('post', '/accounting/subledger/receipts').send({
      customerId, cashBankAccountId: shop.accounts['1010'], amountPaise, receiptDate: DAY, ...extra,
    });
  const journal = (entryDate = DAY) =>
    call('post', '/accounting/journals').send({
      entryDate,
      description: 'parallel',
      lines: [
        { accountId: shop.accounts['5200'], debitPaise: 100, creditPaise: 0 },
        { accountId: shop.accounts['1010'], debitPaise: 0, creditPaise: 100 },
      ],
    });

  async function stockedVariant(quantity: string) {
    const product = await call('post', '/commerce/products')
      .send({
        name: `P ${short()}`, baseUomId: uomId,
        variants: [{ sku: short(), name: 'Std', sellingPricePaise: 20_000 }],
      })
      .expect(201);
    const variantId = product.body.data.variants[0].id as string;
    await call('post', '/commerce/goods-receipts')
      .send({ supplierId, receiptDate: DAY, lines: [{ variantId, quantity, unitCostPaise: 1_000 }] })
      .expect(201);
    return variantId;
  }

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('conc-owner');
    shop = await api.createShop(owner, 'Busy Shop');
    call = api.as(owner, shop.id);
    uomId = (await call('post', '/commerce/uoms').send({ code: 'PCS', name: 'Pieces', isBase: true }).expect(201)).body.data.id;
    supplierId = (await call('post', '/commerce/suppliers').send({ displayName: 'Mills' }).expect(201)).body.data.id;
  });

  afterAll(async () => {
    await api?.app.close();
  });

  it('numbers 40 simultaneous journals without a gap or a repeat', async () => {
    const res = await times(40, () => journal());
    expect(statuses(res)).toEqual({ 201: 40 });
    const numbers = res.map((r) => Number(r.body.data.entryNumber.split('/').at(-1))).sort((a, b) => a - b);
    expect(numbers.at(-1)! - numbers[0]!).toBe(39);
    expect(new Set(numbers).size).toBe(40);
  });

  it('lets only one of ten receipts settle the same invoice', async () => {
    const who = await customer();
    const id = await invoice(who, 1_000);
    const res = await times(10, () => receipt(who, 1_000, { allocations: [{ invoiceId: id, amountPaise: 1_000 }] }));
    expect(statuses(res)).toEqual({ 201: 1, 409: 9 });
  });

  it('shares ten automatic receipts across invoices and keeps the exact excess', async () => {
    const who = await customer();
    const ids = [await invoice(who, 1_500), await invoice(who, 1_500)];
    const res = await times(10, () => receipt(who, 400, { allocationStrategy: 'OLDEST_FIRST' }));
    expect(statuses(res)).toEqual({ 201: 10 });
    for (const id of ids) {
      const doc = await call('get', `/accounting/subledger/documents/${id}`).expect(200);
      expect(doc.body.data.remainingPaise).toBe(0);
    }
    const advances = await call('get', `/accounting/subledger/documents?partyId=${who}&docType=ADVANCE`).expect(200);
    expect(advances.body.data.reduce((s: number, d: { totalPaise: number }) => s + d.totalPaise, 0)).toBe(1_000);
  });

  it('never spends an advance twice, whether applied or refunded', async () => {
    const who = await customer();
    await receipt(who, 1_000).expect(201);
    const ids = await Promise.all([invoice(who, 1_000), invoice(who, 1_000), invoice(who, 1_000)]);
    const res = await Promise.all([
      ...ids.map((invoiceId) =>
        call('post', '/accounting/subledger/advances/apply').send({ customerId: who, invoiceId, amountPaise: 1_000 }),
      ),
      ...[1, 2, 3].map(() =>
        call('post', '/accounting/subledger/advances/refund').send({
          customerId: who, cashBankAccountId: shop.accounts['1010'], amountPaise: 1_000, refundDate: DAY, reason: 'race',
        }),
      ),
    ]);
    expect(statuses(res)).toEqual({ 201: 1, 409: 5 });
  });

  it('reverses a journal once', async () => {
    const id = (await journal().expect(201)).body.data.id;
    const res = await times(8, () => call('post', `/accounting/journals/${id}/reverse`).send({ reason: 'dup' }));
    expect(statuses(res)).toEqual({ 201: 1, 409: 7 });
  });

  it('lets nothing into a period once its close has committed', async () => {
    const periods = (await call('get', '/accounting/periods').expect(200)).body.data;
    const july = periods.find((p: { startDate: string }) => p.startDate === '2026-07-01');
    const [closed, ...posts] = await Promise.all([
      call('post', `/accounting/periods/${july.id}/close`).send({}),
      ...Array.from({ length: 20 }, () => journal('2026-07-15')),
    ]);
    expect(closed!.status).toBe(200);
    expect(posts.every((p) => p.status === 201 || p.status === 409)).toBe(true);
    const late = await api.db.withTenant(shop.id, (tx) =>
      tx.execute(sql`
        SELECT COUNT(*)::int AS n FROM journal_entries je JOIN accounting_periods p ON p.id = je.period_id
        WHERE p.id = ${july.id} AND je.created_at > p.closed_at + INTERVAL '2 seconds'`),
    );
    expect((late.rows[0] as { n: number }).n).toBe(0);
    await journal('2026-07-15').expect(409);
  });

  it('sells the last units once and records every oversold unit as a shortage', async () => {
    const variantId = await stockedVariant('5.000000');
    const res = await times(20, () =>
      call('post', '/commerce/sales').send({
        saleDate: DAY, taxMode: 'EXEMPT',
        lines: [{ variantId, quantity: '1.000000' }],
        tenders: [{ tenderType: 'CASH', amountPaise: 20_000 }],
      }),
    );
    expect(statuses(res)).toEqual({ 201: 20 });
    const rows = await api.db.withTenant(shop.id, async (tx) => ({
      layers: (await tx.execute(sql`SELECT SUM(remaining_qty)::float AS q FROM inventory_cost_layers WHERE variant_id = ${variantId}`)).rows[0],
      short: (await tx.execute(sql`SELECT COUNT(*)::int AS n FROM inventory_shortages WHERE variant_id = ${variantId}`)).rows[0],
    }));
    expect((rows.layers as { q: number }).q).toBe(0);
    expect((rows.short as { n: number }).n).toBe(15);
  });

  it('completes opposite-order baskets without a deadlock', async () => {
    const [a, b] = [await stockedVariant('100.000000'), await stockedVariant('100.000000')];
    const res = await times(30, (i) =>
      call('post', '/commerce/sales').send({
        saleDate: DAY, taxMode: 'EXEMPT',
        lines: (i % 2 ? [a, b] : [b, a]).map((variantId) => ({ variantId, quantity: '1.000000' })),
        tenders: [{ tenderType: 'CASH', amountPaise: 40_000 }],
      }),
    );
    expect(statuses(res)).toEqual({ 201: 30 });
  });

  it('answers one key sent 20 times at once with one sale', async () => {
    const variantId = await stockedVariant('50.000000');
    const key = crypto.randomUUID();
    const res = await times(20, () =>
      call('post', '/commerce/sales', { 'idempotency-key': key }).send({
        saleDate: DAY, taxMode: 'EXEMPT',
        lines: [{ variantId, quantity: '1.000000' }],
        tenders: [{ tenderType: 'CASH', amountPaise: 20_000 }],
      }),
    );
    expect(statuses(res)).toEqual({ 201: 20 });
    expect(new Set(res.map((r) => r.body.data.id)).size).toBe(1);
  });

  it('leaves balanced books that match stock after all of it', async () => {
    const tb = (await call('get', `/reports/trial-balance?asOf=2026-07-31`).expect(200)).body.data;
    expect(tb.isBalanced).toBe(true);
    const stock = tb.accounts.find((r: { code: string }) => r.code === '1200');
    const valuation = (await call('get', '/commerce/inventory/valuation').expect(200)).body.data;
    expect(stock.debitBalancePaise - stock.creditBalancePaise).toBe(valuation.totalValuePaise);
  });
});
