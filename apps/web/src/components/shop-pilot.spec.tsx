import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessDetailsForm } from './business-details-form';
import { SaleDetail } from './sales/sale-detail';
import { SaleDraftForm } from './sales/sale-draft-form';
import { VyavoraProvider, useVyavora } from './vyavora-provider';

const BIZ = 'biz-1';
const session = { accessToken: 't', userEmail: 'o@example.test', userName: 'Owner', businessId: BIZ, businessName: 'Test Hardware' };

interface Call {
  method: string;
  path: string;
  body: any;
  key: string | undefined;
}
let calls: Call[];
let saleReply: () => Promise<Response> | Response;

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, meta: {} }), { status: 200 });
const fail = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ success: false, error: { code, message, correlationId: 'c', retryable: false } }), { status });

const details = {
  id: BIZ, displayName: 'Test Hardware', legalName: 'Test Hardware', address: null, phone: null, gstin: null, billTrialCopy: true,
};

function reply(method: string, path: string, body: any): Response | Promise<Response> {
  const p = path.replace('/api/v1', '').replace(/\?.*/, '');
  if (method === 'POST' && p === '/commerce/sales/quote') return ok({ totalPaise: 9650 });
  if (method === 'POST' && p === '/commerce/sales') return saleReply();
  if (method === 'PATCH' && p === `/businesses/${BIZ}`) return ok({ business: { ...details, ...body } });
  if (method === 'PATCH') return ok({});
  const gets: Record<string, unknown> = {
    '/businesses': { businesses: [{ id: BIZ, displayName: 'Test Hardware', legalName: 'Test Hardware' }] },
    [`/businesses/${BIZ}`]: { business: details },
    '/commerce/dashboard': { kpis: {}, dailyTrend: [] },
    '/commerce/customers': { customers: [{ id: 'c1', displayName: 'Ramesh', phone: '9876543210', creditLimitPaise: 0, createdAt: '2026-01-01' }] },
    '/commerce/suppliers': { suppliers: [] },
    '/commerce/products': { products: [{ id: 'p1', name: 'Hammer', variants: [{ id: 'v1', sku: 'HAM', sellingPricePaise: 9650, purchasePricePaise: 5000 }] }] },
    '/commerce/sales': { sales: [{ id: 's1', invoiceNumber: 'INV-1', saleDate: '2026-05-01', totalPaise: 9650, paidPaise: 9650, creditPaise: 0, status: 'POSTED' }] },
    '/commerce/sales/s1': {
      description: 'Old note', attachments: [],
      lines: [{ id: 'l1', variantId: 'v1', quantity: '1.000000', unitPricePaise: 9650, lineTotalPaise: 9650 }],
    },
    '/commerce/supplier-bills': { bills: [] },
    '/commerce/approvals': { approvals: [] },
    '/commerce/inventory/valuation': { positions: [] },
    '/commerce/expenses': { expenses: [] },
    '/accounting/accounts': [],
    '/reports/trial-balance': { isBalanced: true, totalDebitsPaise: 0, totalCreditsPaise: 0 },
    '/reports/balance-sheet': { isBalanced: true },
  };
  return p in gets ? ok(gets[p]) : fail(404, 'NOT_FOUND', `no stub for ${method} ${p}`);
}

beforeEach(() => {
  calls = [];
  saleReply = () => ok({ id: 's2', invoiceNumber: 'INV-2', totalPaise: 9650 });
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const method = init.method ?? 'GET';
    calls.push({ method, path, body, key: (init.headers as Record<string, string>)['idempotency-key'] });
    return reply(method, path, body);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sent = (method: string, end: string) => calls.filter((c) => c.method === method && c.path.endsWith(end));

async function fillSale(onSaved = vi.fn()) {
  render(
    <VyavoraProvider initialSession={session}>
      <SaleDraftForm onSaved={onSaved} />
    </VyavoraProvider>,
  );
  const pick = async (label: RegExp, text: string, option: RegExp) => {
    const box = await screen.findByLabelText(label);
    await waitFor(() => expect((box as HTMLInputElement).disabled).toBe(false));
    await waitFor(() => {
      fireEvent.focus(box);
      fireEvent.change(box, { target: { value: text } });
      expect(screen.getAllByRole('option', { name: option }).length).toBeGreaterThan(0);
    });
    const option0 = screen.getAllByRole('option', { name: option })[0]!;
    fireEvent.mouseDown(option0);
    fireEvent.click(option0);
  };
  await pick(/search customer/i, 'Ramesh', /Ramesh/);
  await pick(/search product/i, 'Hammer', /Hammer/);
  return onSaved;
}
const save = () => fireEvent.click(screen.getByRole('button', { name: /save cash sale/i }));

describe('saving a sale', () => {
  it('sends the exact price, not one rounded to whole rupees', async () => {
    const onSaved = await fillSale();
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 's2' })));
    const [post] = sent('POST', '/commerce/sales');
    expect(post!.body.lines[0]).toMatchObject({ variantId: 'v1', unitPricePaise: 9650 });
    expect(post!.body.tenders).toEqual([{ tenderType: 'CASH', amountPaise: 9650 }]);
  });

  it('keeps the form and retries with the same key when the reply is lost', async () => {
    saleReply = () => Promise.reject(new TypeError('Failed to fetch'));
    const onSaved = await fillSale();
    save();
    expect((await screen.findByRole('alert')).textContent).toMatch(/was not saved/i);
    expect(onSaved).not.toHaveBeenCalled();

    saleReply = () => ok({ id: 's2', invoiceNumber: 'INV-2', totalPaise: 9650 });
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const keys = sent('POST', '/commerce/sales').map((c) => c.key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('says the sale is already saved when an earlier try went through', async () => {
    saleReply = () => fail(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key has already been used');
    await fillSale();
    save();
    expect((await screen.findByRole('alert')).textContent).toMatch(/already saved/i);
  });
});

it('saves notes without posting the sale again', async () => {
  function Opened() {
    const { sales } = useVyavora();
    return sales[0] ? <SaleDetail sale={sales[0]} /> : null;
  }
  render(
    <VyavoraProvider initialSession={session}>
      <Opened />
    </VyavoraProvider>,
  );
  const notes = await screen.findByDisplayValue('Old note');
  fireEvent.change(notes, { target: { value: 'Deliver Monday' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /save notes/i }));
  });
  expect(sent('PATCH', '/commerce/sales/s1/notes')[0]!.body).toEqual({ description: 'Deliver Monday' });
  expect(sent('POST', '/commerce/sales')).toHaveLength(0);
});

it('checks the GSTIN and saves what is printed on bills', async () => {
  render(
    <VyavoraProvider initialSession={session}>
      <BusinessDetailsForm />
    </VyavoraProvider>,
  );
  const gstin = await screen.findByLabelText('GSTIN');
  const submit = () => fireEvent.click(screen.getByRole('button', { name: /save shop details/i }));
  fireEvent.change(gstin, { target: { value: '27abc' } });
  submit();
  expect((await screen.findByRole('alert')).textContent).toMatch(/15 characters/);
  expect(sent('PATCH', `/businesses/${BIZ}`)).toHaveLength(0);

  fireEvent.change(gstin, { target: { value: '27abcde1234f1z5' } });
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Main Road, Pune' } });
  submit();
  await waitFor(() => expect(sent('PATCH', `/businesses/${BIZ}`)).toHaveLength(1));
  expect(sent('PATCH', `/businesses/${BIZ}`)[0]!.body).toMatchObject({
    gstin: '27ABCDE1234F1Z5', address: 'Main Road, Pune', phone: null, billTrialCopy: true,
  });
});
