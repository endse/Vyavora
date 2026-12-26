import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { button, fakeServer, open, press } from './testing';

const line = (id: string, account: string, debitPaise: number, creditPaise: number) => ({ id, account, debitPaise, creditPaise });
const billEntries = [
  { id: 'j1', entryNumber: 'JE-1', entryDate: '2026-12-25', description: 'POS sale INV-0007', sourceType: 'SALE', lines: [line('a', 'Cash', 11800, 0), line('b', 'Sales Revenue', 0, 10000), line('c', 'Output CGST', 0, 900), line('d', 'Output SGST', 0, 900)] },
  { id: 'j2', entryNumber: 'JE-2', entryDate: '2026-12-25', description: 'Cost', sourceType: 'SALE_COGS', lines: [line('e', 'Cost of Goods Sold', 8000, 0), line('f', 'Inventory', 0, 8000)] },
];
const paid = [{ id: 'j3', entryNumber: 'JE-3', entryDate: '2026-12-26', description: 'x', sourceType: 'AR_RECEIPT', lines: [line('g', 'Bank', 4000, 0), line('h', 'Accounts Receivable', 0, 4000)] }];
const bill = {
  id: 's1', invoiceNumber: 'INV-0007', buyerName: 'Ramesh', customerName: 'Ramesh', customerId: 'c1', canChangeCustomer: false, saleDate: '2026-12-25', attachments: [],
  buyerGstin: null, buyerAddress: null, subtotalPaise: 10000, cgstPaise: 900, sgstPaise: 900, igstPaise: 0, totalPaise: 11800, creditPaise: 0, description: null,
  lines: [], tenders: [], returns: [],
};
const history = { type: 'PAYMENT', date: '2026-12-26', number: 'R-1', amountPaise: 4000, dueChangePaise: -4000, balancePaise: 0, paidPaise: null, saleId: null, account: 'Bank', fileCount: 0 };
const server = fakeServer(() => ({
  'GET /commerce/sales/s1': () => bill,
  'GET /commerce/customers/c1': () => ({ customer: { id: 'c1', displayName: 'Ramesh', phone: null, gstin: null, address: null, outstandingPaise: 0 } }),
  'GET /commerce/customers/c1/history?limit=30': () => [{ ...history, id: 'd1' }, { ...history, id: 'd2', type: 'BILL', saleId: 's1', number: 'INV-0007' }],
  'GET /accounting/documents/sale/s1/entries': () => billEntries,
  'GET /accounting/documents/payment/d1/entries': () => paid,
  'GET /commerce/dashboard': () => ({ kpis: {}, today: { date: '2026-12-26', billCount: 2, totalPaise: 166550, creditPaise: 0 }, moneyIn: null, dayToClose: null }),
  'GET /commerce/sales': () => ({ sales: [] }),
}));
const asked = (path: string) => server.calls.filter((c) => c.path === path).length;
const rows = (entry: HTMLElement) => within(entry).getAllByRole('row').map((r) => Array.from(r.children, (c) => c.textContent));

describe('Show accounts', () => {
  it('opens the entries behind a bill, and asks for them only then', async () => {
    open('/bills/s1');
    await screen.findByText('Bill INV-0007');
    const show = await screen.findByRole('button', { name: 'Show accounts' });
    expect(show.getAttribute('aria-expanded')).toBe('false');
    expect(asked('/accounting/documents/sale/s1/entries')).toBe(0);
    fireEvent.click(show);
    const first = await screen.findByRole('article', { name: 'JE-1' });
    expect(within(first).getByText('Bill')).toBeTruthy();
    expect(rows(first)).toEqual([
      ['Account', 'Debit', 'Credit'], ['Cash', '₹118.00', ''], ['Sales Revenue', '', '₹100.00'], ['Output CGST', '', '₹9.00'], ['Output SGST', '', '₹9.00'], ['Total', '₹118.00', '₹118.00'],
    ]);
    expect(within(screen.getByRole('article', { name: 'JE-2' })).getByText('Cost of the goods sold')).toBeTruthy();
    expect(button('Hide accounts').getAttribute('aria-expanded')).toBe('true');
    press('Hide accounts');
    expect(screen.queryByRole('article')).toBeNull();
  });

  it("opens a payment's entries beneath it, and a bill in the history still opens the bill", async () => {
    open('/customers/c1');
    fireEvent.click(await screen.findByRole('button', { name: /^Payment received/ }));
    expect(rows(await screen.findByRole('article', { name: 'JE-3' }))[1]).toEqual(['Bank', '₹40.00', '']);
    expect(screen.getByRole('link', { name: /^Bill INV-0007/ }).getAttribute('href')).toBe('/bills/s1');
  });

  it('says so when they cannot be loaded, and tries again', async () => {
    const path = 'GET /accounting/documents/sale/s1/entries';
    const works = server.replies[path]!;
    delete server.replies[path];
    open('/bills/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Show accounts' }));
    // The bill's PDF has no answer here either, and may say so first.
    const alert = await waitFor(() => screen.getAllByRole('alert').find((a) => a.textContent?.includes(path)) ?? Promise.reject(new Error('not said yet')));
    server.replies[path] = works;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article', { name: 'JE-1' })).toBeTruthy();
  });
});

describe('small touches', () => {
  const movement = (reduce: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }));
  const sold = async () => (await screen.findByRole('link', { name: /^Sold today/ })).textContent;

  it('greets, and draws a picture on an empty list', async () => {
    open('/');
    expect(await screen.findByText(/^Good (morning|afternoon|evening) · \d+ \w+/)).toBeTruthy();
    const empty = (await screen.findByText(/^No bills yet/)).parentElement!;
    expect(empty.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('counts a total up to the exact amount once, and not again on coming back', async () => {
    movement(false);
    server.replies['GET /commerce/dashboard'] = () => ({ kpis: {}, today: { date: '2026-12-26', billCount: 2, totalPaise: 345675, creditPaise: 0 }, moneyIn: null, dayToClose: null });
    // Every amount that was on the page, however slow the computer is.
    const seen: string[] = [];
    const watch = new MutationObserver(() => {
      const text = screen.queryByRole('link', { name: /^Sold today/ })?.textContent;
      if (text) seen.push(text);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    const page = open('/');
    await waitFor(async () => expect(await sold()).toContain('₹3,456.75'), { timeout: 10000 });
    watch.disconnect();
    expect(seen[0]).not.toContain('₹3,456.75');
    page.unmount();
    open('/');
    expect(await sold()).toContain('₹3,456.75');
  }, 15000);

  it('shows the amount at once when the device is set to move less', async () => {
    movement(true);
    server.replies['GET /commerce/dashboard'] = () => ({ kpis: {}, today: { date: '2026-12-26', billCount: 3, totalPaise: 200000, creditPaise: 0 }, moneyIn: null, dayToClose: null });
    open('/');
    expect(await sold()).toContain('₹2,000.00');
  });
});
