import { newBill, newPurchase } from '@vyavora/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTop, openList, openRoute, openTab, START, swapTop, viewOf } from '../src/shop/navigation';
import { palette, setLook, themed } from '../src/theme';

const files = new Map<string, string>();
vi.mock('expo-file-system', () => ({
  documentDirectory: 'file:///app/',
  readAsStringAsync: async (path: string) => {
    const text = files.get(path);
    if (text === undefined) throw new Error('no such file');
    return text;
  },
  // The first write is the slowest, so writes that do not wait would land in the wrong order.
  writeAsStringAsync: async (path: string, text: string) => {
    await new Promise((done) => setTimeout(done, files.size === 0 ? 20 : 1));
    files.set(path, text);
  },
  deleteAsync: async (path: string) => void files.delete(path),
}));
const { keepDraft, keepPurchase, loadDraft, loadPurchase } = await import('../src/shop/drafts');

/** How far apart two colours are for the eye, from 1 to 21. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * blue!;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('the two looks', () => {
  it.each(['light', 'dark'] as const)('can be read in the %s look', (look) => {
    setLook(look);
    for (const behind of [palette.bg, palette.surface]) {
      for (const ink of ['text', 'muted', 'lime', 'green', 'amber', 'red'] as const) expect(contrast(palette[ink], behind), ink).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(palette.limeInk, palette.limeFill)).toBeGreaterThanOrEqual(4.5);
  });

  afterEach(() => setLook('light'));

  it('starts light, and colours and styles follow a change', () => {
    const styles = themed(() => ({ page: { color: palette.bg } }));
    const light = palette.bg;
    expect(styles.page.color).toBe(light);
    setLook('dark');
    expect(palette.bg).not.toBe(light);
    expect(styles.page.color).toBe(palette.bg);
    setLook('light');
    expect(styles.page.color).toBe(light);
  });
});

describe('moving between screens', () => {
  it('opens each section on its first list, then where it was left', () => {
    expect(viewOf(START)).toBe('today');
    expect(viewOf(openTab(START, 'stock'))).toBe('products');
    const suppliers = openList(START, 'suppliers');
    expect(suppliers.tab).toBe('stock');
    const sell = openTab(suppliers, 'sell');
    expect(viewOf(sell)).toBe('bills');
    expect(viewOf(openTab(sell, 'stock'))).toBe('suppliers');
    expect(openList(START, 'collect').tab).toBe('sell');
  });

  it('closes what was open over a section when another is chosen', () => {
    const making = openRoute(START, { name: 'new-bill' });
    expect(openTab(making, 'books').stack).toEqual([]);
  });

  it('ignores a double tap', () => {
    const once = openRoute(START, { name: 'new-bill' });
    expect(openRoute(once, { name: 'new-bill' })).toBe(once);
  });

  it('goes back from a saved bill to where the bill was started, not into the bill form', () => {
    const making = openRoute(openList(START, 'bills'), { name: 'new-bill' });
    const saved = swapTop(making, { name: 'bill', id: 'b1', justSaved: true });
    expect(saved.stack.map((s) => s.route.name)).toEqual(['bill']);
    expect(saved.stack[0]!.key).not.toBe(making.stack[0]!.key);
    const bills = closeTop(saved)!;
    expect(bills).toMatchObject({ tab: 'sell', stack: [] });
    const home = closeTop(bills)!;
    expect(home.tab).toBe('today');
    expect(closeTop(home)).toBeNull();
  });
});

it('goes back from a saved purchase to where it was started', () => {
  const list = openRoute(START, { name: 'purchases' });
  const saved = swapTop(openRoute(list, { name: 'new-purchase', kind: 'BILL' }), { name: 'purchase', id: 'p1' });
  expect(saved.stack.map((s) => s.route.name)).toEqual(['purchases', 'purchase']);
  expect(closeTop(saved)!.stack.map((s) => s.route.name)).toEqual(['purchases']);
});

describe('the bill being made', () => {
  beforeEach(() => files.clear());

  it('is kept for each shop, newest last, and forgotten once saved', async () => {
    const bill = newBill('key-1');
    void keepDraft('shop-a', { ...bill, creditReason: 'older' });
    void keepDraft('shop-a', { ...bill, creditReason: 'newer' });
    expect(await loadDraft('shop-a')).toEqual({ ...bill, creditReason: 'newer' });
    expect(await loadDraft('shop-b')).toBeNull();
    // A paper bill being typed in is kept beside it.
    await keepDraft('shop-a', newBill('paper'), 'photo-1');
    await keepDraft('shop-a', null);
    expect(await loadDraft('shop-a')).toBeNull();
    expect((await loadDraft('shop-a', 'photo-1'))?.key).toBe('paper');
  });

  it('starts afresh when the kept file is damaged', async () => {
    // From before card was taken away.
    files.set('file:///app/bill-draft-shop-a.json', JSON.stringify({ ...newBill('old'), payMode: 'CARD' }));
    expect(await loadDraft('shop-a')).toMatchObject({ key: 'old', payMode: 'CASH' });
    files.set('file:///app/bill-draft-shop-a.json', '{"key":"k"');
    expect(await loadDraft('shop-a')).toBeNull();
  });
});

describe('the purchase being typed', () => {
  beforeEach(() => files.clear());

  it('is kept apart from the bill, and apart for each order or delivery it is about', async () => {
    const typed = (key: string) => newPurchase(key, 'BILL');
    await keepDraft('shop-a', newBill('bill'));
    await keepPurchase('shop-a', { kind: 'BILL' }, typed('plain'));
    await keepPurchase('shop-a', { kind: 'BILL', poId: 'po1' }, typed('order'));
    await keepPurchase('shop-a', { kind: 'BILL', grnId: 'grn1' }, typed('goods'));
    await keepPurchase('shop-a', { kind: 'BILL' }, null);
    expect(await loadPurchase('shop-a', { kind: 'BILL' })).toBeNull();
    expect((await loadPurchase('shop-a', { kind: 'BILL', poId: 'po1' }))?.key).toBe('order');
    expect((await loadPurchase('shop-a', { kind: 'BILL', grnId: 'grn1' }))?.key).toBe('goods');
    expect(await loadPurchase('shop-a', { kind: 'GOODS', poId: 'po1' })).toBeNull();
    expect(await loadPurchase('shop-b', { kind: 'BILL', poId: 'po1' })).toBeNull();
    expect((await loadDraft('shop-a'))?.key).toBe('bill');
  });
});
