import { describe, expect, it } from 'vitest';
import {
  CreatePurchaseOrderSchema, CreatePurchaseSchema, CreateSalesReturnSchema, ReceiveCustomerPaymentSchema, ReceiveGoodsSchema,
  addToPurchase, balanceAfter, changePurchaseLine, chargesGst, countTotals, dayBefore, emptyPayment, leftToReturn, newPurchase,
  parseCount, parseTypedDate, purchaseProblem, purchaseQuoteBody, purchaseRequest, readPayment, readReturn, saleReturnBody,
  saveFailure, setPricesIncludeTax, typedDate, type PurchaseQuote, type ShopItem, type StockCount,
} from '../src/index.js';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const TODAY = '2026-12-25';
const item = (n: number, lastCostPaise = 0): ShopItem => ({
  productId: id(n), variantId: id(n), name: `Item ${n}`, hsnSac: null, taxRatePercent: '18.0000', unitCode: 'PCS',
  sellingPricePaise: 0, priceIncludesTax: true, lastCostPaise, onHandQty: '0', lowStockQty: null, sku: `P-${n}`, barcode: null, reviewNote: null,
});
const gstSupplier = { id: id(8), displayName: 'Pipe Agency', gstin: '27ABCDE1234F1Z5' };
const quote = (totalPaise: number, differencePaise = 0): PurchaseQuote => ({
  taxMode: 'INTRASTATE', chargesGst: true, subtotalPaise: totalPaise, taxPaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0,
  itemsTotalPaise: totalPaise, roundOffPaise: 0, totalPaise, differencePaise, lines: [],
});

describe('typed dates', () => {
  it('reads the day first and never guesses a future day', () => {
    expect(['5/3/2026', '05-03-26', '5.3', '25/12', '26/12'].map((t) => parseTypedDate(t, TODAY))).toEqual([
      '2026-03-05', '2026-03-05', '2026-03-05', '2026-12-25', '2025-12-26',
    ]);
    expect(['31/2/2026', '13/13/2026', '5', '', 'abc'].map((t) => parseTypedDate(t, TODAY))).toEqual([null, null, null, null, null]);
    expect([typedDate('2026-03-05'), dayBefore('2026-03-01')]).toEqual(['05/03/2026', '2026-02-28']);
  });
});

describe('a purchase', () => {
  const start = () => addToPurchase(newPurchase('k', 'BILL', { supplier: gstSupplier, billNumber: 'A/1' }), item(1, 10000));

  it('fills in the last price and turns it round with the GST switch, leaving typed prices alone', () => {
    let draft = addToPurchase(start(), item(2, 5000));
    draft = changePurchaseLine(draft, id(2), () => ({ price: '61' }));
    const withTax = setPricesIncludeTax(draft, true);
    expect(withTax.lines.map((l) => l.price)).toEqual(['118', '61']);
    expect(setPricesIncludeTax(withTax, false).lines.map((l) => l.price)).toEqual(['100', '61']);
    expect(addToPurchase(draft, item(1, 10000)).lines[0]!.qty).toBe('2');
  });

  it('charges GST only for a supplier with a GST number', () => {
    expect(chargesGst(start())).toBe(true);
    expect(chargesGst({ ...start(), gst: false })).toBe(false);
    const local = { ...start(), supplier: { ...gstSupplier, gstin: null }, gst: true, pricesIncludeTax: true };
    expect(purchaseQuoteBody(local, TODAY)).toMatchObject({ chargesGst: false, pricesIncludeTax: false });
  });

  it('says what is missing, one thing at a time', () => {
    const say = (patch: object, q: PurchaseQuote | null = quote(11800)) => purchaseProblem({ ...start(), ...patch }, q);
    expect(say({ supplier: null })).toBe('Choose the supplier.');
    expect(say({ billNumber: ' ' })).toContain('number printed');
    expect(say({ lines: [] })).toBe('Add an item.');
    expect(say({ lines: changePurchaseLine(start(), id(1), () => ({ price: '' })).lines })).toBe('Enter the price of Item 1.');
    expect(say({}, null)).toContain('Working out');
    expect(say({ billTotal: '120' }, quote(11800, 200))).toBe('Their bill is ₹2.00 more than these items. Check quantities, prices and GST.');
    expect(say({ pay: 'CASH', paid: '118.01' })).toContain('more than the bill');
    expect(say({ pay: 'CASH' })).toBeNull();
  });

  it('makes bodies the server accepts for a bill, goods and an order', () => {
    const paid = purchaseRequest({ ...start(), pay: 'UPI', reference: ' UTR9 ', billTotal: '118' }, TODAY, quote(11800));
    expect(paid.path).toBe('/commerce/purchases');
    expect(CreatePurchaseSchema.parse(paid.body)).toMatchObject({
      billDate: TODAY, supplierInvoiceNumber: 'A/1', billTotalPaise: 11800, payment: { mode: 'UPI', amountPaise: 11800, reference: 'UTR9' },
    });
    const goods = purchaseRequest({ ...start(), kind: 'GOODS', poId: id(7), date: '2026-12-24' }, TODAY, quote(11800));
    expect(ReceiveGoodsSchema.parse(goods.body)).toMatchObject({ receivedDate: '2026-12-24', poId: id(7) });
    expect(goods.body).not.toHaveProperty('billDate');

    const order = changePurchaseLine({ ...start(), kind: 'ORDER' }, id(1), () => ({ price: '' }));
    expect(purchaseProblem(order, null)).toBeNull();
    expect(CreatePurchaseOrderSchema.parse(purchaseRequest(order, TODAY, null).body).lines[0]).toMatchObject({ unitCostPaise: 0 });
  });

  it('tells an unknown result from a refusal', () => {
    expect(saveFailure(null, undefined, '')).toContain('will not be saved twice');
    expect(saveFailure(409, 'CONFLICT', 'Bill number is already entered')).toBe('Not saved. Bill number is already entered');
  });
});

it('reads a payment and says what it leaves', () => {
  expect(readPayment({ ...emptyPayment, amount: '0' }, TODAY).ok).toBe(false);
  const read = readPayment({ ...emptyPayment, amount: '500', mode: 'UPI', reference: 'x' }, TODAY);
  expect(read.ok && ReceiveCustomerPaymentSchema.parse({ customerId: id(1), ...read.body })).toMatchObject({ amountPaise: 50000, date: TODAY, reference: 'x' });
  expect(balanceAfter('customer', 50000, 50000)).toBe('This settles everything.');
  expect(balanceAfter('customer', 50000, 60000)).toContain('kept as their advance');
  expect(balanceAfter('supplier', 50000, 20000)).toBe('₹300.00 will still be owed.');
});

it('lets back only what was sold and not yet returned', () => {
  const lines = [{ id: id(1), description: 'Wire', unitCode: 'MTR', quantity: '2.500000', returnedQty: '1.200000' }];
  expect(leftToReturn(lines[0]!)).toBe('1.3');
  const read = (qty: string, reason = 'Extra', damaged = false) => readReturn(lines, { [id(1)]: { qty, damaged } }, reason);
  expect(read('1.4')).toMatchObject({ ok: false, text: 'Only 1.3 m of Wire can come back.' });
  expect(read('0')).toMatchObject({ ok: false });
  expect(read('x')).toMatchObject({ ok: false, text: 'Check the quantity of Wire.' });
  expect(read('1', ' ')).toMatchObject({ ok: false, text: 'Write the reason.' });
  const good = read('1.3', 'Broken', true);
  expect(good.ok && CreateSalesReturnSchema.parse(saleReturnBody(good, TODAY, 'CASH')).lines[0]).toMatchObject({ quantity: '1.300000', disposition: 'WRITE_OFF' });
});

it('adds up a stock count', () => {
  expect(['0', '0.0', '12', '.5', '', '-1'].map(parseCount)).toEqual(['0.000000', '0.000000', '12.000000', '0.500000', null, null]);
  const line = (countedQty: string | null, varianceQty: string | null, varianceValuePaise: number | null) => ({ variantId: id(1), countedQty, varianceQty, varianceValuePaise });
  const count: StockCount = {
    id: id(1), stocktakeNumber: 'ST-1', stocktakeDate: TODAY, status: 'COUNTED',
    lines: [line(null, null, null), line('5', '0.000000', 0), line('7', '2.000000', 300), line('1', '-3.000000', -900)],
  };
  expect(countTotals(count)).toEqual({ counted: 3, all: 4, different: 2, extraPaise: 300, missingPaise: 900 });
});
