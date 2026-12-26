import { describe, expect, it } from 'vitest';
import { QUICK_PAGES, emptyProduct, isRunningLow, needsYou, quickSearch, readProduct, type QuickLists, type ShopItem, type TodayFigures } from '../src/index';

const item = (productId: string, name: string, extra: Partial<ShopItem> = {}): ShopItem => ({
  productId, variantId: `v${productId}`, name, hsnSac: null, taxRatePercent: '18', unitCode: 'PCS', sellingPricePaise: 100, priceIncludesTax: true,
  lastCostPaise: 0, onHandQty: '5.000000', lowStockQty: null, sku: `P-${productId}`, barcode: null, reviewNote: null, ...extra,
});
const today = { date: '2026-12-26', billCount: 0, totalPaise: 0, creditPaise: 0 };

describe('what needs the owner', () => {
  const texts = (figures: Partial<TodayFigures>, paper = 0) => needsYou({ kpis: {}, today, ...figures }, paper).map((n) => n.text);

  it('is empty when nothing waits, also with figures from an older server or hidden ones', () => {
    expect(texts({})).toEqual([]);
    expect(needsYou({ kpis: { runningLowCount: null, photoBillsToCompleteCount: null } }, 0)).toEqual([]);
  });

  it('says each thing in plain words, most pressing first', () => {
    expect(texts({ kpis: { pendingStocktakeCount: 1, runningLowCount: 4 }, dayToClose: { date: '2026-12-25', status: 'OPEN' } }, 2)).toEqual([
      '2 paper bills to complete', 'Yesterday is not closed yet', '1 stock count to finish', '4 items are running low',
    ]);
    expect(texts({ kpis: { runningLowCount: 1 }, dayToClose: { date: '2026-12-22', status: 'CHANGED' } }, 1)).toEqual([
      '1 paper bill to complete', '22 Dec changed after it was closed', '1 item is running low',
    ]);
    expect(texts({ kpis: { toCollectCount: 3, missedPromisesCount: 1, failedRemindersCount: 2, answersToSettleCount: 1 } })).toEqual([
      '1 customer answer to settle', '3 customers to collect from', '1 customer missed the promised date', '2 reminders did not arrive',
    ]);
  });
});

describe('running low', () => {
  it('needs a limit the owner set, and counts reaching it', () => {
    expect(isRunningLow(item('1', 'A', { onHandQty: '0' }))).toBe(false);
    expect(isRunningLow(item('1', 'A', { lowStockQty: '5.000000' }))).toBe(true);
    expect(isRunningLow(item('1', 'A', { lowStockQty: '4.500000' }))).toBe(false);
    expect(isRunningLow(item('1', 'A', { lowStockQty: '0.000000', onHandQty: '0.000000' }))).toBe(true);
  });

  it('reads the limit from the item form', () => {
    const read = (lowStock: string) => readProduct({ ...emptyProduct, name: 'Pipe', lowStock });
    expect(read('')).toMatchObject({ ok: true, lowStockQty: null });
    expect(read(' 2.5 ')).toMatchObject({ ok: true, lowStockQty: '2.5' });
    for (const wrong of ['-1', 'ten', '1,000', '.']) expect(read(wrong)).toMatchObject({ ok: false, field: 'lowStock' });
  });
});

describe('quick search', () => {
  const lists: QuickLists = {
    customers: [{ id: 'c1', displayName: 'Ramesh Patil', phone: '9822012345', gstin: null }],
    suppliers: [{ id: 's1', displayName: 'Sharma Traders', phone: null, gstin: '27AAAAA0000A1Z5' }],
    items: [item('p1', 'Ramset nail'), ...Array.from({ length: 9 }, (_, i) => item(`e${i}`, `Elbow ${i}`))],
    bills: [
      { id: 'b1', invoiceNumber: 'INV-0007', customerName: 'Ramesh Patil', buyerName: null, saleDate: '2026-12-25' },
      { id: 'b2', invoiceNumber: 'INV-0008', customerName: null, buyerName: null, saleDate: '2026-12-26' },
    ],
  };
  const found = (query: string) => quickSearch(lists, query).map((g) => [g.label, ...g.found.map((f) => f.id)]);

  it('starts with the places used most', () => {
    expect(quickSearch(lists, ' ')).toEqual([{ label: 'Often used', found: QUICK_PAGES.slice(0, 5).map((p) => ({ kind: 'page', id: p.id, title: p.title, sub: '' })) }]);
  });

  it('finds people, items and bills together, five of each at most', () => {
    expect(found('ram')).toEqual([['Customers', 'c1'], ['Items', 'p1'], ['Bills', 'b1']]);
    expect(found('elbow')).toEqual([['Items', 'e0', 'e1', 'e2', 'e3', 'e4']]);
    expect(found('0008')).toEqual([['Bills', 'b2']]);
    expect(found('98220')).toEqual([['Customers', 'c1']]);
    expect(found('27aaaaa')).toEqual([['Suppliers', 's1']]);
    expect(found('zzz')).toEqual([]);
  });

  it('finds a place by another word for it', () => {
    expect(found('trial')).toEqual([['Go to', 'accounts'], ['How to', 'for-ca']]);
    expect(found('close the day')[0]).toEqual(['Go to', 'day-end']);
    expect(new Set(QUICK_PAGES.map((p) => p.id)).size).toBe(QUICK_PAGES.length);
  });

  it('never shows an amount', () => {
    for (const query of ['', 'ram', 'inv', 'elbow']) expect(JSON.stringify(quickSearch(lists, query))).not.toContain('₹');
  });
});
