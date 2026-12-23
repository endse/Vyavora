import { z } from 'zod';
import {
  NonNegativePaiseSchema,
  PositivePaiseSchema,
  QuantityDecimalSchema,
  RateDecimalSchema,
} from './money.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_REGEX = /^\+?[1-9]\d{9,14}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const IsoDateSchema = z.string().regex(ISO_DATE_REGEX, 'Date must be in YYYY-MM-DD format');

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
  creditLimitPaise: NonNegativePaiseSchema.default(0),
});
export type CreateCustomerDto = z.infer<typeof CreateCustomerSchema>;

export const CreateSupplierSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  legalName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().regex(PHONE_REGEX, 'Phone must be a valid E.164 or 10-15 digit number').optional(),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
  creditTermsDays: z.number().int().min(0).max(365).default(30),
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
export const SaleTenderTypeSchema = z.enum(['CASH', 'BANK', 'UPI', 'CREDIT']);

export const SaleLineInputSchema = z.object({
  variantId: z.string().uuid(),
  uomId: z.string().uuid().optional(),
  quantity: PositiveQuantityDecimalSchema,
  unitPricePaise: NonNegativePaiseSchema.optional(),
  discountPaise: NonNegativePaiseSchema.default(0),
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
  taxMode: TaxModeSchema.default('INTRASTATE'),
  notes: z.string().trim().max(500).optional(),
  lines: z.array(SaleLineInputSchema).min(1),
  tenders: z.array(SaleTenderInputSchema).min(1).optional(),
});
export type CreateSaleDto = z.infer<typeof CreateSaleSchema>;

export const SalesReturnLineInputSchema = z.object({
  saleLineId: z.string().uuid(),
  quantity: PositiveQuantityDecimalSchema,
});

export const CreateSalesReturnSchema = z.object({
  returnDate: IsoDateSchema,
  reason: z.string().trim().min(1).max(500),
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

export const GoodsReceiptLineInputSchema = z.object({
  poLineId: z.string().uuid().optional(),
  variantId: z.string().uuid(),
  uomId: z.string().uuid().optional(),
  quantity: PositiveQuantityDecimalSchema,
  unitCostPaise: NonNegativePaiseSchema,
  batchCode: z.string().trim().max(64).optional(),
  expiryDate: IsoDateSchema.optional(),
});

export const CreateGoodsReceiptSchema = z.object({
  poId: z.string().uuid().optional(),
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

export const ApproveStocktakeSchema = z.object({
  notes: z.string().trim().max(500).optional(),
});
export type ApproveStocktakeDto = z.infer<typeof ApproveStocktakeSchema>;

export const RepackJobSchema = z.object({
  jobDate: IsoDateSchema,
  sourceVariantId: z.string().uuid(),
  sourceQty: PositiveQuantityDecimalSchema,
  targetVariantId: z.string().uuid(),
  targetQty: PositiveQuantityDecimalSchema,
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
});
export type CreateExpenseDto = z.infer<typeof CreateExpenseSchema>;
