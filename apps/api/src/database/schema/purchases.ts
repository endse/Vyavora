import { bigint, boolean, index, integer, numeric, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './identity';

/** The items printed on a supplier's bill, with what has since gone back. */
export const supplierBillLines = pgTable(
  'supplier_bill_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    billId: uuid('bill_id').notNull(),
    lineNo: integer('line_no').notNull(),
    variantId: uuid('variant_id').notNull(),
    description: text('description').notNull(),
    hsnSac: text('hsn_sac'),
    unitCode: text('unit_code').notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    pricePaise: bigint('price_paise', { mode: 'bigint' }).notNull(),
    priceIncludesTax: boolean('price_includes_tax').notNull(),
    taxRatePercent: numeric('tax_rate_percent', { precision: 7, scale: 4 }).notNull(),
    taxablePaise: bigint('taxable_paise', { mode: 'bigint' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'bigint' }).notNull(),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    returnedQty: numeric('returned_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    returnedTaxablePaise: bigint('returned_taxable_paise', { mode: 'bigint' }).notNull().default(0n),
    returnedTaxPaise: bigint('returned_tax_paise', { mode: 'bigint' }).notNull().default(0n),
  },
  (t) => [
    unique('uq_supplier_bill_lines_biz_id').on(t.businessId, t.id),
    unique('uq_supplier_bill_lines_bill_no').on(t.businessId, t.billId, t.lineNo),
    index('idx_supplier_bill_lines_variant').on(t.businessId, t.variantId),
  ],
);
