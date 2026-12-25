-- 0006_phase1_hardening.sql
-- Phase 1 gap closure: login lockout state and supplier-scoped bill numbers.

-- 1. Failed-login throttling (temporary lockout) state
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

-- 2. Two suppliers may legitimately issue the same bill number, so supplier bills are
--    unique per (business, supplier, number). All other documents stay unique per business.
ALTER TABLE subledger_documents
  DROP CONSTRAINT IF EXISTS uq_subledger_documents_biz_number;

CREATE UNIQUE INDEX IF NOT EXISTS uq_subledger_documents_biz_number
  ON subledger_documents (business_id, doc_type, doc_number)
  WHERE doc_type <> 'BILL';

CREATE UNIQUE INDEX IF NOT EXISTS uq_subledger_documents_biz_supplier_bill
  ON subledger_documents (business_id, party_id, doc_number)
  WHERE doc_type = 'BILL';

-- 3. Allocation totals are always looked up by source or target document
CREATE INDEX IF NOT EXISTS idx_subledger_alloc_target
  ON subledger_allocations (business_id, target_doc_id);
CREATE INDEX IF NOT EXISTS idx_subledger_alloc_source
  ON subledger_allocations (business_id, source_doc_id);
