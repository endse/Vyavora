import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GUIDES_FOR, PAY_LABELS, namedControls } from '@vyavora/contracts';
import { describe, expect, it } from 'vitest';
import { helpPlaceOf, VIEW_HELP } from '../src/shop/help-places';
import { LISTS } from '../src/shop/navigation';
import type { Route } from '../src/shop/use-shop';

/** One of each route; the type makes a new route join this list. */
const ROUTES: { [N in Route['name']]: Extract<Route, { name: N }> } = {
  'new-bill': { name: 'new-bill' }, bill: { name: 'bill', id: '1' }, 'paper-bills': { name: 'paper-bills' }, 'paper-bill': { name: 'paper-bill', id: '1' },
  party: { name: 'party', kind: 'customer', id: '1' }, suppliers: { name: 'suppliers' }, product: { name: 'product', id: '1' }, 'running-low': { name: 'running-low' },
  search: { name: 'search' }, settings: { name: 'settings' }, help: { name: 'help' }, 'sale-return': { name: 'sale-return', id: '1' },
  payment: { name: 'payment', kind: 'customer' }, purchases: { name: 'purchases' }, 'new-purchase': { name: 'new-purchase', kind: 'BILL' },
  purchase: { name: 'purchase', id: '1' }, 'purchase-return': { name: 'purchase-return', id: '1' }, order: { name: 'order', id: '1' }, stock: { name: 'stock' },
  counts: { name: 'counts' }, count: { name: 'count', id: '1' }, expenses: { name: 'expenses' }, 'new-expense': { name: 'new-expense' }, money: { name: 'money' },
  'move-money': { name: 'move-money' }, opening: { name: 'opening' }, 'day-end': { name: 'day-end' }, reports: { name: 'reports' }, report: { name: 'report', show: 'gst' },
  statement: { name: 'statement', kind: 'customer', id: '1' }, 'qr-payments': { name: 'qr-payments' }, 'qr-payment': { name: 'qr-payment', id: '1' },
  'qr-arrived': { name: 'qr-arrived', id: '1' }, answers: { name: 'answers' }, answer: { name: 'answer', id: '1' }, 'answer-arrived': { name: 'answer-arrived', id: '1' },
  notifications: { name: 'notifications' }, 'business-card': { name: 'business-card' },
  earlier: { name: 'earlier', show: 'accounting' },
};

describe('help for each screen', () => {
  it('has guides for every route except help itself', () => {
    const without = Object.values(ROUTES).filter((r) => {
      const place = helpPlaceOf(r);
      return !place || !GUIDES_FOR[place];
    });
    expect(without.map((r) => r.name)).toEqual(['help']);
  });

  it('has guides for every section view', () => {
    for (const view of ['today', 'books', ...Object.values(LISTS).flat().map((l) => l.id)] as const) expect(GUIDES_FOR[VIEW_HELP[view]].length).toBeGreaterThan(0);
  });

  it('tells apart the jobs that share a screen', () => {
    expect(helpPlaceOf({ name: 'party', kind: 'supplier', id: 'new' })).toBe('new-supplier');
    expect(helpPlaceOf({ name: 'payment', kind: 'supplier' })).toBe('pay');
    expect(helpPlaceOf({ name: 'new-purchase', kind: 'GOODS', poId: '1' })).toBe('new-goods');
    expect(helpPlaceOf({ name: 'new-purchase', kind: 'ORDER' })).toBe('new-order');
    expect(helpPlaceOf({ name: 'earlier', show: 'assistant' })).toBeNull();
  });
});

it('names only buttons and boxes that this app has', () => {
  const read = (dir: string, skip: string) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && f !== skip).map((f) => readFileSync(join(dir, f), 'utf8'));
  const source = [...read(join(__dirname, '../src/shop'), 'help.tsx'), ...read(join(__dirname, '../src/components'), ''), ...read(join(__dirname, '../../../packages/contracts/src'), 'guides.ts')].join('\n');
  const pay = new Set(Object.values(PAY_LABELS).map((l) => `${l} (₹)`));
  // Importing from Excel is only on the web, and its guide says so.
  const known = new Set(['+', '?', 'V']);
  expect(namedControls('phone').filter(({ guide, text }) => guide !== 'import-items' && !known.has(text) && !pay.has(text) && !source.includes(text))).toEqual([]);
});
