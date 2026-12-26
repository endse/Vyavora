import 'reflect-metadata';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccountEntry, Accounted } from '@vyavora/contracts';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const DAY = '2026-05-10';

/** "Show accounts": the entries behind one bill, purchase or payment. */
describe('The accounts of a document', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let customerId: string;

  const post = async (url: string, body: object) => {
    const res = await call('post', url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const ask = (of: string, id: string, as = call) => as('get', `/accounting/documents/${of}/${id}/entries`);
  const entries = async (of: Accounted, id: string): Promise<AccountEntry[]> => {
    const found: AccountEntry[] = (await ask(of, id).expect(200)).body.data;
    for (const { lines } of found) {
      expect(lines.reduce((t, l) => t + l.debitPaise - l.creditPaise, 0)).toBe(0);
    }
    return found;
  };
  const kinds = (found: AccountEntry[]) => found.map((e) => e.sourceType);
  const lines = (entry: AccountEntry) => entry.lines.map((l) => [l.account, l.debitPaise, l.creditPaise]);
  const addItem = async () =>
    (await post('/commerce/products', { name: `Item ${short()}`, taxRatePercent: '18', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 11800, priceIncludesTax: true }] })).variants[0].id as string;
  const buy = async (variantId: string) => {
    const supplierId = (await post('/commerce/suppliers', { displayName: `Supplier ${short()}` })).id;
    return post('/commerce/purchases', { supplierId, supplierInvoiceNumber: `INV-${short()}`, billDate: DAY, lines: [{ variantId, quantity: '5.000000', pricePaise: 5000 }] });
  };

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('proof-owner');
    shop = await api.createShop(owner, `Proof ${short()}`);
    call = api.as(owner, shop.id);
    customerId = (await post('/commerce/customers', { displayName: 'Ramesh', creditLimitPaise: 10000000 })).id;
  });
  afterAll(async () => {
    await api.app.close();
  });

  it('shows a bill with its cost, and later what was taken back', async () => {
    const variantId = await addItem();
    await buy(variantId);
    const sale = await post('/commerce/sales', {
      saleDate: DAY, customerId, lines: [{ variantId, quantity: '2.000000' }],
      tenders: [{ tenderType: 'CASH', amountPaise: 13600 }, { tenderType: 'CREDIT', amountPaise: 10000 }],
    });
    const before = await entries('sale', sale.id);
    expect(kinds(before)).toEqual(['SALE', 'SALE_COGS']);
    expect(lines(before[0]!)).toEqual([
      ['Cash', 13600, 0], ['Accounts Receivable', 10000, 0], ['Sales Revenue', 0, 20000], ['Output CGST', 0, 1800], ['Output SGST', 0, 1800],
    ]);
    expect(before[1]!.lines.map((l) => l.debitPaise + l.creditPaise)).toEqual([10000, 10000]);

    // Another bill's entries never mix in.
    await post('/commerce/sales', { saleDate: DAY, lines: [{ variantId, quantity: '1.000000' }] });
    const detail = (await call('get', `/commerce/sales/${sale.id}`).expect(200)).body.data;
    await post(`/commerce/sales/${sale.id}/returns`, { returnDate: DAY, reason: 'Wrong size', refundMode: 'CASH', lines: [{ saleLineId: detail.lines[0].id, quantity: '1.000000', disposition: 'RESTOCK' }] });
    expect(kinds(await entries('sale', sale.id))).toEqual(['SALE', 'SALE_COGS', 'SALES_RETURN', 'SALES_RETURN_COGS']);
  });

  it('shows a purchase with its goods and what was sent back', async () => {
    const bill = await buy(await addItem());
    expect(kinds(await entries('purchase', bill.id))).toEqual(['GRN', 'SUPPLIER_BILL']);
    await post(`/commerce/purchases/${bill.id}/returns`, { returnDate: DAY, reason: 'Broken', lines: [{ lineId: bill.lines[0].id, quantity: '1.000000' }] });
    expect(kinds(await entries('purchase', bill.id))).toEqual(['GRN', 'SUPPLIER_BILL', 'PURCHASE_RETURN']);
  });

  it('shows a payment, and its cancellation', async () => {
    await post('/commerce/payments/received', { customerId, mode: 'UPI', amountPaise: 4000, date: DAY });
    const history = (await call('get', `/commerce/customers/${customerId}/history`).expect(200)).body.data;
    const paid = history.find((e: { type: string }) => e.type === 'PAYMENT');
    const [entry, ...others] = await entries('payment', paid.id);
    expect(others).toEqual([]);
    expect(entry!.sourceType).toBe('AR_RECEIPT');
    expect(entry!.lines[0]).toMatchObject({ debitPaise: 4000, creditPaise: 0 });

    await post(`/commerce/books/entries/${entry!.id}/cancel`, { reason: 'Typed twice' });
    expect(kinds(await entries('payment', paid.id))).toEqual(['AR_RECEIPT', 'REVERSAL']);
  });

  it('is only for this shop, and for someone who may see the entries', async () => {
    const sale = await post('/commerce/sales', { saleDate: DAY, lines: [{ variantId: await addItem(), quantity: '1.000000' }] });
    const other = await api.register('proof-other');
    const away = api.as(other, (await api.createShop(other, `Away ${short()}`)).id);
    for (const of of ['sale', 'purchase', 'payment']) await ask(of, sale.id, away).expect(404);
    // A bill is not a purchase, and only the three kinds exist.
    await ask('purchase', sale.id).expect(404);
    await ask('expense', sale.id).expect(400);
    await ask('sale', 'not-an-id').expect(400);
    // Every ready-made role may see entries, so this one is made here.
    const role = (await call('post', `/businesses/${shop.id}/roles`).send({ name: `HELPER_${short()}`, description: 'Sells only', permissions: ['business.read', 'commerce.sales.read'] }).expect(201)).body.data.role;
    const helper = await api.addMember(owner, shop, 'proof-helper', role.id);
    await api.as(helper, shop.id)('get', `/commerce/sales/${sale.id}`).expect(200);
    await ask('sale', sale.id, api.as(helper, shop.id)).expect(403);
  });
});
