import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_REMINDER_RULES, GUIDES, GUIDES_FOR, HELP_WORDS, PAY_LABELS, guideOf, namedControls } from '@vyavora/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { saveWebSession } from '../lib/api-client';
import { helpPlaceOf } from './help-places';

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, meta: {} }));
function open(path: string) {
  window.history.replaceState(null, '', path);
  saveWebSession({ accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'First Shop' });
  render(<App apiStatus="ok" />);
}
beforeEach(() => {
  const kept = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) },
  });
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('fetch', async (url: string) => {
    const path = String(url).replace(/^.*\/api\/v1/, '');
    if (path === '/commerce/products') return ok({ products: [] });
    if (path === '/commerce/customers') return ok({ customers: [] });
    if (path === '/commerce/suppliers') return ok({ suppliers: [] });
    if (path === '/commerce/sales') return ok({ sales: [] });
    if (path === '/commerce/notifications') return ok({ unread: 0, notifications: [] });
    if (path === '/commerce/reminders/rules') return ok({ rules: DEFAULT_REMINDER_RULES, senders: { WHATSAPP: 'LOG', SMS: 'OFF', EMAIL: 'LOG' } });
    return ok({});
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('which help belongs to an address', () => {
  it.each([
    ['/', 'today'], ['/bill/new', 'new-bill'], ['/bills', 'bills'], ['/bills/9', 'bill'], ['/bills/9/return', 'sale-return'],
    ['/paper-bills', 'paper-bills'], ['/paper-bills/4', 'paper-bill'], ['/customers', 'customers'], ['/customers/new', 'new-customer'], ['/customers/c1', 'customer'],
    ['/suppliers', 'suppliers'], ['/suppliers/new', 'new-supplier'], ['/suppliers/s1', 'supplier'], ['/purchases', 'purchases'], ['/purchases/new', 'new-purchase'],
    ['/purchases/new/goods', 'new-goods'], ['/purchases/new/order', 'new-order'], ['/purchases/new/grn/1', 'new-purchase'], ['/purchases/new/po/1', 'new-purchase'],
    ['/purchases/new/po-goods/1', 'new-goods'], ['/purchases/order/1', 'order'], ['/purchases/1', 'purchase'], ['/purchases/1/return', 'purchase-return'],
    ['/payments/receive', 'receive'], ['/payments/pay/s1', 'pay'], ['/stock', 'stock'], ['/stock/count', 'count'], ['/stock/count/1', 'count'],
    ['/products', 'products'], ['/products/new', 'new-item'], ['/products/low', 'running-low'], ['/products/import', 'import'], ['/products/p1', 'item'],
    ['/expenses', 'expenses'], ['/expenses/new', 'new-expense'], ['/money', 'money'], ['/money/move', 'move-money'], ['/opening', 'opening'],
    ['/day-end/2026-12-25', 'day-end'], ['/reports/gst', 'reports'], ['/accounts', 'accounts'], ['/settings', 'settings'], ['/help/new-bill', null],
    ['/collect', 'collect'], ['/customers/c1/statement', 'statement'], ['/suppliers/s1/statement', 'statement'], ['/payments/requests', 'qr-payments'],
    ['/payments/requests/1', 'qr-payments'], ['/payments/requests/1/arrived', 'receive'], ['/answers', 'answers'], ['/answers/1', 'answers'], ['/answers/1/arrived', 'receive'],
    ['/notifications', 'notifications'], ['/business-card', 'business-card'],
  ])('%s', (path, place) => {
    expect(helpPlaceOf(path)).toBe(place);
    if (place) expect(GUIDES_FOR[place as keyof typeof GUIDES_FOR].length).toBeGreaterThan(0);
  });
});

it('names only buttons and boxes that this app has', () => {
  const files = {
    ...import.meta.glob(['./*.tsx', '../components/business-details-form.tsx', '!./*.spec.tsx', '!./help.tsx'], { query: '?raw', import: 'default', eager: true }),
    ...import.meta.glob(['../../../../packages/contracts/src/*.ts', '!**/guides.ts'], { query: '?raw', import: 'default', eager: true }),
  };
  const source = Object.values(files).join('\n');
  const pay = new Set(Object.values(PAY_LABELS).map((l) => `${l} (₹)`));
  // The + button is only a sign, V stands for the shop's letter, and ? is the help itself.
  const signs = new Set(['+', '?', 'V']);
  expect(namedControls('web').filter(({ text }) => !signs.has(text) && !pay.has(text) && !source.includes(text))).toEqual([]);
});

describe('help', () => {
  it('lists every guide in groups, and finds one by another word for it', () => {
    open('/help');
    expect(screen.getAllByRole('link').filter((l) => l.getAttribute('href')?.startsWith('/help/'))).toHaveLength(GUIDES.length);
    fireEvent.change(screen.getByRole('searchbox', { name: HELP_WORDS.search }), { target: { value: 'whatsapp' } });
    const found = screen.getAllByRole('link').filter((l) => l.getAttribute('href')?.startsWith('/help/'));
    expect(found.map((l) => l.textContent)).toEqual([guideOf('share-bill')!.title]);
    fireEvent.click(found[0]!);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(guideOf('share-bill')!.title);
    expect(within(screen.getByRole('list', { name: guideOf('share-bill')!.title })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('says so when a guide is gone', () => {
    open('/help/old-one');
    expect(screen.getByText(HELP_WORDS.missing)).toBeTruthy();
  });

  it('opens over a half-typed page and leaves it as it was', async () => {
    open('/customers/new');
    const name = await screen.findByLabelText<HTMLInputElement>('Name');
    fireEvent.change(name, { target: { value: 'Rames' } });
    fireEvent.click(screen.getByRole('button', { name: HELP_WORDS.button }));
    // Only one guide belongs here, so it opens at once.
    expect(within(screen.getByRole('dialog')).getByRole('list', { name: guideOf('add-customer')!.title })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Rames');
    expect(window.location.pathname).toBe('/customers/new');
  });

  it('offers the guides of a screen, and goes back to them', () => {
    open('/bill/new');
    fireEvent.click(screen.getByRole('button', { name: HELP_WORDS.button }));
    const box = within(screen.getByRole('dialog'));
    fireEvent.click(box.getByRole('button', { name: guideOf('split-payment')!.title }));
    expect(box.getByRole('list', { name: guideOf('split-payment')!.title })).toBeTruthy();
    fireEvent.click(box.getByRole('button', { name: HELP_WORDS.forThis }));
    expect(box.getByRole('button', { name: guideOf('credit-sale')!.title })).toBeTruthy();
  });

  it('is found by quick search', async () => {
    open('/settings');
    fireEvent.click(screen.getAllByRole('button', { name: /^Search/ })[0]!);
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'refund' } });
    fireEvent.click(await screen.findByRole('option', { name: guideOf('take-back')!.title }));
    await waitFor(() => expect(window.location.pathname).toBe('/help/take-back'));
  });
});
