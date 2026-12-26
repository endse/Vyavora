import type { StockLossReason } from './commerce.js';
import { formatPaiseToInr } from './money.js';
import type { PaymentMode, PurchaseQuote } from './purchases.js';
import { parseQty, parseRupees, qtyText, rupeesText, stepQty, unitLabel, type ShopItem } from './shop-billing.js';

/** How the web and Android apps turn typing into purchases, payments, returns and stock counts. */

// --- Dates ---

/** Reads 5/3/2026, 05-03-26 or 5.3 as a date, day first. Without a year it is the latest such day up to today, or with `ahead` the next one from today. */
export function parseTypedDate(text: string, today: string, ahead = false): string | null {
  const match = /^(\d{1,2})[/\-. ](\d{1,2})(?:[/\-. ](\d{2}|\d{4}))?$/.exec(text.trim());
  if (!match) return null;
  const [day, month] = [match[1]!.padStart(2, '0'), match[2]!.padStart(2, '0')];
  const typedYear = match[3];
  const on = (year: number) => {
    const iso = `${year}-${month}-${day}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
  };
  if (typedYear) return on(typedYear.length === 2 ? 2000 + Number(typedYear) : Number(typedYear));
  const thisYear = Number(today.slice(0, 4));
  const date = on(thisYear);
  if (ahead) return date && date < today ? on(thisYear + 1) : date;
  return date && date > today ? on(thisYear - 1) : date;
}

/** 2026-03-05 → 05/03/2026 */
export const typedDate = (iso: string): string => iso.split('-').reverse().join('/');

export function dayBefore(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

// --- Purchases ---

/** BILL: goods with their bill. GOODS: goods now, the bill later. ORDER: nothing has come yet. */
export type PurchaseKind = 'BILL' | 'GOODS' | 'ORDER';

export interface PurchaseSupplier {
  id: string;
  displayName: string;
  gstin: string | null;
}

export interface PurchaseLine {
  variantId: string;
  poLineId?: string;
  name: string;
  unitCode: string | null;
  /** The last price paid, before GST; 0 when there is none. */
  lastCostPaise: number;
  /** Kept as typed. */
  gstRate: string;
  qty: string;
  price: string;
}

export const SUPPLIER_PAY = ['LATER', 'CASH', 'UPI', 'BANK'] as const;
export type SupplierPay = (typeof SUPPLIER_PAY)[number];
export const PAYMENT_LABELS: Record<SupplierPay, string> = { LATER: 'Later', CASH: 'Cash', UPI: 'UPI', BANK: 'Bank' };

export interface PurchaseDraft {
  key: string;
  kind: PurchaseKind;
  supplier: PurchaseSupplier | null;
  /** The order these goods came from. */
  poId?: string;
  /** Goods already in stock that this bill is for; their items and quantities stay as they arrived. */
  grnId?: string;
  billNumber: string;
  /** Empty means today. */
  date: string;
  /** Null follows the supplier: yes when they have a GST number. */
  gst: boolean | null;
  pricesIncludeTax: boolean;
  billTotal: string;
  lines: PurchaseLine[];
  pay: SupplierPay;
  /** Empty means the whole bill. */
  paid: string;
  reference: string;
}

export function newPurchase(key: string, kind: PurchaseKind, start: Partial<PurchaseDraft> = {}): PurchaseDraft {
  return {
    key, kind, supplier: null, billNumber: '', date: '', gst: null, pricesIncludeTax: false, billTotal: '',
    lines: [], pay: 'LATER', paid: '', reference: '', ...start,
  };
}

export const chargesGst = (draft: PurchaseDraft): boolean => Boolean(draft.supplier?.gstin) && (draft.gst ?? true);

function lastPriceText(line: Pick<PurchaseLine, 'lastCostPaise' | 'gstRate'>, withTax: boolean): string {
  if (line.lastCostPaise <= 0) return '';
  return rupeesText(withTax ? Math.round((line.lastCostPaise * (100 + Number(line.gstRate))) / 100) : line.lastCostPaise);
}

export function purchaseLine(item: ShopItem, withTax: boolean, start: Partial<PurchaseLine> = {}): PurchaseLine {
  const line = {
    variantId: item.variantId, name: item.name, unitCode: item.unitCode, lastCostPaise: item.lastCostPaise,
    gstRate: qtyText(item.taxRatePercent),
  };
  return { ...line, qty: '1', price: lastPriceText(line, withTax), ...start };
}

export function addToPurchase(draft: PurchaseDraft, item: ShopItem): PurchaseDraft {
  if (draft.lines.some((l) => l.variantId === item.variantId)) {
    return changePurchaseLine(draft, item.variantId, (l) => ({ qty: stepQty(l.qty, 1) }));
  }
  return { ...draft, lines: [...draft.lines, purchaseLine(item, draft.pricesIncludeTax)] };
}

export function changePurchaseLine(
  draft: PurchaseDraft,
  variantId: string,
  patch: (line: PurchaseLine) => Partial<PurchaseLine>,
): PurchaseDraft {
  return { ...draft, lines: draft.lines.map((l) => (l.variantId === variantId ? { ...l, ...patch(l) } : l)) };
}

export const removePurchaseLine = (draft: PurchaseDraft, variantId: string): PurchaseDraft => ({
  ...draft,
  lines: draft.lines.filter((l) => l.variantId !== variantId),
});

/** Says how the typed prices are to be read. Prices filled in by the app are put in the new form. */
export function setPricesIncludeTax(draft: PurchaseDraft, pricesIncludeTax: boolean): PurchaseDraft {
  return {
    ...draft,
    pricesIncludeTax,
    lines: draft.lines.map((l) =>
      l.price === lastPriceText(l, draft.pricesIncludeTax) ? { ...l, price: lastPriceText(l, pricesIncludeTax) } : l,
    ),
  };
}

function typedLines(draft: PurchaseDraft) {
  const lines: Array<{ variantId: string; poLineId?: string; quantity: string; pricePaise: number; taxRatePercent: string }> = [];
  for (const line of draft.lines) {
    const quantity = parseQty(line.qty);
    const pricePaise = parseRupees(line.price);
    if (!quantity || pricePaise === null || !/^\d{1,2}(\.\d{1,4})?$/.test(line.gstRate)) return null;
    lines.push({
      variantId: line.variantId, ...(line.poLineId ? { poLineId: line.poLineId } : {}), quantity, pricePaise,
      taxRatePercent: Number(line.gstRate).toFixed(4),
    });
  }
  return lines.length > 0 ? lines : null;
}

/** What to ask the server to add up, or null while something is not finished. Orders are not priced. */
export function purchaseQuoteBody(draft: PurchaseDraft, today: string) {
  const lines = typedLines(draft);
  if (!draft.supplier || !lines || draft.kind === 'ORDER') return null;
  const billTotalPaise = draft.kind === 'BILL' && draft.billTotal.trim() ? parseRupees(draft.billTotal) : null;
  return {
    supplierId: draft.supplier.id,
    billDate: draft.date || today,
    chargesGst: chargesGst(draft),
    pricesIncludeTax: chargesGst(draft) && draft.pricesIncludeTax,
    ...(billTotalPaise ? { billTotalPaise } : {}),
    lines,
  };
}

/** Rough value of an order, before GST. */
export const orderValuePaise = (draft: PurchaseDraft): number =>
  draft.lines.reduce((sum, l) => sum + Math.round(Number(parseQty(l.qty) ?? 0) * (parseRupees(l.price) ?? 0)), 0);

/** The one thing to fix before this can be saved. Null when it is ready. */
export function purchaseProblem(draft: PurchaseDraft, quote: PurchaseQuote | null): string | null {
  if (!draft.supplier) return 'Choose the supplier.';
  if (draft.kind === 'BILL' && !draft.billNumber.trim()) return "Enter the number printed on the supplier's bill.";
  if (draft.lines.length === 0) return 'Add an item.';
  for (const line of draft.lines) {
    if (!parseQty(line.qty)) return `Enter the quantity of ${line.name}.`;
    // An order may go out before the price is known. A free item on a bill has 0 typed in.
    if (parseRupees(line.price) === null && !(draft.kind === 'ORDER' && !line.price.trim())) return `Enter the price of ${line.name}.`;
  }
  if (draft.kind === 'ORDER') return null;
  if (draft.billTotal.trim() && !parseRupees(draft.billTotal)) return 'Check the total on the bill.';
  if (!quote) return 'Working out the total…';
  if (quote.subtotalPaise <= 0) return 'The total must be more than zero.';
  if (draft.kind !== 'BILL') return null;
  if (quote.differencePaise !== 0) {
    const [gap, way] = [Math.abs(quote.differencePaise), quote.differencePaise > 0 ? 'more' : 'less'];
    return `Their bill is ${formatPaiseToInr(gap)} ${way} than these items. Check quantities, prices and GST.`;
  }
  if (draft.pay !== 'LATER' && draft.paid.trim()) {
    const paid = parseRupees(draft.paid);
    if (!paid) return 'Check the amount paid.';
    if (paid > quote.totalPaise) return 'The amount paid is more than the bill.';
  }
  return null;
}

/** The route and body that save this draft. Only call it when purchaseProblem gives null. */
export function purchaseRequest(draft: PurchaseDraft, today: string, quote: PurchaseQuote | null) {
  if (draft.kind === 'ORDER') {
    return {
      path: '/commerce/purchase-orders',
      body: {
        supplierId: draft.supplier!.id,
        orderDate: draft.date || today,
        lines: draft.lines.map((l) => ({ variantId: l.variantId, quantity: parseQty(l.qty)!, unitCostPaise: parseRupees(l.price) ?? 0 })),
      },
    };
  }
  const { billDate, billTotalPaise, ...priced } = purchaseQuoteBody(draft, today)!;
  const order = draft.poId ? { poId: draft.poId } : {};
  if (draft.kind === 'GOODS') return { path: '/commerce/purchases/receive', body: { ...priced, ...order, receivedDate: billDate } };
  const reference = draft.reference.trim();
  return {
    path: '/commerce/purchases',
    body: {
      ...priced, ...order, billDate,
      ...(billTotalPaise ? { billTotalPaise } : {}),
      ...(draft.grnId ? { grnId: draft.grnId } : {}),
      supplierInvoiceNumber: draft.billNumber.trim(),
      ...(draft.pay === 'LATER'
        ? {}
        : {
            payment: {
              mode: draft.pay,
              amountPaise: draft.paid.trim() ? parseRupees(draft.paid)! : quote!.totalPaise,
              ...(reference && draft.pay !== 'CASH' ? { reference } : {}),
            },
          }),
    },
  };
}

/** Why something was not saved, and what to do. */
export function saveFailure(status: number | null, code: string | undefined, message: string): string {
  if (status === null || status >= 500) {
    return 'No answer from the server, so this may or may not be saved. Press Save again: it will not be saved twice.';
  }
  if (code === 'IDEMPOTENCY_CONFLICT') return 'This was already saved by an earlier try. Go back and check before entering it again.';
  return `Not saved. ${message}`;
}

/** The recent purchases screen. */
export interface PurchaseOverview {
  bills: Array<{
    id: string; billNumber: string; supplierInvoiceNumber: string; supplierId: string; supplierName: string;
    billDate: string; dueDate: string | null; totalPaise: number; duePaise: number;
  }>;
  waitingForBill: Array<{ id: string; grnNumber: string; supplierId: string; supplierName: string; receiptDate: string; costPaise: number }>;
  orders: Array<{ id: string; poNumber: string; supplierId: string; supplierName: string; orderDate: string; status: string; expectedTotalPaise: number }>;
}

export interface PurchaseDetail {
  id: string;
  billNumber: string;
  supplierInvoiceNumber: string;
  supplier: { id: string; displayName: string; gstin: string | null; phone: string | null };
  billDate: string;
  dueDate: string | null;
  subtotalPaise: number;
  roundOffPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  duePaise: number;
  notes: string | null;
  lines: Array<{
    id: string; variantId: string; description: string; unitCode: string; quantity: string; returnedQty: string;
    pricePaise: number; priceIncludesTax: boolean; taxRatePercent: string; totalPaise: number;
  }>;
  settlements: Array<{ type: string; number: string; date: string; amountPaise: number }>;
  returns: Array<{ id: string; debitNoteNumber: string; returnDate: string; reason: string; totalPaise: number }>;
}

// --- Money received and paid ---

export const PAYMENT_MODES = ['CASH', 'UPI', 'BANK'] as const satisfies readonly PaymentMode[];

export interface PaymentForm {
  amount: string;
  mode: PaymentMode;
  /** Empty means today. */
  date: string;
  reference: string;
}
export const emptyPayment: PaymentForm = { amount: '', mode: 'CASH', date: '', reference: '' };

export function readPayment(form: PaymentForm, today: string) {
  const amountPaise = parseRupees(form.amount);
  if (!amountPaise) return { ok: false as const, text: 'Enter the amount in rupees, like 500.' };
  const reference = form.reference.trim();
  return {
    ok: true as const,
    body: { mode: form.mode, amountPaise, date: form.date || today, ...(reference && form.mode !== 'CASH' ? { reference } : {}) },
  };
}

/** What the balance will be after this payment, so a wrong amount is noticed before saving. */
export function balanceAfter(who: 'customer' | 'supplier', owedPaise: number, amountPaise: number): string {
  const left = owedPaise - amountPaise;
  if (left === 0) return 'This settles everything.';
  if (left > 0) return `${formatPaiseToInr(left)} will still be owed.`;
  const extra = formatPaiseToInr(-left);
  return who === 'customer'
    ? `This is ${extra} more than they owe. It will be kept as their advance.`
    : `This is ${extra} more than you owe. It will go towards their next bill.`;
}

// --- Returns ---

export interface ReturnableLine {
  id: string;
  description: string;
  unitCode: string;
  quantity: string;
  returnedQty: string;
}
/** What is coming back: typed quantity by line, and whether it is too damaged to sell again. */
export type ReturnDraft = Record<string, { qty: string; damaged: boolean }>;

export function leftToReturn(line: Pick<ReturnableLine, 'quantity' | 'returnedQty'>): string {
  return qtyText((Math.round((Number(line.quantity) - Number(line.returnedQty)) * 1e6) / 1e6).toFixed(6));
}

export function readReturn(lines: readonly ReturnableLine[], draft: ReturnDraft, reason: string):
  | { ok: false; text: string }
  | { ok: true; reason: string; lines: Array<{ lineId: string; quantity: string; damaged: boolean }> } {
  const chosen: Array<{ lineId: string; quantity: string; damaged: boolean }> = [];
  for (const line of lines) {
    const typed = draft[line.id];
    if (!typed?.qty.trim() || /^0*\.?0*$/.test(typed.qty.trim())) continue;
    const quantity = parseQty(typed.qty);
    if (!quantity) return { ok: false, text: `Check the quantity of ${line.description}.` };
    if (Number(quantity) > Number(leftToReturn(line))) {
      return { ok: false, text: `Only ${leftToReturn(line)} ${unitLabel(line.unitCode)} of ${line.description} can come back.` };
    }
    chosen.push({ lineId: line.id, quantity, damaged: typed.damaged });
  }
  if (chosen.length === 0) return { ok: false, text: 'Enter how many are going back.' };
  if (!reason.trim()) return { ok: false, text: 'Write the reason.' };
  return { ok: true, reason: reason.trim(), lines: chosen };
}

export const REFUND_MODES = ['CASH', 'UPI', 'BANK', 'STORE_CREDIT'] as const;
export type RefundMode = (typeof REFUND_MODES)[number];
export const REFUND_LABELS: Record<RefundMode | 'CARD', string> = {
  CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank', STORE_CREDIT: 'Keep as advance',
};

export function saleReturnBody(
  read: Extract<ReturnType<typeof readReturn>, { ok: true }>,
  returnDate: string,
  refundMode: RefundMode,
) {
  return {
    returnDate, reason: read.reason, refundMode,
    lines: read.lines.map((l) => ({
      saleLineId: l.lineId, quantity: l.quantity,
      ...(l.damaged ? { disposition: 'WRITE_OFF', writeOffReason: 'THEFT_DAMAGE' } : { disposition: 'RESTOCK' }),
    })),
  };
}

// --- Stock count ---

export interface StockCount {
  id: string;
  stocktakeNumber: string;
  stocktakeDate: string;
  status: string;
  lines: Array<{
    variantId: string;
    countedQty: string | null;
    systemQty?: string;
    varianceQty?: string | null;
    varianceValuePaise?: number | null;
  }>;
}
export type CountLine = StockCount['lines'][number];

export const isDifferent = (line: CountLine): boolean => line.countedQty !== null && Number(line.varianceQty ?? 0) !== 0;

/** Reads a counted quantity, 0 included. */
export function parseCount(text: string): string | null {
  const plain = text.replace(/[,\s]/g, '');
  return /^0*\.?0*$/.test(plain) && plain.includes('0') ? '0.000000' : parseQty(plain);
}

export function countTotals(count: StockCount) {
  const counted = count.lines.filter((l) => l.countedQty !== null);
  const different = counted.filter(isDifferent);
  const value = (sign: 1 | -1) =>
    different.reduce((sum, l) => sum + Math.max(0, sign * (l.varianceValuePaise ?? 0)), 0);
  return { counted: counted.length, all: count.lines.length, different: different.length, extraPaise: value(1), missingPaise: value(-1) };
}

/** Why stock is missing. GST claimed on lost goods may have to be given back, so the reason matters. */
export const LOSS_LABELS = {
  UNEXPLAINED_SHORTAGE: 'Not known', THEFT_DAMAGE: 'Damaged or stolen', EXPIRED: 'Expired',
  SAMPLE_GIFT: 'Given away', MISCOUNT: 'Counted wrong before',
} as const satisfies Record<StockLossReason, string>;
