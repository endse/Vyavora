import 'reflect-metadata';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const GSTIN = '27ABCDE1234F1Z5';

/** What the first shop needs before its screens: tax-inclusive prices, opening stock, bills and notes. */
describe('Shop pilot groundwork', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let other: Shop;
  let call: ReturnType<Api['as']>;
  let pcs: string;
  let box: string;

  async function product(extra: object = {}, variant: object = {}, uom = pcs) {
    const res = await call('post', '/commerce/products')
      .send({
        name: `Item ${short()}`,
        hsnSac: '8205',
        taxRatePercent: '18.0000',
        baseUomId: uom,
        variants: [{ sku: `SKU-${short()}`, name: 'Std', sellingPricePaise: 11800, priceIncludesTax: true, ...variant }],
        ...extra,
      })
      .expect(201);
    return res.body.data.variants[0].id as string;
  }
  const opening = (lines: object[], asOfDate = '2026-04-01', key: string = crypto.randomUUID()) =>
    call('post', '/commerce/inventory/opening-stock', { 'idempotency-key': key }).send({ asOfDate, lines });
  const sell = (variantId: string, extra: object = {}, key: string = crypto.randomUUID()) =>
    call('post', '/commerce/sales', { 'idempotency-key': key }).send({
      saleDate: '2026-05-10',
      lines: [{ variantId, quantity: '1.000000' }],
      ...extra,
    });
  async function balance(code: string) {
    const tb = (await call('get', '/reports/trial-balance?asOf=2027-03-31').expect(200)).body.data;
    expect(tb.isBalanced).toBe(true);
    const row = tb.accounts.find((a: { code: string }) => a.code === code);
    return row.debitBalancePaise - row.creditBalancePaise;
  }
  const stock = async (variantId: string) =>
    (await call('get', '/commerce/inventory/valuation').expect(200)).body.data.positions.find(
      (i: { variantId: string }) => i.variantId === variantId,
    );

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('pilot-owner');
    shop = await api.createShop(owner, `Pilot ${short()}`);
    other = await api.createShop(owner, `Other ${short()}`);
    call = api.as(owner, shop.id);
    await call('patch', `/businesses/${shop.id}`)
      .send({ gstin: GSTIN, address: 'Main Road, Pune 411001', phone: '+91 98765 00000' })
      .expect(200);
    const uom = async (code: string) =>
      (await call('post', '/commerce/uoms').send({ code, name: code }).expect(201)).body.data.id as string;
    pcs = await uom(`P${short()}`);
    box = await uom(`B${short()}`);
    await call('post', '/commerce/uoms/conversions').send({ fromUomId: box, toUomId: pcs, factor: '10.000000' }).expect(201);
  });
  afterAll(async () => {
    await api.app.close();
  });

  it('bills a Rs 118 shelf price as Rs 100 plus Rs 18 GST', async () => {
    const res = await sell(await product());
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ subtotalPaise: 10000, cgstPaise: 900, sgstPaise: 900, totalPaise: 11800 });
  });

  it('records opening stock at cost against capital, in the unit it was counted in', async () => {
    const variantId = await product();
    const [stockBefore, capitalBefore] = [await balance('1200'), await balance('3100')];
    const res = await opening([{ variantId, uomId: box, quantity: '2.000000', unitCostPaise: 80000 }]);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ lineCount: 1, totalCostPaise: 160000 });
    expect((await balance('1200')) - stockBefore).toBe(160000);
    expect((await balance('3100')) - capitalBefore).toBe(-160000);
    expect(Number((await stock(variantId)).quantityOnHand)).toBe(20);

    // Selling one piece uses the opening cost.
    const sale = await sell(variantId);
    expect(sale.body.data.cogsPaise).toBe(8000);
  });

  it('accepts opening stock once per item, even when sent twice or at the same moment', async () => {
    const variantId = await product();
    const lines = [{ variantId, quantity: '5.000000', unitCostPaise: 5000 }];
    const key = crypto.randomUUID();
    const first = await opening(lines, '2026-04-01', key);
    const retry = await opening(lines, '2026-04-01', key);
    expect(retry.body.data.openingId).toBe(first.body.data.openingId);
    expect((await opening(lines)).status).toBe(409);
    expect(Number((await stock(variantId)).quantityOnHand)).toBe(5);

    const racing = [{ variantId: await product(), quantity: '1.000000', unitCostPaise: 100 }];
    const statuses = (await Promise.all([opening(racing), opening(racing)])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
  });

  it('refuses opening stock for an item already sold, and changes nothing else in that request', async () => {
    const sold = await product();
    await sell(sold).expect(201);
    const fresh = await product();
    const res = await opening([
      { variantId: fresh, quantity: '1.000000', unitCostPaise: 100 },
      { variantId: sold, quantity: '1.000000', unitCostPaise: 100 },
    ]);
    expect(res.status).toBe(409);
    expect(res.body.error.details.variantIds).toEqual([sold]);
    expect(Number((await stock(fresh))?.quantityOnHand ?? 0)).toBe(0);
  });

  it('refuses a future date, a missing cost, a missing expiry date and another shop\'s item', async () => {
    const variantId = await product();
    const good = { variantId, quantity: '1.000000', unitCostPaise: 100 };
    expect((await opening([good], '2099-01-01')).status).toBe(400);
    expect((await opening([{ ...good, unitCostPaise: 0 }])).status).toBe(400);
    const dated = await product({ trackExpiry: true });
    expect((await opening([{ ...good, variantId: dated }])).status).toBe(400);
    const elsewhere = await api
      .as(owner, other.id)('post', '/commerce/inventory/opening-stock')
      .send({ asOfDate: '2026-04-01', lines: [good] });
    expect(elsewhere.status).toBe(404);
  });

  it('does not let a cashier record opening stock', async () => {
    const cashier = await api.addMember(owner, shop, 'pilot-cashier', shop.roleIds['CASHIER'] ?? shop.roleIds['Cashier']!);
    const res = await api
      .as(cashier, shop.id)('post', '/commerce/inventory/opening-stock')
      .send({ asOfDate: '2026-04-01', lines: [{ variantId: await product(), quantity: '1.000000', unitCostPaise: 100 }] });
    expect(res.status).toBe(403);
  });

  it('changes a sale\'s notes without posting anything', async () => {
    const sale = (await sell(await product()).expect(201)).body.data;
    const count = async () => (await call('get', '/commerce/sales').expect(200)).body.data.sales.length;
    const before = await count();
    await call('patch', `/commerce/sales/${sale.id}/notes`).send({ description: 'Deliver on Monday' }).expect(200);
    expect(await count()).toBe(before);
    const detail = (await call('get', `/commerce/sales/${sale.id}`).expect(200)).body.data;
    expect(detail).toMatchObject({ description: 'Deliver on Monday', totalPaise: 11800, invoiceNumber: sale.invoiceNumber });
    await api.as(owner, other.id)('patch', `/commerce/sales/${sale.id}/notes`).send({ description: 'x' }).expect(404);
  });

  it('keeps items in the order they were billed', async () => {
    const ids = [await product(), await product(), await product(), await product()];
    const sale = await sell(ids[0]!, { lines: ids.map((variantId) => ({ variantId, quantity: '1.000000' })) }).expect(201);
    const detail = (await call('get', `/commerce/sales/${sale.body.data.id}`).expect(200)).body.data;
    expect(detail.lines.map((l: { variantId: string }) => l.variantId)).toEqual(ids);
  });

  it('serves the bill as a PDF, marked as a trial copy until the shop switches over', async () => {
    const sale = (await sell(await product()).expect(201)).body.data;
    const url = `/commerce/sales/${sale.id}/bill.pdf`;
    const trial = await call('get', `${url}?paper=A5`).buffer(true).expect(200);
    expect(trial.headers['content-type']).toContain('application/pdf');
    expect(trial.headers['content-disposition']).toContain('Trial-copy-INV');
    expect((trial.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    await call('patch', `/businesses/${shop.id}`).send({ billTrialCopy: false }).expect(200);
    const real = await call('get', url).buffer(true).expect(200);
    expect(real.headers['content-disposition']).toMatch(/filename="INV/);

    await call('get', `${url}?paper=A3`).expect(400);
    await api.as(owner, other.id)('get', url).expect(404);
  });
});
