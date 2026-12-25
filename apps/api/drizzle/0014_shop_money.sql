-- Day-to-day money of the shop: kinds of expense, money moved without a bill, and cancelled entries.

-- 1. Accounts every shop now starts with, given to the shops that already exist.
INSERT INTO chart_of_accounts (business_id, code, name, account_type, normal_balance, is_system, is_active)
SELECT b.id, a.code, a.name, a.account_type, 'DEBIT', TRUE, TRUE
FROM businesses b
CROSS JOIN (VALUES
  ('3150', 'Owner''s Drawings', 'EQUITY'),
  ('5210', 'Rent', 'EXPENSE'),
  ('5220', 'Electricity', 'EXPENSE'),
  ('5230', 'Wages', 'EXPENSE'),
  ('5240', 'Transport', 'EXPENSE'),
  ('5250', 'Tea and Snacks', 'EXPENSE'),
  ('5260', 'Repairs', 'EXPENSE'),
  ('5270', 'Phone and Internet', 'EXPENSE'),
  ('5280', 'Packing', 'EXPENSE'),
  ('5290', 'Bank Charges', 'EXPENSE'),
  ('5400', 'Cash Short and Extra', 'EXPENSE')
) AS a(code, name, account_type)
ON CONFLICT DO NOTHING;

-- 2. The kinds of expense offered when adding one. Each has the same code as its account.
INSERT INTO expense_categories (business_id, code, name, expense_account_id)
SELECT c.business_id, c.code, CASE c.code WHEN '5200' THEN 'Other' ELSE c.name END, c.id
FROM chart_of_accounts c
WHERE c.account_type = 'EXPENSE'
  AND c.code IN ('5200', '5210', '5220', '5230', '5240', '5250', '5260', '5270', '5280', '5290')
ON CONFLICT DO NOTHING;

ALTER TABLE expenses ADD COLUMN tax_rate_percent NUMERIC(7,4) CHECK (tax_rate_percent >= 0);

-- 3. Money moved between the drawer, the bank and the owner.
CREATE TABLE money_moves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  move_number TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('CASH_TO_BANK', 'OWNER_TOOK', 'OWNER_ADDED')),
  -- Where the owner's money came out of or went into. Null for cash put in the bank.
  place TEXT CHECK (place IN ('CASH', 'BANK')),
  move_date DATE NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  note TEXT,
  journal_entry_id UUID NOT NULL,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_money_moves_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_money_moves_biz_number UNIQUE (business_id, move_number),
  CONSTRAINT fk_money_moves_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT ck_money_moves_place CHECK ((kind = 'CASH_TO_BANK') = (place IS NULL))
);

ALTER TABLE money_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE money_moves FORCE ROW LEVEL SECURITY;
CREATE POLICY p_money_moves_tenant ON money_moves
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT ON money_moves TO vyavora_app;
  END IF;
END $$;

-- 4. A cancelled payment stays on record. What it settled is taken back with a matching negative
-- row, and the payment itself is used up by a CANCELLATION document.
ALTER TABLE subledger_documents DROP CONSTRAINT subledger_documents_doc_type_check;
ALTER TABLE subledger_documents ADD CONSTRAINT subledger_documents_doc_type_check
  CHECK (doc_type IN ('INVOICE', 'BILL', 'RECEIPT', 'PAYMENT', 'ADVANCE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REFUND', 'CANCELLATION'));
ALTER TABLE subledger_allocations DROP CONSTRAINT subledger_allocations_amount_paise_check;
ALTER TABLE subledger_allocations ADD CONSTRAINT subledger_allocations_amount_paise_check CHECK (amount_paise <> 0);
