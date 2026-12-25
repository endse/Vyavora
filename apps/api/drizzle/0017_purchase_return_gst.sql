-- The GST of goods sent back to a supplier, item by item, so the GST summary can split it by rate and
-- HSN. Returns made before this have none and show under "Round-off and other".
ALTER TABLE purchase_return_lines
  ADD COLUMN hsn_sac TEXT,
  ADD COLUMN tax_rate_percent NUMERIC(7,4),
  ADD COLUMN taxable_paise BIGINT,
  ADD COLUMN tax_paise BIGINT,
  ADD CONSTRAINT ck_purchase_return_lines_gst CHECK (
    (tax_rate_percent IS NULL) = (taxable_paise IS NULL) AND (tax_rate_percent IS NULL) = (tax_paise IS NULL));
