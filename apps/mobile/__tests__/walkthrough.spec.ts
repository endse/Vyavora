import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GUIDES, walkOf } from '@vyavora/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openForWalk, openList, openRoute, openTab, placeInView, START } from '../src/shop/navigation';
import { keepTour, savedTour } from '../src/shop/prefs';

const kept = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  getItem: (key: string) => kept.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void kept.set(key, value),
}));
beforeEach(() => kept.clear());

const walks = GUIDES.filter((g) => g.walk).map((g) => ({ id: g.id, ...walkOf(g.id)! }));

describe('where a walkthrough opens', () => {
  it.each(walks.map((w) => [w.id, w.place] as const))('%s opens its own screen from anywhere', (_, place) => {
    const helpOpen = openRoute(openRoute(openTab(START, 'books'), { name: 'settings' }), { name: 'help' });
    for (const from of [START, helpOpen, openList(START, 'customers')]) expect(placeInView(openForWalk(from, place))).toBe(place);
  });

  it('comes back to a half-typed screen instead of opening another', () => {
    const typing = openRoute(START, { name: 'product', id: 'new' });
    const help = openRoute(openRoute(typing, { name: 'help', place: 'new-item' }), { name: 'help', guide: 'add-item' });
    expect(openForWalk(help, 'new-item').stack).toEqual(typing.stack);
  });

  it('closes the help it was started from, so going back does not return there', () => {
    const help = openRoute(openRoute(START, { name: 'settings' }), { name: 'help', guide: 'new-bill' });
    expect(openForWalk(help, 'new-bill').stack.map((s) => s.route.name)).toEqual(['settings', 'new-bill']);
    expect(openForWalk(help, 'today').stack).toEqual([]);
  });

  it('is over on any other screen', () => {
    const bill = openForWalk(START, 'new-bill');
    expect(placeInView(openRoute(bill, { name: 'bill', id: '1' }))).toBe('bill');
    expect(placeInView(openRoute(bill, { name: 'help', place: 'new-bill' }))).toBeNull();
  });
});

it('every step points at a control this app names', () => {
  const where: Record<string, string[]> = {
    today: ['home.tsx', 'ui.tsx', '../App.tsx'], 'new-bill': ['new-bill.tsx'], 'paper-bills': ['paper-bills.tsx'], receive: ['payments.tsx'],
    'new-item': ['products.tsx'], 'new-purchase': ['new-purchase.tsx'], 'new-expense': ['money.tsx'], 'day-end': ['day-end.tsx'],
  };
  const shop = join(__dirname, '../src/shop');
  for (const { place, steps } of walks) {
    const source = where[place]!.map((f) => readFileSync(join(shop, f), 'utf8')).join('\n');
    for (const { spot } of steps) expect(source, `${place}: ${spot}`).toContain(`<Spot name="${spot}"`);
  }
});

it('keeps that the tour was answered', () => {
  expect(savedTour()).toBe(false);
  keepTour();
  expect(savedTour()).toBe(true);
});
