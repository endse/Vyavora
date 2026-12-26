import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { HIDDEN_AMOUNT } from '@vyavora/contracts';
import { Refusal, fakeServer, open, press, type } from './testing';

const product = (id: string, name: string, extra: object = {}) => ({
  id, name, hsnSac: null, taxRatePercent: '18.0000', unitCode: 'PCS', reviewNote: null, status: 'ACTIVE',
  variants: [{ id: `v${id}`, sku: id, barcode: null, name: 'Standard', sellingPricePaise: 9650, purchasePricePaise: 0, priceIncludesTax: true, isActive: true, onHandQty: '4.000000', lowStockQty: null, ...extra }],
});
const figures = {
  kpis: { receivablesPaise: 120000, payablesPaise: 55500, photoBillsToCompleteCount: 2, pendingStocktakeCount: 0, runningLowCount: 1, missedPromisesCount: 1, failedRemindersCount: 1 },
  today: { date: '2026-12-26', billCount: 2, totalPaise: 20000, creditPaise: 4000 },
  moneyIn: { totalPaise: 26000, cashPaise: 17000, bankPaise: 9000 },
  dayToClose: { date: '2026-12-25', status: 'OPEN' },
};
const server = fakeServer(() => ({
  'GET /commerce/dashboard': () => figures,
  'GET /commerce/sales': () => ({ sales: [{ id: 's1', invoiceNumber: 'INV-0007', buyerName: null, customerName: 'Ramesh', saleDate: '2026-12-26', totalPaise: 10000, creditPaise: 4000 }] }),
  'GET /commerce/customers': () => ({ customers: [{ id: 'c1', displayName: 'Ramesh', phone: '9822012345', gstin: null, address: null }] }),
  'GET /commerce/suppliers': () => ({ suppliers: [] }),
  'GET /commerce/products': () => ({ products: [product('p1', 'Hammer'), product('p2', 'Ramset nail', { lowStockQty: '5.000000' })] }),
}));
const main = () => screen.getByRole('main');

describe('Today', () => {
  it('shows what was sold, what came in, the three jobs and what waits', async () => {
    open('/');
    const moneyIn = await screen.findByRole('link', { name: /^Money in/ });
    expect(moneyIn.textContent).toBe('Money in₹260.00Cash ₹170.00UPI and bank ₹90.00');
    expect(screen.getByRole('link', { name: /^Sold today/ }).textContent).toBe('Sold today₹200.002 bills₹40.00 on credit');
    const job = (name: string) => within(main()).getByRole('link', { name }).getAttribute('href');
    expect([job('New bill'), job('Receive payment'), job('Snap paper bills')]).toEqual(['/bill/new', '/payments/receive', '/paper-bills']);
    const needs = within(screen.getByRole('region', { name: 'Needs you' })).getAllByRole('link');
    expect(needs.map((l) => [l.textContent?.trim(), l.getAttribute('href')])).toEqual([
      ['2 paper bills to complete', '/paper-bills'], ['1 customer missed the promised date', '/collect'], ['1 reminder did not arrive', '/collect'], ['Yesterday is not closed yet', '/day-end/2026-12-25'], ['1 item is running low', '/products/low'],
    ]);
  });

  it('hides every amount until the eye is pressed again, also after coming back', async () => {
    const { unmount } = open('/');
    await screen.findByRole('link', { name: /^Money in/ });
    await screen.findByText('Ramesh');
    press('Hide amounts');
    expect(main().textContent).not.toMatch(/₹\d/);
    expect(main().textContent).toContain(HIDDEN_AMOUNT);
    unmount();
    open('/');
    await screen.findByRole('link', { name: /^Money in/ });
    await screen.findByText('Ramesh');
    expect(main().textContent).not.toMatch(/₹\d/);
    press('Show amounts');
    expect(main().textContent).toContain('₹260.00');
  });

  it('leaves out what this person may not see, instead of showing zero', async () => {
    server.replies['GET /commerce/dashboard'] = () => ({ kpis: { receivablesPaise: null, payablesPaise: null }, today: figures.today, moneyIn: null, dayToClose: null });
    open('/');
    await screen.findByRole('link', { name: /^Sold today/ });
    for (const text of [/Money in/, /Customers owe you/, /You owe suppliers/, /Needs you/]) expect(screen.queryByText(text)).toBeNull();
  });
});

describe('quick search', () => {
  // As new browsers do: it gives back a promise.
  beforeEach(() => {
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as never;
  });
  const box = () => screen.getByRole('combobox', { name: /Customer, supplier/ });
  const options = () => screen.queryAllByRole('option').map((o) => o.textContent);

  it('opens with Ctrl+K and goes to the chosen result with the keys', async () => {
    open('/expenses');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(options()[0]).toBe('New bill');
    type(/Customer, supplier/, 'ram');
    await waitFor(() => expect(options()).toEqual(['Ramesh9822012345', 'Ramset nail', 'RameshINV-0007 · 26 Dec']));
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[2]!.id);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(window.location.pathname).toBe('/products/p2');
    expect(screen.queryByRole('combobox', { name: /Customer, supplier/ })).toBeNull();
    // The item itself is open, and closing it leaves the list.
    expect(((await screen.findByLabelText('Item name')) as HTMLInputElement).value).toBe('Ramset nail');
    press('Cancel');
    expect(window.location.pathname).toBe('/products');
  });

  it('opens from the button, closes with Escape, and not over another window', async () => {
    open('/products/p1');
    await screen.findByRole('dialog', { name: 'Item details' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
    press('Close dialog');
    fireEvent.click(screen.getAllByRole('button', { name: 'Search' })[0]!);
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
  });

  it('says when a list did not load, and still finds the rest', async () => {
    server.replies['GET /commerce/products'] = () => new Refusal(500, 'INTERNAL', 'broken');
    open('/');
    fireEvent.keyDown(window, { key: 'K', metaKey: true });
    expect(await screen.findByText(/could not be loaded, so something may be missing/)).toBeTruthy();
    type(/Customer, supplier/, 'ramesh');
    expect(options()).toContain('Ramesh9822012345');
  });
});

describe('the stock limit of an item', () => {
  it('opens on the items running low, and saves or removes the limit', async () => {
    const sent: unknown[] = [];
    server.replies['PATCH /commerce/products/p2'] = (body) => (sent.push(body), {});
    open('/products/low');
    fireEvent.click(await screen.findByRole('button', { name: /^Ramset nail/ }));
    expect(screen.queryByRole('button', { name: /^Hammer/ })).toBeNull();
    const limit = () => screen.getByLabelText(/Tell me when stock falls to/) as HTMLInputElement;
    expect(limit().value).toBe('5');
    type(/Tell me when stock falls to/, 'lots');
    press('Save changes');
    expect(await screen.findByText(/Enter a quantity, like 10/)).toBeTruthy();
    type(/Tell me when stock falls to/, '');
    press('Save changes');
    await waitFor(() => expect(sent).toEqual([{ name: 'Ramset nail', hsnSac: '', lowStockQty: null }]));
  });
});
