-- What the shop had and owed on the day it started using the app. One amount for the drawer, the
-- bank and each person; a corrected amount is a new row, and the old one's journal is reversed.
CREATE TABLE opening_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('CASH', 'BANK', 'CUSTOMER', 'SUPPLIER')),
  party_id UUID,
  as_of DATE NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  -- The person had paid ahead, so the money is on their side.
  paid_ahead BOOLEAN NOT NULL DEFAULT FALSE,
  due_since DATE,
  journal_entry_id UUID NOT NULL,
  document_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_opening_balances_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_opening_balances_biz_journal UNIQUE (business_id, journal_entry_id),
  CONSTRAINT fk_opening_balances_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT fk_opening_balances_biz_document FOREIGN KEY (business_id, document_id) REFERENCES subledger_documents(business_id, id),
  CONSTRAINT ck_opening_balances_party CHECK (
    (kind IN ('CUSTOMER', 'SUPPLIER')) = (party_id IS NOT NULL) AND (party_id IS NULL) = (document_id IS NULL)),
  CONSTRAINT ck_opening_balances_due CHECK (due_since IS NULL OR (party_id IS NOT NULL AND NOT paid_ahead AND due_since <= as_of))
);
CREATE INDEX idx_opening_balances_party ON opening_balances (business_id, kind, party_id);

ALTER TABLE opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE opening_balances FORCE ROW LEVEL SECURITY;
CREATE POLICY p_opening_balances_tenant ON opening_balances
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT ON opening_balances TO vyavora_app;
  END IF;
END $$;
