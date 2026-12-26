import { answerNeed, type CustomerAnswer } from './answers.js';
import { partyLine, partyText } from './collections.js';
import { GUIDES, guideText, type GuideId } from './guides.js';
import { countPaperBills, searchByWords, searchItems, showDay, type ShopItem } from './shop-billing.js';
import { dayBefore } from './shop-purchasing.js';

/** The Today screen and quick search, the same on web and phone. */

/** What the server sends for the Today screen. A figure the person may not see is null. */
export interface TodayFigures {
  kpis: {
    receivablesPaise?: number | null;
    payablesPaise?: number | null;
    photoBillsToCompleteCount?: number | null;
    pendingStocktakeCount?: number;
    /** Items at or under the limit the owner set. */
    runningLowCount?: number | null;
    /** Customers whose money is late or due today. */
    toCollectCount?: number | null;
    /** Customers who let the date they promised pass. */
    missedPromisesCount?: number | null;
    /** Customers whom the last reminder did not reach. */
    failedRemindersCount?: number | null;
    /** Payment QRs nobody has said about yet whether the money arrived. */
    paymentsToCheckCount?: number | null;
    /** What customers said on the payment page that nobody has settled. */
    answersToSettleCount?: number | null;
  };
  /** Bills dated today, before any returns. */
  today?: { date: string; billCount: number; totalPaise: number; creditPaise: number } | null;
  /** From today's bills and from customers paying old dues, as Day end counts it. */
  moneyIn?: { totalPaise: number; cashPaise: number; bankPaise: number } | null;
  /** The oldest of those answers. */
  firstAnswer?: Pick<CustomerAnswer, 'id' | 'customerName' | 'kind' | 'amountPaise'> | null;
  /** An earlier day that still has to be closed, or closed again. */
  dayToClose?: { date: string; status: 'OPEN' | 'CHANGED' } | null;
}

export type Need =
  | { id: 'paper' | 'collect' | 'missed' | 'failed' | 'qr' | 'count' | 'low'; text: string }
  | { id: 'day'; text: string; date: string }
  /** `answerId` when there is just one. */
  | { id: 'answers'; text: string; answerId: string | null };

/** What waits for the owner, most pressing first. Paper bills also count those only this device has. */
export function needsYou(figures: TodayFigures, paperBills: number): Need[] {
  const { kpis, dayToClose, today, firstAnswer = null } = figures;
  const counts = kpis.pendingStocktakeCount ?? 0;
  const low = kpis.runningLowCount ?? 0;
  const needs: Need[] = [];
  const answers = kpis.answersToSettleCount ?? 0;
  if (answers > 0) needs.push({ id: 'answers', text: answerNeed(answers, firstAnswer), answerId: answers === 1 ? (firstAnswer?.id ?? null) : null });
  if (paperBills > 0) needs.push({ id: 'paper', text: `${countPaperBills(paperBills)} to complete` });
  const qr = kpis.paymentsToCheckCount ?? 0;
  if (qr > 0) needs.push({ id: 'qr', text: `${qr} QR ${qr === 1 ? 'payment' : 'payments'} to check` });
  const collect = kpis.toCollectCount ?? 0;
  if (collect > 0) needs.push({ id: 'collect', text: `${collect} ${collect === 1 ? 'customer' : 'customers'} to collect from` });
  const missed = kpis.missedPromisesCount ?? 0;
  if (missed > 0) needs.push({ id: 'missed', text: `${missed} ${missed === 1 ? 'customer' : 'customers'} missed the promised date` });
  const failed = kpis.failedRemindersCount ?? 0;
  if (failed > 0) needs.push({ id: 'failed', text: `${failed} ${failed === 1 ? 'reminder' : 'reminders'} did not arrive` });
  if (dayToClose) {
    const day = today && dayToClose.date === dayBefore(today.date) ? 'Yesterday' : showDay(dayToClose.date);
    needs.push({ id: 'day', date: dayToClose.date, text: dayToClose.status === 'OPEN' ? `${day} is not closed yet` : `${day} changed after it was closed` });
  }
  if (counts > 0) needs.push({ id: 'count', text: `${counts} stock ${counts === 1 ? 'count' : 'counts'} to finish` });
  if (low > 0) needs.push({ id: 'low', text: `${low} ${low === 1 ? 'item is' : 'items are'} running low` });
  return needs;
}

/** Only an item whose owner set a limit can run low. */
export const isRunningLow = (item: Pick<ShopItem, 'onHandQty' | 'lowStockQty'>): boolean =>
  item.lowStockQty !== null && Number(item.onHandQty) <= Number(item.lowStockQty);

/** What stands in for an amount while amounts are hidden. The space does not break over two lines. */
export const HIDDEN_AMOUNT = '₹\u00a0••••';

// --- Quick search ---

/** The places quick search can open, the most used first. `also` holds other words people type for them. */
export const QUICK_PAGES = [
  { id: 'new-bill', title: 'New bill', also: 'sale sell invoice' },
  { id: 'receive', title: 'Receive payment', also: 'money customer paid dues' },
  { id: 'collect', title: 'Collect dues', also: 'late udhaar promise reminder khata' },
  { id: 'qr-payments', title: 'QR payments', also: 'upi money arrived check scan' },
  { id: 'answers', title: 'Customer answers', also: 'paid proof screenshot wrong amount check' },
  { id: 'new-purchase', title: 'Add purchase', also: 'buy supplier bill' },
  { id: 'new-expense', title: 'Add expense', also: 'spend rent salary' },
  { id: 'day-end', title: 'Day end', also: 'close the day cash drawer count' },
  { id: 'pay', title: 'Pay supplier', also: 'payment money' },
  { id: 'new-customer', title: 'Add customer', also: 'new' },
  { id: 'new-supplier', title: 'Add supplier', also: 'new' },
  { id: 'new-item', title: 'Add item', also: 'new product' },
  { id: 'bills', title: 'Bills', also: 'sales invoices' },
  { id: 'paper-bills', title: 'Paper bills', also: 'photos snap' },
  { id: 'customers', title: 'Customers', also: 'dues udhaar' },
  { id: 'products', title: 'Products', also: 'items prices' },
  { id: 'running-low', title: 'Running low', also: 'stock items' },
  { id: 'stock', title: 'Stock', also: 'quantity' },
  { id: 'count', title: 'Stock count', also: '' },
  { id: 'purchases', title: 'Purchases', also: 'supplier bills orders' },
  { id: 'suppliers', title: 'Suppliers', also: 'vendors' },
  { id: 'expenses', title: 'Expenses', also: 'spending' },
  { id: 'money', title: 'Cash and bank', also: 'balance' },
  { id: 'reports', title: 'Reports', also: 'profit gst dues' },
  { id: 'opening', title: 'Starting balances', also: 'opening' },
  { id: 'accounts', title: 'For your CA', also: 'accounts trial balance entries journal' },
  { id: 'business-card', title: 'Business card', also: 'share shop phone address upi qr visiting' },
  { id: 'settings', title: 'Settings', also: 'shop sign out dark look' },
  { id: 'help', title: 'Help', also: 'guide how to learn' },
] as const;
export type QuickPage = (typeof QUICK_PAGES)[number]['id'];

interface QuickParty { id: string; displayName: string; phone: string | null; gstin: string | null; customerNumber?: number | undefined }
interface QuickBill { id: string; invoiceNumber: string; buyerName?: string | null; customerName?: string | null; saleDate: string }
export interface QuickLists {
  customers: readonly QuickParty[];
  suppliers: readonly QuickParty[];
  items: readonly ShopItem[];
  bills: readonly QuickBill[];
}

export type QuickFound = { title: string; sub: string } & (
  | { kind: 'page'; id: QuickPage }
  | { kind: 'guide'; id: GuideId }
  | { kind: 'customer' | 'supplier' | 'item' | 'bill'; id: string }
);
export interface QuickGroup { label: string; found: QuickFound[] }

const EACH = 5;

/** What matches the typed words, in groups. Nothing typed shows the most used places. No amounts: someone may be looking on. */
export function quickSearch(lists: QuickLists, query: string): QuickGroup[] {
  const pages = searchByWords(QUICK_PAGES, query, (p) => `${p.title} ${p.also}`, EACH);
  const groups: QuickGroup[] = [{ label: query.trim() ? 'Go to' : 'Often used', found: pages.map((p) => ({ kind: 'page', id: p.id, title: p.title, sub: '' })) }];
  if (query.trim()) {
    const parties = (kind: 'customer' | 'supplier', all: readonly QuickParty[]): QuickFound[] =>
      searchByWords(all, query, partyText, EACH)
        .map((p) => ({ kind, id: p.id, title: p.displayName, sub: p.phone || p.customerNumber ? partyLine(p) : '' }));
    const bills = searchByWords(lists.bills, query, (b) => `${b.customerName ?? b.buyerName ?? 'Walk-in customer'} ${b.invoiceNumber} ${showDay(b.saleDate)}`, EACH);
    groups.unshift(
      { label: 'Customers', found: parties('customer', lists.customers) },
      { label: 'Suppliers', found: parties('supplier', lists.suppliers) },
      { label: 'Items', found: searchItems(lists.items, query, EACH).map((i) => ({ kind: 'item', id: i.productId, title: i.name, sub: '' })) },
      { label: 'Bills', found: bills.map((b) => ({ kind: 'bill', id: b.id, title: b.customerName ?? b.buyerName ?? 'Walk-in customer', sub: `${b.invoiceNumber} · ${showDay(b.saleDate)}` })) },
    );
    groups.push({ label: 'How to', found: searchByWords(GUIDES, query, guideText, EACH).map((g) => ({ kind: 'guide', id: g.id, title: g.title, sub: '' })) });
  }
  return groups.filter((g) => g.found.length > 0);
}
