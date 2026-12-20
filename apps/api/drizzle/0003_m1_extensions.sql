-- 0003_m1_extensions.sql
-- Stage 2B extensions: refresh-token rotation/reuse detection, monotonic document sequences,
-- period close/reopen audit tables, journal reversal linkage, cash/bank accounts,
-- AR/AP subledger documents & allocations, and SECURITY DEFINER membership lookup helpers.

-- 1. Refresh token family & reuse detection columns on sessions
ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS refresh_token_family_id UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS previous_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_sessions_family_id ON sessions(refresh_token_family_id);
CREATE INDEX IF NOT EXISTS idx_sessions_refresh_hash ON sessions(refresh_token_hash);

-- 2. Reversal pointer on journal_entries + allow strictly POSTED -> REVERSED metadata link
ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS reversed_by_entry_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_journal_entries_biz_reversed_by'
  ) THEN
    ALTER TABLE journal_entries
      ADD CONSTRAINT fk_journal_entries_biz_reversed_by
      FOREIGN KEY (business_id, reversed_by_entry_id)
      REFERENCES journal_entries (business_id, id);
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION prevent_posted_journal_entry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status IN ('POSTED', 'REVERSED') THEN
    RAISE EXCEPTION 'Posted journal entries are immutable and cannot be deleted (entry_id=%, status=%)',
      OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'Reversed journal entries are immutable (entry_id=%)', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'POSTED' THEN
    -- Allow ONLY the single reversal link transition POSTED -> REVERSED
    IF NEW.status = 'REVERSED'
       AND NEW.reversed_by_entry_id IS NOT NULL
       AND OLD.reversed_by_entry_id IS NULL
       AND NEW.business_id = OLD.business_id
       AND NEW.period_id = OLD.period_id
       AND NEW.entry_number = OLD.entry_number
       AND NEW.entry_date = OLD.entry_date
       AND NEW.currency = OLD.currency
       AND NEW.description = OLD.description
       AND NEW.source_type = OLD.source_type
       AND NEW.source_id IS NOT DISTINCT FROM OLD.source_id
       AND NEW.reversal_of_entry_id IS NOT DISTINCT FROM OLD.reversal_of_entry_id
       AND NEW.created_by_actor_id = OLD.created_by_actor_id
       AND NEW.posted_at IS NOT DISTINCT FROM OLD.posted_at
       AND NEW.created_at = OLD.created_at
    THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Posted journal entries are immutable and cannot be modified (entry_id=%, status=%)',
      OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Monotonic per-business document sequences
CREATE TABLE IF NOT EXISTS document_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  doc_type TEXT NOT NULL,
  fiscal_year TEXT NOT NULL,
  prefix TEXT NOT NULL,
  next_value BIGINT NOT NULL DEFAULT 1 CHECK (next_value >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_document_sequences_biz_type_fy UNIQUE (business_id, doc_type, fiscal_year)
);

-- 4. Period close runs & reopen audit requests
CREATE TABLE IF NOT EXISTS period_close_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  period_id UUID NOT NULL,
  closed_by_actor_id UUID NOT NULL,
  checklist_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_period_close_runs_biz_period
    FOREIGN KEY (business_id, period_id) REFERENCES accounting_periods(business_id, id)
);

CREATE TABLE IF NOT EXISTS period_reopen_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  period_id UUID NOT NULL,
  requested_by_actor_id UUID NOT NULL,
  reason TEXT NOT NULL,
  step_up_verified BOOLEAN NOT NULL DEFAULT FALSE,
  reopened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_period_reopen_requests_biz_period
    FOREIGN KEY (business_id, period_id) REFERENCES accounting_periods(business_id, id)
);

-- 5. Cash / Bank / Clearing accounts
CREATE TABLE IF NOT EXISTS cash_bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('CASH', 'BANK', 'CLEARING')),
  name TEXT NOT NULL,
  bank_name TEXT,
  account_mask TEXT,
  ifsc TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cash_bank_accounts_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_cash_bank_accounts_biz_account UNIQUE (business_id, account_id),
  CONSTRAINT fk_cash_bank_accounts_biz_coa
    FOREIGN KEY (business_id, account_id) REFERENCES chart_of_accounts(business_id, id)
);

-- 6. AR / AP subledger documents & allocations (balances are ALWAYS derived, never stored mutably)
CREATE TABLE IF NOT EXISTS subledger_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  ledger_type TEXT NOT NULL CHECK (ledger_type IN ('AR', 'AP')),
  doc_type TEXT NOT NULL CHECK (doc_type IN ('INVOICE', 'BILL', 'RECEIPT', 'PAYMENT', 'ADVANCE', 'CREDIT_NOTE', 'DEBIT_NOTE')),
  doc_number TEXT NOT NULL,
  party_type TEXT NOT NULL CHECK (party_type IN ('CUSTOMER', 'SUPPLIER')),
  party_id UUID NOT NULL,
  journal_entry_id UUID NOT NULL,
  doc_date DATE NOT NULL,
  due_date DATE,
  total_paise BIGINT NOT NULL CHECK (total_paise > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_subledger_documents_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_subledger_documents_biz_number UNIQUE (business_id, doc_type, doc_number),
  CONSTRAINT fk_subledger_documents_biz_journal
    FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id)
);

CREATE INDEX IF NOT EXISTS idx_subledger_docs_party ON subledger_documents(business_id, ledger_type, party_id);

CREATE TABLE IF NOT EXISTS subledger_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  source_doc_id UUID NOT NULL,
  target_doc_id UUID NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  journal_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_subledger_allocations_biz_source
    FOREIGN KEY (business_id, source_doc_id) REFERENCES subledger_documents(business_id, id),
  CONSTRAINT fk_subledger_allocations_biz_target
    FOREIGN KEY (business_id, target_doc_id) REFERENCES subledger_documents(business_id, id),
  CONSTRAINT fk_subledger_allocations_biz_journal
    FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id)
);

-- 7. Enable & FORCE RLS on all new business-scoped tables
DO $$
DECLARE
  tbl TEXT;
  new_tenant_tables TEXT[] := ARRAY[
    'document_sequences',
    'period_close_runs',
    'period_reopen_requests',
    'cash_bank_accounts',
    'subledger_documents',
    'subledger_allocations'
  ];
BEGIN
  FOREACH tbl IN ARRAY new_tenant_tables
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

-- 8. Scoped SECURITY DEFINER helpers for cross-tenant membership discovery & guard checks
-- (Never grants BYPASSRLS to vyavora_app)
CREATE OR REPLACE FUNCTION list_user_businesses(p_user_id UUID)
RETURNS TABLE (
  id UUID,
  legal_name TEXT,
  display_name TEXT,
  gstin TEXT,
  pan TEXT,
  base_currency CHAR(3),
  timezone TEXT,
  fiscal_year_start_month SMALLINT,
  status TEXT,
  membership_id UUID,
  membership_status TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    b.id,
    b.legal_name,
    b.display_name,
    b.gstin,
    b.pan,
    b.base_currency,
    b.timezone,
    b.fiscal_year_start_month,
    b.status,
    bm.id AS membership_id,
    bm.status AS membership_status,
    b.created_at
  FROM business_memberships bm
  JOIN businesses b ON b.id = bm.business_id
  WHERE bm.user_id = p_user_id
    AND bm.status = 'ACTIVE'
  ORDER BY b.created_at ASC;
$$;

CREATE OR REPLACE FUNCTION get_user_membership_permissions(p_user_id UUID, p_business_id UUID)
RETURNS TABLE (
  membership_id UUID,
  membership_status TEXT,
  role_names TEXT[],
  permission_codes TEXT[]
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    bm.id AS membership_id,
    bm.status AS membership_status,
    COALESCE(ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL), ARRAY[]::TEXT[]) AS role_names,
    COALESCE(ARRAY_AGG(DISTINCT p.code) FILTER (WHERE p.code IS NOT NULL), ARRAY[]::TEXT[]) AS permission_codes
  FROM business_memberships bm
  LEFT JOIN membership_roles mr
    ON mr.business_id = bm.business_id AND mr.membership_id = bm.id
  LEFT JOIN roles r
    ON r.business_id = mr.business_id AND r.id = mr.role_id
  LEFT JOIN role_permissions rp
    ON rp.business_id = r.business_id AND rp.role_id = r.id
  LEFT JOIN permissions p
    ON p.id = rp.permission_id
  WHERE bm.user_id = p_user_id
    AND bm.business_id = p_business_id
  GROUP BY bm.id, bm.status;
$$;

REVOKE ALL ON FUNCTION list_user_businesses(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_user_membership_permissions(UUID, UUID) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT EXECUTE ON FUNCTION list_user_businesses(UUID) TO vyavora_app;
    GRANT EXECUTE ON FUNCTION get_user_membership_permissions(UUID, UUID) TO vyavora_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      document_sequences,
      period_close_runs,
      period_reopen_requests,
      cash_bank_accounts,
      subledger_documents,
      subledger_allocations
    TO vyavora_app;
  END IF;
END
$$;
