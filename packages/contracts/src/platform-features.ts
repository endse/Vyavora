import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { NonNegativePaiseSchema } from './money.js';
import { GSTIN_REGEX, NonNegativeQuantityDecimalSchema, PHONE_REGEX, StandardUnitCodeSchema } from './commerce.js';

// --- Attachments (RustFS S3 / Production S3) ---

export const ATTACHMENT_ENTITY_TYPES = [
  'SALE',
  'SUPPLIER_BILL',
  'EXPENSE',
  'GRN',
  'PHOTO_BILL',
] as const;
export const AttachmentEntityTypeSchema = z.enum(ATTACHMENT_ENTITY_TYPES);
export type AttachmentEntityType = z.infer<typeof AttachmentEntityTypeSchema>;

export const ATTACHMENT_KINDS = ['image', 'pdf', 'document'] as const;
export const AttachmentKindSchema = z.enum(ATTACHMENT_KINDS);
export type AttachmentKind = z.infer<typeof AttachmentKindSchema>;

/** What a photo or scan of a bill may be. The server checks the content, not only the name. */
export const ATTACHMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type AttachmentMimeType = (typeof ATTACHMENT_MIME_TYPES)[number];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_DOCUMENT = 10;

/** The text fields sent beside `file` in a multipart upload. */
export const UploadAttachmentSchema = z.object({
  entityType: AttachmentEntityTypeSchema,
  entityId: z.string().uuid(),
});

/** Only for files under about 700 kB, because the whole request must stay under 1 MB. */
export const CreateAttachmentBase64Schema = z.object({
  entityType: AttachmentEntityTypeSchema,
  entityId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(240),
  mimeType: z.string().trim().min(3).max(120),
  contentBase64: z.string().min(1),
});
export type CreateAttachmentBase64Dto = z.infer<typeof CreateAttachmentBase64Schema>;

// --- Supplier Bill Review Status ---

export const SUPPLIER_BILL_REVIEW_STATUSES = ['REVIEW', 'APPROVED', 'CORRECTION'] as const;
export const SupplierBillReviewStatusSchema = z.enum(SUPPLIER_BILL_REVIEW_STATUSES);
export type SupplierBillReviewStatus = z.infer<typeof SupplierBillReviewStatusSchema>;

export const UpdateSupplierBillReviewSchema = z.object({
  reviewStatus: SupplierBillReviewStatusSchema,
  notes: z.string().trim().max(500).optional(),
});
export type UpdateSupplierBillReviewDto = z.infer<typeof UpdateSupplierBillReviewSchema>;

// --- Product & Counterparty Partial Updates ---

export const UpdateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(500).optional(),
    hsnSac: z.string().trim().max(20).optional(),
    taxRatePercent: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/).optional(),
    /** First day a changed tax rate applies; defaults to today. */
    taxEffectiveFrom: IsoDateSchema.optional(),
    reorderLevel: NonNegativeQuantityDecimalSchema.optional(),
    /** Only while the item has no stock records. */
    unitCode: StandardUnitCodeSchema.optional(),
    /** Null once the item has been checked. */
    reviewNote: z.string().trim().min(1).max(300).nullable().optional(),
    /** Changes the item's prices; leave out for an item sold in several variants. */
    sellingPricePaise: NonNegativePaiseSchema.optional(),
    purchasePricePaise: NonNegativePaiseSchema.optional(),
    priceIncludesTax: z.boolean().optional(),
    /** Tell the owner when stock falls to this; null stops it. Leave out for an item sold in several variants. */
    lowStockQty: NonNegativeQuantityDecimalSchema.nullable().optional(),
    isPublished: z.boolean().optional(),
    status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field must be provided' });
export type UpdateProductDto = z.infer<typeof UpdateProductSchema>;

export const UpdateCustomerSchema = z
  .object({
    displayName: z.string().trim().min(1).max(160).optional(),
    // Null clears a detail that was entered by mistake.
    phone: z.string().trim().regex(PHONE_REGEX, 'Phone must be a valid E.164 or 10-15 digit number').nullable().optional(),
    email: z.string().trim().email().max(160).nullable().optional(),
    gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').nullable().optional(),
    address: z.string().trim().min(1).max(500).nullable().optional(),
    creditLimitPaise: NonNegativePaiseSchema.optional(),
    priceListId: z.string().uuid().nullable().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field must be provided' });
export type UpdateCustomerDto = z.infer<typeof UpdateCustomerSchema>;

export const UpdateSupplierSchema = z
  .object({
    displayName: z.string().trim().min(1).max(160).optional(),
    // Null clears a detail that was entered by mistake.
    phone: z.string().trim().regex(PHONE_REGEX, 'Phone must be a valid E.164 or 10-15 digit number').nullable().optional(),
    email: z.string().trim().email().max(160).nullable().optional(),
    gstin: z.string().trim().regex(GSTIN_REGEX, 'Invalid GSTIN format').nullable().optional(),
    address: z.string().trim().min(1).max(500).nullable().optional(),
    creditTermsDays: z.number().int().min(0).max(365).optional(),
    poAcceptanceMethod: z.enum(['VERBAL', 'DIGITAL', 'BOTH']).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field must be provided' });
export type UpdateSupplierDto = z.infer<typeof UpdateSupplierSchema>;

// --- Unified Approvals ---

export const APPROVAL_KINDS = ['STOCKTAKE', 'SHORTAGE', 'INVOICE_REVIEW'] as const;
export const ApprovalKindSchema = z.enum(APPROVAL_KINDS);
export type ApprovalKind = z.infer<typeof ApprovalKindSchema>;

export const ResolveApprovalSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  notes: z.string().trim().max(500).optional(),
});
export type ResolveApprovalDto = z.infer<typeof ResolveApprovalSchema>;

// --- Assistant / Voice (Read-only AG-UI Registry per ADR-002) ---

export const ASSISTANT_COMPONENT_IDS = [
  'BusinessKPI',
  'AIInsightCard',
  'AgentActivityTimeline',
  'CustomerLedger',
  'CustomerProfile',
  'PaymentConfirmation',
  'InventoryTable',
  'StockAlert',
  'InvoiceReview',
  'PurchaseOrderDraft',
  'SupplierProfile',
  'SalesChart',
  'ExpenseSummary',
  'ApprovalCard',
  'BusinessScopeSelector',
  'VoiceOrb',
  'VoiceWaveform',
  'AgentComposer',
] as const;
export const AssistantComponentIdSchema = z.enum(ASSISTANT_COMPONENT_IDS);
export type AssistantComponentId = z.infer<typeof AssistantComponentIdSchema>;

export const AssistantMessageRequestSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  threadId: z.string().uuid().optional(),
  channel: z.enum(['WEB', 'MOBILE', 'VOICE']).default('WEB'),
  language: z.string().trim().max(40).default('English (India)'),
});
export type AssistantMessageRequestDto = z.infer<typeof AssistantMessageRequestSchema>;

// --- User Preferences ---

export const UpdateUserPreferencesSchema = z.object({
  theme: z.enum(['dark', 'light']).optional(),
  voiceLanguage: z.string().trim().min(1).max(60).optional(),
  dashboardMode: z.enum(['priority', 'performance', 'operations']).optional(),
  keepVoiceContext: z.boolean().optional(),
});
export type UpdateUserPreferencesDto = z.infer<typeof UpdateUserPreferencesSchema>;
