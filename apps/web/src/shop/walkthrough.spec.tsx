import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { DAY_ROWS, GUIDES, HELP_WORDS, walkOf, wordsFor, type GuideId } from '@vyavora/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayIst } from '../lib/dates';
import { fakeServer, open, press, type } from './testing';

const item = {
  id: 'p1', name: 'LED bulb 9W', hsnSac: null, taxRatePercent: '18.0000', unitCode: 'PCS', reviewNote: null, status: 'ACTIVE',
  variants: [{ id: 'v1', sku: 'p1', barcode: null, name: 'Standard', sellingPricePaise: 12000, purchasePricePaise: 0, priceIncludesTax: true, isActive: true, onHandQty: '4.000000', lowStockQty: null }],
};
const party = { id: 'c1', displayName: 'Ramesh', phone: '9822012345', gstin: null, address: null, outstandingPaise: 200000 };
const drawer = { ...Object.fromEntries(DAY_ROWS.map((r) => [r, 0])), end: 620000 };
const day = (status: string) => ({
  date: todayIst(), status, changes: [], saved: status === 'DONE' ? { version: 1, countedPaise: 620000, expectedPaise: 620000, differencePaise: 0, note: null } : null,
  figures: { cash: drawer, bank: drawer, bills: { count: 0, cashPaise: 0, upiPaise: 0, otherPaise: 0, creditPaise: 0, totalPaise: 0, returnsPaise: 0 } },
});
const today = todayIst();
let status = 'OPEN';
const server = fakeServer(() => ({
  [`GET /commerce/books/day-end?date=${today}`]: () => day(status),
  'GET /commerce/dashboard': () => ({ kpis: {}, today: { date: '2026-12-26', billCount: 0, totalPaise: 0, creditPaise: 0 }, moneyIn: null, dayToClose: null }),
  'GET /commerce/sales': () => ({ sales: [] }),
  'GET /commerce/products': () => ({ products: [item] }),
  'GET /commerce/customers': () => ({ customers: [party] }),
  'GET /commerce/suppliers': () => ({ suppliers: [party] }),
  'GET /commerce/books/expense-types': () => ({ types: [{ id: 'rent', name: 'Rent' }] }),
  'GET /commerce/photo-bills?limit=100': () => [{ id: 'b1', createdAt: '2026-12-26T05:00:00Z', fileCount: 1, customerName: null, paperBillNumber: null }],
}));

const card = () => screen.queryByRole('region', { name: HELP_WORDS.showMe });
const words = () => card()?.querySelector('p + p')?.textContent;
const said = (id: GuideId, at: number) => wordsFor(walkOf(id)!.steps[at]!.say, 'web');
const next = () => fireEvent.click(within(card()!).getByRole('button', { name: HELP_WORDS.next }));
/** Starts it from its help page, as a person would. */
const show = (id: GuideId) => {
  const page = open(`/help/${id}`);
  press(HELP_WORDS.showMe);
  return page;
};

beforeEach(() => {
  status = 'OPEN';
  // This page is never really drawn, so every control says it has a size.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 200, 40));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the walkthroughs', () => {
  it.each(GUIDES.filter((g) => g.walk).map((g) => g.id))('%s finds every control of its steps on the real page', async (id) => {
    show(id);
    // The items of a bill are there only once one is added.
    const skip = id === 'new-bill' ? ['bill-lines'] : [];
    for (const { spot } of walkOf(id)!.steps) if (!skip.includes(spot)) await waitFor(() => expect(document.querySelector(`[data-guide="${spot}"]`), spot).toBeTruthy());
    expect(words()).toBe(said(id, 0));
    expect(await screen.findByTestId('walk-light')).toBeTruthy();
  });

  it('move on when an item is added and a payment is chosen, and never send anything', async () => {
    show('new-bill');
    expect(window.location.pathname).toBe('/bill/new');
    type('Search item to add', 'led');
    fireEvent.click(await screen.findByRole('button', { name: /^LED bulb 9W/ }));
    await waitFor(() => expect(words()).toBe(said('new-bill', 1)));
    next();
    next();
    press('UPI');
    await waitFor(() => expect(words()).toBe(said('new-bill', 4)));
    fireEvent.click(within(card()!).getByRole('button', { name: HELP_WORDS.back }));
    expect(words()).toBe(said('new-bill', 3));
    next();
    // What was chosen before the step began does not push it on.
    fireEvent.click(within(card()!).getByRole('button', { name: HELP_WORDS.done }));
    expect(card()).toBeNull();
    expect(server.calls.filter((c) => c.method !== 'GET' && !c.path.endsWith('/quote'))).toEqual([]);
    expect(screen.getByLabelText('Quantity of LED bulb 9W')).toBeTruthy();
  });

  it('start over a half-typed page without losing it, and the ? closes', async () => {
    open('/products/new');
    type('Item name', 'Hamm');
    press(HELP_WORDS.button);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Add an item/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: HELP_WORDS.showMe }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(words()).toBe(said('add-item', 0));
    expect((screen.getByLabelText('Item name') as HTMLInputElement).value).toBe('Hamm');
  });

  it('end when the page is left, and with Escape, but not while a window is open', async () => {
    show('new-bill');
    press(HELP_WORDS.button);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card()).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(card()).toBeNull();
    cleanup();
    show('receive-payment');
    expect(card()).toBeTruthy();
    fireEvent.click(screen.getAllByRole('link', { name: 'Stock' })[0]!);
    expect(card()).toBeNull();
  });

  it('show the drawn picture when a control is not there, and end when the day is closed', async () => {
    status = 'DONE';
    server.replies['POST /commerce/books/day-end'] = () => ((status = 'DONE'), {});
    const closed = show('day-end');
    next();
    await waitFor(() => expect(card()!.querySelector('[aria-hidden]:not(svg)')).toBeTruthy());
    expect(screen.queryByTestId('walk-light')).toBeNull();
    closed.unmount();
    status = 'OPEN';
    show('day-end');
    fireEvent.change(await screen.findByLabelText('Cash counted in the drawer (₹)'), { target: { value: '6200' } });
    expect(card()).toBeTruthy();
    press('Close the day');
    await waitFor(() => expect(card()).toBeNull());
    expect(await screen.findByTestId('closed')).toBeTruthy();
  });

  it('offer the tour once: either answer removes it for good', async () => {
    const first = open('/');
    press(HELP_WORDS.notNow);
    expect(screen.queryByRole('region', { name: HELP_WORDS.offer })).toBeNull();
    first.unmount();
    const second = open('/');
    expect(screen.queryByRole('region', { name: HELP_WORDS.offer })).toBeNull();
    window.localStorage.removeItem('vyavora_tour');
    second.unmount();
    const third = open('/');
    press(HELP_WORDS.showMe);
    expect(words()).toBe(said('tour', 0));
    expect(screen.queryByRole('region', { name: HELP_WORDS.offer })).toBeNull();
    third.unmount();
    open('/');
    expect(card()).toBeNull();
    expect(screen.queryByRole('region', { name: HELP_WORDS.offer })).toBeNull();
    await act(async () => {});
  });
});
