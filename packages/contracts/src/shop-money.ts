import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { formatPaiseToInr, PositivePaiseSchema, RateDecimalSchema } from './money.js';
import type { PaymentMode } from './purchases.js';
import { parseRupees } from './shop-billing.js';
import type { SupplierPay } from './shop-purchasing.js';

/** Expenses, money moves and cancelled entries: what the server takes, and how both apps read the typing. */

// --- Expenses ---

export const ShopExpenseSchema = z.object({
  typeId: z.string().uuid(),
  date: IsoDateSchema,
  /** What was paid or is owed, GST included. */
  amountPaise: PositivePaiseSchema,
  /** Only for a GST bill, whose tax can be claimed. The server works the tax out of the amount. */
  taxRatePercent: RateDecimalSchema.optional(),
  /** LATER leaves it owed to the supplier. */
  mode: z.enum(['CASH', 'UPI', 'BANK', 'LATER']),
  supplierId: z.string().uuid().optional(),
  note: z.string().trim().max(300).optional(),
  reference: z.string().trim().max(120).optional(),
  /** Save even though the same expense is already there for that day. */
  confirmDuplicate: z.boolean().default(false),
});
export type ShopExpenseDto = z.infer<typeof ShopExpenseSchema>;

export const ExpenseTypeSchema = z.object({ name: z.string().trim().min(1).max(60) });
export type ExpenseTypeDto = z.infer<typeof ExpenseTypeSchema>;

export interface ExpenseType {
  id: string;
  name: string;
}

export interface ShopExpense {
  id: string;
  /** The entry to cancel. */
  entryId: string;
  number: string;
  date: string;
  typeName: string;
  note: string | null;
  supplierName: string | null;
  mode: SupplierPay;
  amountPaise: number;
  taxPaise: number;
  /** Still owed, for one to be paid later. */
  duePaise: number;
  /** The reason, once it is cancelled. */
  cancelled: string | null;
}

export interface ExpenseList {
  from: string;
  to: string;
  /** Cancelled ones are listed but not counted. */
  totalPaise: number;
  byType: Array<{ name: string; amountPaise: number }>;
  expenses: ShopExpense[];
}

// --- Money moved without a bill ---

export const MONEY_MOVE_KINDS = ['CASH_TO_BANK', 'OWNER_TOOK', 'OWNER_ADDED'] as const;
export type MoneyMoveKind = (typeof MONEY_MOVE_KINDS)[number];
export type MoneyPlace = 'CASH' | 'BANK';

export const MoneyMoveSchema = z
  .object({
    kind: z.enum(MONEY_MOVE_KINDS),
    /** Where the owner's money came out of or went into. */
    place: z.enum(['CASH', 'BANK']).optional(),
    date: IsoDateSchema,
    amountPaise: PositivePaiseSchema,
    note: z.string().trim().max(300).optional(),
  })
  .refine((m) => (m.kind === 'CASH_TO_BANK') === (m.place === undefined), {
    message: 'Say whether the owner used cash or the bank',
    path: ['place'],
  });
export type MoneyMoveDto = z.infer<typeof MoneyMoveSchema>;

export const MOVE_LABELS: Record<MoneyMoveKind, string> = {
  CASH_TO_BANK: 'Cash put in bank',
  OWNER_TOOK: 'Owner took money',
  OWNER_ADDED: 'Owner added money',
};

// --- The cash and bank book ---

export const MONEY_ENTRY_TYPES = [
  'SALE', 'SALE_RETURN', 'PAYMENT_IN', 'PAYMENT_OUT', 'EXPENSE', 'MONEY_MOVE', 'DAY_END', 'OPENING', 'OTHER',
] as const;
export type MoneyEntryType = (typeof MONEY_ENTRY_TYPES)[number];

export interface MoneyEntry {
  id: string;
  date: string;
  type: MoneyEntryType;
  title: string;
  number: string;
  note: string | null;
  /** What it did to the cash drawer and to the bank. UPI is bank money. */
  cashPaise: number;
  bankPaise: number;
  /** The reason, on an entry that was cancelled and on the entry that cancels it. */
  cancelled: string | null;
  /** True on the opposite entry that a cancellation made. */
  isCancellation: boolean;
  canCancel: boolean;
  /** The bill to open, for a sale or its return. */
  saleId: string | null;
}

export interface MoneySide {
  startPaise: number;
  inPaise: number;
  outPaise: number;
  endPaise: number;
}

export interface MoneyBook {
  from: string;
  to: string;
  cash: MoneySide;
  bank: MoneySide;
  /** Newest first. Every entry is here, cancelled ones too, so they add up to the totals. */
  entries: MoneyEntry[];
}

export const CancelEntrySchema = z.object({ reason: z.string().trim().min(1, 'Write the reason').max(300) });
export type CancelEntryDto = z.infer<typeof CancelEntrySchema>;

// --- Reading what was typed ---

export interface ExpenseForm {
  typeId: string;
  amount: string;
  mode: SupplierPay;
  /** The supplier gave a GST bill. */
  gst: boolean;
  gstRate: string;
  supplier: { id: string; displayName: string; gstin: string | null } | null;
  /** Empty means today. */
  date: string;
  note: string;
}
export const emptyExpense: ExpenseForm = {
  typeId: '', amount: '', mode: 'CASH', gst: false, gstRate: '18', supplier: null, date: '', note: '',
};

export function readExpense(form: ExpenseForm, today: string):
  | { ok: false; text: string }
  | { ok: true; body: Omit<ShopExpenseDto, 'confirmDuplicate'> } {
  if (!form.typeId) return { ok: false, text: 'Choose what it was for.' };
  const amountPaise = parseRupees(form.amount);
  if (!amountPaise) return { ok: false, text: 'Enter the amount in rupees, like 500.' };
  if (form.mode === 'LATER' && !form.supplier) return { ok: false, text: 'Choose who you will pay later.' };
  if (form.gst) {
    if (!form.supplier) return { ok: false, text: 'Choose who gave the GST bill.' };
    if (!form.supplier.gstin) {
      return { ok: false, text: `Add the GST number of ${form.supplier.displayName} first. Without it this GST cannot be claimed.` };
    }
    if (!/^\d{1,2}(\.\d{1,4})?$/.test(form.gstRate) || Number(form.gstRate) === 0) return { ok: false, text: 'Choose the GST rate.' };
  }
  const note = form.note.trim();
  return {
    ok: true,
    body: {
      typeId: form.typeId,
      date: form.date || today,
      amountPaise,
      mode: form.mode,
      ...(form.gst ? { taxRatePercent: Number(form.gstRate).toFixed(4) } : {}),
      ...(form.supplier ? { supplierId: form.supplier.id } : {}),
      ...(note ? { note } : {}),
    },
  };
}

export interface MoveForm {
  kind: MoneyMoveKind;
  place: MoneyPlace;
  amount: string;
  date: string;
  note: string;
}
export const emptyMove: MoveForm = { kind: 'CASH_TO_BANK', place: 'CASH', amount: '', date: '', note: '' };

export function readMove(form: MoveForm, today: string): { ok: false; text: string } | { ok: true; body: MoneyMoveDto } {
  const amountPaise = parseRupees(form.amount);
  if (!amountPaise) return { ok: false, text: 'Enter the amount in rupees, like 500.' };
  const note = form.note.trim();
  return {
    ok: true,
    body: {
      kind: form.kind,
      ...(form.kind === 'CASH_TO_BANK' ? {} : { place: form.place }),
      date: form.date || today,
      amountPaise,
      ...(note ? { note } : {}),
    },
  };
}

/** Taking more than is there usually means something was not entered, so it is worth saying before saving. */
export function shortOfMoney(place: MoneyPlace, takingPaise: number, inPlacePaise: number): string | null {
  if (takingPaise <= inPlacePaise) return null;
  return `The app shows only ${formatPaiseToInr(inPlacePaise)} in the ${place === 'CASH' ? 'cash drawer' : 'bank'}. Check the amount, or that everything else was entered.`;
}

/** How an expense was paid, as a place money left. Null when nothing has been paid yet. */
export const paidFrom = (mode: PaymentMode | 'LATER'): MoneyPlace | null =>
  mode === 'LATER' ? null : mode === 'CASH' ? 'CASH' : 'BANK';
