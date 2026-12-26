import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { chartOfAccounts, journalEntries, subledgerDocuments } from './accounting';
import { businesses } from './identity';

export const customerAccounts = pgTable('customer_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  verifiedPhone: text('verified_phone').unique(),
  identityState: text('identity_state').notNull().default('UNCLAIMED'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const supplierAccounts = pgTable('supplier_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  legalName: text('legal_name').notNull(),
  gstin: text('gstin'),
  identityState: text('identity_state').notNull().default('UNVERIFIED'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const businessCustomers = pgTable(
  'business_customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    customerAccountId: uuid('customer_account_id').references(() => customerAccounts.id, {
      onDelete: 'restrict',
    }),
    displayName: text('display_name').notNull(),
    phone: text('phone'),
    email: text('email'),
    gstin: text('gstin'),
    address: text('address'),
    creditLimitPaise: bigint('credit_limit_paise', { mode: 'bigint' }).notNull().default(0n),
    priceListId: uuid('price_list_id'),
    /** Given by the database when the customer is added; the default only lets it be left out. */
    customerNumber: integer('customer_number').notNull().default(0),
    /** Null when nothing was agreed. */
    creditTermsDays: integer('credit_terms_days'),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_business_customers_biz_id').on(t.businessId, t.id)],
);

export const businessSuppliers = pgTable(
  'business_suppliers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    supplierAccountId: uuid('supplier_account_id')
      .notNull()
      .references(() => supplierAccounts.id, { onDelete: 'restrict' }),
    displayName: text('display_name').notNull(),
    phone: text('phone'),
    email: text('email'),
    gstin: text('gstin'),
    address: text('address'),
    creditTermsDays: integer('credit_terms_days').notNull().default(30),
    poAcceptanceMethod: text('po_acceptance_method').notNull().default('BOTH'),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_business_suppliers_biz_id').on(t.businessId, t.id)],
);

export const unitsOfMeasure = pgTable(
  'units_of_measure',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    dimension: text('dimension').notNull().default('COUNT'),
    isBase: boolean('is_base').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_uom_biz_id').on(t.businessId, t.id),
    unique('uq_uom_biz_code').on(t.businessId, t.code),
  ],
);

export const uomConversions = pgTable(
  'uom_conversions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    fromUomId: uuid('from_uom_id').notNull(),
    toUomId: uuid('to_uom_id').notNull(),
    factor: numeric('factor', { precision: 20, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_uom_conv_biz_pair').on(t.businessId, t.fromUomId, t.toUomId),
    foreignKey({
      columns: [t.businessId, t.fromUomId],
      foreignColumns: [unitsOfMeasure.businessId, unitsOfMeasure.id],
      name: 'fk_uom_conv_from',
    }),
    foreignKey({
      columns: [t.businessId, t.toUomId],
      foreignColumns: [unitsOfMeasure.businessId, unitsOfMeasure.id],
      name: 'fk_uom_conv_to',
    }),
  ],
);

export const inventoryLocations = pgTable(
  'inventory_locations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_inv_locations_biz_id').on(t.businessId, t.id),
    unique('uq_inv_locations_biz_code').on(t.businessId, t.code),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    hsnSac: text('hsn_sac'),
    taxRatePercent: numeric('tax_rate_percent', { precision: 7, scale: 4 }).notNull().default('0'),
    baseUomId: uuid('base_uom_id').notNull(),
    stockMode: text('stock_mode').notNull().default('BASE'),
    pickingPolicy: text('picking_policy').notNull().default('FIFO'),
    trackBatch: boolean('track_batch').notNull().default(false),
    trackExpiry: boolean('track_expiry').notNull().default(false),
    reorderLevel: numeric('reorder_level', { precision: 20, scale: 6 }).notNull().default('5.000000'),
    isPublished: boolean('is_published').notNull().default(false),
    status: text('status').notNull().default('ACTIVE'),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_products_biz_id').on(t.businessId, t.id),
    foreignKey({
      columns: [t.businessId, t.baseUomId],
      foreignColumns: [unitsOfMeasure.businessId, unitsOfMeasure.id],
      name: 'fk_products_biz_uom',
    }),
  ],
);

export const productVariants = pgTable(
  'product_variants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    productId: uuid('product_id').notNull(),
    sku: text('sku').notNull(),
    barcode: text('barcode'),
    name: text('name').notNull(),
    sellingPricePaise: bigint('selling_price_paise', { mode: 'bigint' }).notNull(),
    purchasePricePaise: bigint('purchase_price_paise', { mode: 'bigint' }).notNull().default(0n),
    maxDiscountPercent: numeric('max_discount_percent', { precision: 7, scale: 4 })
      .notNull()
      .default('10.0000'),
    priceIncludesTax: boolean('price_includes_tax').notNull().default(false),
    reorderLevel: numeric('reorder_level', { precision: 20, scale: 6 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_product_variants_biz_id').on(t.businessId, t.id),
    unique('uq_product_variants_biz_sku').on(t.businessId, t.sku),
    foreignKey({
      columns: [t.businessId, t.productId],
      foreignColumns: [products.businessId, products.id],
      name: 'fk_product_variants_biz_product',
    }),
  ],
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    locationId: uuid('location_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    movementType: text('movement_type').notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    unitCostPaise: numeric('unit_cost_paise', { precision: 20, scale: 6 }).notNull(),
    totalCostPaise: bigint('total_cost_paise', { mode: 'bigint' }).notNull(),
    sourceType: text('source_type').notNull(),
    sourceId: uuid('source_id').notNull(),
    batchCode: text('batch_code'),
    expiryDate: date('expiry_date'),
    actorId: uuid('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_inventory_movements_biz_id').on(t.businessId, t.id),
    check('chk_inv_movements_qty_nonzero', sql`${t.quantity} <> 0`),
  ],
);

export const inventoryCostLayers = pgTable(
  'inventory_cost_layers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    locationId: uuid('location_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    batchCode: text('batch_code'),
    expiryDate: date('expiry_date'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    sourceMovementId: uuid('source_movement_id').notNull(),
    originalQty: numeric('original_qty', { precision: 20, scale: 6 }).notNull(),
    remainingQty: numeric('remaining_qty', { precision: 20, scale: 6 }).notNull(),
    unitCostPaise: numeric('unit_cost_paise', { precision: 20, scale: 6 }).notNull(),
    adjustmentPaise: bigint('adjustment_paise', { mode: 'bigint' }).notNull().default(0n),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_inv_cost_layers_biz_id').on(t.businessId, t.id)],
);

export const inventoryCostLayerConsumptions = pgTable('inventory_cost_layer_consumptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  layerId: uuid('layer_id').notNull(),
  issueMovementId: uuid('issue_movement_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  unitCostPaise: numeric('unit_cost_paise', { precision: 20, scale: 6 }).notNull(),
  totalCostPaise: bigint('total_cost_paise', { mode: 'bigint' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryShortages = pgTable('inventory_shortages', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  variantId: uuid('variant_id').notNull(),
  sourceType: text('source_type').notNull(),
  sourceId: uuid('source_id').notNull(),
  shortageQty: numeric('shortage_qty', { precision: 20, scale: 6 }).notNull(),
  settledQty: numeric('settled_qty', { precision: 20, scale: 6 }).notNull().default('0'),
  movementId: uuid('movement_id'),
  resolution: text('resolution'),
  status: text('status').notNull().default('OPEN'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const stocktakes = pgTable(
  'stocktakes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    locationId: uuid('location_id').notNull(),
    stocktakeNumber: text('stocktake_number').notNull(),
    stocktakeDate: date('stocktake_date').notNull(),
    blindCount: boolean('blind_count').notNull().default(true),
    status: text('status').notNull().default('DRAFT'),
    notes: text('notes'),
    adjustmentJournalId: uuid('adjustment_journal_id'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    countedByActorId: uuid('counted_by_actor_id'),
    approvedByActorId: uuid('approved_by_actor_id'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_stocktakes_biz_id').on(t.businessId, t.id),
    unique('uq_stocktakes_biz_number').on(t.businessId, t.stocktakeNumber),
  ],
);

export const stocktakeLines = pgTable(
  'stocktake_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    stocktakeId: uuid('stocktake_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    systemQty: numeric('system_qty', { precision: 20, scale: 6 }).notNull(),
    countedQty: numeric('counted_qty', { precision: 20, scale: 6 }),
    varianceQty: numeric('variance_qty', { precision: 20, scale: 6 }),
    unitCostPaise: numeric('unit_cost_paise', { precision: 20, scale: 6 }).notNull().default('0'),
    varianceValuePaise: bigint('variance_value_paise', { mode: 'bigint' }),
    countRound: integer('count_round').notNull().default(0),
    needsRecount: boolean('needs_recount').notNull().default(false),
  },
  (t) => [unique('uq_stocktake_lines_biz_pair').on(t.businessId, t.stocktakeId, t.variantId)],
);

export const sales = pgTable(
  'sales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    invoiceNumber: text('invoice_number').notNull(),
    customerId: uuid('customer_id'),
    saleDate: date('sale_date').notNull(),
    dueDate: date('due_date'),
    taxMode: text('tax_mode').notNull(),
    placeOfSupply: text('place_of_supply'),
    sellerGstin: text('seller_gstin'),
    buyerName: text('buyer_name'),
    buyerGstin: text('buyer_gstin'),
    buyerAddress: text('buyer_address'),
    subtotalPaise: bigint('subtotal_paise', { mode: 'bigint' }).notNull(),
    discountPaise: bigint('discount_paise', { mode: 'bigint' }).notNull().default(0n),
    cgstPaise: bigint('cgst_paise', { mode: 'bigint' }).notNull().default(0n),
    sgstPaise: bigint('sgst_paise', { mode: 'bigint' }).notNull().default(0n),
    igstPaise: bigint('igst_paise', { mode: 'bigint' }).notNull().default(0n),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    paidPaise: bigint('paid_paise', { mode: 'bigint' }).notNull().default(0n),
    creditPaise: bigint('credit_paise', { mode: 'bigint' }).notNull().default(0n),
    cogsPaise: bigint('cogs_paise', { mode: 'bigint' }).notNull().default(0n),
    status: text('status').notNull().default('POSTED'),
    description: text('description'),
    notes: text('notes'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    cogsJournalEntryId: uuid('cogs_journal_entry_id'),
    arDocumentId: uuid('ar_document_id'),
    paperBillNumber: text('paper_bill_number'),
    /** When a customer was added to this sale after it was made. */
    customerSetAt: timestamp('customer_set_at', { withTimezone: true }),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_sales_biz_id').on(t.businessId, t.id),
    unique('uq_sales_biz_invoice').on(t.businessId, t.invoiceNumber),
    foreignKey({
      columns: [t.businessId, t.journalEntryId],
      foreignColumns: [journalEntries.businessId, journalEntries.id],
      name: 'fk_sales_biz_journal',
    }),
    foreignKey({
      columns: [t.businessId, t.arDocumentId],
      foreignColumns: [subledgerDocuments.businessId, subledgerDocuments.id],
      name: 'fk_sales_biz_ar_doc',
    }),
  ],
);

/** A photographed paper bill waiting to be typed in as a sale. */
export const photoBills = pgTable('photo_bills', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  status: text('status').notNull().default('PENDING'),
  customerId: uuid('customer_id'),
  billDate: date('bill_date'),
  paperBillNumber: text('paper_bill_number'),
  note: text('note'),
  saleId: uuid('sale_id'),
  createdByActorId: uuid('created_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const saleLines = pgTable(
  'sale_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    saleId: uuid('sale_id').notNull(),
    lineNo: integer('line_no').notNull().default(0),
    variantId: uuid('variant_id').notNull(),
    uomId: uuid('uom_id').notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    baseQty: numeric('base_qty', { precision: 20, scale: 6 }).notNull(),
    returnedBaseQty: numeric('returned_base_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    unitPricePaise: bigint('unit_price_paise', { mode: 'bigint' }).notNull(),
    discountPaise: bigint('discount_paise', { mode: 'bigint' }).notNull().default(0n),
    taxablePaise: bigint('taxable_paise', { mode: 'bigint' }).notNull(),
    taxRatePercent: numeric('tax_rate_percent', { precision: 7, scale: 4 }).notNull().default('0'),
    taxPaise: bigint('tax_paise', { mode: 'bigint' }).notNull().default(0n),
    lineTotalPaise: bigint('line_total_paise', { mode: 'bigint' }).notNull(),
    cogsPaise: bigint('cogs_paise', { mode: 'bigint' }).notNull().default(0n),
    description: text('description'),
    hsnSac: text('hsn_sac'),
    listPricePaise: bigint('list_price_paise', { mode: 'bigint' }),
    priceSource: text('price_source'),
    priceIncludesTax: boolean('price_includes_tax').notNull().default(false),
    overrideReason: text('override_reason'),
    cgstPaise: bigint('cgst_paise', { mode: 'bigint' }).notNull().default(0n),
    sgstPaise: bigint('sgst_paise', { mode: 'bigint' }).notNull().default(0n),
    igstPaise: bigint('igst_paise', { mode: 'bigint' }).notNull().default(0n),
    issueMovementId: uuid('issue_movement_id'),
    returnedTaxablePaise: bigint('returned_taxable_paise', { mode: 'bigint' }).notNull().default(0n),
    returnedTaxPaise: bigint('returned_tax_paise', { mode: 'bigint' }).notNull().default(0n),
    returnedCogsPaise: bigint('returned_cogs_paise', { mode: 'bigint' }).notNull().default(0n),
  },
  (t) => [unique('uq_sale_lines_biz_id').on(t.businessId, t.id)],
);

export const saleTenders = pgTable('sale_tenders', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  saleId: uuid('sale_id').notNull(),
  tenderType: text('tender_type').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
  reference: text('reference'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const salesReturns = pgTable(
  'sales_returns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    creditNoteNumber: text('credit_note_number').notNull(),
    saleId: uuid('sale_id').notNull(),
    returnDate: date('return_date').notNull(),
    reason: text('reason').notNull(),
    subtotalPaise: bigint('subtotal_paise', { mode: 'bigint' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'bigint' }).notNull().default(0n),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    cogsReversedPaise: bigint('cogs_reversed_paise', { mode: 'bigint' }).notNull().default(0n),
    gstAdjusted: boolean('gst_adjusted').notNull().default(true),
    arAppliedPaise: bigint('ar_applied_paise', { mode: 'bigint' }).notNull().default(0n),
    refundPaise: bigint('refund_paise', { mode: 'bigint' }).notNull().default(0n),
    refundMode: text('refund_mode'),
    subledgerDocumentId: uuid('subledger_document_id'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    cogsJournalEntryId: uuid('cogs_journal_entry_id'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_sales_returns_biz_id').on(t.businessId, t.id),
    unique('uq_sales_returns_biz_cn').on(t.businessId, t.creditNoteNumber),
  ],
);

export const salesReturnLines = pgTable('sales_return_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  salesReturnId: uuid('sales_return_id').notNull(),
  saleLineId: uuid('sale_line_id').notNull(),
  variantId: uuid('variant_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  baseQty: numeric('base_qty', { precision: 20, scale: 6 }).notNull(),
  refundSubtotalPaise: bigint('refund_subtotal_paise', { mode: 'bigint' }).notNull(),
  refundTaxPaise: bigint('refund_tax_paise', { mode: 'bigint' }).notNull().default(0n),
  cogsReversedPaise: bigint('cogs_reversed_paise', { mode: 'bigint' }).notNull().default(0n),
  disposition: text('disposition').notNull().default('RESTOCK'),
});

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    poNumber: text('po_number').notNull(),
    supplierId: uuid('supplier_id').notNull(),
    orderDate: date('order_date').notNull(),
    expectedDate: date('expected_date'),
    status: text('status').notNull().default('OPEN'),
    expectedTotalPaise: bigint('expected_total_paise', { mode: 'bigint' }).notNull().default(0n),
    notes: text('notes'),
    acceptedVia: text('accepted_via'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptanceEvidence: text('acceptance_evidence'),
    closedReason: text('closed_reason'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_po_biz_id').on(t.businessId, t.id),
    unique('uq_po_biz_number').on(t.businessId, t.poNumber),
  ],
);

export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    poId: uuid('po_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    uomId: uuid('uom_id').notNull(),
    orderedQty: numeric('ordered_qty', { precision: 20, scale: 6 }).notNull(),
    receivedQty: numeric('received_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    orderedBaseQty: numeric('ordered_base_qty', { precision: 20, scale: 6 }).notNull(),
    receivedBaseQty: numeric('received_base_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    unitCostPaise: bigint('unit_cost_paise', { mode: 'bigint' }).notNull(),
    lineTotalPaise: bigint('line_total_paise', { mode: 'bigint' }).notNull(),
  },
  (t) => [unique('uq_po_lines_biz_id').on(t.businessId, t.id)],
);

export const goodsReceipts = pgTable(
  'goods_receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    grnNumber: text('grn_number').notNull(),
    poId: uuid('po_id'),
    supplierId: uuid('supplier_id').notNull(),
    receiptDate: date('receipt_date').notNull(),
    totalCostPaise: bigint('total_cost_paise', { mode: 'bigint' }).notNull(),
    grniClearedPaise: bigint('grni_cleared_paise', { mode: 'bigint' }).notNull().default(0n),
    billingStatus: text('billing_status').notNull().default('UNBILLED'),
    billId: uuid('bill_id'),
    notes: text('notes'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_grn_biz_id').on(t.businessId, t.id),
    unique('uq_grn_biz_number').on(t.businessId, t.grnNumber),
  ],
);

export const goodsReceiptLines = pgTable('goods_receipt_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  grnId: uuid('grn_id').notNull(),
  poLineId: uuid('po_line_id'),
  variantId: uuid('variant_id').notNull(),
  uomId: uuid('uom_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  baseQty: numeric('base_qty', { precision: 20, scale: 6 }).notNull(),
  unitCostPaise: numeric('unit_cost_paise', { precision: 20, scale: 6 }).notNull(),
  lineCostPaise: bigint('line_cost_paise', { mode: 'bigint' }).notNull(),
  batchCode: text('batch_code'),
  expiryDate: date('expiry_date'),
  costLayerId: uuid('cost_layer_id'),
  rejectedQty: numeric('rejected_qty', { precision: 20, scale: 6 }).notNull().default('0'),
  discrepancyReason: text('discrepancy_reason'),
  discrepancyNote: text('discrepancy_note'),
  returnedBaseQty: numeric('returned_base_qty', { precision: 20, scale: 6 }).notNull().default('0'),
});

export const supplierBills = pgTable(
  'supplier_bills',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    billNumber: text('bill_number').notNull(),
    supplierInvoiceNumber: text('supplier_invoice_number').notNull(),
    supplierId: uuid('supplier_id').notNull(),
    grnId: uuid('grn_id'),
    billDate: date('bill_date').notNull(),
    dueDate: date('due_date'),
    taxMode: text('tax_mode').notNull(),
    subtotalPaise: bigint('subtotal_paise', { mode: 'bigint' }).notNull(),
    cgstPaise: bigint('cgst_paise', { mode: 'bigint' }).notNull().default(0n),
    sgstPaise: bigint('sgst_paise', { mode: 'bigint' }).notNull().default(0n),
    igstPaise: bigint('igst_paise', { mode: 'bigint' }).notNull().default(0n),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    reviewStatus: text('review_status').notNull().default('REVIEW'),
    supplierInvoiceKey: text('supplier_invoice_key').notNull(),
    fiscalYear: text('fiscal_year').notNull(),
    grniClearedPaise: bigint('grni_cleared_paise', { mode: 'bigint' }).notNull().default(0n),
    priceVariancePaise: bigint('price_variance_paise', { mode: 'bigint' }).notNull().default(0n),
    varianceReason: text('variance_reason'),
    notes: text('notes'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    apDocumentId: uuid('ap_document_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_supplier_bills_biz_id').on(t.businessId, t.id),
    unique('uq_supplier_bills_biz_number').on(t.businessId, t.billNumber),
    unique('uq_supplier_bills_biz_sup_inv').on(
      t.businessId,
      t.supplierId,
      t.fiscalYear,
      t.supplierInvoiceKey,
    ),
  ],
);

export const purchaseReturns = pgTable(
  'purchase_returns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    debitNoteNumber: text('debit_note_number').notNull(),
    supplierId: uuid('supplier_id').notNull(),
    grnId: uuid('grn_id'),
    billId: uuid('bill_id'),
    returnDate: date('return_date').notNull(),
    reason: text('reason').notNull(),
    totalCostPaise: bigint('total_cost_paise', { mode: 'bigint' }).notNull(),
    supplierCreditPaise: bigint('supplier_credit_paise', { mode: 'bigint' }).notNull(),
    grniAppliedPaise: bigint('grni_applied_paise', { mode: 'bigint' }).notNull().default(0n),
    subledgerDocumentId: uuid('subledger_document_id'),
    taxPaise: bigint('tax_paise', { mode: 'bigint' }).notNull().default(0n),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    journalEntryId: uuid('journal_entry_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_purchase_returns_biz_id').on(t.businessId, t.id),
    unique('uq_purchase_returns_biz_dn').on(t.businessId, t.debitNoteNumber),
  ],
);

export const purchaseReturnLines = pgTable('purchase_return_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  purchaseReturnId: uuid('purchase_return_id').notNull(),
  variantId: uuid('variant_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  unitCostPaise: bigint('unit_cost_paise', { mode: 'bigint' }).notNull(),
  lineCostPaise: bigint('line_cost_paise', { mode: 'bigint' }).notNull(),
  hsnSac: text('hsn_sac'),
  taxRatePercent: numeric('tax_rate_percent', { precision: 7, scale: 4 }),
  taxablePaise: bigint('taxable_paise', { mode: 'bigint' }),
  taxPaise: bigint('tax_paise', { mode: 'bigint' }),
});

export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    expenseAccountId: uuid('expense_account_id').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_expense_categories_biz_id').on(t.businessId, t.id),
    unique('uq_expense_categories_biz_code').on(t.businessId, t.code),
    foreignKey({
      columns: [t.businessId, t.expenseAccountId],
      foreignColumns: [chartOfAccounts.businessId, chartOfAccounts.id],
      name: 'fk_expense_categories_biz_account',
    }),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    expenseNumber: text('expense_number').notNull(),
    expenseDate: date('expense_date').notNull(),
    categoryId: uuid('category_id').notNull(),
    supplierId: uuid('supplier_id'),
    description: text('description').notNull(),
    taxMode: text('tax_mode').notNull(),
    subtotalPaise: bigint('subtotal_paise', { mode: 'bigint' }).notNull(),
    cgstPaise: bigint('cgst_paise', { mode: 'bigint' }).notNull().default(0n),
    sgstPaise: bigint('sgst_paise', { mode: 'bigint' }).notNull().default(0n),
    igstPaise: bigint('igst_paise', { mode: 'bigint' }).notNull().default(0n),
    taxRatePercent: numeric('tax_rate_percent', { precision: 7, scale: 4 }),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    paymentStatus: text('payment_status').notNull(),
    paymentMode: text('payment_mode'),
    reference: text('reference'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    apDocumentId: uuid('ap_document_id'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_expenses_biz_id').on(t.businessId, t.id),
    unique('uq_expenses_biz_number').on(t.businessId, t.expenseNumber),
  ],
);

// --- Phase 2 controls (0007) ---

export const inventoryBatches = pgTable('inventory_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  locationId: uuid('location_id').notNull(),
  variantId: uuid('variant_id').notNull(),
  batchCode: text('batch_code').notNull().default(''),
  expiryDate: date('expiry_date'),
  onHandQty: numeric('on_hand_qty', { precision: 20, scale: 6 }).notNull().default('0'),
  firstReceivedAt: timestamp('first_received_at', { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryBatchAllocations = pgTable('inventory_batch_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  batchId: uuid('batch_id').notNull(),
  movementId: uuid('movement_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  returnedQty: numeric('returned_qty', { precision: 20, scale: 6 }).notNull().default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryShortageSettlements = pgTable('inventory_shortage_settlements', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  shortageId: uuid('shortage_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  costPaise: bigint('cost_paise', { mode: 'bigint' }).notNull(),
  sourceType: text('source_type').notNull(),
  sourceId: uuid('source_id').notNull(),
  settledOn: date('settled_on').notNull(),
  journalEntryId: uuid('journal_entry_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const repackingJobs = pgTable('repacking_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  jobDate: date('job_date').notNull(),
  sourceVariantId: uuid('source_variant_id').notNull(),
  sourceQty: numeric('source_qty', { precision: 20, scale: 6 }).notNull(),
  targetVariantId: uuid('target_variant_id').notNull(),
  targetQty: numeric('target_qty', { precision: 20, scale: 6 }).notNull(),
  expectedTargetQty: numeric('expected_target_qty', { precision: 20, scale: 6 }),
  varianceQty: numeric('variance_qty', { precision: 20, scale: 6 }),
  sourceCostPaise: bigint('source_cost_paise', { mode: 'bigint' }).notNull(),
  lossPaise: bigint('loss_paise', { mode: 'bigint' }).notNull().default(0n),
  journalEntryId: uuid('journal_entry_id'),
  notes: text('notes'),
  createdByActorId: uuid('created_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stocktakeCounts = pgTable('stocktake_counts', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  stocktakeId: uuid('stocktake_id').notNull(),
  variantId: uuid('variant_id').notNull(),
  round: integer('round').notNull(),
  countedQty: numeric('counted_qty', { precision: 20, scale: 6 }).notNull(),
  systemQty: numeric('system_qty', { precision: 20, scale: 6 }).notNull(),
  countedByActorId: uuid('counted_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const priceLists = pgTable('price_lists', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const priceListItems = pgTable('price_list_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  priceListId: uuid('price_list_id').notNull(),
  variantId: uuid('variant_id').notNull(),
  uomId: uuid('uom_id').notNull(),
  minQty: numeric('min_qty', { precision: 20, scale: 6 }).notNull().default('0'),
  pricePaise: bigint('price_paise', { mode: 'bigint' }).notNull(),
  validFrom: date('valid_from').notNull(),
  validTo: date('valid_to'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const productTaxRates = pgTable('product_tax_rates', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  productId: uuid('product_id').notNull(),
  ratePercent: numeric('rate_percent', { precision: 7, scale: 4 }).notNull(),
  effectiveFrom: date('effective_from').notNull(),
  createdByActorId: uuid('created_by_actor_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stockLosses = pgTable('stock_losses', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  lossDate: date('loss_date').notNull(),
  variantId: uuid('variant_id').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  costPaise: bigint('cost_paise', { mode: 'bigint' }).notNull(),
  reason: text('reason').notNull(),
  estimatedItcPaise: bigint('estimated_itc_paise', { mode: 'bigint' }).notNull(),
  sourceType: text('source_type').notNull(),
  sourceId: uuid('source_id').notNull(),
  actorId: uuid('actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
