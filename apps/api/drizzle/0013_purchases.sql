-- Items on a supplier's bill: what was charged, and what has gone back since.
CREATE TABLE supplier_bill_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  bill_id UUID NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  variant_id UUID NOT NULL,
  description TEXT NOT NULL,
  hsn_sac TEXT,
  unit_code TEXT NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  price_paise BIGINT NOT NULL CHECK (price_paise >= 0),
  price_includes_tax BOOLEAN NOT NULL,
  tax_rate_percent NUMERIC(7,4) NOT NULL CHECK (tax_rate_percent >= 0),
  taxable_paise BIGINT NOT NULL CHECK (taxable_paise >= 0),
  tax_paise BIGINT NOT NULL CHECK (tax_paise >= 0),
  total_paise BIGINT NOT NULL,
  returned_qty NUMERIC(20,6) NOT NULL DEFAULT 0,
  returned_taxable_paise BIGINT NOT NULL DEFAULT 0,
  returned_tax_paise BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT uq_supplier_bill_lines_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_supplier_bill_lines_bill_no UNIQUE (business_id, bill_id, line_no),
  CONSTRAINT fk_sbl_biz_bill FOREIGN KEY (business_id, bill_id) REFERENCES supplier_bills(business_id, id),
  CONSTRAINT fk_sbl_biz_variant FOREIGN KEY (business_id, variant_id) REFERENCES product_variants(business_id, id),
  CONSTRAINT ck_sbl_total CHECK (total_paise = taxable_paise + tax_paise),
  CONSTRAINT ck_sbl_returned CHECK (
    returned_qty BETWEEN 0 AND quantity
    AND returned_taxable_paise BETWEEN 0 AND taxable_paise
    AND returned_tax_paise BETWEEN 0 AND tax_paise)
);
CREATE INDEX idx_supplier_bill_lines_variant ON supplier_bill_lines (business_id, variant_id);

ALTER TABLE supplier_bill_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_bill_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY p_supplier_bill_lines_tenant ON supplier_bill_lines
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT ON supplier_bill_lines TO vyavora_app;
    -- What was charged never changes; only the returned part moves.
    GRANT UPDATE (returned_qty, returned_taxable_paise, returned_tax_paise) ON supplier_bill_lines TO vyavora_app;
  END IF;
END $$;
