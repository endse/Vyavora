import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { saveWebSession } from './lib/api-client';

const session = { accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'Test Hardware' };

interface Call { method: string; path: string; body: any; key?: string }
let calls: Call[];
let customers: any[];
let sale: any;
let paperBills: any[];
let uploadReply: () => Response | Promise<Response>;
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
  if (path.startsWith('/commerce/customers/similar')) return ok({ customers: [] });
  if (path === '/commerce/products') return ok({ products: [product(1, 'Hammer', 9650), product(2, 'Nail box', 0)] });
  if (path === '/commerce/sales') return ok({ sales: [] });
  if (path === '/commerce/dashboard') return ok({ kpis: { receivablesPaise: 120000, payablesPaise: 0, photoBillsToCompleteCount: paperBills.filter((b) => b.status === 'PENDING').length }, today: { billCount: 1, totalPaise: 9650, cashPaise: 9650, upiPaise: 0, cardPaise: 0, bankPaise: 0, creditPaise: 0 } });
  if (path.startsWith('/commerce/sales/s9/bill.pdf')) return new Response('%PDF-1.7');
  if (path === '/commerce/sales/s9/customer') {
    sale = { ...sale, customerId: body.customerId, customerName: customers.find((c) => c.id === body.customerId).displayName };
    return ok({});
  }
  if (path === '/commerce/photo-bills') {
    paperBills = [...paperBills, paperBill(`pb${paperBills.length + 1}`)];
    return ok(paperBills.at(-1));
  }
  if (path.startsWith('/commerce/photo-bills?')) {
    const status = /status=(\w+)/.exec(path)?.[1] ?? 'PENDING';
    return ok(paperBills.filter((b) => b.status === status));
  }
  const paper = /^\/commerce\/photo-bills\/(\w+)(?:\/(discard|restore))?$/.exec(path);
  if (paper) {
    if (paper[2]) paperBills = paperBills.map((b) => (b.id === paper[1] ? { ...b, status: paper[2] === 'discard' ? 'DISCARDED' : 'PENDING' } : b));
    return ok(paperBills.find((b) => b.id === paper[1]));
  }
  if (path.startsWith('/attachments?')) return ok({ attachments: [] });
  if (path === '/attachments') return uploadReply();
  if (path === '/attachments/f1' && method === 'DELETE') {
    sale = { ...sale, attachments: [] };
    return ok({});
  }
  if (path === '/attachments/f1/restore') {
    sale = { ...sale, attachments: [savedFile] };
    return ok(savedFile);
  }
  if (path === '/commerce/customers/c1') return ok({ customer: customers[0], purchases: [] });
  if (path.startsWith('/commerce/customers/c1/history')) {
    const older = path.includes('cursor=');
    const line = { type: 'BILL', date: '2026-12-25', amountPaise: 9650, paidPaise: 0, account: null, fileCount: 0 };
    return new Response(JSON.stringify({
      success: true,
      data: older
        ? [{ ...line, id: 'h1', number: 'INV-1', dueChangePaise: 45000, amountPaise: 45000, balancePaise: 45000, saleId: 's1' }]
        : [{ ...line, id: 'h2', type: 'RETURN', number: 'CN-1', dueChangePaise: -9650, balancePaise: 35350, saleId: 's9', fileCount: 0 }],
      meta: { pagination: { limit: 1, nextCursor: older ? null : 'more', hasMore: !older } },
    }));
  }
  if (path === '/commerce/sales/s9') return ok(sale);
  return fail(404, 'NOT_FOUND', `no stub for ${method} ${path}`);
}

const paperBill = (id: string, more = {}) => ({
  id, status: 'PENDING', customerId: null, customerName: null, billDate: null, paperBillNumber: null, note: null, saleId: null, fileCount: 1,
  createdAt: '2026-12-25T10:00:00.000000Z', ...more,
});
const savedFile = { id: 'f1', fileName: 'bill.pdf', mimeType: 'application/pdf', kind: 'pdf', sizeBytes: 5000, createdAt: '2026-12-25T10:00:00Z' };
const walkInSale = {
  id: 's9', invoiceNumber: 'INV-9', buyerName: null, buyerGstin: null, buyerAddress: null, customerId: null, customerName: null, canChangeCustomer: true, attachments: [] as unknown[],
  saleDate: '2026-12-25', subtotalPaise: 9650, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise: 9650, creditPaise: 0, lines: [], tenders: [], returns: [],
};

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
  sale = walkInSale;
  paperBills = [];
  uploadReply = () => {
    sale = { ...sale, attachments: [savedFile] };
    return ok(savedFile);
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage() });
  window.scrollTo = () => {};
  // jsdom has no addresses for files in memory
  Object.assign(URL, { createObjectURL: () => 'blob:photo', revokeObjectURL: () => {} });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '');
    const method = init.method ?? 'GET';
    const body = init.body ? (init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init.body))) : undefined;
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
    expect(posted('/commerce/customers')[0]!.body).toEqual({ displayName: 'Suresh', phone: '+919876543211', creditLimitPaise: 0 });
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

describe('photos and PDFs on a bill', () => {
  const pdf = () => new File(['%PDF-1.7'], 'bill.pdf', { type: 'application/pdf' });
  const choose = (...files: File[]) => fireEvent.change(screen.getByLabelText('Photos or PDFs to add'), { target: { files } });

  it('sends files chosen while billing once the bill is saved, never before', async () => {
    open('/bill/new');
    await addItem('hammer');
    choose(pdf(), new File(['<html>'], 'page.html', { type: 'text/html' }));
    expect(await screen.findByText(/waiting to be sent/i)).toBeTruthy();
    expect(screen.getByText(/only photos and PDFs/i)).toBeTruthy();
    expect(posted('/attachments')).toHaveLength(0);
    await saveReady();
    fireEvent.click(button('Save bill'));
    expect(await screen.findByRole('list', { name: 'Files on this bill' })).toBeTruthy();
    expect(posted('/attachments').map((c) => [c.body.entityType, c.body.entityId, c.body.file.name])).toEqual([['SALE', 's9', 'bill.pdf']]);
  });

  it('keeps a file that could not be sent, warns before leaving, and sends it again', async () => {
    const works = uploadReply;
    uploadReply = () => Promise.reject(new TypeError('Failed to fetch'));
    open('/bills/s9');
    await screen.findByText('Bill INV-9');
    await screen.findByText('Photos and PDFs');
    choose(pdf());
    expect((await screen.findByRole('alert')).textContent).toMatch(/1 file not sent. The bill itself is saved/);
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    uploadReply = works;
    fireEvent.click(button('Try again'));
    expect(await screen.findByRole('list', { name: 'Files on this bill' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Files being added' })).toBeNull());
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('removes a file and puts it back', async () => {
    sale = { ...walkInSale, attachments: [savedFile] };
    open('/bills/s9');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove bill.pdf' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('button', { name: 'Remove bill.pdf' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('photographed paper bills', () => {
  const photo = (name: string) => new File([`photo ${name}`], name, { type: 'image/jpeg' });

  it('makes each photo a bill of its own, and tries again without adding one twice', async () => {
    const works = uploadReply;
    uploadReply = () => Promise.reject(new TypeError('Failed to fetch'));
    open('/paper-bills');
    await screen.findByText(/No paper bills to type in/);
    fireEvent.change(screen.getByLabelText('Photos or PDFs to add'), { target: { files: [photo('a.jpg'), photo('b.jpg')] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/not sent. Keep this page open/);
    await waitFor(() => expect(posted('/attachments')).toHaveLength(2));
    uploadReply = works;
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(posted('/attachments')).toHaveLength(4));
    const made = posted('/commerce/photo-bills');
    expect(made).toHaveLength(2);
    expect(new Set(made.map((c) => c.key)).size).toBe(2);
    expect(posted('/attachments').slice(2).map((c) => [c.body.entityType, c.body.entityId])).toEqual([['PHOTO_BILL', 'pb1'], ['PHOTO_BILL', 'pb2']]);
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'To complete' })).getAllByRole('link')).toHaveLength(2));
  });

  it('is typed in with its own date, and only saved once the payment is chosen', async () => {
    paperBills = [paperBill('pb1')];
    open('/');
    fireEvent.click(await screen.findByRole('link', { name: '1 paper bill to complete' }));
    fireEvent.click(await within(await screen.findByRole('list', { name: 'To complete' })).findByRole('link'));
    await addItem('hammer');
    expect(await screen.findByText('Choose how the customer paid.')).toBeTruthy();
    expect(button('Save bill').disabled).toBe(true);
    type('Bill date', '2020-02-03');
    type('Bill number', '41');
    type('Total (₹)', '100');
    fireEvent.click(button('UPI'));
    expect(await screen.findByText(/₹3.50 less than the paper says/)).toBeTruthy();
    await saveReady();
    fireEvent.click(button('Save bill'));
    await screen.findByText('Bill saved.');
    expect(posted('/commerce/sales')[0]!.body).toMatchObject({
      photoBillId: 'pb1', paperBillNumber: '41', saleDate: '2020-02-03', tenders: [{ tenderType: 'UPI', amountPaise: 9650 }],
    });
  });

  it('opens the saved bill when it was finished on another device meanwhile', async () => {
    paperBills = [paperBill('pb1')];
    open('/paper-bills/pb1');
    await addItem('hammer');
    fireEvent.click(button('Cash'));
    saleReply = () => {
      paperBills = [paperBill('pb1', { status: 'COMPLETED', saleId: 's9' })];
      return fail(409, 'CONFLICT', 'This photo bill is completed');
    };
    await saveReady();
    fireEvent.click(button('Save bill'));
    expect((await screen.findByRole('link', { name: 'Open the bill' })).getAttribute('href')).toBe('/bills/s9');
    expect(screen.queryByRole('button', { name: 'Save bill' })).toBeNull();
  });

  it('can be removed and put back', async () => {
    paperBills = [paperBill('pb1')];
    open('/paper-bills/pb1');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from list' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show removed bills' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Put back' }));
    expect(within(await screen.findByRole('list', { name: 'To complete' })).getAllByRole('link')).toHaveLength(1);
  });
});

it('names the customer of a walk-in bill afterwards', async () => {
  open('/bills/s9');
  fireEvent.click(await screen.findByRole('button', { name: 'Add customer' }));
  fireEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: /Ramesh/ }));
  expect(await screen.findByRole('link', { name: 'Ramesh' })).toBeTruthy();
  expect(posted('/commerce/sales/s9/customer')[0]!.body).toEqual({ customerId: 'c1' });
  expect(button('Change customer')).toBeTruthy();
});

it('shows a customer the history of what they owe, older lines on request', async () => {
  open('/customers/c1');
  const list = await screen.findByRole('list', { name: 'History' });
  expect(list.textContent).toMatch(/Return CN-1.*Taken off what they owe.*₹96.50.*Owes ₹353.50/);
  fireEvent.click(button('Show older'));
  await waitFor(() => expect(list.textContent).toMatch(/Bill INV-1.*On credit.*Owes ₹450.00/));
  expect(within(list).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/bills/s9', '/bills/s1']);
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
});
