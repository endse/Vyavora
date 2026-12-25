-- 0012_bill_files_and_history.sql
-- Files kept as evidence, bills that start as a photo of paper, and the paper bill's own number.

-- Removing a file hides it. The app can no longer delete the record.
ALTER TABLE document_attachments ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ;
ALTER TABLE document_attachments ADD COLUMN IF NOT EXISTS removed_by_actor_id UUID;
ALTER TABLE document_attachments DROP CONSTRAINT IF EXISTS document_attachments_entity_type_check;
ALTER TABLE document_attachments ADD CONSTRAINT document_attachments_entity_type_check
  CHECK (entity_type IN ('SALE', 'SUPPLIER_BILL', 'EXPENSE', 'GRN', 'PHOTO_BILL'));

ALTER TABLE sales ADD COLUMN IF NOT EXISTS paper_bill_number TEXT;
-- Set when the customer was added after the sale. Only such a link may be corrected: a customer
-- chosen while billing is printed on the bill.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_set_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_sales_paper_bill_number
  ON sales(business_id, LOWER(paper_bill_number)) WHERE paper_bill_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sales_customer_date
  ON sales(business_id, customer_id, sale_date DESC) WHERE customer_id IS NOT NULL;

-- A photographed paper bill waiting to be typed in. It has no effect on stock, tax or money owed.
CREATE TABLE IF NOT EXISTS photo_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'DISCARDED')),
  customer_id UUID,
  bill_date DATE,
  paper_bill_number TEXT,
  note TEXT,
  sale_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_photo_bills_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_photo_bills_biz_sale UNIQUE (business_id, sale_id),
  CONSTRAINT ck_photo_bills_sale CHECK ((status = 'COMPLETED') = (sale_id IS NOT NULL)),
  CONSTRAINT fk_photo_bills_biz_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_photo_bills_biz_sale FOREIGN KEY (business_id, sale_id) REFERENCES sales(business_id, id)
);
CREATE INDEX IF NOT EXISTS idx_photo_bills_status
  ON photo_bills(business_id, status, created_at DESC, id DESC);

ALTER TABLE photo_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_bills FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON photo_bills;
CREATE POLICY tenant_isolation ON photo_bills
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE ON photo_bills TO vyavora_app;
    REVOKE DELETE ON photo_bills, document_attachments FROM vyavora_app;
  END IF;
END
$$;
