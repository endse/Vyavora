import { z } from 'zod';
import { PositiveQuantityDecimalSchema } from './commerce.js';
import { IsoDateSchema } from './dates.js';
import { NonNegativePaiseSchema, PositivePaiseSchema, RateDecimalSchema } from './money.js';

/** How money changed hands outside a sale. */
export const PaymentModeSchema = z.enum(['CASH', 'UPI', 'BANK']);
export type PaymentMode = z.infer<typeof PaymentModeSchema>;

export const PurchaseLineInputSchema = z.object({
  variantId: z.string().uuid(),
  poLineId: z.string().uuid().optional(),
  /** In the item's own unit. */
  quantity: PositiveQuantityDecimalSchema,
  /** Price of one unit as typed from the bill. 0 is a free item. */
  pricePaise: NonNegativePaiseSchema,
  /** Defaults to the item's GST rate. */
  taxRatePercent: RateDecimalSchema.optional(),
  batchCode: z.string().trim().min(1).max(64).optional(),
  expiryDate: IsoDateSchema.optional(),
});
export type PurchaseLineInput = z.infer<typeof PurchaseLineInputSchema>;

export const PurchaseQuoteSchema = z.object({
  supplierId: z.string().uuid(),
  /** Whether the bill charges GST. Defaults to yes when the supplier has a GST number. */
  chargesGst: z.boolean().optional(),
  pricesIncludeTax: z.boolean().default(false),
  billDate: IsoDateSchema,
  /** The total printed on the bill; a difference of up to one rupee is taken as round-off. */
  billTotalPaise: PositivePaiseSchema.optional(),
  lines: z.array(PurchaseLineInputSchema).min(1).max(200),
});
export type PurchaseQuoteDto = z.infer<typeof PurchaseQuoteSchema>;

export const PurchasePaymentSchema = z.object({
  mode: PaymentModeSchema,
  amountPaise: PositivePaiseSchema,
  reference: z.string().trim().max(120).optional(),
});

/** One supplier bill with its goods, and what was paid on the spot. Saved whole or not at all. */
export const CreatePurchaseSchema = PurchaseQuoteSchema.extend({
  supplierInvoiceNumber: z.string().trim().min(1).max(64),
  dueDate: IsoDateSchema.optional(),
  poId: z.string().uuid().optional(),
  /** Goods already taken into stock that this bill is for. */
  grnId: z.string().uuid().optional(),
  notes: z.string().trim().max(500).optional(),
  payment: PurchasePaymentSchema.optional(),
}).refine((p) => !(p.poId && p.grnId), { message: 'Give the order or the goods received, not both' });
export type CreatePurchaseDto = z.infer<typeof CreatePurchaseSchema>;

/** Goods that arrived before their bill. */
export const ReceiveGoodsSchema = PurchaseQuoteSchema.omit({ billDate: true, billTotalPaise: true }).extend({
  receivedDate: IsoDateSchema,
  poId: z.string().uuid().optional(),
  notes: z.string().trim().max(500).optional(),
});
export type ReceiveGoodsDto = z.infer<typeof ReceiveGoodsSchema>;

/** The server works out the supplier's credit and the GST from the bill. */
export const ReturnPurchaseSchema = z.object({
  returnDate: IsoDateSchema,
  reason: z.string().trim().min(1).max(500),
  lines: z.array(z.object({ lineId: z.string().uuid(), quantity: PositiveQuantityDecimalSchema })).min(1).max(200)
    .refine((lines) => new Set(lines.map((l) => l.lineId)).size === lines.length, {
      message: 'Each item of the bill may appear only once',
    }),
});
export type ReturnPurchaseDto = z.infer<typeof ReturnPurchaseSchema>;

const paymentFields = {
  mode: PaymentModeSchema,
  amountPaise: PositivePaiseSchema,
  date: IsoDateSchema,
  reference: z.string().trim().max(120).optional(),
};
export const ReceiveCustomerPaymentSchema = z
  .object({
    customerId: z.string().uuid(),
    ...paymentFields,
    /** The QR this money came by. It is closed together with the payment, once. */
    paymentRequestId: z.string().uuid().optional(),
    /** What the customer said on the payment page about this money. It is settled together with the payment, once. */
    answerId: z.string().uuid().optional(),
  })
  .refine((p) => !p.paymentRequestId || p.mode === 'UPI', { message: 'Money that came by a UPI QR is received by UPI', path: ['mode'] });
export type ReceiveCustomerPaymentDto = z.infer<typeof ReceiveCustomerPaymentSchema>;
export const PaySupplierSchema = z.object({ supplierId: z.string().uuid(), ...paymentFields });
export type PaySupplierDto = z.infer<typeof PaySupplierSchema>;

export interface PurchaseQuote {
  taxMode: 'INTRASTATE' | 'INTERSTATE' | 'EXEMPT';
  chargesGst: boolean;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  /** What the items add up to, before any round-off. */
  itemsTotalPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  /** Printed total less the items' total when it is too large to be round-off; otherwise 0. */
  differencePaise: number;
  lines: Array<{
    variantId: string;
    description: string;
    taxRatePercent: string;
    taxablePaise: number;
    taxPaise: number;
    totalPaise: number;
  }>;
}
