import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { formatPaiseToInr, NonNegativePaiseSchema, PaiseSchema } from './money.js';
import { parseRupees } from './shop-billing.js';

/** Closing the shop's day: what the app expects in the drawer, what was counted, and what changed since. */

/** How the drawer or the bank got from the start of the day to its end. Money out is negative. */
export const DAY_ROWS = [
  'start', 'sales', 'received', 'refunds', 'suppliers', 'expenses', 'toBank', 'fromBank', 'ownerTook', 'ownerAdded', 'other', 'end',
] as const;
export type DayRow = (typeof DAY_ROWS)[number];
export type DayMoney = Record<DayRow, number>;

export const DAY_ROW_LABELS: Record<DayRow, string> = {
  start: 'At the start',
  sales: 'From bills',
  received: 'Customers paid',
  refunds: 'Refunds',
  suppliers: 'Paid to suppliers',
  expenses: 'Expenses',
  toBank: 'Cash put in bank',
  fromBank: 'Cash taken from bank',
  ownerTook: 'Owner took',
  ownerAdded: 'Owner added',
  other: 'Other',
  end: 'At the end',
};

export interface DayBills {
  count: number;
  totalPaise: number;
  cashPaise: number;
  upiPaise: number;
  /** Bank and card, which only old bills have. */
  otherPaise: number;
  creditPaise: number;
  returnsPaise: number;
}

export interface DayFigures {
  /** Before the count: a difference found that day is not in here. */
  cash: DayMoney;
  bank: DayMoney;
  bills: DayBills;
}

export const DAY_BILL_LABELS: Record<keyof DayBills, string> = {
  count: 'Number of bills',
  totalPaise: 'Bills',
  cashPaise: 'Bills paid in cash',
  upiPaise: 'Bills paid by UPI',
  otherPaise: 'Bills paid by card or bank',
  creditPaise: 'Bills on credit',
  returnsPaise: 'Goods returned',
};

export interface DayChange {
  label: string;
  was: number;
  now: number;
  /** False for the number of bills. */
  isMoney: boolean;
}

/** What is different from when the day was closed. */
export function dayChanges(was: DayFigures, now: DayFigures): DayChange[] {
  const money = (place: 'cash' | 'bank') =>
    DAY_ROWS.map((row) => ({
      label: `${place === 'cash' ? 'Cash' : 'Bank'}: ${DAY_ROW_LABELS[row].toLowerCase()}`,
      // A day closed before a line existed was saved without it.
      was: was[place][row] ?? 0, now: now[place][row], isMoney: true,
    }));
  const bills = (Object.keys(DAY_BILL_LABELS) as Array<keyof DayBills>).map((key) => ({
    label: DAY_BILL_LABELS[key], was: was.bills[key], now: now.bills[key], isMoney: key !== 'count',
  }));
  return [...money('cash'), ...money('bank'), ...bills].filter((c) => c.was !== c.now);
}

/** OPEN is not closed yet. CHANGED was closed, and something for that day was entered afterwards. */
export type DayStatus = 'OPEN' | 'DONE' | 'CHANGED';

export interface SavedDayEnd {
  version: number;
  expectedPaise: number;
  countedPaise: number;
  /** Below zero when the drawer was short. */
  differencePaise: number;
  note: string | null;
  savedAt: string;
}

export interface DayEnd {
  date: string;
  status: DayStatus;
  figures: DayFigures;
  saved: SavedDayEnd | null;
  changes: DayChange[];
}

export interface DayEndSummary {
  date: string;
  status: DayStatus;
  billCount: number;
  billsPaise: number;
  /** What the drawer should hold, and what was counted once the day is closed. */
  expectedPaise: number;
  countedPaise: number | null;
  differencePaise: number | null;
}

export const SaveDayEndSchema = z.object({
  date: IsoDateSchema,
  countedPaise: NonNegativePaiseSchema,
  /** What the screen showed, so nothing entered meanwhile is taken for missing cash. */
  expectedPaise: PaiseSchema,
  /** The owner agreed to record the difference. */
  confirmDifference: z.boolean().default(false),
  note: z.string().trim().max(300).optional(),
});
export type SaveDayEndDto = z.infer<typeof SaveDayEndSchema>;

/** "₹10.00 short", or null when the drawer is exact. */
export function drawerDifference(countedPaise: number, expectedPaise: number): string | null {
  const paise = countedPaise - expectedPaise;
  return paise === 0 ? null : `${formatPaiseToInr(Math.abs(paise))} ${paise < 0 ? 'short' : 'extra'}`;
}

/** The counted cash. An empty drawer has to be typed as 0, so a forgotten count is not taken for one. */
export function readCount(text: string): number | null {
  return text.trim() ? parseRupees(text) : null;
}
