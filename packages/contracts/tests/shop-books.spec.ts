import { describe, expect, it } from 'vitest';
import {
  MoneyMoveSchema, PAY_LABELS, PAY_MODES, REFUND_MODES, SPLIT_MODES, SetOpeningSchema, ShopExpenseSchema,
  balanceLines, dayChanges, drawerDifference, emptyExpense, emptyMove, emptyOpening, moveTakesFrom, gstRates, paidFrom, periodDates,
  profitLines, readCount, readExpense, readMove, readOpening, shortOfMoney, type DayFigures, type DayMoney,
} from '../src/index.js';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const TODAY = '2026-12-25';
const say = (read: { ok: boolean; text?: string }) => read.text;

it('offers no card, but can still name it on an old bill', () => {
  expect([...PAY_MODES, ...SPLIT_MODES, ...REFUND_MODES]).not.toContain('CARD');
  expect(PAY_LABELS.CARD).toBe('Card');
});

describe('an expense', () => {
  const tea = { ...emptyExpense, typeId: id(1), amount: '60' };
  const agency = { id: id(2), displayName: 'Fast Transport', gstin: '27ABCDE1234F1Z5' };

  it('says what is missing, one thing at a time', () => {
    expect(say(readExpense(emptyExpense, TODAY))).toBe('Choose what it was for.');
    expect(say(readExpense({ ...tea, amount: '0' }, TODAY))).toContain('Enter the amount');
    expect(say(readExpense({ ...tea, mode: 'LATER' }, TODAY))).toBe('Choose who you will pay later.');
    expect(say(readExpense({ ...tea, gst: true }, TODAY))).toBe('Choose who gave the GST bill.');
    expect(say(readExpense({ ...tea, gst: true, supplier: { ...agency, gstin: null } }, TODAY))).toContain('GST number of Fast Transport');
    expect(say(readExpense({ ...tea, gst: true, supplier: agency, gstRate: '0' }, TODAY))).toBe('Choose the GST rate.');
  });

  it('makes a body the server accepts', () => {
    const plain = readExpense({ ...tea, note: ' two cups ' }, TODAY);
    expect(plain.ok && plain.body).toEqual({ typeId: id(1), date: TODAY, amountPaise: 6000, mode: 'CASH', note: 'two cups' });
    const withGst = readExpense({ ...tea, amount: '236', mode: 'UPI', gst: true, supplier: agency, date: '2026-12-24' }, TODAY);
    expect(ShopExpenseSchema.parse(withGst.ok && withGst.body)).toMatchObject({ date: '2026-12-24', taxRatePercent: '18.0000', supplierId: id(2) });
  });
});

it('reads a money move, naming cash or bank only for the owner', () => {
  const body = (form: object) => {
    const read = readMove({ ...emptyMove, amount: '1000', ...form }, TODAY);
    return MoneyMoveSchema.parse(read.ok && read.body);
  };
  expect(body({})).toEqual({ kind: 'CASH_TO_BANK', date: TODAY, amountPaise: 100000 });
  expect(body({ kind: 'BANK_TO_CASH', place: 'BANK' })).toEqual({ kind: 'BANK_TO_CASH', date: TODAY, amountPaise: 100000 });
  expect(body({ kind: 'OWNER_TOOK', place: 'BANK' })).toMatchObject({ place: 'BANK' });
  expect(say(readMove(emptyMove, TODAY))).toContain('Enter the amount');
});

it('warns when more is taken than is there', () => {
  expect(shortOfMoney('CASH', 50000, 50000)).toBeNull();
  expect(shortOfMoney('CASH', 50001, 50000)).toContain('only ₹500.00 in the cash drawer');
  expect([paidFrom('CASH'), paidFrom('UPI'), paidFrom('BANK'), paidFrom('LATER')]).toEqual(['CASH', 'BANK', 'BANK', null]);
});

it('reads an opening balance, where an empty amount takes it away', () => {
  const read = (form: object, kind: 'CASH' | 'CUSTOMER') => {
    const r = readOpening({ ...emptyOpening, ...form }, kind, TODAY, kind === 'CUSTOMER' ? id(1) : undefined);
    return r.ok ? SetOpeningSchema.parse(r.body) : r.text;
  };
  expect(read({ amount: '5000' }, 'CASH')).toMatchObject({ kind: 'CASH', amountPaise: 500000, paidAhead: false });
  expect(read({ amount: '' }, 'CASH')).toMatchObject({ amountPaise: 0 });
  expect(read({ amount: '1500', dueSince: '2026-10-01' }, 'CUSTOMER')).toMatchObject({ partyId: id(1), dueSince: '2026-10-01' });
  expect(read({ amount: '1500', dueSince: '2026-10-01', paidAhead: true }, 'CUSTOMER')).not.toHaveProperty('dueSince');
  expect(read({ amount: '1500', dueSince: '2026-12-26' }, 'CUSTOMER')).toContain('cannot be newer');
  expect(read({ amount: 'abc' }, 'CASH')).toContain('Enter the amount');
});

describe('the day end', () => {
  it('does not take a forgotten count for an empty drawer', () => {
    expect([readCount(''), readCount('0'), readCount('2110'), readCount('x')]).toEqual([null, 0, 211000, null]);
    expect([drawerDifference(211000, 212000), drawerDifference(212050, 212000), drawerDifference(5, 5)]).toEqual(['₹10.00 short', '₹0.50 extra', null]);
  });

  it('names only what changed since the day was closed', () => {
    const side = (patch: Partial<DayMoney> = {}): DayMoney => ({
      start: 0, sales: 0, received: 0, refunds: 0, suppliers: 0, expenses: 0, toBank: 0, fromBank: 0, ownerTook: 0, ownerAdded: 0, other: 0, end: 0, ...patch,
    });
    const day = (cash: Partial<DayMoney>, count: number): DayFigures => ({
      cash: side(cash), bank: side(), bills: { count, totalPaise: 0, cashPaise: 0, upiPaise: 0, otherPaise: 0, creditPaise: 0, returnsPaise: 0 },
    });
    expect(dayChanges(day({}, 1), day({ expenses: -6000, end: -6000 }, 2))).toEqual([
      { label: 'Cash: expenses', was: 0, now: -6000, isMoney: true },
      { label: 'Cash: at the end', was: 0, now: -6000, isMoney: true },
      { label: 'Number of bills', was: 1, now: 2, isMoney: false },
    ]);
  });
});

it('does not call a day changed because it was closed before a line existed', () => {
  const rows = { start: 0, sales: 0, received: 0, refunds: 0, suppliers: 0, expenses: 0, toBank: 0, ownerTook: 0, ownerAdded: 0, other: 0, end: 0 };
  const bills = { count: 0, totalPaise: 0, cashPaise: 0, upiPaise: 0, otherPaise: 0, creditPaise: 0, returnsPaise: 0 };
  const old = { cash: rows, bank: rows, bills } as unknown as DayFigures;
  const now = (fromBank: number): DayFigures => ({ cash: { ...rows, fromBank }, bank: { ...rows, fromBank: -fromBank }, bills });
  expect(dayChanges(old, now(0))).toEqual([]);
  expect(dayChanges(old, now(500)).map((c) => [c.label, c.was, c.now])).toEqual([['Cash: cash taken from bank', 0, 500], ['Bank: cash taken from bank', 0, -500]]);
});

it('knows where moved money leaves from', () => {
  expect([moveTakesFrom('CASH_TO_BANK', undefined), moveTakesFrom('BANK_TO_CASH', undefined), moveTakesFrom('OWNER_TOOK', 'BANK'), moveTakesFrom('OWNER_ADDED', 'CASH')])
    .toEqual(['CASH', 'BANK', 'BANK', null]);
});

describe('the reports', () => {
  it('knows the days of each period', () => {
    expect(periodDates('TODAY', TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(periodDates('MONTH', TODAY)).toEqual({ from: '2026-12-01', to: TODAY });
    expect(periodDates('LAST_MONTH', TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodDates('LAST_MONTH', '2027-01-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect([periodDates('YEAR', TODAY).from, periodDates('YEAR', '2027-03-31').from, periodDates('YEAR', '2027-04-01').from]).toEqual(['2026-04-01', '2026-04-01', '2027-04-01']);
  });

  it('works from sales down to the profit', () => {
    const lines = profitLines({
      income: [{ code: '4100', name: 'Sales', amountPaise: 205000 }, { code: '4200', name: 'Returns', amountPaise: -25000 }],
      expenses: [{ code: '5100', name: 'COGS', amountPaise: 140000 }, { code: '5240', name: 'Tea and snacks', amountPaise: 6000 }],
      netProfitPaise: 34000,
    });
    expect(lines.map((l) => [l.label, l.paise])).toEqual([
      ['Sales before GST', 205000], ['Goods returned', -25000], ['Cost of goods sold', -140000], ['Profit on goods', 40000],
      ['Tea and snacks', -6000], ['Profit', 34000],
    ]);
  });

  it('puts the balance sheet in plain words, with GST as one line', () => {
    const at = (code: string, balancePaise: number) => ({ code, name: code, balancePaise });
    const { has, from } = balanceLines({
      assets: [at('1010', 1000), at('1310', 90), at('1320', 90), at('1200', 0)], liabilities: [at('2310', 80)], equity: [at('3100', 1500)],
      currentPeriodNetProfitPaise: -400, totalAssetsPaise: 1180, isBalanced: true,
    });
    expect(has.map((l) => [l.label, l.paise])).toEqual([['Cash', 1000], ['GST paid on purchases', 180], ['Total', 1180]]);
    expect(from.map((l) => [l.label, l.paise])).toEqual([['GST on sales', 80], ["Owner's money put in", 1500], ['Loss so far', -400], ['Total', 1180]]);
  });

  it('adds up one line for each GST rate', () => {
    const row = (ratePercent: number, registered: boolean, taxablePaise: number) => ({ ratePercent, registered, taxablePaise, cgstPaise: 9, sgstPaise: 9, igstPaise: 0 });
    expect(gstRates([row(18, true, 100), row(18, false, 200), row(5, false, 50)])).toEqual([
      { ratePercent: 18, taxablePaise: 300, cgstPaise: 18, sgstPaise: 18, igstPaise: 0 },
      { ratePercent: 5, taxablePaise: 50, cgstPaise: 9, sgstPaise: 9, igstPaise: 0 },
    ]);
  });
});
