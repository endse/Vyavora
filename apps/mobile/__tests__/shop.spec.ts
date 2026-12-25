import { newBill } from '@vyavora/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTop, openRoute, START, swapTop } from '../src/shop/navigation';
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
const { keepDraft, loadDraft } = await import('../src/shop/drafts');

describe('the two looks', () => {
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
  it('ignores a double tap', () => {
    const once = openRoute(START, { name: 'new-bill' });
    expect(openRoute(once, { name: 'new-bill' })).toBe(once);
  });

  it('goes back from a saved bill to where the bill was started, not into the bill form', () => {
    const making = openRoute({ ...START, tab: 'bills' }, { name: 'new-bill' });
    const saved = swapTop(making, { name: 'bill', id: 'b1', justSaved: true });
    expect(saved.stack.map((s) => s.route.name)).toEqual(['bill']);
    expect(saved.stack[0]!.key).not.toBe(making.stack[0]!.key);
    const bills = closeTop(saved)!;
    expect(bills).toMatchObject({ tab: 'bills', stack: [] });
    const home = closeTop(bills)!;
    expect(home.tab).toBe('home');
    expect(closeTop(home)).toBeNull();
  });
});

describe('the bill being made', () => {
  beforeEach(() => files.clear());

  it('is kept for each shop, newest last, and forgotten once saved', async () => {
    const bill = newBill('key-1');
    void keepDraft('shop-a', { ...bill, creditReason: 'older' });
    void keepDraft('shop-a', { ...bill, creditReason: 'newer' });
    expect(await loadDraft('shop-a')).toEqual({ ...bill, creditReason: 'newer' });
    expect(await loadDraft('shop-b')).toBeNull();
    await keepDraft('shop-a', null);
    expect(await loadDraft('shop-a')).toBeNull();
  });

  it('starts afresh when the kept file is damaged', async () => {
    files.set('file:///app/bill-draft-shop-a.json', '{"key":"k"');
    expect(await loadDraft('shop-a')).toBeNull();
  });
});
