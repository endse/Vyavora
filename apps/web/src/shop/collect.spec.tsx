import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CollectRow, ContactSettings, Statement } from '@vyavora/contracts';
import { button, fakeServer, open, press, type } from './testing';

const party = { gstin: null, address: null, email: null, creditTermsDays: null };
const ramesh = { ...party, id: 'c1', customerNumber: 1, displayName: 'Ramesh Kumar', phone: '+919876500001', outstandingPaise: 50000, creditTermsDays: 15 };
const other = { ...party, id: 'c2', customerNumber: 2, displayName: 'Ramesh Kumar', phone: null, outstandingPaise: 0 };
const row = (extra: Partial<CollectRow>): CollectRow => ({
  customerId: 'c1', customerNumber: 1, name: 'Ramesh Kumar', phone: '+919876500001', duePaise: 50000, latePaise: 20000, daysLate: 12, nextDate: '2099-01-05', group: 'LATE', promise: null, ...extra,
});
const settings: ContactSettings = {
  customerId: 'c1', remindersOn: false, language: 'EN',
  channels: [
    { channel: 'WHATSAPP', contact: '+919876500001', allowed: false, changedAt: null, how: null, askAgain: false },
    { channel: 'SMS', contact: '+919876500001', allowed: false, changedAt: null, how: null, askAgain: false },
    { channel: 'EMAIL', contact: null, allowed: false, changedAt: null, how: null, askAgain: false },
  ],
};
const statement: Statement = {
  who: 'CUSTOMER', partyId: 'c1', name: 'Ramesh Kumar', customerNumber: 1, phone: '+919876500001', from: '2026-12-01', to: '2026-12-26', openingPaise: 10000, closingPaise: 50000,
  lines: [
    { date: '2026-12-05', title: 'Bill INV-1', note: 'On credit', addedPaise: 60000, takenPaise: 0, balancePaise: 70000 },
    { date: '2026-12-09', title: 'Payment received', note: '', addedPaise: 0, takenPaise: 20000, balancePaise: 50000 },
  ],
};
const product = {
  id: 'p1', name: 'Hammer', hsnSac: null, taxRatePercent: '18.0000', unitCode: 'PCS', reviewNote: null, status: 'ACTIVE',
  variants: [{ id: 'v1', sku: 'p1', barcode: null, name: 'Standard', sellingPricePaise: 10000, purchasePricePaise: 0, priceIncludesTax: true, isActive: true, onHandQty: '4.000000', lowStockQty: null }],
};
const server = fakeServer(() => ({
  'GET /commerce/books/collect': () => ({
    asOf: '2026-12-26', totalPaise: 90000, toCollectCount: 1,
    rows: [row({}), row({ customerId: 'c3', customerNumber: 3, name: 'Asha', phone: null, duePaise: 40000, latePaise: 0, daysLate: 0, group: 'PROMISED', promise: { id: 'x', promisedOn: '2099-01-02', amountPaise: 40000, note: 'After salary', state: 'WAITING' } })],
  }),
  'GET /commerce/customers': () => ({ customers: [ramesh, other] }),
  'GET /commerce/customers/c1': () => ({ customer: ramesh }),
  'GET /commerce/customers/c1/promise': () => ({ promise: null }),
  'GET /commerce/customers/c1/contact-settings': () => settings,
  'GET /commerce/customers/c1/history?limit=30': () => [],
  'GET /commerce/products': () => ({ products: [product] }),
}));
const put = (path: string) => server.calls.filter((c) => c.method === 'PUT' && c.path === path).map((c) => c.body);

describe('Collect dues', () => {
  it('groups who to ask, with a way to call, receive and see the statement', async () => {
    open('/collect');
    const late = await screen.findByRole('region', { name: 'Late' });
    expect(within(late).getByText('C-0001 · 98765 00001')).toBeTruthy();
    expect(within(late).getByText('12 days late')).toBeTruthy();
    expect(within(late).getByText('₹200.00 late')).toBeTruthy();
    const link = (name: string) => within(late).getByRole('link', { name }).getAttribute('href');
    expect([link('Call'), link('Receive payment'), link('Statement')]).toEqual(['tel:+919876500001', '/payments/receive/c1', '/customers/c1/statement']);
    const promised = screen.getByRole('region', { name: 'Promised' });
    expect(within(promised).getByText('Promised for 02/01/2099')).toBeTruthy();
    expect(within(promised).queryByRole('link', { name: 'Call' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Later' })).toBeNull();
  });

  it('records a promised date, and refuses more than is owed', async () => {
    server.replies['PUT /commerce/customers/c1/promise'] = () => ({ promise: null });
    open('/collect');
    fireEvent.click(await screen.findByRole('button', { name: 'Set a date' }));
    type('Date they promised', '2099-01-10');
    type('Amount (₹)', '600');
    press('Save date');
    expect(await screen.findByText(/They owe ₹500.00/)).toBeTruthy();
    type('Amount (₹)', '300');
    press('Save date');
    await waitFor(() => expect(put('/commerce/customers/c1/promise')).toEqual([{ promisedOn: '2099-01-10', amountPaise: 30000 }]));
    await waitFor(() => expect(server.calls.filter((c) => c.path === '/commerce/books/collect')).toHaveLength(2));
  });
});

describe('a customer', () => {
  it('is found by number, and two with one name are told apart', async () => {
    open('/customers');
    await screen.findByText('C-0001 · 98765 00001');
    expect(screen.getByText('C-0002 · No phone number')).toBeTruthy();
    type('Search by name, phone or number', 'c-2');
    expect(screen.queryByText('C-0001 · 98765 00001')).toBeNull();
    expect(screen.getByText('C-0002 · No phone number')).toBeTruthy();
  });

  it('is not added twice without asking', async () => {
    server.replies['GET /commerce/customers/similar?name=Ramesh'] = () => ({ customers: [ramesh] });
    server.replies['POST /commerce/customers'] = () => ({ ...ramesh, id: 'c9', customerNumber: 9 });
    open('/customers/new');
    type('Name', 'Ramesh');
    type('Usual days to pay', '15');
    press('Add customer');
    expect(await screen.findByText('Is this the same person?')).toBeTruthy();
    expect(server.sent('/commerce/customers')).toHaveLength(0);
    expect(button('Use Ramesh Kumar, C-0001')).toBeTruthy();
    press(/^No, add Ramesh/);
    await waitFor(() => expect(server.sent('/commerce/customers').map((c) => c.body)).toEqual([{ displayName: 'Ramesh', creditLimitPaise: 0, creditTermsDays: 15 }]));
  });

  it('gets reminders only after saying yes, and how', async () => {
    server.replies['PUT /commerce/customers/c1/contact-settings'] = () => settings;
    open('/customers/c1');
    const remind = (await screen.findByLabelText(/^Remind this customer/)) as HTMLInputElement;
    expect(remind.disabled).toBe(true);
    expect((screen.getByLabelText(/^Email Add|^Email.*first/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^SMS/));
    press('Try SMS earlier');
    fireEvent.click(remind);
    press('Save reminder settings');
    expect(await screen.findByText('Choose how they agreed.')).toBeTruthy();
    type('How did they agree?', 'IN_PERSON');
    press('Save reminder settings');
    await waitFor(() =>
      expect(put('/commerce/customers/c1/contact-settings')).toEqual([
        { remindersOn: true, channelOrder: ['SMS', 'WHATSAPP', 'EMAIL'], language: 'EN', allowed: { WHATSAPP: false, SMS: true, EMAIL: false }, how: 'IN_PERSON' },
      ]),
    );
  });

  it('has a statement that ends in what they owe', async () => {
    const real = server.replies;
    server.replies = new Proxy(real, { get: (t, k: string) => (k.startsWith('GET /commerce/customers/c1/statement?') ? () => statement : t[k]) });
    open('/customers/c1/statement');
    expect((await screen.findByTestId('statement-balance')).textContent).toBe('₹500.00');
    expect(screen.getAllByRole('row').map((r) => r.lastElementChild?.textContent)).toEqual(['Balance', '₹100.00', '₹700.00', '₹500.00', '₹500.00']);
  });
});

it('fills the pay-by date from the usual days, only on a credit bill', async () => {
  server.replies['POST /commerce/sales/quote'] = () => ({ subtotalPaise: 8475, cgstPaise: 762, sgstPaise: 763, igstPaise: 0, totalPaise: 10000, lines: [], warnings: [] });
  server.replies['POST /commerce/sales'] = () => ({ id: 's1' });
  open('/bill/new');
  type('Search item to add', 'ham');
  fireEvent.click(await screen.findByRole('button', { name: /^Hammer/ }));
  press('Choose');
  type('Name or phone', 'c-1');
  fireEvent.click(await screen.findByRole('button', { name: /^Ramesh Kumar/ }));
  expect(screen.queryByLabelText('Pay by')).toBeNull();
  press('Credit');
  const payBy = screen.getByLabelText('Pay by') as HTMLInputElement;
  const days = (Date.parse(payBy.value) - Date.parse(payBy.min)) / 86_400_000;
  expect(days).toBe(15);
  type('Pay by', '2099-02-01');
  await waitFor(() => expect(button('Save bill').disabled).toBe(false));
  press('Save bill');
  await waitFor(() => expect(server.sent('/commerce/sales')[0]?.body).toMatchObject({ customerId: 'c1', dueDate: '2099-02-01' }));
});
