import { describe, expect, it } from 'vitest';
import {
  CreateSaleSchema, PhoneSchema, SetContactSettingsSchema, addToBill, billDueDate, billProblem, collectGroup, collectNote, customerNumberText, isSimilarName, keptBill,
  newBill, parseTypedDate, partyLine, partyText, payByDate, promiseState, saleBody, searchByWords, showPhone, withCustomer, type BillDraft, type CollectRow, type ShopItem,
} from '../src/index';

const TODAY = '2026-12-26';

describe('telling customers apart', () => {
  it('writes every phone number one way', () => {
    for (const typed of ['9876500001', '98765 00001', '098765-00001', '+91 98765 00001', '919876500001']) expect(PhoneSchema.parse(typed)).toBe('+919876500001');
    expect(PhoneSchema.safeParse('12345').success).toBe(false);
    expect(showPhone('+919876500001')).toBe('98765 00001');
    expect(showPhone('+14155550123')).toBe('+14155550123');
  });

  it('finds a customer by number and by phone, however they are typed', () => {
    const two = [
      { id: 'a', displayName: 'Ramesh Kumar', phone: '+919876500001', customerNumber: 42 },
      { id: 'b', displayName: 'Ramesh Kumar', phone: null, customerNumber: 7 },
    ];
    const find = (query: string) => searchByWords(two, query, partyText).map((c) => c.id);
    for (const query of ['C-0042', 'c42', 'c-42', '9876500001', '98765 00001', '+919876500001']) expect(find(query)).toEqual(['a']);
    expect(find('ramesh')).toEqual(['a', 'b']);
    expect(two.map(partyLine)).toEqual(['C-0042 · 98765 00001', 'C-0007 · No phone number']);
    expect(customerNumberText(12345)).toBe('C-12345');
  });

  it('warns of names that may be the same person, and only those', () => {
    expect(isSimilarName('Ramesh Kumar', 'kumar  RAMESH')).toBe(true);
    expect(isSimilarName('Ramesh', 'Ramesh Kumar')).toBe(true);
    expect(isSimilarName('Suresh Sharma', 'Suresh Sharme')).toBe(true);
    expect(isSimilarName('रमेश कुमार', 'रमेश')).toBe(true);
    expect(isSimilarName('Ram', 'Raj')).toBe(false);
    expect(isSimilarName('Ramesh Kumar', 'Suresh Kumar')).toBe(false);
    expect(isSimilarName('Ramesh', '')).toBe(false);
  });
});

describe('promises and who to collect from', () => {
  const promise = { promisedOn: TODAY, amountPaise: 500, settledPaise: 0 };
  it('keeps a promise only when the money has come', () => {
    expect(promiseState(promise, TODAY)).toBe('WAITING');
    expect(promiseState({ ...promise, promisedOn: '2026-12-25', settledPaise: 499 }, TODAY)).toBe('MISSED');
    expect(promiseState({ ...promise, promisedOn: '2026-12-25', settledPaise: 500 }, TODAY)).toBe('KEPT');
  });

  it('puts each customer in one group', () => {
    const late = { latePaise: 100, nextDate: null };
    expect(collectGroup({ ...late, promise: null }, TODAY)).toBe('LATE');
    expect(collectGroup({ ...late, promise: { promisedOn: '2026-12-30', state: 'WAITING' } }, TODAY)).toBe('PROMISED');
    expect(collectGroup({ ...late, promise: { promisedOn: TODAY, state: 'WAITING' } }, TODAY)).toBe('TODAY');
    expect(collectGroup({ latePaise: 0, nextDate: '2027-01-05', promise: { promisedOn: '2026-12-20', state: 'MISSED' } }, TODAY)).toBe('LATE');
    expect(collectGroup({ latePaise: 0, nextDate: TODAY, promise: null }, TODAY)).toBe('TODAY');
    expect(collectGroup({ latePaise: 0, nextDate: '2026-12-27', promise: null }, TODAY)).toBe('LATER');
  });

  it('says why in one line', () => {
    const row = { daysLate: 1, nextDate: null, promise: null } as CollectRow;
    expect(collectNote(row)).toBe('1 day late');
    expect(collectNote({ ...row, daysLate: 0, nextDate: '2027-01-05' })).toBe('Pay by 05/01/2027');
    expect(collectNote({ ...row, promise: { id: 'p', promisedOn: '2026-12-20', amountPaise: 1, note: null, state: 'MISSED' } })).toBe('Promise missed on 20/12/2026');
  });
});

it('takes contact settings only with every channel once', () => {
  const good = { remindersOn: true, channelOrder: ['SMS', 'WHATSAPP', 'EMAIL'], language: 'HI', allowed: { WHATSAPP: false, SMS: true, EMAIL: false }, how: 'IN_PERSON' };
  expect(SetContactSettingsSchema.safeParse(good).success).toBe(true);
  expect(SetContactSettingsSchema.safeParse({ ...good, channelOrder: ['SMS', 'SMS', 'EMAIL'] }).success).toBe(false);
});

describe('the pay-by date on a credit bill', () => {
  const hammer = { variantId: '00000000-0000-4000-8000-000000000001', name: 'Hammer', unitCode: 'PCS', sellingPricePaise: 10000, priceIncludesTax: true } as ShopItem;
  const ramesh = { id: '00000000-0000-4000-8000-000000000009', displayName: 'Ramesh', phone: null, creditTermsDays: 15 };
  const quote = { totalPaise: 10000 } as Parameters<typeof billProblem>[1];
  const bill: BillDraft = { ...withCustomer(addToBill(newBill('k'), hammer), ramesh), payMode: 'CREDIT' };

  it('starts from the usual days and saves what is shown', () => {
    expect(payByDate('2026-12-26', 15)).toBe('2027-01-10');
    expect(billDueDate(bill, TODAY)).toBe('2027-01-10');
    const body = saleBody(bill, TODAY, 10000)!;
    expect(body).toMatchObject({ dueDate: '2027-01-10' });
    expect(CreateSaleSchema.safeParse(body).success).toBe(true);
    expect(saleBody({ ...bill, dueDate: '2026-12-31' }, TODAY, 10000)).toMatchObject({ dueDate: '2026-12-31' });
  });

  it('counts from the date of a paper bill', () => {
    const paper = { photoBillId: 'p', saleDate: '2026-12-01', number: '', total: '' };
    expect(billDueDate({ ...bill, paper }, TODAY)).toBe('2026-12-16');
  });

  it('is left out of a paid bill and when nothing is agreed', () => {
    expect(saleBody({ ...bill, payMode: 'CASH', dueDate: '2026-12-31' }, TODAY, 10000)).not.toHaveProperty('dueDate');
    expect(saleBody(withCustomer(bill, { ...ramesh, creditTermsDays: null }), TODAY, 10000)).not.toHaveProperty('dueDate');
  });

  it('cannot be before the bill, and goes when the customer changes', () => {
    const early = { ...bill, dueDate: '2026-12-25' };
    expect(billProblem(early, quote, TODAY)).toMatch(/before the bill date/);
    expect(billProblem({ ...early, payMode: 'CASH' }, quote, TODAY)).toBeNull();
    expect(withCustomer(early, ramesh).dueDate).toBe('');
  });

  it('is added to a bill kept from before', () => {
    const { dueDate: _gone, ...old } = bill;
    expect(keptBill(old as BillDraft).dueDate).toBe('');
  });

  it('reads a day without a year as the next one', () => {
    expect(parseTypedDate('5/1', TODAY, true)).toBe('2027-01-05');
    expect(parseTypedDate('26/12', TODAY, true)).toBe('2026-12-26');
    expect(parseTypedDate('5/1', TODAY)).toBe('2026-01-05');
  });
});
