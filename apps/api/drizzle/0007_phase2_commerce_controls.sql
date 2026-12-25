-- 0007_phase2_commerce_controls.sql
-- Phase 2 gap closure: physical batches (separate from FIFO cost), shortage settlement,
-- price lists, dated tax rates, stock recounts, receipt/bill matching and return settlement.

-- Backfills below must see every tenant's rows even when the owner role is subject to RLS.
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'businesses', 'inventory_cost_layers', 'inventory_movements', 'inventory_shortages', 'uom_conversions',
    'products', 'product_variants', 'sales', 'sale_lines', 'sales_return_lines', 'purchase_order_lines',
    'goods_receipts', 'supplier_bills'
  ] LOOP
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;
END $$;

-- 1. Physical stock by batch. FIFO cost layers stay the valuation source; the two always agree on
--    total quantity, but picking an earlier-expiring batch never changes which cost is consumed.
CREATE TABLE inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  batch_code TEXT NOT NULL DEFAULT '',
  expiry_date DATE,
  on_hand_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0),
  first_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_batches_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_inv_batches_identity UNIQUE NULLS NOT DISTINCT (business_id, location_id, variant_id, batch_code, expiry_date),
  CONSTRAINT fk_inv_batches_location FOREIGN KEY (business_id, location_id) REFERENCES inventory_locations(business_id, id),
  CONSTRAINT fk_inv_batches_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);

CREATE TABLE inventory_batch_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL,
  movement_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity <> 0),
  returned_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_inv_batch_alloc_batch FOREIGN KEY (business_id, batch_id) REFERENCES inventory_batches(business_id, id),
  CONSTRAINT fk_inv_batch_alloc_movement FOREIGN KEY (business_id, movement_id) REFERENCES inventory_movements(business_id, id)
);
CREATE INDEX idx_inv_batch_alloc_movement ON inventory_batch_allocations (business_id, movement_id);

INSERT INTO inventory_batches (business_id, location_id, variant_id, batch_code, expiry_date, on_hand_qty, first_received_at)
SELECT business_id, location_id, variant_id, COALESCE(batch_code, ''), expiry_date, SUM(remaining_qty), MIN(received_at)
FROM inventory_cost_layers
GROUP BY business_id, location_id, variant_id, COALESCE(batch_code, ''), expiry_date;

-- Supplier price differences found at billing time change the value of what is still in stock.
ALTER TABLE inventory_cost_layers ADD COLUMN adjustment_paise BIGINT NOT NULL DEFAULT 0;
CREATE INDEX idx_inv_consumptions_layer ON inventory_cost_layer_consumptions (business_id, layer_id);

-- 2. Shortages can be settled in parts, each part carrying the cost that finally arrived.
ALTER TABLE inventory_shortages
  ADD COLUMN settled_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (settled_qty >= 0),
  ADD COLUMN movement_id UUID,
  ADD COLUMN resolution TEXT;
UPDATE inventory_shortages SET settled_qty = shortage_qty WHERE status = 'RESOLVED';
ALTER TABLE inventory_shortages
  ADD CONSTRAINT chk_shortage_settled CHECK (settled_qty <= shortage_qty),
  ADD CONSTRAINT uq_inv_shortages_biz_id UNIQUE (business_id, id),
  ADD CONSTRAINT fk_inv_shortages_movement FOREIGN KEY (business_id, movement_id) REFERENCES inventory_movements(business_id, id);
CREATE INDEX idx_inv_shortages_open ON inventory_shortages (business_id, variant_id, created_at) WHERE status = 'OPEN';

CREATE TABLE inventory_shortage_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  shortage_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  cost_paise BIGINT NOT NULL CHECK (cost_paise >= 0),
  source_type TEXT NOT NULL,
  source_id UUID NOT NULL,
  settled_on DATE NOT NULL,
  journal_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_shortage_settle_shortage FOREIGN KEY (business_id, shortage_id) REFERENCES inventory_shortages(business_id, id),
  CONSTRAINT fk_shortage_settle_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id)
);

-- 3. Repacking jobs
CREATE TABLE repacking_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  job_date DATE NOT NULL,
  source_variant_id UUID NOT NULL,
  source_qty NUMERIC(20,6) NOT NULL CHECK (source_qty > 0),
  target_variant_id UUID NOT NULL,
  target_qty NUMERIC(20,6) NOT NULL CHECK (target_qty > 0),
  expected_target_qty NUMERIC(20,6),
  variance_qty NUMERIC(20,6),
  source_cost_paise BIGINT NOT NULL CHECK (source_cost_paise >= 0),
  loss_paise BIGINT NOT NULL DEFAULT 0 CHECK (loss_paise >= 0),
  journal_entry_id UUID,
  notes TEXT,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_repack_distinct CHECK (source_variant_id <> target_variant_id),
  CONSTRAINT fk_repack_source FOREIGN KEY (business_id, source_variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_repack_target FOREIGN KEY (business_id, target_variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_repack_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id)
);

-- 4. Stocktake recounts and count history
ALTER TABLE stocktakes DROP CONSTRAINT stocktakes_status_check;
ALTER TABLE stocktakes ADD CONSTRAINT stocktakes_status_check
  CHECK (status IN ('DRAFT', 'COUNTED', 'RECOUNT', 'APPROVED', 'CANCELLED'));
ALTER TABLE stocktakes ADD COLUMN counted_by_actor_id UUID;
ALTER TABLE stocktake_lines
  ADD COLUMN count_round INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN needs_recount BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE stocktake_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  stocktake_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  round INTEGER NOT NULL,
  counted_qty NUMERIC(20,6) NOT NULL CHECK (counted_qty >= 0),
  system_qty NUMERIC(20,6) NOT NULL,
  counted_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_stocktake_counts_st FOREIGN KEY (business_id, stocktake_id) REFERENCES stocktakes(business_id, id)
);

-- 5. Price lists and dated GST rates
CREATE TABLE price_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_price_lists_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_price_lists_biz_name UNIQUE (business_id, name)
);

CREATE TABLE price_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  price_list_id UUID NOT NULL,
  variant_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  min_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (min_qty >= 0),
  price_paise BIGINT NOT NULL CHECK (price_paise >= 0),
  valid_from DATE NOT NULL,
  valid_to DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_price_item_dates CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CONSTRAINT uq_price_item UNIQUE (business_id, price_list_id, variant_id, uom_id, min_qty, valid_from),
  CONSTRAINT fk_price_item_list FOREIGN KEY (business_id, price_list_id) REFERENCES price_lists(business_id, id),
  CONSTRAINT fk_price_item_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT fk_price_item_uom FOREIGN KEY (business_id, uom_id) REFERENCES units_of_measure(business_id, id)
);

ALTER TABLE business_customers
  ADD COLUMN price_list_id UUID,
  ADD CONSTRAINT fk_business_customers_price_list FOREIGN KEY (business_id, price_list_id) REFERENCES price_lists(business_id, id);

CREATE TABLE product_tax_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL,
  rate_percent NUMERIC(7,4) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  effective_from DATE NOT NULL,
  created_by_actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_tax_rate UNIQUE (business_id, product_id, effective_from),
  CONSTRAINT fk_product_tax_rate_product FOREIGN KEY (business_id, product_id) REFERENCES products(business_id, id)
);

ALTER TABLE product_variants ADD COLUMN price_includes_tax BOOLEAN NOT NULL DEFAULT FALSE;

-- 6. Sales: invoice particulars, price provenance and running return totals
ALTER TABLE sales
  ADD COLUMN place_of_supply TEXT,
  ADD COLUMN seller_gstin TEXT,
  ADD COLUMN buyer_name TEXT,
  ADD COLUMN buyer_gstin TEXT,
  ADD COLUMN buyer_address TEXT;
ALTER TABLE sale_lines
  ADD COLUMN description TEXT,
  ADD COLUMN hsn_sac TEXT,
  ADD COLUMN list_price_paise BIGINT,
  ADD COLUMN price_source TEXT,
  ADD COLUMN price_includes_tax BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN override_reason TEXT,
  ADD COLUMN cgst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN sgst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN igst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN issue_movement_id UUID,
  ADD COLUMN returned_taxable_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN returned_tax_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN returned_cogs_paise BIGINT NOT NULL DEFAULT 0;

UPDATE sale_lines sl SET
  igst_paise = CASE WHEN s.tax_mode = 'INTERSTATE' THEN sl.tax_paise ELSE 0 END,
  cgst_paise = CASE WHEN s.tax_mode = 'INTRASTATE' THEN sl.tax_paise - sl.tax_paise / 2 ELSE 0 END,
  sgst_paise = CASE WHEN s.tax_mode = 'INTRASTATE' THEN sl.tax_paise / 2 ELSE 0 END,
  hsn_sac = p.hsn_sac,
  description = p.name || ' - ' || v.name
FROM sales s, product_variants v, products p
WHERE s.business_id = sl.business_id AND s.id = sl.sale_id
  AND v.business_id = sl.business_id AND v.id = sl.variant_id
  AND p.business_id = v.business_id AND p.id = v.product_id;

UPDATE sale_lines sl SET
  returned_taxable_paise = r.taxable, returned_tax_paise = r.tax, returned_cogs_paise = r.cogs
FROM (
  SELECT business_id, sale_line_id, SUM(refund_subtotal_paise) AS taxable,
         SUM(refund_tax_paise) AS tax, SUM(cogs_reversed_paise) AS cogs
  FROM sales_return_lines GROUP BY business_id, sale_line_id
) r
WHERE r.business_id = sl.business_id AND r.sale_line_id = sl.id;

-- Link old lines to their stock issue only where the match is unambiguous.
UPDATE sale_lines sl SET issue_movement_id = m.id
FROM inventory_movements m
WHERE m.business_id = sl.business_id AND m.source_type = 'SALE' AND m.source_id = sl.sale_id
  AND m.variant_id = sl.variant_id
  AND (SELECT COUNT(*) FROM sale_lines x WHERE x.business_id = sl.business_id AND x.sale_id = sl.sale_id AND x.variant_id = sl.variant_id) = 1;
UPDATE inventory_shortages sh SET movement_id = sl.issue_movement_id
FROM sale_lines sl
WHERE sh.source_type = 'SALE' AND sl.business_id = sh.business_id AND sl.sale_id = sh.source_id
  AND sl.variant_id = sh.variant_id AND sl.issue_movement_id IS NOT NULL;

ALTER TABLE sale_lines ADD CONSTRAINT fk_sale_lines_movement
  FOREIGN KEY (business_id, issue_movement_id) REFERENCES inventory_movements(business_id, id);
CREATE INDEX idx_sale_lines_movement ON sale_lines (business_id, issue_movement_id);

ALTER TABLE sale_tenders DROP CONSTRAINT sale_tenders_tender_type_check;
ALTER TABLE sale_tenders ADD CONSTRAINT sale_tenders_tender_type_check
  CHECK (tender_type IN ('CASH', 'BANK', 'UPI', 'CARD', 'CREDIT'));

ALTER TABLE sales_returns
  ADD COLUMN gst_adjusted BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN ar_applied_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN refund_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN refund_mode TEXT CHECK (refund_mode IN ('CASH', 'BANK', 'UPI', 'CARD', 'STORE_CREDIT')),
  ADD COLUMN subledger_document_id UUID;
ALTER TABLE sales_return_lines
  ADD COLUMN disposition TEXT NOT NULL DEFAULT 'RESTOCK' CHECK (disposition IN ('RESTOCK', 'WRITE_OFF'));

-- 7. Purchase orders: acceptance, closing, and receipts measured in base units
ALTER TABLE business_suppliers
  ADD COLUMN po_acceptance_method TEXT NOT NULL DEFAULT 'BOTH' CHECK (po_acceptance_method IN ('VERBAL', 'DIGITAL', 'BOTH'));
ALTER TABLE purchase_orders DROP CONSTRAINT purchase_orders_status_check;
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_status_check
  CHECK (status IN ('DRAFT', 'OPEN', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'));
ALTER TABLE purchase_orders
  ADD COLUMN accepted_via TEXT CHECK (accepted_via IN ('VERBAL', 'DIGITAL')),
  ADD COLUMN accepted_at TIMESTAMPTZ,
  ADD COLUMN acceptance_evidence TEXT,
  ADD COLUMN closed_reason TEXT;
ALTER TABLE purchase_order_lines
  ADD COLUMN ordered_base_qty NUMERIC(20,6),
  ADD COLUMN received_base_qty NUMERIC(20,6) NOT NULL DEFAULT 0;
UPDATE purchase_order_lines pol SET
  ordered_base_qty = ROUND(pol.ordered_qty * f.factor, 6),
  received_base_qty = ROUND(pol.received_qty * f.factor, 6)
FROM (
  SELECT l.id, COALESCE(c.factor, 1) AS factor
  FROM purchase_order_lines l
  JOIN product_variants v ON v.business_id = l.business_id AND v.id = l.variant_id
  JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id
  LEFT JOIN uom_conversions c ON c.business_id = l.business_id AND c.from_uom_id = l.uom_id AND c.to_uom_id = p.base_uom_id
) f
WHERE f.id = pol.id;
ALTER TABLE purchase_order_lines ALTER COLUMN ordered_base_qty SET NOT NULL;

ALTER TABLE goods_receipt_lines
  ADD COLUMN rejected_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
  ADD COLUMN discrepancy_reason TEXT CHECK (discrepancy_reason IN ('SHORT', 'DAMAGED', 'WRONG_ITEM', 'EXPIRED', 'OTHER')),
  ADD COLUMN discrepancy_note TEXT,
  ADD COLUMN returned_base_qty NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK (returned_base_qty >= 0);

-- 8. Receipt-to-bill matching
ALTER TABLE goods_receipts
  ADD COLUMN grni_cleared_paise BIGINT NOT NULL DEFAULT 0 CHECK (grni_cleared_paise >= 0),
  ADD COLUMN billing_status TEXT NOT NULL DEFAULT 'UNBILLED' CHECK (billing_status IN ('UNBILLED', 'PARTIALLY_BILLED', 'BILLED'));
-- Set on goods that arrived after their bill was entered.
ALTER TABLE goods_receipts
  ADD COLUMN bill_id UUID,
  ADD CONSTRAINT fk_goods_receipts_bill FOREIGN KEY (business_id, bill_id) REFERENCES supplier_bills(business_id, id);

ALTER TABLE supplier_bills
  ADD COLUMN supplier_invoice_key TEXT,
  ADD COLUMN fiscal_year TEXT,
  ADD COLUMN grni_cleared_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN price_variance_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN variance_reason TEXT;

UPDATE supplier_bills SET grni_cleared_paise = subtotal_paise WHERE grn_id IS NOT NULL;
UPDATE goods_receipts g SET grni_cleared_paise = LEAST(g.total_cost_paise, b.cleared), billing_status = 'BILLED'
FROM (SELECT business_id, grn_id, SUM(subtotal_paise) AS cleared FROM supplier_bills WHERE grn_id IS NOT NULL GROUP BY business_id, grn_id) b
WHERE b.business_id = g.business_id AND b.grn_id = g.id;

-- Same supplier + same number (ignoring spaces and case) in one financial year is a duplicate.
-- Bills already stored that collide under this looser rule keep a distinguishing suffix.
UPDATE supplier_bills b SET fiscal_year = k.fy, supplier_invoice_key = k.key || CASE WHEN k.rn > 1 THEN '#' || k.rn ELSE '' END
FROM (
  SELECT id, fy, key, ROW_NUMBER() OVER (PARTITION BY business_id, supplier_id, fy, key ORDER BY created_at, id) AS rn
  FROM (
    SELECT sb.id, sb.business_id, sb.supplier_id, sb.created_at,
      REGEXP_REPLACE(UPPER(sb.supplier_invoice_number), '\s', '', 'g') AS key,
      CASE WHEN bz.fiscal_year_start_month = 1 THEN EXTRACT(YEAR FROM sb.bill_date)::int::text
        ELSE start_year::text || '-' || LPAD(((start_year + 1) % 100)::text, 2, '0') END AS fy
    FROM supplier_bills sb
    JOIN businesses bz ON bz.id = sb.business_id
    CROSS JOIN LATERAL (
      SELECT EXTRACT(YEAR FROM sb.bill_date)::int - CASE WHEN EXTRACT(MONTH FROM sb.bill_date) >= bz.fiscal_year_start_month THEN 0 ELSE 1 END AS start_year
    ) y
  ) n
) k
WHERE k.id = b.id;
ALTER TABLE supplier_bills ALTER COLUMN supplier_invoice_key SET NOT NULL, ALTER COLUMN fiscal_year SET NOT NULL;
ALTER TABLE supplier_bills DROP CONSTRAINT uq_supplier_bills_biz_sup_inv;
CREATE UNIQUE INDEX uq_supplier_bills_biz_sup_inv ON supplier_bills (business_id, supplier_id, fiscal_year, supplier_invoice_key);

ALTER TABLE purchase_returns
  ADD COLUMN supplier_credit_paise BIGINT,
  ADD COLUMN grni_applied_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN subledger_document_id UUID;
UPDATE purchase_returns SET supplier_credit_paise = total_cost_paise;
ALTER TABLE purchase_returns ALTER COLUMN supplier_credit_paise SET NOT NULL;

-- Written-off stock, with the input GST credit it is estimated to reverse. Nothing is posted from it.
CREATE TABLE stock_losses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  loss_date DATE NOT NULL,
  variant_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  cost_paise BIGINT NOT NULL CHECK (cost_paise >= 0),
  reason TEXT NOT NULL CHECK (reason IN ('THEFT_DAMAGE','EXPIRED','SAMPLE_GIFT','UNEXPLAINED_SHORTAGE','MISCOUNT')),
  estimated_itc_paise BIGINT NOT NULL CHECK (estimated_itc_paise >= 0),
  source_type TEXT NOT NULL CHECK (source_type IN ('STOCKTAKE','SALES_RETURN','REPACK')),
  source_id UUID NOT NULL,
  actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_stock_losses_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id)
);
CREATE INDEX idx_stock_losses_date ON stock_losses (business_id, loss_date);

-- 9. Tenant isolation and grants
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'inventory_batches', 'inventory_batch_allocations', 'inventory_shortage_settlements', 'repacking_jobs',
    'stocktake_counts', 'price_lists', 'price_list_items', 'product_tax_rates', 'stock_losses'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY p_%I_tenant ON %I USING (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid) WITH CHECK (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)',
      tbl, tbl);
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY[
    'businesses', 'inventory_cost_layers', 'inventory_movements', 'inventory_shortages', 'uom_conversions',
    'products', 'product_variants', 'sales', 'sale_lines', 'sales_return_lines', 'purchase_order_lines',
    'goods_receipts', 'supplier_bills'
  ] LOOP
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON price_lists, price_list_items, product_tax_rates TO vyavora_app;
    GRANT SELECT, INSERT, UPDATE ON inventory_batches, inventory_batch_allocations TO vyavora_app;
    GRANT SELECT, INSERT ON inventory_shortage_settlements, repacking_jobs, stocktake_counts, stock_losses TO vyavora_app;
  END IF;
END $$;
