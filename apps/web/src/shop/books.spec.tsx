import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { dayBefore, periodDates } from '@vyavora/contracts';
import { todayIst } from '../lib/dates';
import { Refusal, button, fakeServer, open, pickSupplier, press, type } from './testing';

const today = todayIst();
const month = periodDates('MONTH', today);
const days = (range = { from: today, to: today }) => `from=${range.from}&to=${range.to}`;
const suppliers = [
  { id: 's1', displayName: 'Fast Transport', phone: null, gstin: '08AAPFU0939F1ZL', address: null, outstandingPaise: 0 },
  { id: 's2', displayName: 'Verma Repairs', phone: null, gstin: null, address: null, outstandingPaise: 0 },
];
const side = (startPaise: number, endPaise: number) => ({ startPaise, inPaise: 0, outPaise: startPaise - endPaise, endPaise });
const entry = {
  id: 'e1', date: today, type: 'EXPENSE', title: 'Tea and snacks', number: 'EXP-1', note: null, cashPaise: -6000, bankPaise: 0,
  cancelled: null, isCancellation: false, canCancel: true, moveKind: null, saleId: null,
};
const book = { from: today, to: today, cash: side(500000, 100000), bank: side(4000000, 4000000), entries: [entry] };
const expense = {
  id: 'x1', entryId: 'e1', number: 'EXP-1', date: today, typeName: 'Tea and snacks', note: null, supplierName: null, mode: 'CASH',
  amountPaise: 6000, taxPaise: 0, duePaise: 0, cancelled: null as string | null,
};
const noMoney = { start: 0, sales: 0, received: 0, refunds: 0, suppliers: 0, expenses: 0, toBank: 0, fromBank: 0, ownerTook: 0, ownerAdded: 0, other: 0, end: 0 };
const dayEnd = {
  date: today, status: 'OPEN', saved: null as object | null, changes: [] as object[],
  figures: {
    cash: { ...noMoney, start: 500000, sales: 97500, end: 212000 }, bank: { ...noMoney, end: 4346900 },
    bills: { count: 3, totalPaise: 238000, cashPaise: 97500, upiPaise: 90500, otherPaise: 0, creditPaise: 50000, returnsPaise: 29500 },
  },
};
const opening = { asOf: null as string | null, cashPaise: 0, bankPaise: 0, customers: [] as object[], suppliers: [] as object[], stockPaise: 500000, ownerPaise: 500000 };

const twoWeeksAgo = Array.from({ length: 13 }).reduce<string>((day) => dayBefore(day), today);
const server = fakeServer(() => ({
  'GET /commerce/suppliers': () => ({ suppliers }),
  'GET /commerce/customers': () => ({ customers: [{ id: 'c1', displayName: 'Ramesh', phone: null, gstin: null, address: null, outstandingPaise: 0 }] }),
  'GET /commerce/books/expense-types': () => ({ types: [{ id: 't1', name: 'Tea and snacks' }, { id: 't2', name: 'Transport' }] }),
  [`GET /commerce/books/money?${days()}`]: () => book,
  [`GET /commerce/books/expenses?${days(month)}`]: () => ({ ...month, totalPaise: 6000, byType: [{ name: 'Tea and snacks', amountPaise: 6000 }], expenses: [expense] }),
  'POST /commerce/books/expenses': () => ({ id: 'x1' }),
  'POST /commerce/books/money/moves': () => ({ id: 'm1' }),
  'POST /commerce/books/entries/e1/cancel': () => ({ id: 'e2' }),
  'GET /commerce/books/opening': () => opening,
  'POST /commerce/books/opening': () => opening,
  [`GET /commerce/books/day-end?date=${today}`]: () => dayEnd,
  [`GET /commerce/books/day-ends?${days({ from: twoWeeksAgo, to: today })}`]: () => ({ days: [{ date: today, status: 'OPEN', billCount: 3, billsPaise: 238000, expectedPaise: 212000, countedPaise: null, differencePaise: null }] }),
}));
const { sent } = server;

it('saves an expense, warning when the drawer holds less, and asks before a second one the same', async () => {
  server.replies['POST /commerce/books/expenses'] = (body) =>
    body.confirmDuplicate ? { id: 'x2' } : new Refusal(409, 'CONFLICT', 'This looks like expense EXP-1', { expenseNumber: 'EXP-1' });
  open('/expenses/new');
  await screen.findByRole('button', { name: 'Tea and snacks' });
  press('Save expense');
  expect(screen.getByRole('alert').textContent).toBe('Choose what it was for.');
  press('Tea and snacks');
  type(/Amount/, '1200');
  expect(await screen.findByText(/The app shows only ₹1,000.00 in the cash drawer/)).toBeTruthy();
  press('Bank');
  expect(screen.queryByText(/The app shows only/)).toBeNull();
  press('Save expense');
  expect(await screen.findByText(/already saved for this day \(EXP-1\)/)).toBeTruthy();
  press('Yes, save another');
  await waitFor(() => expect(window.location.pathname).toBe('/expenses'));
  expect(sent('/commerce/books/expenses').map((c) => c.body)).toEqual([
    { typeId: 't1', date: today, amountPaise: 120000, mode: 'BANK', confirmDuplicate: false },
    { typeId: 't1', date: today, amountPaise: 120000, mode: 'BANK', confirmDuplicate: true },
  ]);
});

it('claims GST on an expense only from someone with a GST number', async () => {
  open('/expenses/new');
  fireEvent.click(await screen.findByRole('button', { name: 'Transport' }));
  type(/Amount/, '236');
  press('UPI');
  press('Yes, with GST');
  await pickSupplier('Verma Repairs');
  expect(screen.getByText(/has no GST number yet/)).toBeTruthy();
  press('Save expense');
  expect(screen.getByRole('alert').textContent).toContain('Add the GST number of Verma Repairs');
  press('Change');
  await pickSupplier('Fast Transport');
  press('Save expense');
  await waitFor(() => expect(sent('/commerce/books/expenses')).toHaveLength(1));
  expect(sent('/commerce/books/expenses')[0]!.body).toMatchObject({ supplierId: 's1', taxRatePercent: '18.0000', mode: 'UPI', amountPaise: 23600 });
});

it('cancels a wrong entry only with a reason, and keeps it in the list', async () => {
  open('/expenses');
  expect((await screen.findByTestId('expense-total')).textContent).toBe('₹60.00');
  press('Cancel Tea and snacks ₹60.00');
  press('Yes, cancel it');
  expect(screen.getByRole('alert').textContent).toBe('Write the reason.');
  type('Reason', 'Entered twice');
  server.replies[`GET /commerce/books/expenses?${days(month)}`] = () => ({ ...month, totalPaise: 0, byType: [], expenses: [{ ...expense, cancelled: 'Entered twice' }] });
  press('Yes, cancel it');
  expect(await screen.findByText('Cancelled: Entered twice')).toBeTruthy();
  expect(screen.getByTestId('expense-total').textContent).toBe('₹0.00');
  expect(screen.queryByRole('button', { name: /^Cancel Tea/ })).toBeNull();
  expect(sent('/commerce/books/entries/e1/cancel')[0]!.body).toEqual({ reason: 'Entered twice' });
});

it('shows the cash and bank book and moves money', async () => {
  open('/money');
  expect((await screen.findByLabelText('Cash drawer')).textContent).toContain('Now₹1,000.00');
  press('Bank and UPI');
  expect(screen.getByText('No money moved in these days.')).toBeTruthy();
  fireEvent.click(screen.getByRole('link', { name: /Move money/ }));
  type(/Amount/, '500');
  press('Cash taken from bank');
  expect(screen.queryByRole('group', { name: 'Cash or bank' })).toBeNull();
  press('Owner took money');
  press('Bank or UPI');
  press('Save');
  await waitFor(() => expect(window.location.pathname).toBe('/money'));
  expect(sent('/commerce/books/money/moves')[0]!.body).toEqual({ kind: 'OWNER_TOOK', place: 'BANK', date: today, amountPaise: 50000 });
});

it('enters an old due with its date, and will not enter the same person twice', async () => {
  open('/opening');
  fireEvent.click(await screen.findByRole('button', { name: 'Add customer' }));
  fireEvent.change(await screen.findByLabelText('Search customer by name or phone'), { target: { value: 'Ramesh' } });
  fireEvent.click(await screen.findByRole('button', { name: /^Ramesh/ }));
  type(/Amount/, '1500');
  type(/Due since/, '2026-10-01');
  server.replies['GET /commerce/books/opening'] = () => ({ ...opening, asOf: today, customers: [{ partyId: 'c1', name: 'Ramesh', amountPaise: 150000, paidAhead: false, dueSince: '2026-10-01' }] });
  press('Save');
  expect(await screen.findByText('Due since 1 Oct 2026')).toBeTruthy();
  expect(sent('/commerce/books/opening')[0]!.body).toEqual({ asOf: today, kind: 'CUSTOMER', partyId: 'c1', amountPaise: 150000, paidAhead: false, dueSince: '2026-10-01' });
  press('Add customer');
  fireEvent.change(await screen.findByLabelText('Search customer by name or phone'), { target: { value: 'Ramesh' } });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^Ramesh/ })).toHaveLength(1));
  press(/^Ramesh/);
  type(/Amount/, '10');
  press('Save');
  expect(screen.getByRole('alert').textContent).toContain('already in the list');
});

it('closes the day, recording a difference only after a yes', async () => {
  server.replies['POST /commerce/books/day-end'] = () => ({});
  open('/day-end');
  expect((await screen.findByLabelText('Cash drawer')).textContent).toContain('Should be in the drawer₹2,120.00');
  press('Close the day');
  expect(screen.getByRole('alert').textContent).toContain('If it is empty, enter 0');
  type(/Cash counted/, '2110');
  expect(screen.getByTestId('difference').textContent).toBe('₹10.00 short');
  press('Close the day');
  expect(sent('/commerce/books/day-end')).toHaveLength(0);
  server.replies[`GET /commerce/books/day-end?date=${today}`] = () => ({ ...dayEnd, status: 'DONE', saved: { version: 1, expectedPaise: 212000, countedPaise: 211000, differencePaise: -1000, note: null, savedAt: '' } });
  press('Yes, record it and close');
  expect((await screen.findByTestId('closed')).textContent).toContain('₹2,110.00, ₹10.00 short');
  expect(sent('/commerce/books/day-end')[0]!.body).toEqual({ date: today, countedPaise: 211000, expectedPaise: 212000, confirmDifference: true });
});

it('says what changed after a day was closed', async () => {
  server.replies[`GET /commerce/books/day-end?date=${today}`] = () => ({
    ...dayEnd, status: 'CHANGED', saved: { version: 1, expectedPaise: 212000, countedPaise: 212000, differencePaise: 0, note: null, savedAt: '' },
    changes: [{ label: 'Cash: expenses', was: 0, now: -6000, isMoney: true }, { label: 'Number of bills', was: 2, now: 3, isMoney: false }],
  });
  open('/day-end');
  expect(await screen.findByText('Cash: expenses: was ₹0.00, now -₹60.00')).toBeTruthy();
  expect(screen.getByText('Number of bills: was 2, now 3')).toBeTruthy();
  expect(button('Close the day')).toBeTruthy();
});

it('shows profit and GST, and downloads the Excel file for the chosen days', async () => {
  const gst = (taxablePaise: number, half: number) => ({ taxablePaise, cgstPaise: half, sgstPaise: half, igstPaise: 0 });
  server.replies[`GET /reports/profit-loss?${days(month)}`] = () => ({ income: [{ code: '4100', name: 'Sales', amountPaise: 205000 }], expenses: [{ code: '5100', name: 'COGS', amountPaise: 240000 }], netProfitPaise: -35000 });
  server.replies[`GET /commerce/books/gst?${days(month)}`] = () => ({
    ...month, differencePaise: -11100,
    sales: { byRate: [{ ratePercent: 18, registered: false, ...gst(150000, 13500) }], byHsn: [], total: gst(180000, 14250) },
    purchases: { byRate: [], byHsn: [], total: gst(220000, 19800) },
  });
  const page = open('/reports/profit');
  expect((await screen.findByLabelText('Profit')).textContent).toMatch(/Cost of goods sold-₹2,400.00.*Loss-₹350.00/);
  page.unmount();
  const gstPage = open('/reports/gst');
  const sales = await screen.findByRole('table', { name: 'GST on sales, less returns' });
  expect(within(sales).getByText('18%').closest('tr')!.textContent).toBe('18%₹1,500.00₹135.00₹135.00₹0.00₹270.00');
  expect(screen.getByText('More paid than collected').nextSibling!.textContent).toBe('₹111.00');
  gstPage.unmount();

  const last = periodDates('LAST_MONTH', today);
  server.replies[`GET /commerce/books/books.xlsx?${days(last)}`] = () => 'file';
  URL.createObjectURL = vi.fn(() => 'blob:x');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  open('/reports');
  fireEvent.click(await screen.findByRole('button', { name: /Download Excel file/ }));
  await waitFor(() => expect(click).toHaveBeenCalled());
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(`Books ${last.from} to ${last.to}.xlsx`);
  click.mockRestore();
});
