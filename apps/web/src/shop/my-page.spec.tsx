import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyEntry, MyPage, PayPage } from '@vyavora/contracts';
import { App } from '../App';
import { Refusal, button, fakeServer, press, type } from './testing';

const page: PayPage = {
  shopName: 'Test Hardware', language: 'EN', today: '2026-12-26', duePaise: 500000, checkingPaise: 0, payablePaise: 500000, minPartPaise: 10000,
  canPay: true, canSetDate: true, promisedOn: null, latestDate: '2027-01-25', waiting: [],
  signIn: [{ channel: 'WHATSAPP', shown: '•••••••001' }, { channel: 'EMAIL', shown: 'r•••@x.test' }],
};
const mine: MyPage = {
  name: 'Ramesh Kumar', customerNumber: 1, today: '2026-12-26', duePaise: 500000,
  settings: { remindersOn: true, language: 'EN', allowed: { WHATSAPP: true, EMAIL: false }, first: 'WHATSAPP' },
  contacts: { WHATSAPP: '•••••••001', EMAIL: 'r•••@x.test' },
};
const entry = (extra: Partial<MyEntry>): MyEntry => ({
  id: 'e1', type: 'BILL', date: '2026-12-01', number: 'INV-1', amountPaise: 500000, dueChangePaise: 500000, balancePaise: 500000, saleId: 's1', ...extra,
});
const server = fakeServer(() => ({
  'GET /pay/tok': () => page,
  'POST /pay/tok/my/code': () => ({ sent: true, shown: '•••••••001', waitSeconds: 60 }),
  'POST /pay/tok/my/open': () => ({ session: 'S1' }),
  'GET /pay/tok/my/page': () => mine,
  'GET /pay/tok/my/history': () => ({ items: [entry({})], next: 'more' }),
  'GET /pay/tok/my/history?cursor=more': () => ({ items: [entry({ id: 'e0', type: 'OPENING', number: '', saleId: null, amountPaise: 20000 })], next: null }),
  'POST /pay/tok/my/leave': () => ({ closed: true }),
}));
const openPay = () => {
  window.history.replaceState(null, '', '/pay/tok');
  return render(<App />);
};
const signIn = async () => {
  openPay();
  fireEvent.click(await screen.findByRole('button', { name: 'See my bills and history' }));
  press(/^WhatsApp/);
  fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } });
  press('Open my page');
  await screen.findByText('Your account, Ramesh Kumar');
};
const refuse = (status: number) => () => new Refusal(status, 'NO', 'No');

describe('a customer’s own page', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('opens with a code sent to what the shop holds, and stays open in this tab only', async () => {
    await signIn();
    expect(server.sent('/pay/tok/my/code')[0]!.body).toEqual({ channel: 'WHATSAPP' });
    expect(server.sent('/pay/tok/my/open')[0]!.body).toEqual({ code: '123456' });
    expect(screen.getByTestId('my-due').textContent).toBe('₹5,000.00');
    expect(screen.getByText('Bill INV-1')).toBeTruthy();
    press('Show older');
    expect(await screen.findByText('Starting balance')).toBeTruthy();
    expect(window.localStorage.getItem('vyavora_customer_page')).toBeNull();
    cleanup();
    openPay();
    expect(await screen.findByText('Your account, Ramesh Kumar')).toBeTruthy();
    press('Close my page');
    expect(await screen.findByRole('button', { name: 'See my bills and history' })).toBeTruthy();
    expect(window.sessionStorage.length).toBe(0);
    await waitFor(() => expect(server.sent('/pay/tok/my/leave')).toHaveLength(1));
  });

  it('says what is wrong with a code, and makes them wait for another', async () => {
    openPay();
    fireEvent.click(await screen.findByRole('button', { name: 'See my bills and history' }));
    press(/^Email/);
    await screen.findByText(/We sent a 6-digit code/);
    expect((button(/New code in \d+ seconds/) as HTMLButtonElement).disabled).toBe(true);
    type('Code', '12a34');
    expect((button('Open my page') as HTMLButtonElement).disabled).toBe(true);
    server.replies['POST /pay/tok/my/open'] = refuse(400);
    type('Code', '999999');
    press('Open my page');
    expect(await screen.findByText(/That code is not right/)).toBeTruthy();
    server.replies['POST /pay/tok/my/open'] = refuse(409);
    press('Open my page');
    expect(await screen.findByText(/does not work any more/)).toBeTruthy();
  });

  it('asks for a new code when the page has closed, and never uses the owner’s sign-in', async () => {
    window.localStorage.setItem('vyavora_web_session_v2', JSON.stringify({ accessToken: 'owner', refreshToken: 'r', userEmail: '', userName: '', businessId: 'b', businessName: '' }));
    const asked = vi.spyOn(globalThis, 'fetch');
    try {
      await signIn();
      const headers = asked.mock.calls.filter(([url]) => String(url).includes('/my/')).map(([, init]) => init!.headers as Record<string, string>);
      expect(headers.every((h) => h['authorization'] === undefined)).toBe(true);
      expect(headers.at(-1)!['x-page-session']).toBe('S1');
      server.replies['PUT /pay/tok/my/settings'] = refuse(403);
      press('Save');
      expect(await screen.findByText(/Your page has closed/)).toBeTruthy();
      expect(screen.queryByText('Bill INV-1')).toBeNull();
      expect(window.sessionStorage.length).toBe(0);
    } finally {
      asked.mockRestore();
    }
  });

  it('lets them choose how they are reminded, or not at all', async () => {
    server.replies['PUT /pay/tok/my/settings'] = (body: object) => ({ ...mine, settings: body });
    await signIn();
    fireEvent.click(screen.getByLabelText(/^Email/));
    press('Email');
    press('Save');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/^Email/));
    fireEvent.click(screen.getByLabelText(/^WhatsApp/));
    expect((screen.getByLabelText(/^Remind me about dues/) as HTMLInputElement).disabled).toBe(true);
    press('Save');
    const puts = () => server.calls.filter((c) => c.method === 'PUT').map((c) => c.body);
    await waitFor(() => expect(puts()).toEqual([
      { remindersOn: true, language: 'EN', allowed: { WHATSAPP: true, EMAIL: true }, first: 'EMAIL' },
      { remindersOn: false, language: 'EN', allowed: { WHATSAPP: false, EMAIL: false }, first: 'EMAIL' },
    ]));
  });

  it('is not offered when no code can be sent', async () => {
    server.replies['GET /pay/tok'] = () => ({ ...page, signIn: [] });
    openPay();
    await screen.findByTestId('due');
    expect(screen.queryByRole('button', { name: 'See my bills and history' })).toBeNull();
  });
});
