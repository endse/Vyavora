import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { saveWebSession } from './lib/api-client';

const session = { accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'Test Hardware' };

interface Call { method: string; path: string; body: any; key?: string }
let calls: Call[];
let customers: any[];
let saleReply: (body: any) => Response | Promise<Response>;

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, meta: {} }));
const fail = (status: number, code: string, message: string, details?: unknown) =>
  new Response(JSON.stringify({ success: false, error: { code, message, correlationId: 'c', retryable: false, details } }), { status });
const product = (n: number, name: string, sellingPricePaise: number, onHandQty = '5.000000') => ({
  id: `p${n}`, name, hsnSac: '7318', taxRatePercent: '18.0000', unitCode: 'PCS', reviewNote: null, status: 'ACTIVE',
  variants: [{ id: `v${n}`, sku: `P-${n}`, barcode: null, name: 'Standard', sellingPricePaise, purchasePricePaise: 0, priceIncludesTax: true, isActive: true, onHandQty }],
});

function reply(method: string, path: string, body: any): Response | Promise<Response> {
  if (path === '/health') return ok({ status: 'ok' });
  if (path === '/commerce/sales/quote') {
    const lines = body.lines.map((l: any) => {
      const lineTotalPaise = Math.round(Number(l.quantity) * l.unitPricePaise);
      return { ...l, lineTotalPaise, taxablePaise: lineTotalPaise, taxRatePercent: '18', belowCost: l.unitPricePaise < 5000, onHandQty: '5.000000' };
    });
    const totalPaise = lines.reduce((t: number, l: any) => t + l.lineTotalPaise, 0);
    return ok({ subtotalPaise: totalPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise, lines, warnings: [] });
  }
  if (path === '/commerce/sales' && method === 'POST') return saleReply(body);
  if (path === '/commerce/customers' && method === 'POST') {
    customers = [...customers, { id: 'c2', phone: null, gstin: null, address: null, outstandingPaise: 0, ...body }];
    return ok({ id: 'c2', ...body });
  }
  if (path === '/commerce/customers') return ok({ customers });
  if (path === '/commerce/products') return ok({ products: [product(1, 'Hammer', 9650), product(2, 'Nail box', 0)] });
  if (path === '/commerce/sales') return ok({ sales: [] });
  if (path === '/commerce/dashboard') return ok({ kpis: { receivablesPaise: 120000, payablesPaise: 0 }, today: { billCount: 1, totalPaise: 9650, cashPaise: 9650, upiPaise: 0, cardPaise: 0, bankPaise: 0, creditPaise: 0 } });
  if (path.startsWith('/commerce/sales/s9/bill.pdf')) return new Response('%PDF-1.7');
  if (path === '/commerce/sales/s9') {
    return ok({ id: 's9', invoiceNumber: 'INV-9', buyerName: null, buyerGstin: null, buyerAddress: null, saleDate: '2026-12-25', subtotalPaise: 9650, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise: 9650, creditPaise: 0, lines: [], tenders: [], returns: [] });
  }
  return fail(404, 'NOT_FOUND', `no stub for ${method} ${path}`);
}

// Node's own localStorage is off in tests, so the page gets a plain one.
const storage = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
};

beforeEach(() => {
  calls = [];
  customers = [{ id: 'c1', displayName: 'Ramesh', phone: '9876543210', gstin: null, address: null, outstandingPaise: 45000 }];
  saleReply = () => ok({ id: 's9' });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage() });
  window.scrollTo = () => {};
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body, key: (init.headers as Record<string, string>)['idempotency-key'] });
    return reply(method, path, body);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(path: string, signedIn = true) {
  window.history.replaceState(null, '', path);
  if (signedIn) saveWebSession(session);
  return render(<App />);
}
const posted = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);
const button = (name: RegExp | string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function addItem(name: string) {
  const search = await screen.findByLabelText('Search item to add');
  await waitFor(() => {
    fireEvent.change(search, { target: { value: name } });
    expect(screen.getByRole('list', { name: 'Matching items' }).textContent).toContain('in stock');
  });
  fireEvent.keyDown(search, { key: 'Enter' });
}
const saveReady = () => waitFor(() => expect(button('Save bill').disabled).toBe(false));

it('shows a plain sign-in page to someone signed out', () => {
  const { container } = open('/', false);
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
  expect(container.textContent).not.toMatch(/postgres|api|rls|backend/i);
});

it('opens on the light home page with today and the daily jobs', async () => {
  open('/');
  expect(document.documentElement.dataset.theme).toBe('light');
  expect((await screen.findAllByRole('link', { name: 'New bill' })).length).toBeGreaterThan(0);
  expect((await screen.findAllByText('₹96.50')).length).toBeGreaterThan(0);
  expect(screen.getByText('₹1,200.00')).toBeTruthy();
  expect(calls.length).toBeLessThan(6);
});

it('says when the server is not answering', async () => {
  window.history.replaceState(null, '', '/');
  saveWebSession(session);
  render(<App apiStatus="degraded" />);
  expect(await screen.findByText(/server is not answering/i)).toBeTruthy();
});

describe('new bill', () => {
  it('makes a cash bill for a walk-in customer and opens it', async () => {
    open('/bill/new');
    await addItem('ham');
    fireEvent.click(button('One more Hammer'));
    await saveReady();
    expect(screen.getByTestId('bill-total').textContent).toBe('₹193.00');
    fireEvent.click(button('Save bill'));
    expect(await screen.findByText('Bill saved.')).toBeTruthy();
    expect(window.location.pathname).toBe('/bills/s9');
    expect(posted('/commerce/sales')[0]!.body).toMatchObject({
      lines: [{ variantId: 'v1', quantity: '2.000000', unitPricePaise: 9650 }],
      tenders: [{ tenderType: 'CASH', amountPaise: 19300 }],
    });
  });

  it('asks for a price the item does not have, and warns below cost', async () => {
    open('/bill/new');
    await addItem('nail');
    const quantity = screen.getByLabelText('Quantity of Nail box');
    await waitFor(() => expect(document.activeElement).toBe(quantity));
    fireEvent.keyDown(quantity, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByLabelText('Price of Nail box'));
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByLabelText('Search item to add'));
    expect(button('Save bill').disabled).toBe(true);
    expect(screen.getByText('Enter the price of Nail box.')).toBeTruthy();
    type('Price of Nail box', '40');
    type('Quantity of Nail box', '6');
    expect(screen.getByText(/will be remembered/i)).toBeTruthy();
    expect(await screen.findByText(/below what it cost/i)).toBeTruthy();
    expect(screen.getByText(/only 5 pcs in stock/i)).toBeTruthy();
    expect(button('Save bill').disabled).toBe(false);
  });

  it('adds a new customer on the same page and gives them credit', async () => {
    open('/bill/new');
    await addItem('hammer');
    fireEvent.click(button('Credit'));
    expect(await screen.findByText(/choose the customer who will pay later/i)).toBeTruthy();
    fireEvent.click(button('Choose'));
    type('Name or phone', 'Suresh');
    fireEvent.click(button('New customer'));
    const dialog = screen.getByRole('dialog', { name: 'Add customer' });
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Suresh');
    type('Phone', '98765 43211');
    fireEvent.submit(dialog.querySelector('form')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posted('/commerce/customers')[0]!.body).toEqual({ displayName: 'Suresh', phone: '9876543211', creditLimitPaise: 0 });
    await saveReady();
    fireEvent.click(button('Save bill'));
    await screen.findByText('Bill saved.');
    expect(posted('/commerce/sales')[0]!.body).toMatchObject({ customerId: 'c2', tenders: [{ tenderType: 'CREDIT', amountPaise: 9650 }] });
  });

  it('asks for a reason when the customer is over their limit', async () => {
    saleReply = (body) => (body.creditOverrideReason ? ok({ id: 's9' }) : fail(409, 'CONFLICT', 'over', { limitPaise: 50000, outstandingPaise: 45000 }));
    open('/bill/new');
    await addItem('hammer');
    fireEvent.click(button('Choose'));
    fireEvent.click(await screen.findByRole('button', { name: /Ramesh/ }));
    fireEvent.click(button('Credit'));
    await saveReady();
    fireEvent.click(button('Save bill'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/credit limit of ₹500.00; they already owe ₹450.00/);
    type('Reason for going over the limit', 'Pays on Monday');
    fireEvent.click(button('Save bill'));
    expect(await screen.findByText('Bill saved.')).toBeTruthy();
  });

  it('keeps the bill when the reply is lost or the page is left, and saves it once', async () => {
    saleReply = () => Promise.reject(new TypeError('Failed to fetch'));
    const page = open('/bill/new');
    await addItem('hammer');
    await saveReady();
    fireEvent.click(button('Save bill'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/will not be saved twice/);
    page.unmount();
    saleReply = () => ok({ id: 's9' });
    open('/bill/new');
    expect(await screen.findByLabelText('Quantity of Hammer')).toBeTruthy();
    await saveReady();
    fireEvent.click(button('Save bill'));
    await screen.findByText('Bill saved.');
    const [first, second] = posted('/commerce/sales');
    expect(second!.key).toBe(first!.key);
    expect(second!.body).toEqual(first!.body);
  });
});
