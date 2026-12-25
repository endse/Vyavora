import { describe, expect, it } from 'vitest';
import {
  CreateSaleSchema, addToBill, billProblem, changeLine, newBill, parseQty, parseRupees, priceMemory, qtyText, quoteBody,
  readParty, readProduct, emptyParty, emptyProduct, removeLine, rupeesText, saleBody, saleFailure, searchItems, shopItems,
  splitLeft, stepQty, withoutNulls, type BillQuote, type ShopItem,
} from '../src/index.js';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const item = (n: number, name: string, sellingPricePaise = 0): ShopItem => ({
  productId: id(n), variantId: id(n), name, hsnSac: null, taxRatePercent: '18.0000', unitCode: 'PCS', sellingPricePaise,
  priceIncludesTax: true, lastCostPaise: 0, onHandQty: '5.000000', sku: `P-${n}`, barcode: null, reviewNote: null,
});
const quote = (totalPaise: number): BillQuote => ({
  subtotalPaise: totalPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise, lines: [], warnings: [],
});

describe('typed numbers', () => {
  it('reads rupees exactly', () => {
    expect(['96.5', '₹1,234.56', '12.', '0', '1.005', '-3', 'abc', ''].map(parseRupees)).toEqual([9650, 123456, 1200, 0, null, null, null, null]);
    expect([9650, 9600, 5].map(rupeesText)).toEqual(['96.50', '96', '0.05']);
  });
  it('reads and steps quantities', () => {
    expect(['2', '.5', '1.25', '0', '', '1.2345678'].map(parseQty)).toEqual(['2.000000', '0.500000', '1.250000', null, null, null]);
    expect(['2.500000', '10', '10.000000', '1242.890000'].map(qtyText)).toEqual(['2.5', '10', '10', '1242.89']);
    expect([stepQty('1', 1), stepQty('1.5', -1), stepQty('1', -1), stepQty('0.1', 1), stepQty('', 1)]).toEqual(['2', '0.5', '1', '1.1', '1']);
  });
});

it('finds items by any words, best match first, and by code', () => {
  const items = [item(1, 'cpvc elbow 1 inch'), item(2, 'Elbow 20mm'), item(3, '20mm brass elbow'), item(4, 'Paint')];
  expect(searchItems(items, 'elbow').map((i) => i.name)).toEqual(['Elbow 20mm', 'cpvc elbow 1 inch', '20mm brass elbow']);
  expect(searchItems(items, 'elb 20').map((i) => i.variantId)).toEqual([id(2), id(3)]);
  expect(searchItems(items, 'p-4').map((i) => i.name)).toEqual(['Paint']);
  expect(searchItems(items, '')).toHaveLength(4);
});

it('leaves archived items out and hides the plain variant name', () => {
  const variant = { id: id(1), sku: 'a', barcode: null, name: 'Standard', sellingPricePaise: 0, purchasePricePaise: 0, priceIncludesTax: true, isActive: true, onHandQty: '0' };
  const product = { id: id(1), name: 'Bolt', hsnSac: null, taxRatePercent: '18', unitCode: 'PCS', reviewNote: null, status: 'ACTIVE', variants: [variant, { ...variant, name: 'Large' }] };
  expect(shopItems([product, { ...product, status: 'ARCHIVED' }]).map((i) => i.name)).toEqual(['Bolt', 'Bolt Large']);
});

describe('making a bill', () => {
  it('goes from tapping items to a body the server accepts', () => {
    let bill = newBill('k');
    expect(billProblem(bill, null)).toMatch(/add an item/i);
    bill = addToBill(addToBill(addToBill(bill, item(1, 'Hammer', 9650)), item(1, 'Hammer', 9650)), item(2, 'Nail'));
    expect(bill.lines.map((l) => [l.qty, l.price])).toEqual([['2', '96.50'], ['1', '']]);
    expect(billProblem(bill, null)).toBe('Enter the price of Nail.');
    expect(quoteBody(bill, '2026-12-25')).toBeNull();
    bill = changeLine(bill, id(2), () => ({ price: '12.5', qty: '1.5' }));
    expect(billProblem(bill, null)).toMatch(/working out/i);
    expect(billProblem(bill, quote(21175))).toBeNull();
    const body = saleBody(bill, '2026-12-25', 21175)!;
    expect(body.lines).toEqual([
      { variantId: id(1), quantity: '2.000000', unitPricePaise: 9650 },
      { variantId: id(2), quantity: '1.500000', unitPricePaise: 1250 },
    ]);
    expect(body.tenders).toEqual([{ tenderType: 'CASH', amountPaise: 21175 }]);
    expect(CreateSaleSchema.safeParse(body).success).toBe(true);
    expect(removeLine(bill, id(1)).lines).toHaveLength(1);
  });

  it('keeps a changed price only when asked', () => {
    let bill = addToBill(newBill('k'), item(1, 'Hammer', 9650));
    expect(priceMemory(bill.lines[0]!)).toBe('SAME');
    bill = changeLine(bill, id(1), () => ({ price: '90' }));
    expect(priceMemory(bill.lines[0]!)).toBe('CHANGED');
    expect(quoteBody(bill, '2026-12-25')!.lines[0]!.rememberPrice).toBe(false);
    expect(quoteBody(changeLine(bill, id(1), () => ({ remember: true })), '2026-12-25')!.lines[0]!.rememberPrice).toBe(true);
    const first = changeLine(addToBill(newBill('k'), item(2, 'Nail')), id(2), () => ({ price: '5' }));
    expect(priceMemory(first.lines[0]!)).toBe('FIRST');
    expect(quoteBody(first, '2026-12-25')!.lines[0]).not.toHaveProperty('rememberPrice');
  });

  it('asks for a customer on credit and makes a split add up', () => {
    const bill = addToBill(newBill('k'), item(1, 'Hammer', 10000));
    expect(billProblem({ ...bill, payMode: 'CREDIT' }, quote(10000))).toMatch(/choose the customer/i);
    const split = (CASH: string, CREDIT = '') => ({ ...bill, payMode: 'SPLIT' as const, split: { ...bill.split, CASH, CREDIT } });
    expect(splitLeft(split('40'), 10000)).toBe(6000);
    expect(billProblem(split('40'), quote(10000))).toBe('₹60.00 still to be split.');
    expect(billProblem(split('140'), quote(10000))).toBe('The split is ₹40.00 more than the bill.');
    expect(billProblem(split('x'), quote(10000))).toMatch(/check the amounts/i);
    expect(billProblem(split('40', '60'), quote(10000))).toMatch(/choose the customer/i);
    const ready = { ...split('40', '60'), customer: { id: id(9), displayName: 'Ramesh', phone: null }, creditReason: ' Old customer ' };
    expect(billProblem(ready, quote(10000))).toBeNull();
    expect(saleBody(ready, '2026-12-25', 10000)).toMatchObject({
      customerId: id(9), creditOverrideReason: 'Old customer',
      tenders: [{ tenderType: 'CASH', amountPaise: 4000 }, { tenderType: 'CREDIT', amountPaise: 6000 }],
    });
  });

  it('says plainly what went wrong', () => {
    expect(saleFailure(null, undefined, 'Failed to fetch').kind).toBe('UNKNOWN');
    expect(saleFailure(409, 'IDEMPOTENCY_CONFLICT', 'x').kind).toBe('ALREADY_SAVED');
    expect(saleFailure(409, 'CONFLICT', 'x', { limitPaise: 500000, outstandingPaise: 450000 })).toMatchObject({
      kind: 'OVER_LIMIT', text: expect.stringContaining('₹5,000.00'),
    });
    expect(saleFailure(400, 'VALIDATION_ERROR', 'Bad date').text).toBe('The bill was not saved. Bad date');
  });
});

it('checks customer and product forms', () => {
  expect(readParty(emptyParty)).toMatchObject({ ok: false, field: 'displayName' });
  expect(readParty({ ...emptyParty, displayName: 'A', phone: '12345' })).toMatchObject({ ok: false, field: 'phone' });
  expect(readParty({ ...emptyParty, displayName: 'A', gstin: 'abc' })).toMatchObject({ ok: false, field: 'gstin' });
  const good = readParty({ displayName: ' Ramesh ', phone: '098765 43210', gstin: '27abcde1234f1z5', address: '', creditLimit: '5,000' });
  expect(good).toEqual({ ok: true, displayName: 'Ramesh', phone: '9876543210', gstin: '27ABCDE1234F1Z5', address: null, creditLimitPaise: 500000 });
  expect(withoutNulls(good)).not.toHaveProperty('address');
  expect(readProduct({ ...emptyProduct, name: 'Bolt', hsnSac: '731' })).toMatchObject({ ok: false, field: 'hsnSac' });
  expect(readProduct({ ...emptyProduct, name: 'Bolt', hsnSac: '7318' })).toMatchObject({ ok: true, taxRatePercent: '18', sellingPricePaise: 0 });
});
