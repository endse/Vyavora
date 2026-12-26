import { z } from 'zod';
import { payByDate } from './collections.js';
import { GSTIN_REGEX, PHONE_REGEX, normalizePhone, type CustomerHistoryEntry, type PhotoBill } from './commerce.js';
import { formatPaiseToInr } from './money.js';
import { ATTACHMENT_MIME_TYPES, MAX_ATTACHMENTS_PER_DOCUMENT, MAX_ATTACHMENT_BYTES } from './platform-features.js';

/**
 * How the web and Android apps turn what the shopkeeper types into a bill. Kept in one place so
 * the same typing gives the same bill on both. Tax and totals always come from the server's quote.
 */

// --- Reading and showing numbers ---

/** Reads a typed rupee amount as paise, 0 included. Null when it is not a plain amount. */
export function parseRupees(text: string): number | null {
  const match = /^(\d{1,10})(?:\.(\d{0,2}))?$/.exec(text.replace(/[,\s₹]/g, ''));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
}

/** Reads a typed quantity as the six-decimal text the server expects. Null unless more than zero. */
export function parseQty(text: string): string | null {
  const match = /^(\d{0,9})(?:\.(\d{0,6}))?$/.exec(text.replace(/[,\s]/g, ''));
  if (!match) return null;
  const quantity = `${Number(match[1] || '0')}.${(match[2] ?? '').padEnd(6, '0')}`;
  return Number(quantity) > 0 ? quantity : null;
}

/** 9650 → "96.50", 9600 → "96": how an amount is put into a text box. */
export function rupeesText(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

/** "2.500000" → "2.5" */
export function qtyText(quantity: string | number): string {
  const text = String(quantity);
  return text.includes('.') ? text.replace(/\.?0+$/, '') || '0' : text;
}

/** One more or one fewer, never below one of the smallest step already typed. */
export function stepQty(text: string, by: 1 | -1): string {
  const current = parseQty(text);
  if (!current) return '1';
  const next = Math.round(Number(current) * 1e6) + by * 1e6;
  return next > 0 ? qtyText((next / 1e6).toFixed(6)) : text;
}

const UNIT_LABELS: Record<string, string> = {
  PCS: 'pcs', MTR: 'm', KGS: 'kg', LTR: 'litre', BDL: 'bundle', BOX: 'box', PAC: 'packet', ROL: 'roll', SET: 'set', BAG: 'bag',
};
export const unitLabel = (code: string | null | undefined): string => (code ? (UNIT_LABELS[code] ?? code.toLowerCase()) : '');

// --- Items ---

/** One thing that can be put on a bill. */
export interface ShopItem {
  productId: string;
  variantId: string;
  name: string;
  hsnSac: string | null;
  taxRatePercent: string;
  unitCode: string | null;
  sellingPricePaise: number;
  priceIncludesTax: boolean;
  /** The last price paid, before GST; 0 when there is none. */
  lastCostPaise: number;
  onHandQty: string;
  /** The owner wants to know when stock falls to this; null when not set. */
  lowStockQty: string | null;
  sku: string;
  barcode: string | null;
  reviewNote: string | null;
}

/** The product list as the server sends it. */
export interface ShopProduct {
  id: string;
  name: string;
  hsnSac: string | null;
  taxRatePercent: string;
  unitCode: string | null;
  reviewNote: string | null;
  status: string;
  variants: Array<{
    id: string;
    sku: string;
    barcode: string | null;
    name: string;
    sellingPricePaise: number;
    purchasePricePaise: number;
    priceIncludesTax: boolean;
    isActive: boolean;
    onHandQty: string;
    lowStockQty?: string | null;
  }>;
}

export function shopItems(products: readonly ShopProduct[]): ShopItem[] {
  return products
    .filter((p) => p.status === 'ACTIVE')
    .flatMap((p) =>
      p.variants
        .filter((v) => v.isActive)
        .map((v) => ({
          productId: p.id,
          variantId: v.id,
          name: v.name === 'Standard' || v.name === p.name ? p.name : `${p.name} ${v.name}`,
          hsnSac: p.hsnSac,
          taxRatePercent: p.taxRatePercent,
          unitCode: p.unitCode,
          sellingPricePaise: v.sellingPricePaise,
          priceIncludesTax: v.priceIncludesTax,
          lastCostPaise: v.purchasePricePaise,
          onHandQty: v.onHandQty,
          lowStockQty: v.lowStockQty ?? null,
          sku: v.sku,
          barcode: v.barcode,
          reviewNote: p.reviewNote,
        })),
    );
}

/** Things whose text holds every typed word, best match first. */
export function searchByWords<T>(list: readonly T[], query: string, textOf: (item: T) => string, limit = 50): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return list.slice(0, limit);
  const whole = words.join(' ');
  const found: Array<{ item: T; rank: number; at: number }> = [];
  list.forEach((item, at) => {
    const text = textOf(item).toLowerCase().replace(/\s+/g, ' ');
    if (!words.every((w) => text.includes(w))) return;
    const starts = words.every((w) => text.startsWith(w) || text.includes(` ${w}`));
    found.push({ item, at, rank: text.startsWith(whole) ? 0 : starts ? 1 : 2 });
  });
  return found.sort((a, b) => a.rank - b.rank || a.at - b.at).slice(0, limit).map((f) => f.item);
}

export function searchItems(items: readonly ShopItem[], query: string, limit = 50): ShopItem[] {
  const code = query.trim().toLowerCase();
  const exact = code ? items.filter((i) => i.barcode?.toLowerCase() === code || i.sku.toLowerCase() === code) : [];
  return exact.length > 0 ? exact : searchByWords(items, query, (i) => i.name, limit);
}

// --- The bill being made ---

/** The shop has no card machine. Old bills paid by card still show it. */
export const PAY_MODES = ['CASH', 'UPI', 'CREDIT', 'SPLIT'] as const;
export type PayMode = (typeof PAY_MODES)[number];
export const SPLIT_MODES = ['CASH', 'UPI', 'CREDIT'] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];
export const PAY_LABELS: Record<PayMode | 'CARD' | 'BANK', string> = {
  CASH: 'Cash', UPI: 'UPI', CARD: 'Card', CREDIT: 'Credit', SPLIT: 'Split', BANK: 'Bank',
};

export interface BillLine {
  variantId: string;
  name: string;
  unitCode: string | null;
  /** The remembered price; 0 when there is none yet. */
  usualPricePaise: number;
  priceIncludesTax: boolean;
  /** Kept as typed, so half-typed numbers are not lost. */
  qty: string;
  price: string;
  /** Make the typed price the usual one from now on. */
  remember: boolean;
}

export interface BillCustomer {
  id: string;
  displayName: string;
  phone: string | null;
  customerNumber?: number | undefined;
  /** Their usual days to pay; null when none are agreed, missing when not known here. */
  creditTermsDays?: number | null | undefined;
}

/** What is typed about the handwritten bill a sale is made from. */
export interface PaperDetails {
  photoBillId: string;
  /** Empty means today. */
  saleDate: string;
  number: string;
  /** The total written on the paper, to compare with. */
  total: string;
}

export interface BillDraft {
  /** Stays the same for every retry of one bill, so it can only be saved once. */
  key: string;
  customer: BillCustomer | null;
  lines: BillLine[];
  /** Null until chosen: nobody remembers how an older paper bill was paid, so it is never guessed. */
  payMode: PayMode | null;
  split: Record<SplitMode, string>;
  /** When a credit bill is to be paid. Empty means the customer's usual days. */
  dueDate: string;
  /** Why this customer may go over their credit limit; asked for only when they would. */
  creditReason: string;
  /** Set when the bill is typed in from a photographed paper bill. */
  paper: PaperDetails | null;
}

export function newBill(key: string): BillDraft {
  return {
    key,
    customer: null,
    lines: [],
    payMode: 'CASH',
    split: { CASH: '', UPI: '', CREDIT: '' },
    dueDate: '',
    creditReason: '',
    paper: null,
  };
}

/** Another customer has other days to pay, so a date typed for the first one goes. */
export const withCustomer = (bill: BillDraft, customer: BillCustomer | null): BillDraft => ({ ...bill, customer, dueDate: '' });

/** The pay-by date to show and save: the typed one, or the customer's usual days after the bill. Empty when there is neither. */
export function billDueDate(bill: BillDraft, today: string): string {
  const days = bill.customer?.creditTermsDays ?? null;
  return bill.dueDate || (days === null ? '' : payByDate(bill.paper?.saleDate || today, days));
}

/** Starts typing in a photographed paper bill. */
export function paperBill(key: string, photo: PhotoBill): BillDraft {
  return {
    ...newBill(key),
    customer: photo.customerId ? { id: photo.customerId, displayName: photo.customerName ?? '', phone: null } : null,
    payMode: null,
    paper: { photoBillId: photo.id, saleDate: photo.billDate ?? '', number: photo.paperBillNumber ?? '', total: '' },
  };
}

/** Adds one of the item, or one more when it is already on the bill. */
export function addToBill(bill: BillDraft, item: ShopItem): BillDraft {
  if (bill.lines.some((l) => l.variantId === item.variantId)) {
    return changeLine(bill, item.variantId, (l) => ({ qty: stepQty(l.qty, 1) }));
  }
  const line: BillLine = {
    variantId: item.variantId,
    name: item.name,
    unitCode: item.unitCode,
    usualPricePaise: item.sellingPricePaise,
    priceIncludesTax: item.priceIncludesTax,
    qty: '1',
    price: item.sellingPricePaise > 0 ? rupeesText(item.sellingPricePaise) : '',
    remember: false,
  };
  return { ...bill, lines: [...bill.lines, line] };
}

export function changeLine(bill: BillDraft, variantId: string, patch: (line: BillLine) => Partial<BillLine>): BillDraft {
  return { ...bill, lines: bill.lines.map((l) => (l.variantId === variantId ? { ...l, ...patch(l) } : l)) };
}

export function removeLine(bill: BillDraft, variantId: string): BillDraft {
  return { ...bill, lines: bill.lines.filter((l) => l.variantId !== variantId) };
}

/** What will happen to the item's usual price when this bill is saved. */
export function priceMemory(line: BillLine): 'SAME' | 'FIRST' | 'CHANGED' {
  const price = parseRupees(line.price);
  if (!price || price === line.usualPricePaise) return 'SAME';
  return line.usualPricePaise === 0 ? 'FIRST' : 'CHANGED';
}

export interface BillQuoteLine {
  variantId: string;
  quantity: string;
  unitPricePaise: number;
  taxablePaise: number;
  lineTotalPaise: number;
  taxRatePercent: string;
  belowCost: boolean;
  onHandQty: string;
}

export interface BillQuote {
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  lines: BillQuoteLine[];
  warnings: string[];
}

/** What to ask the server to price, or null while a line is not finished. */
export function quoteBody(bill: BillDraft, today: string) {
  if (bill.lines.length === 0) return null;
  const lines: Array<{ variantId: string; quantity: string; unitPricePaise: number; rememberPrice?: boolean }> = [];
  for (const line of bill.lines) {
    const quantity = parseQty(line.qty);
    const unitPricePaise = parseRupees(line.price);
    if (!quantity || !unitPricePaise) return null;
    lines.push({
      variantId: line.variantId,
      quantity,
      unitPricePaise,
      ...(priceMemory(line) === 'CHANGED' ? { rememberPrice: line.remember } : {}),
    });
  }
  const { paper } = bill;
  const number = paper?.number.trim();
  return {
    saleDate: paper?.saleDate || today,
    ...(bill.customer ? { customerId: bill.customer.id } : {}),
    ...(paper ? { photoBillId: paper.photoBillId } : {}),
    ...(number ? { paperBillNumber: number } : {}),
    lines,
  };
}

/** A bill kept from before card was taken away goes back to cash; one from before paper bills has none. */
export const keptBill = (saved: BillDraft): BillDraft => ({
  ...saved,
  paper: saved.paper ?? null,
  dueDate: saved.dueDate ?? '',
  payMode: saved.payMode === null || PAY_MODES.includes(saved.payMode) ? saved.payMode : 'CASH',
});

/** How the total differs from the one on the paper. Null when it is the same or none was typed. */
export function paperDifference(bill: BillDraft, quote: BillQuote | null): string | null {
  const onPaper = bill.paper?.total.trim() ? parseRupees(bill.paper.total) : null;
  if (onPaper === null || !quote || onPaper === quote.totalPaise) return null;
  const by = quote.totalPaise - onPaper;
  return `This bill is ${formatPaiseToInr(Math.abs(by))} ${by > 0 ? 'more' : 'less'} than the paper says. Check the items, or save it as it is.`;
}

/** Paise still to be entered in a split payment; below zero when too much was entered, null when unreadable. */
export function splitLeft(bill: BillDraft, totalPaise: number): number | null {
  let left = totalPaise;
  for (const mode of SPLIT_MODES) {
    const text = bill.split[mode].trim();
    const paise = text ? parseRupees(text) : 0;
    if (paise === null) return null;
    left -= paise;
  }
  return left;
}

export const usesCredit = (bill: BillDraft): boolean =>
  bill.payMode === 'CREDIT' || (bill.payMode === 'SPLIT' && (parseRupees(bill.split.CREDIT) ?? 0) > 0);

/** The one thing to fix before this bill can be saved, in plain words. Null when it is ready. */
export function billProblem(bill: BillDraft, quote: BillQuote | null, today: string): string | null {
  if (bill.lines.length === 0) return 'Add an item to start the bill.';
  for (const line of bill.lines) {
    if (!parseQty(line.qty)) return `Enter the quantity of ${line.name}.`;
    if (!parseRupees(line.price)) return `Enter the price of ${line.name}.`;
  }
  if (bill.paper?.total.trim() && parseRupees(bill.paper.total) === null) return 'Check the total on the paper.';
  if (!bill.payMode) return 'Choose how the customer paid.';
  if (usesCredit(bill) && !bill.customer) return 'Choose the customer who will pay later.';
  if (usesCredit(bill) && bill.dueDate && bill.dueDate < (bill.paper?.saleDate || today)) return 'The pay-by date is before the bill date.';
  if (!quote) return 'Working out the total…';
  if (quote.totalPaise <= 0) return 'The bill total must be more than zero.';
  if (bill.payMode === 'SPLIT') {
    const left = splitLeft(bill, quote.totalPaise);
    if (left === null) return 'Check the amounts in the split payment.';
    if (left > 0) return `${formatPaiseToInr(left)} still to be split.`;
    if (left < 0) return `The split is ${formatPaiseToInr(-left)} more than the bill.`;
  }
  return null;
}

/** The bill to save. Only call it when billProblem gives null. */
export function saleBody(bill: BillDraft, today: string, totalPaise: number) {
  const body = quoteBody(bill, today);
  const { payMode } = bill;
  if (!body || !payMode) return null;
  const tenders =
    payMode === 'SPLIT'
      ? SPLIT_MODES.map((tenderType) => ({ tenderType, amountPaise: parseRupees(bill.split[tenderType]) ?? 0 })).filter((t) => t.amountPaise > 0)
      : [{ tenderType: payMode, amountPaise: totalPaise }];
  const reason = bill.creditReason.trim();
  if (!usesCredit(bill)) return { ...body, tenders };
  const dueDate = billDueDate(bill, today);
  return { ...body, tenders, ...(dueDate ? { dueDate } : {}), ...(reason ? { creditOverrideReason: reason } : {}) };
}

/** Why saving a bill failed and what to do about it. */
export function saleFailure(
  status: number | null,
  code: string | undefined,
  message: string,
  details?: Record<string, unknown>,
): { kind: 'ALREADY_SAVED' | 'OVER_LIMIT' | 'NOT_SAVED' | 'UNKNOWN'; text: string } {
  if (status === null || status >= 500) {
    return {
      kind: 'UNKNOWN',
      text: 'No answer from the server, so the bill may or may not be saved. Press Save again: it will not be saved twice.',
    };
  }
  if (code === 'IDEMPOTENCY_CONFLICT') {
    return { kind: 'ALREADY_SAVED', text: 'This bill was already saved by an earlier try. Check it in Bills before making a new one.' };
  }
  if (typeof details?.limitPaise === 'number' && typeof details.outstandingPaise === 'number') {
    return {
      kind: 'OVER_LIMIT',
      text: `This goes over the customer's credit limit of ${formatPaiseToInr(details.limitPaise)}; they already owe ${formatPaiseToInr(details.outstandingPaise)}. To allow it, write the reason and save again.`,
    };
  }
  return { kind: 'NOT_SAVED', text: `The bill was not saved. ${message}` };
}

// --- Files on a bill ---

/** Large photos are made this size before sending: an A4 page stays at about 200 dots an inch, so handwriting stays readable. */
export const PHOTO_MAX_SIDE = 2400;
export const PHOTO_QUALITY = 0.85;
/** Photos lighter than this are sent as they are. */
export const PHOTO_SMALL_BYTES = 1_500_000;

export interface BillFileInfo {
  id: string;
  fileName: string;
  mimeType: string;
  kind: string;
  sizeBytes: number;
  createdAt: string;
}

/** Why a file cannot be put on a bill, or null when it can. */
export function fileProblem(file: { mimeType: string; sizeBytes: number }): string | null {
  if (!(ATTACHMENT_MIME_TYPES as readonly string[]).includes(file.mimeType)) return 'Only photos and PDFs can be added.';
  if (file.sizeBytes === 0) return 'This file is empty.';
  if (file.sizeBytes > MAX_ATTACHMENT_BYTES) return 'This file is larger than 10 MB.';
  return null;
}

/** How many more files a bill can take. */
export const filesLeft = (count: number): number => Math.max(0, MAX_ATTACHMENTS_PER_DOCUMENT - count);

/** Whether sending a file again can work. Status is null when no answer came. */
export const canSendAgain = (status: number | null): boolean =>
  status === null || status >= 500 || status === 401 || status === 408 || status === 429;

/** What a file is added to. A new paper bill is made on the server just before its first photo goes. */
export type FilesOf = 'DRAFT' | 'SALE' | 'PHOTO_BILL' | 'NEW_PHOTO_BILL';

export const countPaperBills = (n: number): string => `${n} paper ${n === 1 ? 'bill' : 'bills'}`;

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-25" → "25 Dec" */
export const showDay = (date: string): string => `${Number(date.slice(8, 10))} ${MONTH_NAMES[Number(date.slice(5, 7)) - 1]}`;

/** "2026-12-25T11:05:00Z" → "25 Dec, 4:35 pm", in India's time. */
export function showWhen(iso: string): string {
  const at = new Date(Date.parse(iso) + 5.5 * 60 * 60 * 1000);
  const hour = at.getUTCHours();
  return `${at.getUTCDate()} ${MONTH_NAMES[at.getUTCMonth()]}, ${hour % 12 || 12}:${String(at.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

/** Files in the order they were added, so page 1 comes first. */
export const inPageOrder = <T extends BillFileInfo>(files: readonly T[]): T[] => [...files].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const countFiles = (n: number): string => `${n} ${n === 1 ? 'file' : 'files'}`;

export function fileSize(bytes: number): string {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

// --- Customers and suppliers ---

/** One line of a customer's history, in the words of a khata. */
export function historyLine(entry: CustomerHistoryEntry): { title: string; note: string; balance: string } {
  const { amountPaise, dueChangePaise, balancePaise, account } = entry;
  const rupees = formatPaiseToInr;
  const words = (): { title: string; note: string } => {
    switch (entry.type) {
      case 'BILL': {
        const paid = entry.paidPaise ?? 0;
        const note = dueChangePaise <= 0 ? 'Paid in full' : paid > 0 ? `${rupees(paid)} paid, ${rupees(dueChangePaise)} on credit` : 'On credit';
        return { title: `Bill ${entry.number}`, note };
      }
      case 'PAYMENT':
        return { title: 'Payment received', note: account ? `Into ${account}` : '' };
      case 'RETURN': {
        const off = -dueChangePaise;
        const back = amountPaise - off;
        const note =
          off <= 0 ? 'Money paid back' : back <= 0 ? 'Taken off what they owe' : `${rupees(off)} taken off what they owe, ${rupees(back)} paid back`;
        return { title: `Return ${entry.number}`, note };
      }
      case 'REFUND':
        return { title: 'Money given back', note: account ? `From ${account}` : '' };
      case 'INVOICE':
        return { title: 'Amount added to what they owe', note: entry.number };
      case 'INVOICE_CANCELLED':
        return { title: 'Amount taken off what they owe', note: entry.number };
      case 'PAYMENT_CANCELLED':
        return { title: 'Payment cancelled', note: '' };
      case 'OPENING':
        return { title: 'Starting balance', note: dueChangePaise < 0 ? 'Paid ahead' : 'Old due' };
      case 'OPENING_CANCELLED':
        return { title: 'Starting balance taken away', note: '' };
    }
  };
  const balance = balancePaise > 0 ? `Owes ${rupees(balancePaise)}` : balancePaise < 0 ? `${rupees(-balancePaise)} paid extra` : 'Owes nothing';
  return { ...words(), balance };
}

export interface PartyForm {
  displayName: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  /** Customers only; empty means no limit. */
  creditLimit: string;
  /** Customers only: how many days they usually take to pay. Empty means nothing is agreed. */
  creditTerms: string;
}
export const emptyParty: PartyForm = { displayName: '', phone: '', email: '', gstin: '', address: '', creditLimit: '', creditTerms: '' };

/** Drops the spaces, dashes and leading 0 people type in phone numbers. */
export const cleanPhone = (text: string): string => text.replace(/[\s()-]/g, '').replace(/^0+/, '');

/** Checks a customer or supplier form. Empty details come back as null, which clears them on an edit. */
export function readParty(form: PartyForm):
  | { ok: false; field: keyof PartyForm; text: string }
  | {
      ok: true; displayName: string; phone: string | null; email: string | null; gstin: string | null; address: string | null;
      creditLimitPaise: number; creditTermsDays: number | null;
    } {
  const displayName = form.displayName.trim();
  const phone = cleanPhone(form.phone);
  const gstin = form.gstin.trim().toUpperCase();
  const email = form.email.trim();
  const terms = form.creditTerms.trim();
  const creditLimitPaise = form.creditLimit.trim() ? parseRupees(form.creditLimit) : 0;
  if (!displayName) return { ok: false, field: 'displayName', text: 'Enter the name.' };
  if (phone && !PHONE_REGEX.test(phone)) return { ok: false, field: 'phone', text: 'The phone number should have 10 digits.' };
  if (email && (email.length > 160 || !z.string().email().safeParse(email).success)) {
    return { ok: false, field: 'email', text: 'Check the email address. It should look like name@example.com.' };
  }
  if (gstin && !GSTIN_REGEX.test(gstin)) {
    return { ok: false, field: 'gstin', text: 'The GSTIN should have 15 characters, like 27ABCDE1234F1Z5.' };
  }
  if (creditLimitPaise === null) return { ok: false, field: 'creditLimit', text: 'Enter the credit limit in rupees, like 5000.' };
  if (terms && (!/^\d{1,3}$/.test(terms) || Number(terms) > 365)) return { ok: false, field: 'creditTerms', text: 'Enter a number of days up to 365, like 15.' };
  return {
    ok: true, displayName, phone: phone ? normalizePhone(phone) : null, email: email || null, gstin: gstin || null, address: form.address.trim() || null,
    creditLimitPaise, creditTermsDays: terms ? Number(terms) : null,
  };
}

/** Creating takes no nulls: empty details are left out. */
export function withoutNulls<T extends object>(value: T): { [K in keyof T]?: NonNullable<T[K]> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined)) as {
    [K in keyof T]?: NonNullable<T[K]>;
  };
}

// --- Products ---

export const GST_RATES = ['0', '5', '18', '40'] as const;

export interface ProductForm {
  name: string;
  hsnSac: string;
  taxRate: string;
  unitCode: string;
  sellingPrice: string;
  /** Empty when the owner does not want to be told. */
  lowStock: string;
}
export const emptyProduct: ProductForm = { name: '', hsnSac: '', taxRate: '18', unitCode: 'PCS', sellingPrice: '', lowStock: '' };

export function readProduct(form: ProductForm):
  | { ok: false; field: keyof ProductForm; text: string }
  | { ok: true; name: string; hsnSac: string; taxRatePercent: string; unitCode: string; sellingPricePaise: number; lowStockQty: string | null } {
  const name = form.name.trim();
  const hsnSac = form.hsnSac.replace(/\s/g, '');
  const rate = form.taxRate.trim();
  const price = form.sellingPrice.trim() ? parseRupees(form.sellingPrice) : 0;
  const lowStock = form.lowStock.trim();
  if (!name) return { ok: false, field: 'name', text: 'Enter the item name.' };
  if (hsnSac && !/^\d{4,8}$/.test(hsnSac)) return { ok: false, field: 'hsnSac', text: 'The HSN code should have 4 to 8 digits.' };
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(rate)) return { ok: false, field: 'taxRate', text: 'Choose the GST rate.' };
  if (price === null) return { ok: false, field: 'sellingPrice', text: 'Enter the price in rupees, like 96.50.' };
  if (lowStock && !/^\d{1,9}(\.\d{1,6})?$/.test(lowStock)) return { ok: false, field: 'lowStock', text: 'Enter a quantity, like 10, or leave it empty.' };
  return { ok: true, name, hsnSac, taxRatePercent: rate, unitCode: form.unitCode, sellingPricePaise: price, lowStockQty: lowStock || null };
}
