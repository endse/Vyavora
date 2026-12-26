import { showDay } from './shop-billing.js';

/** Proof behind a bill or payment, and the small warm touches. The same on web and phone. */

// --- Show accounts ---

/** What the owner can ask the accounts of. */
export const ACCOUNTED = ['sale', 'purchase', 'payment'] as const;
export type Accounted = (typeof ACCOUNTED)[number];

export interface AccountEntry {
  id: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  sourceType: string;
  /** Each line is either a debit or a credit; the other is 0. */
  lines: Array<{ id: string; account: string; debitPaise: number; creditPaise: number }>;
}

const ENTRY_TITLES: Record<string, string> = {
  SALE: 'Bill',
  SALE_COGS: 'Cost of the goods sold',
  SALES_RETURN: 'Items taken back',
  SALES_RETURN_COGS: 'Cost of the items taken back',
  GRN: 'Goods received',
  SUPPLIER_BILL: "Supplier's bill",
  PURCHASE_RETURN: 'Goods sent back',
  AR_RECEIPT: 'Payment received',
  AP_PAYMENT: 'Payment to supplier',
  ADVANCE_REFUND: 'Money given back',
  OPENING_BALANCE: 'Starting balance',
  REVERSAL: 'Cancelled: the same amounts the other way round',
};
export const entryTitle = (entry: Pick<AccountEntry, 'sourceType' | 'description'>): string => ENTRY_TITLES[entry.sourceType] ?? entry.description;

export const accountsPath = (of: Accounted, id: string): string => `/accounting/documents/${of}/${id}/entries`;
export const ACCOUNTS_NOTE = 'How this is written in your accounts. Debit and credit always come to the same total.';

// --- Greeting ---

/** By the clock in India, like every date in the app. */
export function greeting(now: Date = new Date()): string {
  const india = new Date(now.getTime() + 330 * 60_000);
  const hour = india.getUTCHours();
  const part = hour >= 4 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : 'evening';
  return `Good ${part} · ${showDay(india.toISOString().slice(0, 10))}`;
}

// --- Totals that count up ---

export const COUNT_MS = 600;
/** What to show part of the way (0 to 1) from one amount to another: whole rupees, then the exact amount. */
export function countUp(from: number, to: number, part: number): number {
  if (part >= 1) return to;
  const eased = 1 - (1 - Math.max(part, 0)) ** 3;
  return Math.round((from + (to - from) * eased) / 100) * 100;
}

// --- Drawings for empty screens ---

/** Shapes on a 120 by 88 sheet. `fill`: the bright lime, a pale one, or the page's own colour. `onLime`: lines drawn over the lime, so always dark. */
export interface Shape { d: string; fill?: 'lime' | 'pale' | 'page'; onLime?: true }
const circle = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

export const DRAWINGS = {
  bill: [
    { d: 'M38 8h42v66l-7-6-7 6-7-6-7 6-7-6-7 6z', fill: 'pale' },
    { d: 'M48 24h22M48 36h22M48 48h12' },
    { d: circle(82, 62, 12), fill: 'lime' },
    { d: 'M82 56.5v11M76.5 62h11', onLime: true },
  ],
  people: [
    { d: circle(56, 28, 13), fill: 'page' },
    { d: 'M30 76c0-16 11-25 26-25s26 9 26 25z', fill: 'pale' },
    { d: circle(88, 34, 11), fill: 'lime' },
    { d: 'M88 29v10M83 34h10', onLime: true },
  ],
  shelf: [
    { d: 'M30 16h20v22H30z', fill: 'pale' },
    { d: 'M56 24h16v14H56z', fill: 'lime' },
    { d: 'M28 52h26v22H28z', fill: 'page' },
    { d: 'M62 58h16v16H62z', fill: 'pale' },
    { d: 'M20 38h80M20 74h80M36 60h10' },
  ],
  coins: [
    { d: 'M30 66h26v9H30zM30 57h26v9H30zM30 48h26v9H30z', fill: 'pale' },
    { d: 'M62 66h26v9H62z', fill: 'pale' },
    { d: circle(75, 38, 15), fill: 'lime' },
    { d: 'M69 31h12M69 36.5h12M69 31c9 0 9 10.5 0 10.5l8 6', onLime: true },
  ],
  truck: [
    { d: 'M18 24h46v40H18z', fill: 'pale' },
    { d: 'M64 38h18l14 13v13H64z', fill: 'lime' },
    { d: circle(36, 66, 8), fill: 'page' },
    { d: circle(80, 66, 8), fill: 'page' },
    { d: 'M30 36h20' },
  ],
  camera: [
    { d: 'M26 26h16l7-10h22l7 10h16v46H26z', fill: 'pale' },
    { d: circle(60, 48, 14), fill: 'lime' },
    { d: 'M82 36h4' },
  ],
  search: [
    { d: circle(54, 38, 22), fill: 'pale' },
    { d: 'M70 54l18 20M46 38h16' },
    { d: circle(92, 22, 5), fill: 'lime' },
  ],
  done: [
    { d: circle(60, 44, 30), fill: 'pale' },
    { d: 'M46 45l10 10 19-21' },
    { d: circle(98, 18, 5), fill: 'lime' },
  ],
} satisfies Record<string, Shape[]>;
export type DrawingName = keyof typeof DRAWINGS;
/** Read through this, so a shape without a fill is still a `Shape`. */
export const drawing = (name: DrawingName): readonly Shape[] => DRAWINGS[name];
