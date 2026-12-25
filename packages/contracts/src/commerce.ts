import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import {
  NonNegativePaiseSchema,
  PositivePaiseSchema,
  QuantityDecimalSchema,
  RateDecimalSchema,
} from './money.js';

const PHONE_REGEX = /^\+?[1-9]\d{9,14}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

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
  phone: z.string().trim().regex(PHONE_REGEX, 'Phone must be a valid E.164 or 10-15 digit number').optional(),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
  /** 0 means no limit has been set. */
  creditLimitPaise: NonNegativePaiseSchema.default(0),
  priceListId: z.string().uuid().optional(),
});
export type CreateCustomerDto = z.infer<typeof CreateCustomerSchema>;

export const CreateSupplierSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  legalName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().regex(PHONE_REGEX, 'Phone must be a valid E.164 or 10-15 digit number').optional(),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
  creditTermsDays: z.number().int().min(0).max(365).default(30),
  poAcceptanceMethod: z.enum(['VERBAL', 'DIGITAL', 'BOTH']).default('BOTH'),
});
export type CreateSupplierDto = z.infer<typeof CreateSupplierSchema>;

// --- Units of Measure & Catalogue ---

export const UomDimensionSchema = z.enum(['COUNT', 'WEIGHT', 'VOLUME', 'LENGTH', 'AREA', 'PACK']);
export const StockModeSchema = z.enum(['BASE', 'PACKAGING', 'HYBRID']);
export const PickingPolicySchema = z.enum(['FIFO', 'FEFO', 'MANUAL']);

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
  sku: z.string().trim().min(1).max(64),
  barcode: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(160),
  sellingPricePaise: NonNegativePaiseSchema,
  purchasePricePaise: NonNegativePaiseSchema.default(0),
  maxDiscountPercent: RateDecimalSchema.default('10.0000'),
  /** When true the selling price already contains GST (typical for MRP goods). */
  priceIncludesTax: z.boolean().default(false),
});
export type CreateVariantInputDto = z.infer<typeof CreateVariantInputSchema>;

export const CreateProductSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).optional(),
  hsnSac: z.string().trim().max(16).optional(),
  taxRatePercent: RateDecimalSchema.default('0.0000'),
  baseUomId: z.string().uuid(),
  stockMode: StockModeSchema.default('BASE'),
  pickingPolicy: PickingPolicySchema.default('FIFO'),
  trackBatch: z.boolean().default(false),
  trackExpiry: z.boolean().default(false),
  // PD-045: new products are unpublished by default
  isPublished: z.boolean().default(false),
  variants: z.array(CreateVariantInputSchema).min(1),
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
