import 'reflect-metadata';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const DAY = '2026-05-10';
const key = () => ({ 'idempotency-key': crypto.randomUUID() });

/** Buying goods, paying for them, sending them back, and money from customers, as the shop's screens do it. */
describe('Shop purchases and payments', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let homeSupplier: string;

  const post = (url: string, body: object, headers: Record<string, string> = key()) =>
    call('post', `/commerce/${url}`, headers).send(body);
  const get = async (url: string) => (await call('get', `/commerce/${url}`).expect(200)).body.data;
  const supplier = async (extra: object = {}) =>
    (await post('suppliers', { displayName: `Supplier ${short()}`, ...extra }).expect(201)).body.data.id as string;
  async function item(taxRatePercent = '18.0000') {
    const res = await post('products', {
      name: `Pipe ${short()}`, taxRatePercent, unitCode: 'PCS',
      variants: [{ name: 'Standard', sellingPricePaise: 20000, priceIncludesTax: true }],
    }).expect(201);
    return res.body.data.variants[0].id as string;
  }
  const onHand = async (variantId: string) => {
    const { products } = await get('products');
    const v = products.flatMap((p: { variants: Array<{ id: string }> }) => p.variants).find((x: { id: string }) => x.id === variantId);
    return { qty: Number(v.onHandQty), costPaise: v.purchasePricePaise };
  };
  async function balance(code: string) {
    const tb = (await call('get', '/reports/trial-balance?asOf=2027-03-31').expect(200)).body.data;
    expect(tb.isBalanced).toBe(true);
    const account = tb.accounts.find((a: { code: string }) => a.code === code);
    return account ? account.debitBalancePaise - account.creditBalancePaise : 0;
  }
  const balances = async (...codes: string[]) => Promise.all(codes.map(balance));
  const stockMatchesBooks = async () =>
    expect(await balance('1200')).toBe((await get('inventory/valuation')).totalValuePaise);
  const purchase = (extra: object = {}) => ({
    supplierId: homeSupplier, supplierInvoiceNumber: `INV-${short()}`, billDate: DAY, ...extra,
  });

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('buy-owner');
    shop = await api.createShop(owner, `Buy ${short()}`);
    call = api.as(owner, shop.id);
    await call('patch', `/businesses/${shop.id}`).send({ gstin: '27AAAAA0000A1Z5' });
    homeSupplier = await supplier({ gstin: '27BBBBB0000B1Z5' });
  });
  afterAll(async () => {
    await api.app.close();
  });

  describe('a supplier bill', () => {
    it('takes in goods, GST and part payment in one step', async () => {
      const [a, b] = [await item(), await item('5.0000')];
      const codes = ['1010', '1200', '1310', '1320', '2100', '2150'];
      const before = await balances(...codes);
      const body = purchase({
        lines: [{ variantId: a, quantity: '10.000000', pricePaise: 10000 }, { variantId: b, quantity: '2.500000', pricePaise: 4000 }],
        payment: { mode: 'CASH', amountPaise: 50000 },
      });

      const quote = await post('purchases/quote', body);
      expect(quote.body.data).toMatchObject({
        taxMode: 'INTRASTATE', subtotalPaise: 110000, taxPaise: 18500, totalPaise: 128500, differencePaise: 0,
      });

      const res = await post('purchases', body);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        totalPaise: 128500, duePaise: 78500, roundOffPaise: 0,
        lines: [{ totalPaise: 118000, returnedQty: '0.000000' }, { totalPaise: 10500 }],
        settlements: [{ type: 'PAYMENT', amountPaise: 50000 }],
      });
      const after = await balances(...codes);
      expect(after.map((v, i) => v - before[i]!)).toEqual([-50000, 110000, 9250, 9250, -78500, 0]);
      expect(await onHand(a)).toEqual({ qty: 10, costPaise: 10000 });
      expect(await onHand(b)).toEqual({ qty: 2.5, costPaise: 4000 });
      await stockMatchesBooks();
    });

    it('reads prices that include GST to the exact paisa', async () => {
      const v = await item();
      const res = await post('purchases', purchase({ pricesIncludeTax: true, lines: [{ variantId: v, quantity: '3.000000', pricePaise: 3333 }] }));
      // 99.99 with 18% GST inside: tax 15.25, goods 84.74, which is not a whole paisa each.
      expect(res.body.data).toMatchObject({ subtotalPaise: 8474, taxPaise: 1525, totalPaise: 9999 });
      await stockMatchesBooks();
    });

    it('takes up to one rupee as round-off and refuses a larger gap', async () => {
      const v = await item();
      const lines = [{ variantId: v, quantity: '1.000000', pricePaise: 10047 }];
      const body = purchase({ lines, billTotalPaise: 11900 });
      const saved = await post('purchases', body);
      expect(saved.body.data).toMatchObject({ subtotalPaise: 10047, taxPaise: 1808, roundOffPaise: 45, totalPaise: 11900 });
      await stockMatchesBooks();

      const wrong = purchase({ lines, billTotalPaise: 12100 });
      expect((await post('purchases/quote', wrong)).body.data).toMatchObject({ differencePaise: 245, roundOffPaise: 0 });
      expect((await post('purchases', wrong)).status).toBe(400);
      expect((await onHand(v)).qty).toBe(1);
    });

    it('charges IGST from another state, and claims nothing from a supplier with no GST number', async () => {
      const v = await item();
      const lines = [{ variantId: v, quantity: '1.000000', pricePaise: 11800 }];
      const away = await supplier({ gstin: '29CCCCC0000C1Z5' });
      expect((await post('purchases', purchase({ supplierId: away, lines }))).body.data).toMatchObject({ taxMode: 'INTERSTATE', igstPaise: 2124, cgstPaise: 0 });

      const local = await supplier();
      const input = await balances('1310', '1320', '1330');
      expect((await post('purchases', purchase({ supplierId: local, lines, chargesGst: true }))).status).toBe(400);
      expect((await post('purchases', purchase({ supplierId: local, lines }))).body.data).toMatchObject({ taxMode: 'EXEMPT', taxPaise: 0, totalPaise: 11800 });
      expect(await balances('1310', '1320', '1330')).toEqual(input);
      expect((await onHand(v)).costPaise).toBe(11800);
    });

    it('saves nothing at all when any part is refused', async () => {
      const v = await item();
      const lines = [{ variantId: v, quantity: '1.000000', pricePaise: 10000 }];
      const first = purchase({ lines });
      const sameKey = key();
      const saved = await post('purchases', first, sameKey);
      expect((await post('purchases', first, sameKey)).body.data.id).toBe(saved.body.data.id);

      const before = await balances('1200', '2100', '1010');
      expect((await post('purchases', { ...first, supplierInvoiceNumber: ` ${first.supplierInvoiceNumber.toLowerCase()}` })).status).toBe(409);
      expect((await post('purchases', purchase({ lines, payment: { mode: 'CASH', amountPaise: 11801 } }))).status).toBe(400);
      expect((await post('purchases', purchase({ lines, billDate: '2099-01-01' }))).status).toBe(400);
      expect((await post('purchases', purchase({ lines: [...lines, { variantId: crypto.randomUUID(), quantity: '1.000000', pricePaise: 1 }] }))).status).toBe(404);
      expect(await balances('1200', '2100', '1010')).toEqual(before);
      expect((await onHand(v)).qty).toBe(1);
    });

    it('takes free items without changing their remembered cost', async () => {
      const [paid, free] = [await item(), await item()];
      await post('purchases', purchase({ lines: [{ variantId: free, quantity: '1.000000', pricePaise: 5000 }] })).expect(201);
      await post('purchases', purchase({
        lines: [{ variantId: paid, quantity: '10.000000', pricePaise: 5000 }, { variantId: free, quantity: '1.000000', pricePaise: 0 }],
      })).expect(201);
      expect(await onHand(free)).toEqual({ qty: 2, costPaise: 5000 });
      await stockMatchesBooks();
    });
  });

  it('takes goods first and their bill later, moving a price change into stock', async () => {
    const v = await item();
    const arrived = await post('purchases/receive', {
      supplierId: homeSupplier, receivedDate: DAY, lines: [{ variantId: v, quantity: '4.000000', pricePaise: 10000 }],
    });
    expect(arrived.status).toBe(201);
    const grnId = arrived.body.data.id;
    expect((await get('purchases')).waitingForBill).toEqual(expect.arrayContaining([expect.objectContaining({ id: grnId, costPaise: 40000 })]));
    expect(await get(`purchases/receipts/${grnId}`)).toMatchObject({ billed: false, lines: [{ variantId: v, quantity: '4.000000', pricePaise: 10000 }] });

    const line = (quantity: string) => [{ variantId: v, quantity, pricePaise: 11000 }];
    expect((await post('purchases', purchase({ grnId, lines: line('5.000000') }))).status).toBe(400);
    const billed = await post('purchases', purchase({ grnId, lines: line('4.000000') }));
    expect(billed.body.data).toMatchObject({ subtotalPaise: 44000, roundOffPaise: 0, totalPaise: 51920 });
    expect((await onHand(v)).qty).toBe(4);
    expect((await get('purchases')).waitingForBill.some((g: { id: string }) => g.id === grnId)).toBe(false);
    expect(await balance('2150')).toBe(0);
    await stockMatchesBooks();
  });

  it('receives an order, part by part', async () => {
    const v = await item();
    const po = (await post('purchase-orders', {
      supplierId: homeSupplier, orderDate: DAY, lines: [{ variantId: v, quantity: '10.000000', unitCostPaise: 1000 }],
    }).expect(201)).body.data;
    const openOrder = async () => (await get('purchases')).orders.find((o: { id: string }) => o.id === po.id);
    const buy = (quantity: string) => post('purchases', purchase({ poId: po.id, lines: [{ variantId: v, quantity, pricePaise: 1000 }] }));
    expect(await openOrder()).toMatchObject({ status: 'OPEN' });
    await buy('6.000000').expect(201);
    expect(await openOrder()).toMatchObject({ status: 'PARTIALLY_RECEIVED' });
    expect((await buy('5.000000')).status).toBe(409);
    await buy('4.000000').expect(201);
    expect(await openOrder()).toBeUndefined();
  });

  describe('goods sent back', () => {
    it('credits the bill at its own price and GST, previewing first', async () => {
      const v = await item();
      const bill = (await post('purchases', purchase({
        lines: [{ variantId: v, quantity: '3.000000', pricePaise: 3333 }], billTotalPaise: 11800,
      }))).body.data;
      expect(bill).toMatchObject({ subtotalPaise: 9999, taxPaise: 1800, roundOffPaise: 1, totalPaise: 11800 });
      const back = (quantity: string) => ({ returnDate: DAY, reason: 'Damaged', lines: [{ lineId: bill.lines[0].id, quantity }] });

      const before = await balances('1200', '1310', '1320', '2100');
      const preview = await post(`purchases/${bill.id}/returns/preview`, back('1.000000'));
      expect(preview.status).toBe(200);
      expect(preview.body.data).toMatchObject({ creditPaise: 3333, taxPaise: 600, totalPaise: 3933, billDuePaise: 7867 });
      expect(await balances('1200', '1310', '1320', '2100')).toEqual(before);
      expect((await onHand(v)).qty).toBe(3);

      const done = await post(`purchases/${bill.id}/returns`, back('1.000000'));
      expect(done.status).toBe(201);
      expect(done.body.data.totalPaise).toBe(3933);
      expect((await post(`purchases/${bill.id}/returns`, back('2.500000'))).status).toBe(409);
      expect((await post(`purchases/${bill.id}/returns`, back('2.000000'))).body.data).toMatchObject({ billDuePaise: 0 });

      const after = await get(`purchases/${bill.id}`);
      expect(after).toMatchObject({ duePaise: 0, lines: [{ returnedQty: '3.000000' }] });
      expect(after.returns.map((r: { totalPaise: number }) => r.totalPaise)).toEqual([3933, 7867]);
      expect((await onHand(v)).qty).toBe(0);
      await stockMatchesBooks();
    });

    it('does not take back goods already sold', async () => {
      const v = await item();
      const bill = (await post('purchases', purchase({ lines: [{ variantId: v, quantity: '1.000000', pricePaise: 1000 }] }))).body.data;
      await call('post', '/commerce/sales', key()).send({
        saleDate: DAY, lines: [{ variantId: v, quantity: '1.000000' }], tenders: [{ tenderType: 'CASH', amountPaise: 20000 }],
      }).expect(201);
      const res = await post(`purchases/${bill.id}/returns`, { returnDate: DAY, reason: 'Extra', lines: [{ lineId: bill.lines[0].id, quantity: '1.000000' }] });
      expect(res.status).toBe(409);
      expect((await get(`purchases/${bill.id}`)).lines[0].returnedQty).toBe('0.000000');
    });
  });

  describe('payments', () => {
    it('pays a supplier by any mode, oldest bill first, and keeps extra for the next bill', async () => {
      const [v, sup] = [await item('0.0000'), await supplier({ gstin: '27DDDDD0000D1Z5' })];
      const buy = async (paise: number, billDate: string) =>
        (await post('purchases', purchase({ supplierId: sup, billDate, lines: [{ variantId: v, quantity: '1.000000', pricePaise: paise }] }))).body.data;
      const [first, second] = [await buy(10000, '2026-05-01'), await buy(20000, '2026-05-02')];
      const before = await balances('1010', '1020', '1030', '2100');

      const cash = await post('payments/made', { supplierId: sup, mode: 'CASH', amountPaise: 12000, date: DAY });
      expect(cash.body.data).toMatchObject({ outstandingPaise: 18000 });
      expect((await get(`purchases/${first.id}`)).duePaise).toBe(0);
      expect((await get(`purchases/${second.id}`)).duePaise).toBe(18000);
      const upi = await post('payments/made', { supplierId: sup, mode: 'UPI', amountPaise: 23000, date: DAY, reference: 'UTR1' });
      expect(upi.body.data).toMatchObject({ outstandingPaise: -5000 });
      const after = await balances('1010', '1020', '1030', '2100');
      expect(after.map((x, i) => x - before[i]!)).toEqual([-12000, -23000, 0, 35000]);

      expect(await buy(8000, DAY)).toMatchObject({ duePaise: 3000 });
      const detail = await get(`suppliers/${sup}`);
      expect(detail.supplier.outstandingPaise).toBe(3000);
      expect(detail.payments).toHaveLength(2);
      expect(detail.bills.map((b: { duePaise: number }) => b.duePaise).sort()).toEqual([0, 0, 3000]);
    });

    it('receives from a customer by any mode into the right account', async () => {
      const v = await item('0.0000');
      await post('purchases', purchase({ lines: [{ variantId: v, quantity: '5.000000', pricePaise: 1000 }] })).expect(201);
      const customerId = (await post('customers', { displayName: `Buyer ${short()}` }).expect(201)).body.data.id;
      await call('post', '/commerce/sales', key()).send({
        saleDate: DAY, customerId, lines: [{ variantId: v, quantity: '1.000000' }], tenders: [{ tenderType: 'CREDIT', amountPaise: 20000 }],
      }).expect(201);
      const before = await balances('1010', '1020', '1030', '1100', '2200');
      const pay = (mode: string, amountPaise: number, headers = key()) =>
        post('payments/received', { customerId, mode, amountPaise, date: DAY }, headers);
      const same = key();
      expect((await pay('UPI', 5000, same)).body.data.outstandingPaise).toBe(15000);
      expect((await pay('UPI', 5000, same)).body.data.outstandingPaise).toBe(15000);
      expect((await pay('BANK', 6000)).body.data.outstandingPaise).toBe(9000);
      expect((await pay('CASH', 10000)).body.data.outstandingPaise).toBe(-1000);
      expect((await balances('1010', '1020', '1030', '1100', '2200')).map((x, i) => x - before[i]!)).toEqual([10000, 6000, 5000, -20000, -1000]);
      expect((await post('payments/received', { customerId, mode: 'CASH', amountPaise: 100, date: '2099-01-01' })).status).toBe(400);
    });
  });

  it('shows what a sale return will refund without saving it', async () => {
    const v = await item();
    await post('purchases', purchase({ lines: [{ variantId: v, quantity: '2.000000', pricePaise: 1000 }] })).expect(201);
    const sale = (await call('post', '/commerce/sales', key()).send({
      saleDate: DAY, lines: [{ variantId: v, quantity: '2.000000' }], tenders: [{ tenderType: 'CASH', amountPaise: 40000 }],
    }).expect(201)).body.data;
    const lineId = (await get(`sales/${sale.id}`)).lines[0].id;
    const body = { returnDate: DAY, reason: 'Wrong size', refundMode: 'CASH', lines: [{ saleLineId: lineId, quantity: '1.000000', disposition: 'RESTOCK' }] };
    const before = await balances('1010', '1200');
    const preview = await post(`sales/${sale.id}/returns/preview`, body);
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ refundPaise: 20000 });
    expect(await balances('1010', '1200')).toEqual(before);
    const done = await post(`sales/${sale.id}/returns`, body);
    expect(done.body.data).toMatchObject({ refundPaise: 20000, creditNoteNumber: preview.body.data.creditNoteNumber });
  });

  it('keeps on a finished count what the missing stock really cost', async () => {
    const v = await item();
    for (const pricePaise of [1000, 3000]) {
      await post('purchases', purchase({ lines: [{ variantId: v, quantity: '2.000000', pricePaise }] })).expect(201);
    }
    const { id } = (await post('stocktakes', { stocktakeDate: DAY, variantIds: [v] }).expect(201)).body.data;
    expect((await post(`stocktakes/${id}/count`, { lines: [{ variantId: v, countedQty: '3.000000' }] })).status).toBeLessThan(300);
    const before = await balance('1200');
    const done = await post(`stocktakes/${id}/approve`, {});
    // The oldest stock goes first, so one missing piece cost 10 rupees, not the average of 20.
    expect(done.body.data).toMatchObject({ status: 'APPROVED', lossPaise: 1000 });
    expect((await get(`stocktakes/${id}`)).lines[0]).toMatchObject({ varianceQty: '-1.000000', varianceValuePaise: -1000 });
    expect((await balance('1200')) - before).toBe(-1000);
    await stockMatchesBooks();
  });

  it('keeps cashiers and other shops out', async () => {
    const v = await item();
    const bill = (await post('purchases', purchase({ lines: [{ variantId: v, quantity: '1.000000', pricePaise: 1000 }] }))).body.data;
    const cashier = await api.addMember(owner, shop, 'buy-cashier', shop.roleIds['CASHIER']!);
    const asCashier = api.as(cashier, shop.id);
    expect((await asCashier('post', '/commerce/purchases').send(purchase({ lines: [{ variantId: v, quantity: '1.000000', pricePaise: 1 }] }))).status).toBe(403);
    expect((await asCashier('post', '/commerce/payments/made').send({ supplierId: homeSupplier, mode: 'CASH', amountPaise: 1, date: DAY })).status).toBe(403);

    const other = await api.createShop(owner, `Other ${short()}`);
    const there = api.as(owner, other.id);
    expect((await there('get', `/commerce/purchases/${bill.id}`)).status).toBe(404);
    expect((await there('get', '/commerce/purchases')).body.data.bills).toEqual([]);
  });
});
