import { describe, expect, it } from 'vitest';
import { ReceiveCustomerPaymentSchema, needsYou, newBill, readUpiText, upiAmount, upiLimitNote, upiPart, upiShopText, upiText, whenAsked } from '../src/index';

const shop = { upiId: 'test.shop@okbank', name: 'Test Kirana & Sons', merchantCode: '5411' };
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('reading the shop’s own QR', () => {
  it('takes the ID, name and merchant code exactly, and nothing else', () => {
    expect(readUpiText('upi://pay?pa=test.shop@okbank&pn=Test%20Kirana%20%26%20Sons&mc=5411&am=5&mode=02&sign=abc')).toEqual(shop);
    expect(readUpiText('  UPI://pay/?PA=test.shop%40okbank&pn=Test+Kirana&mc=0000')).toEqual({ upiId: 'test.shop@okbank', name: 'Test Kirana', merchantCode: null });
    expect(readUpiText('upi://pay?pa=ravi@upi')).toEqual({ upiId: 'ravi@upi', name: 'ravi', merchantCode: null });
  });

  it('refuses anything that is not a UPI QR', () => {
    for (const text of ['https://example.test/?pa=a@b', 'upi://mandate?pa=shop@bank', 'upi://pay?pn=Nobody', 'upi://pay?pa=not an id', 'upi://pay?pa=shop@bank%26am=1', '']) {
      expect(readUpiText(text), text).toBeNull();
    }
  });
});

describe('the text of a payment QR', () => {
  it('writes paise exactly', () => {
    expect([1, 5, 100, 12345, 101010, 999999999].map(upiAmount)).toEqual(['0.01', '0.05', '1.00', '123.45', '1010.10', '9999999.99']);
  });

  it('fixes the amount and names no smaller one', () => {
    expect(upiText(shop, { id: ID, amountPaise: 123405, note: 'C-0042 INV-00118' })).toBe(
      'upi://pay?pa=test.shop@okbank&pn=Test%20Kirana%20%26%20Sons&mc=5411&tr=0f8fad5bd9cb469fa16570867728950e&tn=C-0042%20INV-00118&am=1234.05&cu=INR',
    );
  });

  it('cannot be bent by a name or note, and reads back as the same shop', () => {
    const odd = upiText({ ...shop, name: 'A&am=1#x' }, { id: ID, amountPaise: 100, note: 'x&am=9' });
    expect(odd.match(/[?&]am=/g)).toHaveLength(1);
    expect(readUpiText(odd)).toEqual({ ...shop, name: 'A&am=1#x' });
    expect(upiText({ ...shop, merchantCode: null }, { id: ID, amountPaise: 100, note: 'x' })).not.toContain('mc=');
  });

  it('leaves the amount to the payer on a card that is kept', () => {
    expect(upiShopText(shop)).toBe('upi://pay?pa=test.shop@okbank&pn=Test%20Kirana%20%26%20Sons&mc=5411&cu=INR');
    expect(readUpiText(upiShopText({ ...shop, name: 'A&am=1' }))).toEqual({ ...shop, name: 'A&am=1' });
    expect(upiShopText({ ...shop, merchantCode: null })).not.toMatch(/mc=|am=/);
  });

  it('warns only above one lakh', () => {
    expect(upiLimitNote(10_000_000)).toBeNull();
    expect(upiLimitNote(10_000_001)).toContain('₹1,00,000.00');
  });
});

it('takes money for a QR by UPI only', () => {
  const body = { customerId: ID, amountPaise: 100, date: '2026-12-26', paymentRequestId: ID };
  expect(ReceiveCustomerPaymentSchema.safeParse({ ...body, mode: 'UPI' }).success).toBe(true);
  expect(ReceiveCustomerPaymentSchema.safeParse({ ...body, mode: 'CASH' }).success).toBe(false);
});

it('puts QR payments to check before dues to collect', () => {
  expect(needsYou({ kpis: { toCollectCount: 2, paymentsToCheckCount: 1 } }, 0).map((n) => n.text)).toEqual(['1 QR payment to check', '2 customers to collect from']);
  expect(needsYou({ kpis: { paymentsToCheckCount: 3 } }, 0)[0]!.text).toBe('3 QR payments to check');
  expect(needsYou({ kpis: { paymentsToCheckCount: null } }, 0)).toEqual([]);
});

it('asks by QR only for the UPI part of a bill', () => {
  const bill = newBill('k');
  expect(upiPart(bill, 50000)).toBe(0);
  expect(upiPart({ ...bill, payMode: 'UPI' }, 50000)).toBe(50000);
  expect(upiPart({ ...bill, payMode: 'SPLIT', split: { CASH: '100', UPI: '200.50', CREDIT: '' } }, 50000)).toBe(20050);
  expect(upiPart({ ...bill, payMode: 'SPLIT', split: { CASH: '100', UPI: 'x', CREDIT: '' } }, 50000)).toBe(0);
});

it('says when in Indian time', () => {
  expect(whenAsked('2026-12-26T10:35:00.000Z')).toBe('26 Dec, 4:05 pm');
  expect(whenAsked('2026-12-31T18:40:00.000Z')).toBe('1 Jan, 12:10 am');
});
