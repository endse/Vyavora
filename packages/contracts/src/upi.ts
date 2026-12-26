import { z } from 'zod';
import { formatPaiseToInr, PositivePaiseSchema } from './money.js';
import { parseRupees, type BillDraft } from './shop-billing.js';

/** The shop's UPI QR with a fixed amount: what it says, and what became of each one. */

const UPI_ID = /^[a-z0-9._-]{2,256}@[a-z0-9.-]{2,64}$/i;

export const ShopUpiSchema = z
  .object({
    upiId: z.string().trim().regex(UPI_ID, 'This is not a UPI ID'),
    name: z.string().trim().min(1).max(99),
    /** Four digits the bank gave the shop. Null when the shop's own QR has none. */
    merchantCode: z.string().regex(/^\d{4}$/).nullable(),
  })
  .strict();
export type ShopUpiDto = z.infer<typeof ShopUpiSchema>;

export interface ShopUpi extends ShopUpiDto {
  /** When a real ₹1 payment arrived. The shop's QRs are off until then. */
  checkedAt: string | null;
}

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' ')).trim();
  } catch {
    return text;
  }
};

/** Reads the shop's own QR. Any amount or signature in it is left out: neither fits a new payment. Null when it is not a UPI QR. */
export function readUpiText(text: string): ShopUpiDto | null {
  const query = /^upi:\/\/pay\/?\?(.+)$/is.exec(text.trim())?.[1];
  if (!query) return null;
  const parts = new Map(
    query.split('&').map((part) => {
      const at = part.indexOf('=');
      return at < 0 ? [part.toLowerCase(), ''] : [part.slice(0, at).toLowerCase(), decoded(part.slice(at + 1))];
    }),
  );
  const upiId = parts.get('pa') ?? '';
  const code = parts.get('mc') ?? '';
  const read = ShopUpiSchema.safeParse({
    upiId,
    name: parts.get('pn') || upiId.split('@')[0],
    // 0000 is what a personal ID carries.
    merchantCode: /^\d{4}$/.test(code) && code !== '0000' ? code : null,
  });
  return read.success ? read.data : null;
}

/** 12345 → "123.45", without ever going through a fraction. */
export const upiAmount = (paise: number): string => `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;

/**
 * What a payment QR says. It names the exact amount and no smaller one allowed (`mam`), so the payer's app
 * should not let it be changed. `id` tells one payment from another; `note` is what people read.
 */
export function upiText(shop: ShopUpiDto, payment: { id: string; amountPaise: number; note: string }): string {
  const text = (value: string) => encodeURIComponent(value);
  return `upi://pay?${[
    // Plain characters only, by the check above, and some apps want the @ as it is.
    `pa=${shop.upiId}`,
    `pn=${text(shop.name)}`,
    ...(shop.merchantCode ? [`mc=${shop.merchantCode}`] : []),
    `tr=${payment.id.replace(/[^a-z0-9]/gi, '').slice(0, 35)}`,
    `tn=${text(payment.note.replace(/[^\p{L}\p{M}\p{N} ./-]/gu, ' ').slice(0, 50))}`,
    `am=${upiAmount(payment.amountPaise)}`,
    'cu=INR',
  ].join('&')}`;
}

/** The shop's QR for any amount, for a card that is kept. The payer types what they pay. */
export function upiShopText(shop: ShopUpiDto): string {
  return `upi://pay?${[
    `pa=${shop.upiId}`,
    `pn=${encodeURIComponent(shop.name)}`,
    ...(shop.merchantCode ? [`mc=${shop.merchantCode}`] : []),
    'cu=INR',
  ].join('&')}`;
}

const USUAL_UPI_LIMIT_PAISE = 10_000_000; // ₹1 lakh

/** Said beside a QR that many banks will refuse. */
export const upiLimitNote = (paise: number): string | null =>
  paise > USUAL_UPI_LIMIT_PAISE ? `Many banks allow at most ${formatPaiseToInr(USUAL_UPI_LIMIT_PAISE)} by UPI at a time. Ask for this in parts.` : null;

/** The first payment, which proves the shop's QR works. */
export const UPI_CHECK_PAISE = 100;

// --- Requests ---

export const PAYMENT_REQUEST_STATUSES = ['WAITING', 'SAID_PAID', 'ARRIVED', 'NOT_RECEIVED', 'REPLACED', 'CANCELLED'] as const;
export const PaymentRequestStatusSchema = z.enum(PAYMENT_REQUEST_STATUSES);
export type PaymentRequestStatus = z.infer<typeof PaymentRequestStatusSchema>;
export const PAYMENT_REQUEST_LABELS: Record<PaymentRequestStatus, string> = {
  WAITING: 'Waiting', SAID_PAID: 'Customer says paid', ARRIVED: 'Money arrived', NOT_RECEIVED: 'Not received', REPLACED: 'Replaced by a new QR', CANCELLED: 'Cancelled',
};

export const CreatePaymentRequestSchema = z
  .object({
    customerId: z.string().uuid(),
    /** The bill it is for, if one. */
    saleId: z.string().uuid().optional(),
    /** Leave out for everything still owed: on that bill, or in all. */
    amountPaise: PositivePaiseSchema.optional(),
  })
  .strict();
export type CreatePaymentRequestDto = z.infer<typeof CreatePaymentRequestSchema>;

/** Closing one without money. Money arriving is recorded as an ordinary payment. */
export const ClosePaymentRequestSchema = z.object({ as: z.enum(['NOT_RECEIVED', 'CANCELLED']) }).strict();
export const ListPaymentRequestsSchema = z.object({ status: PaymentRequestStatusSchema.optional() }).strict();
export const CounterQrSchema = z.object({ amountPaise: PositivePaiseSchema }).strict();

export interface PaymentRequest {
  id: string;
  customerId: string;
  customerNumber: number;
  customerName: string;
  saleId: string | null;
  invoiceNumber: string | null;
  amountPaise: number;
  /** What the customer's UPI app shows, such as C-0042 INV-00118. */
  reference: string;
  status: PaymentRequestStatus;
  createdAt: string;
  closedAt: string | null;
  /** The payment that closed it. */
  receiptNumber: string | null;
  /** What the customer said about it on the payment page. */
  answerId: string | null;
}

/** A QR ready to show: a picture as a data address. */
export interface PaymentQr { qr: string; amountPaise: number }
/** `qr` is null once nobody should pay by it: it is closed, or was made for a UPI ID the shop no longer uses. */
export type PaymentRequestWithQr = PaymentRequest & { qr: string | null };

/** Someone still has to look whether its money arrived. */
export const isToCheck = (status: PaymentRequestStatus): boolean => status === 'WAITING' || status === 'SAID_PAID';

/** Money can still arrive on a QR that was replaced or cancelled, so only a recorded payment is final. */
export const canStillArrive = (status: PaymentRequestStatus): boolean => status !== 'ARRIVED';

/** The part of a new bill that is paid by UPI. */
export function upiPart(bill: BillDraft, totalPaise: number): number {
  if (bill.payMode === 'UPI') return totalPaise;
  return bill.payMode === 'SPLIT' ? (parseRupees(bill.split.UPI) ?? 0) : 0;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 26 Dec, 4:05 pm, in India whatever the device is set to. */
export function whenAsked(iso: string): string {
  const at = new Date(new Date(iso).getTime() + 19_800_000);
  const hour = at.getUTCHours();
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}, ${hour % 12 || 12}:${String(at.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

/** The words both apps use, so they never promise more than a QR can do. */
export const QR_WORDS = {
  check: 'Look for the money in your bank or UPI app first. Showing or scanning the QR does not record a payment.',
  late: 'If the money comes after all, you can still record it here, once.',
  old: 'This QR was made for a UPI ID the shop does not use now, so it is not shown. If its money came, record it here.',
  counter: 'Save the bill after you see the money in your bank or UPI app.',
  setUp: 'Add the shop’s UPI QR in Settings to show customers a QR with the exact amount.',
  start: 'Take a clear photo of the QR your customers scan now, or choose a picture of it. The UPI ID is read from it exactly.',
  test: 'Scan this with another phone and pay ₹1. It goes to the shop’s own account. Press the button only when you see it there.',
  testBooks: 'This ₹1 is not entered in your books.',
  personal: 'This QR has no shop code from the bank, so it may be a personal UPI ID. Some UPI apps limit or refuse a fixed amount to those. Your bank or UPI app can give you a shop QR.',
  on: 'Customers can pay the exact amount by scanning your QR. You still say when the money has arrived.',
} as const;
