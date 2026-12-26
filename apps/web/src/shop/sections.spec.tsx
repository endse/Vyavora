import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { loadWebSession, saveWebSession } from '../lib/api-client';
import { SECTIONS, sectionOf } from './sections';

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, meta: {} }));
let shopsAsked: string[];

function open(path: string) {
  window.history.replaceState(null, '', path);
  saveWebSession({ accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'First Shop' });
  render(<App apiStatus="ok" />);
}

beforeEach(() => {
  shopsAsked = [];
  // Node's own localStorage is off in tests, so the page gets a plain one.
  const kept = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) },
  });
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = String(url).replace(/^.*\/api\/v1/, '');
    if (path === '/businesses') return ok({ businesses: [{ id: 'b1', displayName: 'First Shop' }, { id: 'b2', displayName: 'Second Shop' }] });
    if (path === '/commerce/dashboard') {
      shopsAsked.push(new Headers(init?.headers).get('x-business-id') ?? '');
      return ok({ kpis: {} });
    }
    if (path === '/commerce/sales') return ok({ sales: [] });
    if (path === '/commerce/notifications') return ok({ unread: 0, notifications: [] });
    if (path === '/commerce/reminders/rules' || path === '/commerce/notifications/settings') return ok(null);
    return ok({});
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sections', () => {
  it.each([
    ['/', 'Today'], ['/bill/new', 'Sell'], ['/bills/9', 'Sell'], ['/payments/receive/c1', 'Sell'], ['/payments/pay', 'Stock'],
    ['/stock/count/1', 'Stock'], ['/purchases/new/po/1', 'Stock'], ['/reports/gst', 'Books'], ['/accounts', 'Books'],
  ])('%s belongs to %s', (path, label) => expect(sectionOf(path)?.label).toBe(label));

  it('leaves settings outside the sections', () => expect(sectionOf('/settings')).toBeUndefined());

  it('shows the four sections, and the pages of the one that is open', async () => {
    open('/purchases');
    const main = screen.getByRole('navigation', { name: 'Main' });
    expect(within(main).getAllByRole('link').map((l) => l.textContent?.trim())).toEqual(['Today', 'Sell', 'Stock', 'Books']);
    const pages = screen.getByRole('navigation', { name: 'Stock' });
    expect(within(pages).getAllByRole('link').map((l) => l.textContent)).toEqual(SECTIONS[2]!.pages.map((p) => p.label));
    expect(within(pages).getByRole('link', { name: 'Purchases' }).getAttribute('aria-current')).toBe('page');
  });

  it('offers the daily jobs behind the + button, and Escape closes them', () => {
    open('/settings');
    const add = screen.getAllByRole('button', { name: 'Add' })[0]!;
    fireEvent.click(add);
    const jobs = screen.getByRole('list', { name: 'Add' });
    expect(within(jobs).getByRole('link', { name: 'Receive payment' }).getAttribute('href')).toBe('/payments/receive');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('list', { name: 'Add' })).toBeNull();
    expect(document.activeElement).toBe(add);
  });
});

it('opens another shop from settings, with that shop\'s own figures', async () => {
  open('/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Open Second Shop' }));
  await waitFor(() => expect(shopsAsked.at(-1)).toBe('b2'));
  expect(window.location.pathname).toBe('/');
  expect(loadWebSession()).toMatchObject({ businessId: 'b2', businessName: 'Second Shop' });
});
