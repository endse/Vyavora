import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import {
  NonNegativePaiseSchema,
  PositivePaiseSchema,
  QuantityDecimalSchema,
  RateDecimalSchema,
} from './money.js';

export const PHONE_REGEX = /^\+?[1-9]\d{9,14}$/;

/** One way to write a phone number: +91 and ten digits for India. Other countries keep their own code. */
export function normalizePhone(text: string): string {
  const typed = text.trim().replace(/[\s().-]/g, '');
  if (typed.startsWith('+')) return typed;
  const digits = typed.replace(/^0+/, '');
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}

/** Reads an Indian number the way people say it. */
export const showPhone = (phone: string): string => phone.replace(/^\+91(\d{5})(\d{5})$/, '$1 $2');

export const PhoneSchema = z
  .string()
  .transform((text) => text.replace(/[\s().-]/g, '').replace(/^0+/, ''))
  .pipe(z.string().regex(PHONE_REGEX, 'Phone must be a valid E.164 or 10-15 digit number'))
  .transform(normalizePhone);

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** Two-digit GST state code, e.g. 27 for Maharashtra. */
export const GstStateCodeSchema = z.string().regex(/^\d{2}$/, 'State code must be 2 digits');

export const PositiveQuantityDecimalSchema = QuantityDecimalSchema.refine(
  (value) => Number(value) > 0,
  { message: 'Quantity must be strictly positive (> 0)' },
);

export const NonNegativeQuantityDecimalSchema = QuantityDecimalSchema.refine(
  (value) => Number(value) >= 0,
  { message: 'Quantity must be greater than or equal to 0' },
);

// --- Counterparties (Global UUID + Business Relationship) ---

export const CreateCustomerSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  phone: PhoneSchema.optional(),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
  /** 0 means no limit has been set. */
  creditLimitPaise: NonNegativePaiseSchema.default(0),
  priceListId: z.string().uuid().optional(),
  address: z.string().trim().min(1).max(500).optional(),
  /** How long they usually take to pay. Leave out when nothing is agreed. */
  creditTermsDays: z.number().int().min(0).max(365).optional(),
});
export type CreateCustomerDto = z.infer<typeof CreateCustomerSchema>;

export const CreateSupplierSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  legalName: z.string().trim().min(1).max(200).optional(),
  phone: PhoneSchema.optional(),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
  creditTermsDays: z.number().int().min(0).max(365).default(30),
  poAcceptanceMethod: z.enum(['VERBAL', 'DIGITAL', 'BOTH']).default('BOTH'),
  address: z.string().trim().min(1).max(500).optional(),
});
export type CreateSupplierDto = z.infer<typeof CreateSupplierSchema>;

// --- Units of Measure & Catalogue ---

export const UomDimensionSchema = z.enum(['COUNT', 'WEIGHT', 'VOLUME', 'LENGTH', 'AREA', 'PACK']);
export const StockModeSchema = z.enum(['BASE', 'PACKAGING', 'HYBRID']);
export const PickingPolicySchema = z.enum(['FIFO', 'FEFO', 'MANUAL']);

/** Units a shop can use without setting them up first; codes follow the GST unit list. */
export const STANDARD_UNITS = [
  { code: 'PCS', name: 'Piece', dimension: 'COUNT' },
  { code: 'MTR', name: 'Metre', dimension: 'LENGTH' },
  { code: 'KGS', name: 'Kilogram', dimension: 'WEIGHT' },
  { code: 'LTR', name: 'Litre', dimension: 'VOLUME' },
  { code: 'BDL', name: 'Bundle', dimension: 'PACK' },
  { code: 'BOX', name: 'Box', dimension: 'PACK' },
  { code: 'PAC', name: 'Packet', dimension: 'PACK' },
  { code: 'ROL', name: 'Roll', dimension: 'PACK' },
  { code: 'SET', name: 'Set', dimension: 'COUNT' },
  { code: 'BAG', name: 'Bag', dimension: 'PACK' },
] as const;
export type StandardUnitCode = (typeof STANDARD_UNITS)[number]['code'];
export const StandardUnitCodeSchema = z.enum(
  STANDARD_UNITS.map((u) => u.code) as [StandardUnitCode, ...StandardUnitCode[]],
);

export const CreateUomSchema = z.object({
  code: z.string().trim().min(1).max(16),
  name: z.string().trim().min(1).max(80),
  dimension: UomDimensionSchema.default('COUNT'),
  isBase: z.boolean().default(false),
});
export type CreateUomDto = z.infer<typeof CreateUomSchema>;

export const CreateUomConversionSchema = z.object({
  fromUomId: z.string().uuid(),
  toUomId: z.string().uuid(),
  factor: PositiveQuantityDecimalSchema,
});
export type CreateUomConversionDto = z.infer<typeof CreateUomConversionSchema>;

export const CreateVariantInputSchema = z.object({
  /** Left out, the server makes one up. */
  sku: z.string().trim().min(1).max(64).optional(),
  barcode: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(160),
  sellingPricePaise: NonNegativePaiseSchema,
  purchasePricePaise: NonNegativePaiseSchema.default(0),
  maxDiscountPercent: RateDecimalSchema.default('10.0000'),
  /** When true the selling price already contains GST (typical for MRP goods). */
  priceIncludesTax: z.boolean().default(false),
  /** Tell the owner when stock falls to this. */
  lowStockQty: NonNegativeQuantityDecimalSchema.nullable().optional(),
});
export type CreateVariantInputDto = z.infer<typeof CreateVariantInputSchema>;

export const CreateProductSchema = z
  .object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).optional(),
  hsnSac: z.string().trim().max(16).optional(),
  taxRatePercent: RateDecimalSchema.default('0.0000'),
  /** Give one of these two. */
  baseUomId: z.string().uuid().optional(),
  unitCode: StandardUnitCodeSchema.optional(),
  reviewNote: z.string().trim().min(1).max(300).optional(),
  stockMode: StockModeSchema.default('BASE'),
  pickingPolicy: PickingPolicySchema.default('FIFO'),
  trackBatch: z.boolean().default(false),
  trackExpiry: z.boolean().default(false),
  // PD-045: new products are unpublished by default
  isPublished: z.boolean().default(false),
  variants: z.array(CreateVariantInputSchema).min(1),
  })
  .refine((v) => Boolean(v.baseUomId) !== Boolean(v.unitCode), {
    message: 'Give either baseUomId or unitCode',
    path: ['unitCode'],
  });
export type CreateProductDto = z.infer<typeof CreateProductSchema>;

// --- Sales & POS ---

export const TaxModeSchema = z.enum(['INTRASTATE', 'INTERSTATE', 'EXEMPT']);
export const SaleTenderTypeSchema = z.enum(['CASH', 'BANK', 'UPI', 'CARD', 'CREDIT']);

export const SaleLineInputSchema = z.object({
  variantId: z.string().uuid(),
  uomId: z.string().uuid().optional(),
  quantity: PositiveQuantityDecimalSchema,
  unitPricePaise: NonNegativePaiseSchema.optional(),
  /** Keep unitPricePaise as the item's usual price for the next sale. */
  rememberPrice: z.boolean().optional(),
  discountPaise: NonNegativePaiseSchema.default(0),
  /** Sell from a specific batch instead of the automatic earliest-expiry pick. */
  batchId: z.string().uuid().optional(),
  /** Needs the override permission and an overrideReason. */
  allowExpiredOverride: z.boolean().default(false),
  overrideReason: z.string().trim().max(300).optional(),
});
export type SaleLineInputDto = z.infer<typeof SaleLineInputSchema>;

export const SaleTenderInputSchema = z.object({
  tenderType: SaleTenderTypeSchema,
  amountPaise: PositivePaiseSchema,
  reference: z.string().trim().max(120).optional(),
});
export type SaleTenderInputDto = z.infer<typeof SaleTenderInputSchema>;

export const PaperBillNumberSchema = z.string().trim().min(1).max(40);

export const CreateSaleSchema = z.object({
  customerId: z.string().uuid().optional(),
  saleDate: IsoDateSchema,
  dueDate: IsoDateSchema.optional(),
  /** Leave out to let the server work it out from placeOfSupply. */
  taxMode: TaxModeSchema.optional(),
  /** Defaults to the seller's own state (goods handed over at the counter). */
  placeOfSupply: GstStateCodeSchema.optional(),
  buyerName: z.string().trim().min(1).max(160).optional(),
  buyerAddress: z.string().trim().min(1).max(500).optional(),
  description: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(500).optional(),
  /** The number on the shop's handwritten bill for this sale. */
  paperBillNumber: PaperBillNumberSchema.optional(),
  /** The photographed bill this sale completes; its files move to the sale. */
  photoBillId: z.string().uuid().optional(),
  /** Lets an authorised user exceed the customer's credit limit; recorded in the audit log. */
  creditOverrideReason: z.string().trim().min(3).max(300).optional(),
  lines: z.array(SaleLineInputSchema).min(1),
  tenders: z.array(SaleTenderInputSchema).min(1).optional(),
});
export type CreateSaleDto = z.infer<typeof CreateSaleSchema>;

export const QuoteSaleSchema = CreateSaleSchema.omit({ tenders: true });
export type QuoteSaleDto = z.infer<typeof QuoteSaleSchema>;

/** The only part of a posted sale that can change; amounts are corrected with a return. */
export const UpdateSaleNotesSchema = z.object({ description: z.string().trim().max(500) });
export type UpdateSaleNotesDto = z.infer<typeof UpdateSaleNotesSchema>;

/** Names the customer of a walk-in sale afterwards, or corrects that. What was printed on the bill stays as it was. */
export const SetSaleCustomerSchema = z.object({ customerId: z.string().uuid() });

// --- Photographed paper bills waiting to be typed in ---

export const PHOTO_BILL_STATUSES = ['PENDING', 'COMPLETED', 'DISCARDED'] as const;
export const PhotoBillStatusSchema = z.enum(PHOTO_BILL_STATUSES);
export type PhotoBillStatus = z.infer<typeof PhotoBillStatusSchema>;

export const CreatePhotoBillSchema = z.object({
  customerId: z.string().uuid().optional(),
  billDate: IsoDateSchema.optional(),
  paperBillNumber: PaperBillNumberSchema.optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export type CreatePhotoBillDto = z.infer<typeof CreatePhotoBillSchema>;

/** Null clears a detail. */
export const UpdatePhotoBillSchema = z
  .object({
    customerId: z.string().uuid().nullable().optional(),
    billDate: IsoDateSchema.nullable().optional(),
    paperBillNumber: PaperBillNumberSchema.nullable().optional(),
    note: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Give at least one detail to change' });
export type UpdatePhotoBillDto = z.infer<typeof UpdatePhotoBillSchema>;

export interface PhotoBill {
  id: string;
  status: PhotoBillStatus;
  customerId: string | null;
  customerName: string | null;
  billDate: string | null;
  paperBillNumber: string | null;
  note: string | null;
  saleId: string | null;
  fileCount: number;
  createdAt: string;
}

// --- Customer history ---

/**
 * OPENING is what stood between them when the shop started. INVOICE is an amount entered in the books
 * without a bill.
 */
export const CUSTOMER_HISTORY_TYPES = [
  'BILL', 'PAYMENT', 'PAYMENT_CANCELLED', 'RETURN', 'REFUND', 'INVOICE', 'INVOICE_CANCELLED',
  'OPENING', 'OPENING_CANCELLED',
] as const;
export type CustomerHistoryType = (typeof CUSTOMER_HISTORY_TYPES)[number];

export interface CustomerHistoryEntry {
  id: string;
  type: CustomerHistoryType;
  date: string;
  number: string;
  /** Always positive; the type says which way the money went. */
  amountPaise: number;
  /** What this added to the amount owed; negative when it took some off, 0 when it was settled in cash. */
  dueChangePaise: number;
  /** What the customer owed after this; negative when they had paid extra. */
  balancePaise: number;
  /** For a bill, what was paid when it was made. */
  paidPaise: number | null;
  /** For a bill or a return, the sale to open. */
  saleId: string | null;
  /** For a payment or refund, the cash or bank account used. */
  account: string | null;
  fileCount: number;
}

export const BillPaperSchema = z.enum(['A4', 'A5']);
export type BillPaper = z.infer<typeof BillPaperSchema>;

/** Why stock was written off. A miscount reverses no GST credit because the goods never left. */
export const StockLossReasonSchema = z.enum([
  'THEFT_DAMAGE',
  'EXPIRED',
  'SAMPLE_GIFT',
  'UNEXPLAINED_SHORTAGE',
  'MISCOUNT',
]);
export type StockLossReason = z.infer<typeof StockLossReasonSchema>;

export const SalesReturnLineInputSchema = z.object({
  saleLineId: z.string().uuid(),
  /** In the product's base unit. */
  quantity: PositiveQuantityDecimalSchema,
  /** WRITE_OFF: goods came back damaged or unsaleable, so they do not re-enter stock. */
  disposition: z.enum(['RESTOCK', 'WRITE_OFF']).default('RESTOCK'),
  writeOffReason: StockLossReasonSchema.optional(),
});

export const CreateSalesReturnSchema = z.object({
  returnDate: IsoDateSchema,
  reason: z.string().trim().min(1).max(500),
  /** How to give back whatever is left after reducing the unpaid part of the invoice. */
  refundMode: z.enum(['CASH', 'BANK', 'UPI', 'CARD', 'STORE_CREDIT']).optional(),
  lines: z.array(SalesReturnLineInputSchema).min(1),
});
export type CreateSalesReturnDto = z.infer<typeof CreateSalesReturnSchema>;

// --- Procurement: PO, GRN, Supplier Bill & Return ---

export const PurchaseOrderLineInputSchema = z.object({
  variantId: z.string().uuid(),
  uomId: z.string().uuid().optional(),
  quantity: PositiveQuantityDecimalSchema,
  unitCostPaise: NonNegativePaiseSchema,
});

export const CreatePurchaseOrderSchema = z.object({
  supplierId: z.string().uuid(),
  orderDate: IsoDateSchema,
  expectedDate: IsoDateSchema.optional(),
  notes: z.string().trim().max(500).optional(),
  lines: z.array(PurchaseOrderLineInputSchema).min(1),
});
export type CreatePurchaseOrderDto = z.infer<typeof CreatePurchaseOrderSchema>;

export const AcceptPurchaseOrderSchema = z.object({
  acceptedVia: z.enum(['VERBAL', 'DIGITAL']),
  evidence: z.string().trim().min(3).max(500),
});
export type AcceptPurchaseOrderDto = z.infer<typeof AcceptPurchaseOrderSchema>;

export const ClosePurchaseOrderSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type ClosePurchaseOrderDto = z.infer<typeof ClosePurchaseOrderSchema>;

export const GoodsReceiptLineInputSchema = z.object({
  poLineId: z.string().uuid().optional(),
  variantId: z.string().uuid(),
  uomId: z.string().uuid().optional(),
  /** Quantity accepted into stock. */
  quantity: PositiveQuantityDecimalSchema,
  /** Short, damaged or wrong quantity that was not accepted; same unit as quantity. */
  rejectedQuantity: NonNegativeQuantityDecimalSchema.optional(),
  discrepancyReason: z.enum(['SHORT', 'DAMAGED', 'WRONG_ITEM', 'EXPIRED', 'OTHER']).optional(),
  discrepancyNote: z.string().trim().max(500).optional(),
  unitCostPaise: NonNegativePaiseSchema,
  batchCode: z.string().trim().max(64).optional(),
  expiryDate: IsoDateSchema.optional(),
});

export const CreateGoodsReceiptSchema = z.object({
  poId: z.string().uuid().optional(),
  /** The supplier bill these goods belong to, when the bill was entered before they arrived. */
  billId: z.string().uuid().optional(),
  supplierId: z.string().uuid(),
  receiptDate: IsoDateSchema,
  notes: z.string().trim().max(500).optional(),
  lines: z.array(GoodsReceiptLineInputSchema).min(1),
});
export type CreateGoodsReceiptDto = z.infer<typeof CreateGoodsReceiptSchema>;

export const CreateSupplierBillSchema = z.object({
  supplierId: z.string().uuid(),
  supplierInvoiceNumber: z.string().trim().min(1).max(64),
  billDate: IsoDateSchema,
  dueDate: IsoDateSchema.optional(),
  grnId: z.string().uuid().optional(),
  /** False when more bills will follow for the same goods receipt. */
  finalForReceipt: z.boolean().default(true),
  /** Required when a final bill differs from the received value. */
  varianceReason: z.string().trim().min(3).max(500).optional(),
  taxMode: TaxModeSchema.default('INTRASTATE'),
  subtotalPaise: PositivePaiseSchema,
  taxPaise: NonNegativePaiseSchema.default(0),
  notes: z.string().trim().max(500).optional(),
});
export type CreateSupplierBillDto = z.infer<typeof CreateSupplierBillSchema>;

export const PurchaseReturnLineInputSchema = z.object({
  variantId: z.string().uuid(),
  quantity: PositiveQuantityDecimalSchema,
  unitCostPaise: NonNegativePaiseSchema,
});

export const CreatePurchaseReturnSchema = z.object({
  supplierId: z.string().uuid(),
  grnId: z.string().uuid().optional(),
  billId: z.string().uuid().optional(),
  returnDate: IsoDateSchema,
  reason: z.string().trim().min(1).max(500),
  taxMode: TaxModeSchema.default('INTRASTATE'),
  taxPaise: NonNegativePaiseSchema.default(0),
  lines: z.array(PurchaseReturnLineInputSchema).min(1),
});
export type CreatePurchaseReturnDto = z.infer<typeof CreatePurchaseReturnSchema>;

// --- Opening stock ---

export const OpeningStockLineSchema = z.object({
  variantId: z.string().uuid(),
  /** Defaults to the product's base unit; quantity and cost are both in this unit. */
  uomId: z.string().uuid().optional(),
  quantity: PositiveQuantityDecimalSchema,
  /** What the shop paid, before GST it claimed as credit. */
  unitCostPaise: PositivePaiseSchema,
  batchCode: z.string().trim().min(1).max(64).optional(),
  expiryDate: IsoDateSchema.optional(),
});

export const CreateOpeningStockSchema = z.object({
  asOfDate: IsoDateSchema,
  lines: z.array(OpeningStockLineSchema).min(1).max(500),
});
export type CreateOpeningStockDto = z.infer<typeof CreateOpeningStockSchema>;

// --- Product list import ---

export const ImportProductRowSchema = z.object({
  name: z.string().trim().min(1).max(160),
  hsnSac: z.string().trim().regex(/^\d{4,8}$/, 'HSN must have 4 to 8 digits').optional(),
  taxRatePercent: RateDecimalSchema,
  unitCode: StandardUnitCodeSchema,
  /** Cost of one unit; costIncludesTax says whether GST is inside it. */
  costPaise: NonNegativePaiseSchema.default(0),
  /** GST included. 0 means the price is typed on the first bill. */
  sellingPricePaise: NonNegativePaiseSchema.default(0),
  openingQty: NonNegativeQuantityDecimalSchema.default('0.000000'),
  reviewNote: z.string().trim().min(1).max(300).optional(),
});
export type ImportProductRow = z.input<typeof ImportProductRowSchema>;

export const ImportProductsSchema = z.object({
  asOfDate: IsoDateSchema,
  costIncludesTax: z.boolean(),
  /** Leave out items whose name is already in the shop, instead of refusing the whole list. */
  skipExisting: z.boolean().default(false),
  rows: z.array(ImportProductRowSchema).min(1).max(1000),
});
export type ImportProductsDto = z.infer<typeof ImportProductsSchema>;

// --- Stocktake & Repacking ---

export const CreateStocktakeSchema = z.object({
  stocktakeDate: IsoDateSchema,
  blindCount: z.boolean().default(true),
  notes: z.string().trim().max(500).optional(),
  variantIds: z.array(z.string().uuid()).optional(),
});
export type CreateStocktakeDto = z.infer<typeof CreateStocktakeSchema>;

export const SubmitStocktakeCountSchema = z.object({
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        countedQty: NonNegativeQuantityDecimalSchema,
      }),
    )
    .min(1),
});
export type SubmitStocktakeCountDto = z.infer<typeof SubmitStocktakeCountSchema>;

export const RecountStocktakeSchema = z.object({
  /** Omit to recount every line. */
  variantIds: z.array(z.string().uuid()).min(1).optional(),
  reason: z.string().trim().min(3).max(500),
});
export type RecountStocktakeDto = z.infer<typeof RecountStocktakeSchema>;

export const ApproveStocktakeSchema = z.object({
  notes: z.string().trim().max(500).optional(),
  /** Items with less stock than the books show; those not listed count as unexplained. */
  lossReasons: z.array(z.object({ variantId: z.string().uuid(), reason: StockLossReasonSchema })).optional(),
});
export type ApproveStocktakeDto = z.infer<typeof ApproveStocktakeSchema>;

export const RepackJobSchema = z.object({
  jobDate: IsoDateSchema,
  sourceVariantId: z.string().uuid(),
  sourceQty: PositiveQuantityDecimalSchema,
  targetVariantId: z.string().uuid(),
  targetQty: PositiveQuantityDecimalSchema,
  /** Output the job should have produced; the difference is recorded as variance. */
  expectedTargetQty: PositiveQuantityDecimalSchema.optional(),
  /** ABSORB spreads normal loss over the output; EXPENSE charges the shortfall to shrinkage. */
  lossTreatment: z.enum(['ABSORB', 'EXPENSE']).default('ABSORB'),
  lossReason: StockLossReasonSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});
export type RepackJobDto = z.infer<typeof RepackJobSchema>;

// --- Expenses ---

export const CreateExpenseCategorySchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  expenseAccountId: z.string().uuid().optional(),
});
export type CreateExpenseCategoryDto = z.infer<typeof CreateExpenseCategorySchema>;

export const CreateExpenseSchema = z.object({
  expenseDate: IsoDateSchema,
  categoryId: z.string().uuid(),
  supplierId: z.string().uuid().optional(),
  description: z.string().trim().min(1).max(500),
  taxMode: TaxModeSchema.default('EXEMPT'),
  subtotalPaise: PositivePaiseSchema,
  taxPaise: NonNegativePaiseSchema.default(0),
  /** The GST rate printed on the bill, for the register. */
  taxRatePercent: RateDecimalSchema.optional(),
  paymentStatus: z.enum(['PAID', 'UNPAID']).default('PAID'),
  paymentMode: z.enum(['CASH', 'BANK', 'UPI']).optional(),
  dueDate: IsoDateSchema.optional(),
  reference: z.string().trim().max(120).optional(),
  /** Post even though a matching expense already exists. */
  confirmDuplicate: z.boolean().default(false),
});
export type CreateExpenseDto = z.infer<typeof CreateExpenseSchema>;

// --- Price lists ---

export const CreatePriceListSchema = z.object({
  name: z.string().trim().min(1).max(120),
});
export type CreatePriceListDto = z.infer<typeof CreatePriceListSchema>;

export const PriceListItemInputSchema = z
  .object({
    variantId: z.string().uuid(),
    /** Defaults to the product's base unit. */
    uomId: z.string().uuid().optional(),
    minQty: NonNegativeQuantityDecimalSchema.default('0.000000'),
    pricePaise: NonNegativePaiseSchema,
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.optional(),
  })
  .refine((v) => !v.validTo || v.validTo >= v.validFrom, {
    message: 'validTo cannot be before validFrom',
    path: ['validTo'],
  });

export const SetPriceListItemsSchema = z.object({
  items: z.array(PriceListItemInputSchema).min(1).max(500),
});
export type SetPriceListItemsDto = z.infer<typeof SetPriceListItemsSchema>;

// --- Commerce controls (stored as the business policy "commerce.controls") ---

export const COMMERCE_CONTROLS_POLICY_KEY = 'commerce.controls';
export const CommerceControlsSchema = z.object({
  /** The person who created or counted a stocktake may not approve it. */
  preventSelfApproval: z.boolean().default(false),
  /** How far a receipt may exceed the ordered quantity. */
  overReceiptPercent: z.number().min(0).max(100).default(0),
});
export type CommerceControls = z.infer<typeof CommerceControlsSchema>;
