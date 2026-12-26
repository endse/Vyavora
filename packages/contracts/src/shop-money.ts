import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { formatPaiseToInr, NonNegativePaiseSchema, PositivePaiseSchema, RateDecimalSchema } from './money.js';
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

export const MONEY_MOVE_KINDS = ['CASH_TO_BANK', 'BANK_TO_CASH', 'OWNER_TOOK', 'OWNER_ADDED'] as const;
export type MoneyMoveKind = (typeof MONEY_MOVE_KINDS)[number];
export type MoneyPlace = 'CASH' | 'BANK';

/** The owner's own money: only then does someone have to say whether it was cash or the bank. */
export const isOwnersMove = (kind: MoneyMoveKind): boolean => kind === 'OWNER_TOOK' || kind === 'OWNER_ADDED';

/** Where the money leaves from. Null when it comes from outside the shop. */
export function moveTakesFrom(kind: MoneyMoveKind, place: MoneyPlace | undefined): MoneyPlace | null {
  if (kind === 'CASH_TO_BANK') return 'CASH';
  if (kind === 'BANK_TO_CASH') return 'BANK';
  return kind === 'OWNER_TOOK' ? (place ?? null) : null;
}

export const MoneyMoveSchema = z
  .object({
    kind: z.enum(MONEY_MOVE_KINDS),
    /** Where the owner's money came out of or went into. */
    place: z.enum(['CASH', 'BANK']).optional(),
    date: IsoDateSchema,
    amountPaise: PositivePaiseSchema,
    note: z.string().trim().max(300).optional(),
  })
  .refine((m) => isOwnersMove(m.kind) === (m.place !== undefined), {
    message: 'Say whether the owner used cash or the bank',
    path: ['place'],
  });
export type MoneyMoveDto = z.infer<typeof MoneyMoveSchema>;

export const MOVE_LABELS: Record<MoneyMoveKind, string> = {
  CASH_TO_BANK: 'Cash put in bank',
  BANK_TO_CASH: 'Cash taken from bank',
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
  moveKind: MoneyMoveKind | null;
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

// --- Opening balances ---

export const OPENING_KINDS = ['CASH', 'BANK', 'CUSTOMER', 'SUPPLIER'] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];

/** One amount the shop started with. Sending it again corrects it, and 0 takes it away. */
export const SetOpeningSchema = z
  .object({
    asOf: IsoDateSchema,
    kind: z.enum(OPENING_KINDS),
    partyId: z.string().uuid().optional(),
    amountPaise: NonNegativePaiseSchema,
    /** The customer had paid the shop ahead, or the shop had paid the supplier ahead. */
    paidAhead: z.boolean().default(false),
    /** How old the due is, so reports and reminders count from the right day. */
    dueSince: IsoDateSchema.optional(),
  })
  .superRefine((o, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    const isParty = o.kind === 'CUSTOMER' || o.kind === 'SUPPLIER';
    if (isParty !== Boolean(o.partyId)) fail('partyId', isParty ? 'Choose the person' : 'Cash and bank belong to nobody');
    if (o.paidAhead && !isParty) fail('paidAhead', 'Only a person can have paid ahead');
    if (o.dueSince && (!isParty || o.paidAhead)) fail('dueSince', 'Only money that is owed has a due date');
    if (o.dueSince && o.dueSince > o.asOf) fail('dueSince', 'The old due cannot be newer than the starting day');
  });
export type SetOpeningDto = z.infer<typeof SetOpeningSchema>;

export interface OpeningParty {
  partyId: string;
  name: string;
  amountPaise: number;
  paidAhead: boolean;
  dueSince: string | null;
}

export interface OpeningBalances {
  /** The day the shop started; null until the first amount is entered. */
  asOf: string | null;
  cashPaise: number;
  bankPaise: number;
  customers: OpeningParty[];
  suppliers: OpeningParty[];
  /** Opening stock at cost, entered with the products. */
  stockPaise: number;
  /** What the owner had put in by then: everything the shop had, less what it owed. */
  ownerPaise: number;
}

export interface OpeningForm {
  amount: string;
  paidAhead: boolean;
  /** Empty means not known. */
  dueSince: string;
}
export const emptyOpening: OpeningForm = { amount: '', paidAhead: false, dueSince: '' };

export function readOpening(form: OpeningForm, kind: OpeningKind, asOf: string, partyId?: string):
  | { ok: false; text: string }
  | { ok: true; body: SetOpeningDto } {
  const amountPaise = form.amount.trim() ? parseRupees(form.amount) : 0;
  if (amountPaise === null) return { ok: false, text: 'Enter the amount in rupees, like 5000.' };
  const isParty = kind === 'CUSTOMER' || kind === 'SUPPLIER';
  const owes = isParty && !form.paidAhead && amountPaise > 0;
  if (owes && form.dueSince && form.dueSince > asOf) return { ok: false, text: 'The old due cannot be newer than the starting day.' };
  return {
    ok: true,
    body: {
      asOf, kind, amountPaise, paidAhead: isParty && form.paidAhead,
      ...(partyId ? { partyId } : {}),
      ...(owes && form.dueSince ? { dueSince: form.dueSince } : {}),
    },
  };
}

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
      ...(isOwnersMove(form.kind) ? { place: form.place } : {}),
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
