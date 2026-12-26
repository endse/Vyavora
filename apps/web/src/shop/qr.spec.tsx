import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PaymentRequestWithQr, ShopUpi } from '@vyavora/contracts';
import { Refusal, button, fakeServer, open, press, type } from './testing';

const PIC = 'data:image/png;base64,AAAA';
const ramesh = { id: 'c1', customerNumber: 1, displayName: 'Ramesh Kumar', phone: null, gstin: null, address: null, email: null, creditTermsDays: null, outstandingPaise: 50000 };
const upi: ShopUpi = { upiId: 'shop@okbank', name: 'Test Hardware', merchantCode: '5411', checkedAt: '2026-12-26T04:00:00.000Z' };
const request: PaymentRequestWithQr = {
  id: 'q1', customerId: 'c1', customerNumber: 1, customerName: 'Ramesh Kumar', saleId: null, invoiceNumber: null, amountPaise: 50000, reference: 'C-0001',
  status: 'WAITING', createdAt: '2026-12-26T10:35:00.000Z', closedAt: null, receiptNumber: null, answerId: null, qr: PIC,
};
const server = fakeServer(() => ({
  'GET /commerce/upi': () => ({ upi }),
  'GET /commerce/customers': () => ({ customers: [ramesh] }),
  'GET /commerce/customers/c1': () => ({ customer: ramesh }),
  'GET /commerce/customers/c1/promise': () => ({ promise: null }),
  'GET /commerce/customers/c1/history?limit=30': () => [],
  'GET /commerce/payment-requests': () => ({ requests: [request, { ...request, id: 'q0', status: 'REPLACED', amountPaise: 90000 }] }),
  'GET /commerce/payment-requests?status=WAITING': () => ({ requests: [] }),
  'GET /commerce/payment-requests/q1': () => request,
  'POST /commerce/payment-requests': () => request,
  'POST /commerce/payments/received': () => ({ id: 'd1', number: 'RCP-1', outstandingPaise: 0 }),
}));
const path = () => window.location.pathname;

describe('QR payments', () => {
  it('makes a QR for the amount typed on Receive payment, never for more than is owed', async () => {
    open('/payments/receive/c1');
    fireEvent.click(await screen.findByRole('button', { name: 'UPI' }));
    expect(await screen.findByRole('button', { name: 'Show QR for ₹500.00' })).toBeTruthy();
    type('Amount (₹)', '600');
    expect(button('Show QR for ₹600.00').disabled).toBe(true);
    type('Amount (₹)', '200');
    press('Show QR for ₹200.00');
    await screen.findByRole('img', { name: 'UPI QR for ₹500.00' });
    expect(server.sent('/commerce/payment-requests')[0]!.body).toEqual({ customerId: 'c1', amountPaise: 20000 });
    expect(path()).toBe('/payments/requests/q1');
    expect(server.sent('/commerce/payments/received')).toEqual([]);
  });

  it('says how to set the QR up, and points to one still waiting', async () => {
    server.replies['GET /commerce/upi'] = () => ({ upi: { ...upi, checkedAt: null } });
    server.replies['GET /commerce/payment-requests?status=WAITING'] = () => ({ requests: [request] });
    open('/payments/receive/c1');
    expect((await screen.findByRole('link', { name: 'Open it' })).getAttribute('href')).toBe('/payments/requests/q1');
    press('UPI');
    expect((await screen.findByRole('link', { name: 'Open Settings' })).getAttribute('href')).toBe('/settings');
    expect(screen.queryByRole('button', { name: /^Show QR/ })).toBeNull();
  });

  it('records what came through the usual form, then asks when the rest will come', async () => {
    server.replies['POST /commerce/payments/received'] = () => ({ id: 'd1', number: 'RCP-1', outstandingPaise: 30000 });
    server.replies['PUT /commerce/customers/c1/promise'] = () => ({ promise: null });
    open('/payments/requests/q1/arrived');
    expect(await screen.findByText('QR for ₹500.00 · C-0001')).toBeTruthy();
    expect((screen.getByLabelText('Amount (₹)') as HTMLInputElement).value).toBe('500');
    expect(screen.queryByRole('group', { name: 'Payment mode' })).toBeNull();
    type('Amount (₹)', '200');
    press('Save payment');
    const rest = await screen.findByRole('dialog', { name: '₹300.00 is still owed. When will they pay?' });
    expect(server.sent('/commerce/payments/received')[0]!.body).toMatchObject({ customerId: 'c1', mode: 'UPI', amountPaise: 20000, paymentRequestId: 'q1' });
    fireEvent.change(within(rest).getByLabelText('Date they promised'), { target: { value: '2099-01-05' } });
    fireEvent.click(within(rest).getByRole('button', { name: 'Save date' }));
    await waitFor(() => expect(path()).toBe('/customers/c1'));
    expect(server.calls.find((c) => c.method === 'PUT')!.body).toEqual({ promisedOn: '2099-01-05' });
  });

  it('does not ask again when they already named a day, and says so when the QR was already recorded', async () => {
    server.replies['GET /commerce/customers/c1/promise'] = () => ({ promise: { id: 'p', promisedOn: '2099-01-01', amountPaise: 100, note: null, state: 'WAITING' } });
    const works = () => ({ id: 'd1', number: 'RCP-1', outstandingPaise: 30000 });
    server.replies['POST /commerce/payments/received'] = () => new Refusal(409, 'CONFLICT', 'The money for this QR is already recorded');
    open('/payments/requests/q1/arrived');
    await screen.findByText('QR for ₹500.00 · C-0001');
    press('Save payment');
    expect((await screen.findByRole('alert')).textContent).toContain('already recorded');
    server.replies['POST /commerce/payments/received'] = works;
    press('Save payment');
    await waitFor(() => expect(path()).toBe('/customers/c1'));
  });

  it('lists those to check first, and closes one without money', async () => {
    let status: PaymentRequestWithQr['status'] = 'WAITING';
    server.replies['GET /commerce/payment-requests/q1'] = () => ({ ...request, status, qr: status === 'WAITING' ? PIC : null });
    server.replies['POST /commerce/payment-requests/q1/close'] = ({ as }) => ({ ...request, status: (status = as) });
    open('/payments/requests');
    const check = await screen.findByRole('region', { name: 'To check' });
    expect(within(check).getByText('26 Dec, 4:05 pm')).toBeTruthy();
    expect(within(check).getByRole('link', { name: 'Money arrived' }).getAttribute('href')).toBe('/payments/requests/q1/arrived');
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByText(/Replaced by a new QR/)).toBeTruthy();
    fireEvent.click(within(check).getByRole('link', { name: /^Ramesh Kumar/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Not received' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Not received'));
    expect(screen.queryByRole('img')).toBeNull();
    // The money may still come.
    expect(screen.getByRole('link', { name: 'Money arrived' })).toBeTruthy();
  });

  it('shows the business card to share, and says what is missing', async () => {
    const card = { name: 'Test Hardware', phone: '9822012345', address: null, qr: 'NOT_TESTED' };
    server.replies['GET /commerce/business-card'] = () => ({ card });
    server.replies['GET /commerce/business-card.png'] = () => new Blob(['x']);
    const shared: File[] = [];
    Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => {} });
    Object.assign(navigator, { canShare: () => true, share: async ({ files }: { files: File[] }) => void shared.push(...files) });
    try {
      open('/business-card');
      expect((await screen.findByRole('img', { name: 'Business card with the shop name, phone number' })).getAttribute('src')).toBe('blob:card');
      expect(screen.getByText(/address is not in the shop details.*not tested with ₹1 yet/)).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Add in Settings' }).getAttribute('href')).toBe('/settings');
      expect(screen.queryByText(/no fixed amount/)).toBeNull();
      press(/Share/);
      expect(shared.map((f) => [f.name, f.type])).toEqual([['Business card Test Hardware.png', 'image/png']]);
      expect(button(/Download picture/).disabled).toBe(false);
    } finally {
      Reflect.deleteProperty(navigator, 'canShare');
      Reflect.deleteProperty(navigator, 'share');
    }
  });

  it('sets the shop’s QR up from a photo, and is on only after the ₹1', async () => {
    let saved: ShopUpi | null = null;
    server.replies['GET /commerce/upi'] = () => ({ upi: saved });
    server.replies['GET /businesses'] = () => ({ businesses: [] });
    server.replies['GET /commerce/upi/test-qr'] = () => ({ qr: PIC, amountPaise: 100 });
    server.replies['POST /commerce/upi/read-qr'] = () => ({ upiId: 'me@bank', name: 'Me', merchantCode: null });
    server.replies['PUT /commerce/upi'] = (body) => ({ upi: (saved = { ...body.upi, checkedAt: null }) });
    server.replies['POST /commerce/upi/checked'] = () => ({ upi: (saved = { ...saved!, checkedAt: '2026-12-26T04:00:00.000Z' }) });
    open('/settings');
    await screen.findByRole('button', { name: /Add the shop’s QR/ });
    fireEvent.change(screen.getByLabelText('Photo of the shop’s QR'), { target: { files: [new File(['x'], 'qr.png', { type: 'image/png' })] } });
    expect(await screen.findByText('me@bank')).toBeTruthy();
    expect(screen.getByText(/may be a personal UPI ID/)).toBeTruthy();
    expect(server.sent('/commerce/upi/read-qr')[0]!.body.file).toBeInstanceOf(File);
    expect(saved).toBeNull();
    press('This is my shop’s QR');
    await screen.findByRole('img', { name: 'UPI QR for ₹1.00' });
    expect(screen.getByText(/not entered in your books/)).toBeTruthy();
    press('The ₹1 arrived');
    expect(await screen.findByText('Tested on')).toBeTruthy();
    expect(server.sent('/commerce/upi/checked')[0]!.body).toEqual({ upiId: 'me@bank' });
  });
});
