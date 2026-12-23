-- 0004_m2_commerce_core.sql
-- Phase 2 / M2 Commerce Core:
-- Counterparties (global UUID + business relationship), Catalogue/UOM, Inventory ledger & FIFO layers,
-- Stocktakes, Sales/POS & Returns, Procurement (PO/GRN/Bill/Return), Expenses,
-- FORCE RLS on all 27 new business-scoped tables, append-only trigger on inventory_movements,
-- and M2 RBAC permission seeds.

-- 1. Global Counterparty Identity Tables (ADR-007: immutable UUID only, zero business financial data)
CREATE TABLE IF NOT EXISTS customer_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_phone TEXT UNIQUE,
  identity_state TEXT NOT NULL DEFAULT 'UNCLAIMED' CHECK (identity_state IN ('UNCLAIMED', 'VERIFIED', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supplier_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  gstin TEXT,
  identity_state TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (identity_state IN ('UNVERIFIED', 'VERIFIED', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Business-Scoped Relationships
CREATE TABLE IF NOT EXISTS business_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_account_id UUID REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  display_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  gstin TEXT,
  credit_limit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit_paise >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_business_customers_biz_id UNIQUE (business_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_business_customers_biz_phone
  ON business_customers(business_id, phone)
  WHERE phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS business_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  supplier_account_id UUID NOT NULL REFERENCES supplier_accounts(id) ON DELETE RESTRICT,
  display_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  gstin TEXT,
  credit_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (credit_terms_days >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_business_suppliers_biz_id UNIQUE (business_id, id)
);

-- 3. UOM, Conversions, Locations & Catalogue
CREATE TABLE IF NOT EXISTS units_of_measure (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  dimension TEXT NOT NULL DEFAULT 'COUNT' CHECK (dimension IN ('COUNT', 'WEIGHT', 'VOLUME', 'LENGTH', 'AREA', 'PACK')),
  is_base BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_uom_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_uom_biz_code UNIQUE (business_id, code)
);

CREATE TABLE IF NOT EXISTS uom_conversions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  from_uom_id UUID NOT NULL,
  to_uom_id UUID NOT NULL,
  factor NUMERIC(20,6) NOT NULL CHECK (factor > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_uom_conv_biz_pair UNIQUE (business_id, from_uom_id, to_uom_id),
  CONSTRAINT fk_uom_conv_from FOREIGN KEY (business_id, from_uom_id) REFERENCES units_of_measure(business_id, id),
  CONSTRAINT fk_uom_conv_to FOREIGN KEY (business_id, to_uom_id) REFERENCES units_of_measure(business_id, id)
);

CREATE TABLE IF NOT EXISTS inventory_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_locations_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_inv_locations_biz_code UNIQUE (business_id, code)
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT,
  hsn_sac TEXT,
  tax_rate_percent NUMERIC(7,4) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  base_uom_id UUID NOT NULL,
  stock_mode TEXT NOT NULL DEFAULT 'BASE' CHECK (stock_mode IN ('BASE', 'PACKAGING', 'HYBRID')),
  picking_policy TEXT NOT NULL DEFAULT 'FIFO' CHECK (picking_policy IN ('FIFO', 'FEFO', 'MANUAL')),
  track_batch BOOLEAN NOT NULL DEFAULT FALSE,
  track_expiry BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_products_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_products_biz_uom FOREIGN KEY (business_id, base_uom_id) REFERENCES units_of_measure(business_id, id)
);

CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL,
  sku TEXT NOT NULL,
  barcode TEXT,
  name TEXT NOT NULL,
  selling_price_paise BIGINT NOT NULL CHECK (selling_price_paise >= 0),
  purchase_price_paise BIGINT NOT NULL DEFAULT 0 CHECK (purchase_price_paise >= 0),
  max_discount_percent NUMERIC(7,4) NOT NULL DEFAULT 10.0000 CHECK (max_discount_percent >= 0 AND max_discount_percent <= 100),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_variants_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_product_variants_biz_sku UNIQUE (business_id, sku),
  CONSTRAINT fk_product_variants_biz_product FOREIGN KEY (business_id, product_id) REFERENCES products(business_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_biz_barcode
  ON product_variants(business_id, barcode)
  WHERE barcode IS NOT NULL;

-- 4. Inventory Movements (Append-Only), FIFO Cost Layers, Consumptions & Shortages
CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'GRN_RECEIPT',
    'SALE_ISSUE',
    'SALES_RETURN',
    'PURCHASE_RETURN',
    'STOCKTAKE_ADJUSTMENT',
    'REPACK_OUT',
    'REPACK_IN',
    'OPENING_BALANCE'
  )),
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity <> 0),
  unit_cost_paise NUMERIC(20,6) NOT NULL CHECK (unit_cost_paise >= 0),
  total_cost_paise BIGINT NOT NULL,
  source_type TEXT NOT NULL,
  source_id UUID NOT NULL,
  batch_code TEXT,
  expiry_date DATE,
  actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inventory_movements_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_inv_movements_biz_location FOREIGN KEY (business_id, location_id) REFERENCES inventory_locations(business_id, id),
  CONSTRAINT fk_inv_movements_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);

CREATE INDEX IF NOT EXISTS idx_inv_movements_variant_time
  ON inventory_movements(business_id, variant_id, created_at);

CREATE TABLE IF NOT EXISTS inventory_cost_layers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  batch_code TEXT,
  expiry_date DATE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source_movement_id UUID NOT NULL,
  original_qty NUMERIC(20,6) NOT NULL CHECK (original_qty > 0),
  remaining_qty NUMERIC(20,6) NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= original_qty),
  unit_cost_paise NUMERIC(20,6) NOT NULL CHECK (unit_cost_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_cost_layers_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_inv_layers_biz_location FOREIGN KEY (business_id, location_id) REFERENCES inventory_locations(business_id, id),
  CONSTRAINT fk_inv_layers_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_inv_layers_biz_movement FOREIGN KEY (business_id, source_movement_id) REFERENCES inventory_movements(business_id, id)
);

CREATE INDEX IF NOT EXISTS idx_inv_cost_layers_fifo
  ON inventory_cost_layers(business_id, variant_id, received_at, id)
  WHERE remaining_qty > 0;

CREATE TABLE IF NOT EXISTS inventory_cost_layer_consumptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  layer_id UUID NOT NULL,
  issue_movement_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  unit_cost_paise NUMERIC(20,6) NOT NULL CHECK (unit_cost_paise >= 0),
  total_cost_paise BIGINT NOT NULL CHECK (total_cost_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_inv_cons_biz_layer FOREIGN KEY (business_id, layer_id) REFERENCES inventory_cost_layers(business_id, id),
  CONSTRAINT fk_inv_cons_biz_movement FOREIGN KEY (business_id, issue_movement_id) REFERENCES inventory_movements(business_id, id)
);

CREATE TABLE IF NOT EXISTS inventory_shortages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL,
  source_type TEXT NOT NULL,
  source_id UUID NOT NULL,
  shortage_qty NUMERIC(20,6) NOT NULL CHECK (shortage_qty > 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  CONSTRAINT fk_inv_shortages_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);

-- 5. Stocktakes & Lines
CREATE TABLE IF NOT EXISTS stocktakes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL,
  stocktake_number TEXT NOT NULL,
  stocktake_date DATE NOT NULL,
  blind_count BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'COUNTED', 'APPROVED', 'CANCELLED')),
  notes TEXT,
  adjustment_journal_id UUID,
  created_by_actor_id UUID NOT NULL,
  approved_by_actor_id UUID,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_stocktakes_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_stocktakes_biz_number UNIQUE (business_id, stocktake_number),
  CONSTRAINT fk_stocktakes_biz_location FOREIGN KEY (business_id, location_id) REFERENCES inventory_locations(business_id, id),
  CONSTRAINT fk_stocktakes_biz_journal FOREIGN KEY (business_id, adjustment_journal_id) REFERENCES journal_entries(business_id, id)
);

CREATE TABLE IF NOT EXISTS stocktake_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  stocktake_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  system_qty NUMERIC(20,6) NOT NULL,
  counted_qty NUMERIC(20,6),
  variance_qty NUMERIC(20,6),
  unit_cost_paise NUMERIC(20,6) NOT NULL DEFAULT 0,
  variance_value_paise BIGINT,
  CONSTRAINT uq_stocktake_lines_biz_pair UNIQUE (business_id, stocktake_id, variant_id),
  CONSTRAINT fk_stocktake_lines_biz_st FOREIGN KEY (business_id, stocktake_id) REFERENCES stocktakes(business_id, id),
  CONSTRAINT fk_stocktake_lines_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);

-- 6. Sales / POS, Tenders & Sales Returns
CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL,
  customer_id UUID,
  sale_date DATE NOT NULL,
  due_date DATE,
  tax_mode TEXT NOT NULL CHECK (tax_mode IN ('INTRASTATE', 'INTERSTATE', 'EXEMPT')),
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  cgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise BIGINT NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
  credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  cogs_paise BIGINT NOT NULL DEFAULT 0 CHECK (cogs_paise >= 0),
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'PARTIALLY_RETURNED', 'RETURNED')),
  notes TEXT,
  journal_entry_id UUID NOT NULL,
  cogs_journal_entry_id UUID,
  ar_document_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sales_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_sales_biz_invoice UNIQUE (business_id, invoice_number),
  CONSTRAINT fk_sales_biz_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_sales_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT fk_sales_biz_cogs_journal FOREIGN KEY (business_id, cogs_journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT fk_sales_biz_ar_doc FOREIGN KEY (business_id, ar_document_id) REFERENCES subledger_documents(business_id, id)
);

CREATE TABLE IF NOT EXISTS sale_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  sale_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  base_qty NUMERIC(20,6) NOT NULL CHECK (base_qty > 0),
  returned_base_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (returned_base_qty >= 0 AND returned_base_qty <= base_qty),
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  taxable_paise BIGINT NOT NULL CHECK (taxable_paise >= 0),
  tax_rate_percent NUMERIC(7,4) NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),
  cogs_paise BIGINT NOT NULL DEFAULT 0 CHECK (cogs_paise >= 0),
  CONSTRAINT uq_sale_lines_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_sale_lines_biz_sale FOREIGN KEY (business_id, sale_id) REFERENCES sales(business_id, id),
  CONSTRAINT fk_sale_lines_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_sale_lines_biz_uom FOREIGN KEY (business_id, uom_id) REFERENCES units_of_measure(business_id, id)
);

CREATE TABLE IF NOT EXISTS sale_tenders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  sale_id UUID NOT NULL,
  tender_type TEXT NOT NULL CHECK (tender_type IN ('CASH', 'BANK', 'UPI', 'CREDIT')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_sale_tenders_biz_sale FOREIGN KEY (business_id, sale_id) REFERENCES sales(business_id, id)
);

CREATE TABLE IF NOT EXISTS sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  credit_note_number TEXT NOT NULL,
  sale_id UUID NOT NULL,
  return_date DATE NOT NULL,
  reason TEXT NOT NULL,
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  cogs_reversed_paise BIGINT NOT NULL DEFAULT 0 CHECK (cogs_reversed_paise >= 0),
  journal_entry_id UUID NOT NULL,
  cogs_journal_entry_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sales_returns_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_sales_returns_biz_cn UNIQUE (business_id, credit_note_number),
  CONSTRAINT fk_sales_returns_biz_sale FOREIGN KEY (business_id, sale_id) REFERENCES sales(business_id, id),
  CONSTRAINT fk_sales_returns_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT fk_sales_returns_biz_cogs_journal FOREIGN KEY (business_id, cogs_journal_entry_id) REFERENCES journal_entries(business_id, id)
);

CREATE TABLE IF NOT EXISTS sales_return_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  sales_return_id UUID NOT NULL,
  sale_line_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  base_qty NUMERIC(20,6) NOT NULL CHECK (base_qty > 0),
  refund_subtotal_paise BIGINT NOT NULL CHECK (refund_subtotal_paise >= 0),
  refund_tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (refund_tax_paise >= 0),
  cogs_reversed_paise BIGINT NOT NULL DEFAULT 0 CHECK (cogs_reversed_paise >= 0),
  CONSTRAINT fk_srl_biz_return FOREIGN KEY (business_id, sales_return_id) REFERENCES sales_returns(business_id, id),
  CONSTRAINT fk_srl_biz_sale_line FOREIGN KEY (business_id, sale_line_id) REFERENCES sale_lines(business_id, id),
  CONSTRAINT fk_srl_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);

-- 7. Procurement: PO, GRN, Supplier Bill & Purchase Return
CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  po_number TEXT NOT NULL,
  supplier_id UUID NOT NULL,
  order_date DATE NOT NULL,
  expected_date DATE,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('DRAFT', 'OPEN', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
  expected_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (expected_total_paise >= 0),
  notes TEXT,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_po_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_po_biz_number UNIQUE (business_id, po_number),
  CONSTRAINT fk_po_biz_supplier FOREIGN KEY (business_id, supplier_id) REFERENCES business_suppliers(business_id, id)
);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  po_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  ordered_qty NUMERIC(20,6) NOT NULL CHECK (ordered_qty > 0),
  received_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_cost_paise BIGINT NOT NULL CHECK (unit_cost_paise >= 0),
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),
  CONSTRAINT uq_po_lines_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_po_lines_biz_po FOREIGN KEY (business_id, po_id) REFERENCES purchase_orders(business_id, id),
  CONSTRAINT fk_po_lines_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_po_lines_biz_uom FOREIGN KEY (business_id, uom_id) REFERENCES units_of_measure(business_id, id)
);

CREATE TABLE IF NOT EXISTS goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  grn_number TEXT NOT NULL,
  po_id UUID,
  supplier_id UUID NOT NULL,
  receipt_date DATE NOT NULL,
  total_cost_paise BIGINT NOT NULL CHECK (total_cost_paise >= 0),
  notes TEXT,
  journal_entry_id UUID NOT NULL,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_grn_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_grn_biz_number UNIQUE (business_id, grn_number),
  CONSTRAINT fk_grn_biz_po FOREIGN KEY (business_id, po_id) REFERENCES purchase_orders(business_id, id),
  CONSTRAINT fk_grn_biz_supplier FOREIGN KEY (business_id, supplier_id) REFERENCES business_suppliers(business_id, id),
  CONSTRAINT fk_grn_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id)
);

CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  grn_id UUID NOT NULL,
  po_line_id UUID,
  variant_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  base_qty NUMERIC(20,6) NOT NULL CHECK (base_qty > 0),
  unit_cost_paise NUMERIC(20,6) NOT NULL CHECK (unit_cost_paise >= 0),
  line_cost_paise BIGINT NOT NULL CHECK (line_cost_paise >= 0),
  batch_code TEXT,
  expiry_date DATE,
  cost_layer_id UUID,
  CONSTRAINT fk_grn_lines_biz_grn FOREIGN KEY (business_id, grn_id) REFERENCES goods_receipts(business_id, id),
  CONSTRAINT fk_grn_lines_biz_po_line FOREIGN KEY (business_id, po_line_id) REFERENCES purchase_order_lines(business_id, id),
  CONSTRAINT fk_grn_lines_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_grn_lines_biz_uom FOREIGN KEY (business_id, uom_id) REFERENCES units_of_measure(business_id, id),
  CONSTRAINT fk_grn_lines_biz_layer FOREIGN KEY (business_id, cost_layer_id) REFERENCES inventory_cost_layers(business_id, id)
);

CREATE TABLE IF NOT EXISTS supplier_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  bill_number TEXT NOT NULL,
  supplier_invoice_number TEXT NOT NULL,
  supplier_id UUID NOT NULL,
  grn_id UUID,
  bill_date DATE NOT NULL,
  due_date DATE,
  tax_mode TEXT NOT NULL CHECK (tax_mode IN ('INTRASTATE', 'INTERSTATE', 'EXEMPT')),
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise > 0),
  cgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise BIGINT NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise > 0),
  notes TEXT,
  journal_entry_id UUID NOT NULL,
  ap_document_id UUID NOT NULL,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_supplier_bills_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_supplier_bills_biz_number UNIQUE (business_id, bill_number),
  CONSTRAINT uq_supplier_bills_biz_sup_inv UNIQUE (business_id, supplier_id, supplier_invoice_number),
  CONSTRAINT fk_supplier_bills_biz_supplier FOREIGN KEY (business_id, supplier_id) REFERENCES business_suppliers(business_id, id),
  CONSTRAINT fk_supplier_bills_biz_grn FOREIGN KEY (business_id, grn_id) REFERENCES goods_receipts(business_id, id),
  CONSTRAINT fk_supplier_bills_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT fk_supplier_bills_biz_ap_doc FOREIGN KEY (business_id, ap_document_id) REFERENCES subledger_documents(business_id, id)
);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  debit_note_number TEXT NOT NULL,
  supplier_id UUID NOT NULL,
  grn_id UUID,
  bill_id UUID,
  return_date DATE NOT NULL,
  reason TEXT NOT NULL,
  total_cost_paise BIGINT NOT NULL CHECK (total_cost_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  journal_entry_id UUID NOT NULL,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_purchase_returns_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_purchase_returns_biz_dn UNIQUE (business_id, debit_note_number),
  CONSTRAINT fk_pr_biz_supplier FOREIGN KEY (business_id, supplier_id) REFERENCES business_suppliers(business_id, id),
  CONSTRAINT fk_pr_biz_grn FOREIGN KEY (business_id, grn_id) REFERENCES goods_receipts(business_id, id),
  CONSTRAINT fk_pr_biz_bill FOREIGN KEY (business_id, bill_id) REFERENCES supplier_bills(business_id, id),
  CONSTRAINT fk_pr_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id)
);

CREATE TABLE IF NOT EXISTS purchase_return_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  purchase_return_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  unit_cost_paise BIGINT NOT NULL CHECK (unit_cost_paise >= 0),
  line_cost_paise BIGINT NOT NULL CHECK (line_cost_paise >= 0),
  CONSTRAINT fk_prl_biz_return FOREIGN KEY (business_id, purchase_return_id) REFERENCES purchase_returns(business_id, id),
  CONSTRAINT fk_prl_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);

-- 8. Expenses
CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  expense_account_id UUID NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_expense_categories_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_expense_categories_biz_code UNIQUE (business_id, code),
  CONSTRAINT fk_expense_categories_biz_account FOREIGN KEY (business_id, expense_account_id) REFERENCES chart_of_accounts(business_id, id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  expense_number TEXT NOT NULL,
  expense_date DATE NOT NULL,
  category_id UUID NOT NULL,
  supplier_id UUID,
  description TEXT NOT NULL,
  tax_mode TEXT NOT NULL CHECK (tax_mode IN ('INTRASTATE', 'INTERSTATE', 'EXEMPT')),
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise > 0),
  cgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise BIGINT NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise > 0),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('PAID', 'UNPAID')),
  payment_mode TEXT CHECK (payment_mode IS NULL OR payment_mode IN ('CASH', 'BANK', 'UPI')),
  reference TEXT,
  journal_entry_id UUID NOT NULL,
  ap_document_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_expenses_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_expenses_biz_number UNIQUE (business_id, expense_number),
  CONSTRAINT fk_expenses_biz_cat FOREIGN KEY (business_id, category_id) REFERENCES expense_categories(business_id, id),
  CONSTRAINT fk_expenses_biz_supplier FOREIGN KEY (business_id, supplier_id) REFERENCES business_suppliers(business_id, id),
  CONSTRAINT fk_expenses_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT fk_expenses_biz_ap_doc FOREIGN KEY (business_id, ap_document_id) REFERENCES subledger_documents(business_id, id)
);

-- 9. Append-only immutability trigger on inventory_movements
CREATE OR REPLACE FUNCTION prevent_inventory_movement_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements is append-only and immutable (% not permitted)', TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_inventory_movement_mutation ON inventory_movements;
CREATE TRIGGER trg_prevent_inventory_movement_mutation
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION prevent_inventory_movement_mutation();

-- 10. Enable & FORCE RLS on all 27 new business-scoped tables
DO $$
DECLARE
  tbl TEXT;
  m2_tenant_tables TEXT[] := ARRAY[
    'business_customers',
    'business_suppliers',
    'units_of_measure',
    'uom_conversions',
    'inventory_locations',
    'products',
    'product_variants',
    'inventory_movements',
    'inventory_cost_layers',
    'inventory_cost_layer_consumptions',
    'inventory_shortages',
    'stocktakes',
    'stocktake_lines',
    'sales',
    'sale_lines',
    'sale_tenders',
    'sales_returns',
    'sales_return_lines',
    'purchase_orders',
    'purchase_order_lines',
    'goods_receipts',
    'goods_receipt_lines',
    'supplier_bills',
    'purchase_returns',
    'purchase_return_lines',
    'expense_categories',
    'expenses'
  ];
BEGIN
  FOREACH tbl IN ARRAY m2_tenant_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_%I_tenant ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY p_%I_tenant ON %I USING (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid) WITH CHECK (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)',
      tbl,
      tbl
    );
  END LOOP;
END
$$;

-- 11. Least-privilege grants for vyavora_app (inventory_movements is SELECT/INSERT only!)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      customer_accounts,
      supplier_accounts,
      business_customers,
      business_suppliers,
      units_of_measure,
      uom_conversions,
      inventory_locations,
      products,
      product_variants,
      inventory_cost_layers,
      inventory_cost_layer_consumptions,
      inventory_shortages,
      stocktakes,
      stocktake_lines,
      sales,
      sale_lines,
      sale_tenders,
      sales_returns,
      sales_return_lines,
      purchase_orders,
      purchase_order_lines,
      goods_receipts,
      goods_receipt_lines,
      supplier_bills,
      purchase_returns,
      purchase_return_lines,
      expense_categories,
      expenses
    TO vyavora_app;

    GRANT SELECT, INSERT ON inventory_movements TO vyavora_app;
    REVOKE UPDATE, DELETE ON inventory_movements FROM vyavora_app;
  END IF;
END
$$;

-- 12. Seed M2 commerce permission codes (global catalog)
INSERT INTO permissions (code, description) VALUES
  ('commerce.catalog.read', 'Read products, variants, UOMs, and customers/suppliers'),
  ('commerce.catalog.write', 'Create and update products, variants, UOMs, and counterparties'),
  ('commerce.inventory.read', 'View stock levels, FIFO valuation, movements, and shortages'),
  ('commerce.inventory.adjust', 'Create stocktake counts and repacking jobs'),
  ('commerce.stocktake.approve', 'Approve stocktake variance adjustments and post inventory journals'),
  ('commerce.sales.read', 'View POS sales, invoices, and credit notes'),
  ('commerce.sales.write', 'Create and post POS sales'),
  ('commerce.sales.discount_override', 'Apply discounts exceeding variant maxDiscountPercent'),
  ('commerce.sales.return', 'Post sales returns and credit notes'),
  ('commerce.procurement.read', 'View purchase orders, GRNs, supplier bills, and debit notes'),
  ('commerce.procurement.write', 'Create POs, GRNs, and supplier bills'),
  ('commerce.procurement.return', 'Post purchase returns and debit notes'),
  ('commerce.expenses.read', 'View expense categories and expenses'),
  ('commerce.expenses.write', 'Create expense categories and post expenses')
ON CONFLICT (code) DO NOTHING;
