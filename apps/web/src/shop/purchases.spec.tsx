import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { saveWebSession } from '../lib/api-client';

const session = { accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'Test Hardware' };
interface Call { method: string; path: string; body: any; key?: string }
let calls: Call[];
let replies: Record<string, (body: any) => unknown>;

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, meta: {} }));
const product = (n: number, name: string, purchasePricePaise: number) => ({
  id: `p${n}`, name, hsnSac: '7318', taxRatePercent: '18.0000', unitCode: 'PCS', reviewNote: null, status: 'ACTIVE',
  variants: [{ id: `v${n}`, sku: `P-${n}`, barcode: null, name: 'Standard', sellingPricePaise: 9650, purchasePricePaise, priceIncludesTax: true, isActive: true, onHandQty: '5.000000' }],
});
const suppliers = [
  { id: 's1', displayName: 'Pipe Agency', phone: null, gstin: '08AAPFU0939F1ZL', address: null, outstandingPaise: 50000 },
  { id: 's2', displayName: 'Local Maker', phone: null, gstin: null, address: null, outstandingPaise: 0 },
];
const bill = {
  id: 'pb1', billNumber: 'B-1', supplierInvoiceNumber: 'PA/77', supplier: suppliers[0], billDate: '2026-12-25', dueDate: null,
  subtotalPaise: 20000, roundOffPaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 3600, totalPaise: 23600, duePaise: 23600, notes: null,
  lines: [{ id: 'l1', variantId: 'v1', description: 'Hammer', unitCode: 'PCS', quantity: '2.000000', returnedQty: '0.000000', pricePaise: 10000, priceIncludesTax: false, taxRatePercent: '18.0000', totalPaise: 23600 }],
  settlements: [], returns: [],
};
/** Adds 18% to prices before GST, as the server does for these items. */
function quote(body: any) {
  const lines = body.lines.map((l: any) => {
    const gross = Number(l.quantity) * l.pricePaise;
    const taxablePaise = body.pricesIncludeTax ? Math.round(gross / 1.18) : gross;
    const totalPaise = body.chargesGst ? (body.pricesIncludeTax ? gross : Math.round(gross * 1.18)) : gross;
    return { ...l, taxablePaise, taxPaise: totalPaise - taxablePaise, totalPaise };
  });
  const items = lines.reduce((t: number, l: any) => t + l.totalPaise, 0);
  const gap = (body.billTotalPaise ?? items) - items;
  const small = Math.abs(gap) <= 100;
  return { subtotalPaise: lines.reduce((t: number, l: any) => t + l.taxablePaise, 0), taxPaise: lines.reduce((t: number, l: any) => t + l.taxPaise, 0), itemsTotalPaise: items, roundOffPaise: small ? gap : 0, totalPaise: items + (small ? gap : 0), differencePaise: small ? 0 : gap, lines };
}

beforeEach(() => {
  calls = [];
  replies = {
    'GET /health': () => ({ status: 'ok' }),
    'GET /commerce/suppliers': () => ({ suppliers }),
    'GET /commerce/customers': () => ({ customers: [{ id: 'c1', displayName: 'Ramesh', phone: '9876543210', gstin: null, address: null, outstandingPaise: 45000 }] }),
    'GET /commerce/products': () => ({ products: [product(1, 'Hammer', 10000), product(2, 'Nail box', 0)] }),
    'POST /commerce/purchases/quote': quote,
    'POST /commerce/purchases': () => ({ id: 'pb1' }),
    'GET /commerce/purchases/pb1': () => bill,
    'GET /commerce/purchases': () => ({ bills: [], waitingForBill: [], orders: [] }),
  };
  const kept = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  });
  window.scrollTo = () => {};
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body, key: (init.headers as Record<string, string>)['idempotency-key'] });
    const reply = replies[`${method} ${path}`];
    if (reply) return ok(await reply(body));
    return new Response(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: `no stub for ${method} ${path}`, correlationId: 'c', retryable: false } }), { status: 404 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(path: string) {
  window.history.replaceState(null, '', path);
  saveWebSession(session);
  return render(<App />);
}
const sent = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);
const button = (name: RegExp | string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const ready = (name: string) => waitFor(() => expect(button(name).disabled).toBe(false));
async function pickSupplier(name: string) {
  fireEvent.change(await screen.findByLabelText('Search supplier by name or phone'), { target: { value: name } });
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
}
async function addItem(name: string) {
  const search = await screen.findByLabelText('Search item to add');
  await waitFor(() => {
    fireEvent.change(search, { target: { value: name } });
    expect(screen.getByRole('list', { name: 'Matching items' }).textContent).toContain('in stock');
  });
  fireEvent.keyDown(search, { key: 'Enter' });
}

it('adds a purchase with GST, checks it against their total and pays it', async () => {
  open('/purchases/new');
  await pickSupplier('Pipe Agency');
  await addItem('hammer');
  expect((screen.getByLabelText('Price of Hammer') as HTMLInputElement).value).toBe('100');
  type('Quantity of Hammer', '2');
  expect(screen.getByText("Enter the number printed on the supplier's bill.")).toBeTruthy();
  type('Number on their bill', 'PA/77');
  type(/Total on their bill/, '250');
  expect(await screen.findByText(/Their bill is ₹14.00 more than these items/)).toBeTruthy();
  expect(button('Save purchase').disabled).toBe(true);
  type(/Total on their bill/, '236');
  fireEvent.click(button('UPI'));
  await ready('Save purchase');
  expect(screen.getByTestId('purchase-total').textContent).toBe('₹236.00');
  fireEvent.click(button('Save purchase'));
  expect(await screen.findByText('Bill PA/77')).toBeTruthy();
  expect(window.location.pathname).toBe('/purchases/pb1');
  expect(sent('/commerce/purchases')[0]!.body).toMatchObject({
    supplierId: 's1', supplierInvoiceNumber: 'PA/77', chargesGst: true, billTotalPaise: 23600,
    lines: [{ variantId: 'v1', quantity: '2.000000', pricePaise: 10000, taxRatePercent: '18.0000' }],
    payment: { mode: 'UPI', amountPaise: 23600 },
  });
});

it('claims no GST from a supplier without a GST number', async () => {
  open('/purchases/new');
  await pickSupplier('Local Maker');
  expect(screen.getByText(/no GST can be claimed/)).toBeTruthy();
  await addItem('hammer');
  expect(screen.queryByLabelText('GST on Hammer')).toBeNull();
  await waitFor(() => expect(sent('/commerce/purchases/quote').at(-1)?.body).toMatchObject({ chargesGst: false }));
});

it('keeps a purchase when the reply is lost, and saves it once', async () => {
  replies['POST /commerce/purchases'] = () => Promise.reject(new TypeError('Failed to fetch'));
  const page = open('/purchases/new');
  await pickSupplier('Pipe Agency');
  await addItem('hammer');
  type('Number on their bill', 'PA/77');
  await ready('Save purchase');
  fireEvent.click(button('Save purchase'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/will not be saved twice/);
  page.unmount();
  replies['POST /commerce/purchases'] = () => ({ id: 'pb1' });
  open('/purchases/new');
  await ready('Save purchase');
  fireEvent.click(button('Save purchase'));
  await screen.findByText('Bill PA/77');
  const [first, second] = sent('/commerce/purchases');
  expect(second!.key).toBe(first!.key);
  expect(second!.body).toEqual(first!.body);
});

it('starts the bill for goods that came earlier from what arrived', async () => {
  replies['GET /commerce/purchases/receipts/g1'] = () => ({ id: 'g1', supplierId: 's1', lines: [{ variantId: 'v1', quantity: '3.000000', pricePaise: 9000 }] });
  open('/purchases/new/grn/g1');
  const quantity = (await screen.findByLabelText('Quantity of Hammer')) as HTMLInputElement;
  expect([quantity.value, quantity.disabled]).toEqual(['3', true]);
  expect((screen.getByLabelText('Price of Hammer') as HTMLInputElement).value).toBe('90');
  expect(screen.queryByLabelText('Search item to add')).toBeNull();
  type('Number on their bill', 'PA/78');
  await ready('Save purchase');
  fireEvent.click(button('Save purchase'));
  await screen.findByText('Bill PA/77');
  expect(sent('/commerce/purchases')[0]!.body).toMatchObject({ grnId: 'g1', supplierId: 's1' });
});

it('takes only what is still to come from an order', async () => {
  replies['GET /commerce/purchase-orders/o1'] = () => ({ supplierId: 's1', lines: [
    { id: 'ol1', variantId: 'v1', orderedBaseQty: '10.000000', receivedBaseQty: '4.000000', unitCostPaise: 9000 },
    { id: 'ol2', variantId: 'v2', orderedBaseQty: '2.000000', receivedBaseQty: '2.000000', unitCostPaise: 500 },
  ] });
  replies['POST /commerce/purchases/receive'] = () => ({ id: 'g2' });
  open('/purchases/new/po-goods/o1');
  expect(((await screen.findByLabelText('Quantity of Hammer')) as HTMLInputElement).value).toBe('6');
  expect(screen.queryByLabelText('Quantity of Nail box')).toBeNull();
  await ready('Add to stock');
  fireEvent.click(button('Add to stock'));
  await screen.findByText('No purchases yet.');
  expect(sent('/commerce/purchases/receive')[0]!.body).toMatchObject({ poId: 'o1', lines: [{ poLineId: 'ol1', quantity: '6.000000' }] });
});

it('sends items back and shows the credit first', async () => {
  replies['POST /commerce/purchases/pb1/returns/preview'] = () => ({ totalPaise: 11800, taxPaise: 1800, billDuePaise: 11800 });
  replies['POST /commerce/purchases/pb1/returns'] = () => ({ debitNoteNumber: 'DN-1', totalPaise: 11800 });
  open('/purchases/pb1/return');
  type(await screen.findByLabelText('Quantity of Hammer going back').then(() => 'Quantity of Hammer going back'), '3');
  type('Reason', 'Broken');
  expect(screen.getByText('Only 2 pcs of Hammer can come back.')).toBeTruthy();
  type('Quantity of Hammer going back', '1');
  expect((await screen.findByTestId('credit')).textContent).toContain('₹118.00');
  await ready('Save return');
  fireEvent.click(button('Save return'));
  await screen.findByText('Bill PA/77');
  expect(sent('/commerce/purchases/pb1/returns')[0]!.body).toMatchObject({ reason: 'Broken', lines: [{ lineId: 'l1', quantity: '1.000000' }] });
});

it('takes items back from a customer and tells how much to give', async () => {
  replies['GET /commerce/sales/s9'] = () => ({ id: 's9', invoiceNumber: 'INV-9', buyerName: null, customerId: null, saleDate: '2026-12-25', lines: [{ id: 'sl1', description: 'Hammer', unitCode: 'PCS', quantity: '2.000000', returnedBaseQty: '1.000000' }], tenders: [], returns: [] });
  replies['POST /commerce/sales/s9/returns/preview'] = () => ({ creditNoteNumber: 'CN-1', totalPaise: 9650, arAppliedPaise: 0, refundPaise: 9650 });
  open('/bills/s9/return');
  fireEvent.click(await screen.findByRole('button', { name: 'All' }));
  expect(screen.queryByRole('button', { name: 'Keep as advance' })).toBeNull();
  expect((await screen.findByTestId('refund')).textContent).toBe('Give back ₹96.50');
  expect(button('Save return').disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Damaged, cannot be sold'));
  type('Reason', 'Handle broke');
  await ready('Save return');
  fireEvent.click(button('Save return'));
  await waitFor(() => expect(sent('/commerce/sales/s9/returns')[0]!.body).toMatchObject({
    reason: 'Handle broke', refundMode: 'CASH', lines: [{ saleLineId: 'sl1', quantity: '1.000000', disposition: 'WRITE_OFF' }],
  }));
});

it('receives a payment and warns when it is more than they owe', async () => {
  replies['POST /commerce/payments/received'] = () => ({ number: 'RCT-1', outstandingPaise: 0 });
  open('/payments/receive/c1');
  await screen.findByText(/Owes you ₹450.00/);
  fireEvent.click(button('Save payment'));
  expect(screen.getByRole('alert').textContent).toMatch(/Enter the amount/);
  type(/Amount/, '500');
  expect(screen.getByText(/₹50.00 more than they owe/)).toBeTruthy();
  fireEvent.click(button('All ₹450.00'));
  fireEvent.click(button('UPI'));
  type(/Reference number/, 'UPI-55');
  fireEvent.click(button('Save payment'));
  await waitFor(() => expect(window.location.pathname).toBe('/customers/c1'));
  expect(sent('/commerce/payments/received')[0]!.body).toMatchObject({ customerId: 'c1', mode: 'UPI', amountPaise: 45000, reference: 'UPI-55' });
});

it('counts stock, asks why something is missing and only then updates', async () => {
  const lines = [
    { variantId: 'v1', countedQty: null as string | null, systemQty: '5.000000', varianceQty: null as string | null, varianceValuePaise: null as number | null },
    { variantId: 'v2', countedQty: null as string | null, systemQty: '5.000000', varianceQty: null as string | null, varianceValuePaise: null as number | null },
  ];
  replies['GET /commerce/stocktakes/k1'] = () => ({ id: 'k1', stocktakeNumber: 'ST-1', stocktakeDate: '2026-12-25', status: 'DRAFT', lines });
  replies['POST /commerce/stocktakes/k1/count'] = ({ lines: [{ variantId, countedQty }] }) => {
    const gap = Number(countedQty) - 5;
    Object.assign(lines.find((l) => l.variantId === variantId)!, { countedQty, varianceQty: gap.toFixed(6), varianceValuePaise: gap * 10000 });
    return {};
  };
  replies['POST /commerce/stocktakes/k1/approve'] = () => ({});
  replies['GET /commerce/inventory/valuation'] = () => ({ totalValuePaise: 30000, positions: [] });
  open('/stock/count/k1');
  const hammer = await screen.findByLabelText('Counted Hammer');
  hammer.focus();
  fireEvent.change(hammer, { target: { value: '3' } });
  fireEvent.keyDown(hammer, { key: 'Enter' });
  expect(document.activeElement).toBe(screen.getByLabelText('Counted Nail box'));
  expect(await screen.findByText('2 pcs missing (books say 5)')).toBeTruthy();
  expect(screen.getByText(/1 of 2 items counted/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Update stock' })).toBeNull();
  fireEvent.click(button('Check differences'));
  const row = screen.getByRole('listitem', { name: 'Hammer' });
  fireEvent.change(within(row).getByLabelText('Why is it missing?'), { target: { value: 'THEFT_DAMAGE' } });
  expect(screen.getByText(/1 items? (is|are) not counted/)).toBeTruthy();
  fireEvent.click(button('Update stock'));
  expect((await screen.findByTestId('stock-value')).textContent).toBeTruthy();
  expect(sent('/commerce/stocktakes/k1/approve')[0]!.body).toEqual({ lossReasons: [{ variantId: 'v1', reason: 'THEFT_DAMAGE' }] });
});
