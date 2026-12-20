-- 0002_rls_and_immutability.sql
-- Row Level Security (FORCE RLS), deferred balance constraint triggers,
-- ledger & audit immutability triggers, privilege revocation, and outbox worker functions.

-- 1. Enable and FORCE Row Level Security on all business-scoped tables
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_businesses_tenant ON businesses;
CREATE POLICY p_businesses_tenant ON businesses
  USING (id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'business_memberships',
    'roles',
    'role_permissions',
    'membership_roles',
    'business_policies',
    'accounting_periods',
    'chart_of_accounts',
    'journal_entries',
    'journal_lines',
    'audit_events',
    'idempotency_keys',
    'outbox_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables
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

-- 2. Explicit least-privilege grant / revoke for unprivileged runtime role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    REVOKE UPDATE, DELETE ON audit_events FROM vyavora_app;
  END IF;
END
$$;

-- 3. Append-only immutability trigger on audit_events
CREATE OR REPLACE FUNCTION prevent_audit_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only and immutable (% not permitted)', TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_event_mutation ON audit_events;
CREATE TRIGGER trg_prevent_audit_event_mutation
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_event_mutation();

-- 4. Immutability triggers on posted/reversed journal_entries and journal_lines
CREATE OR REPLACE FUNCTION prevent_posted_journal_entry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IN ('POSTED', 'REVERSED') THEN
    RAISE EXCEPTION 'Posted journal entries are immutable and cannot be modified or deleted (entry_id=%, status=%)',
      OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_posted_journal_entry_mutation ON journal_entries;
CREATE TRIGGER trg_prevent_posted_journal_entry_mutation
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_posted_journal_entry_mutation();

CREATE OR REPLACE FUNCTION prevent_posted_journal_line_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status TEXT;
  v_parent_xmin TEXT;
  v_current_xid TEXT;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_status
    FROM journal_entries
    WHERE business_id = OLD.business_id
      AND id = OLD.journal_entry_id;

    IF v_status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Posted journal lines are immutable and cannot be modified or deleted (line_id=%, entry_id=%)',
        OLD.id, OLD.journal_entry_id
        USING ERRCODE = '55000';
    END IF;

    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'INSERT': allow inserting lines into a POSTED header ONLY within the
  -- same transaction that created the header (balance is enforced at COMMIT).
  SELECT status, xmin::text INTO v_status, v_parent_xmin
  FROM journal_entries
  WHERE business_id = NEW.business_id
    AND id = NEW.journal_entry_id;

  v_current_xid := (txid_current() % 4294967296)::text;

  IF v_status IN ('POSTED', 'REVERSED') AND v_parent_xmin IS DISTINCT FROM v_current_xid THEN
    RAISE EXCEPTION 'Posted journal lines are immutable; cannot insert into an already-posted journal entry (entry_id=%)',
      NEW.journal_entry_id
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_posted_journal_line_mutation ON journal_lines;
CREATE TRIGGER trg_prevent_posted_journal_line_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW
  EXECUTE FUNCTION prevent_posted_journal_line_mutation();

-- 5. DEFERRABLE INITIALLY DEFERRED double-entry balance enforcement trigger
CREATE OR REPLACE FUNCTION enforce_balanced_posted_journal()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_business_id UUID;
  v_entry_id UUID;
  v_status TEXT;
  v_line_count BIGINT;
  v_total_debit NUMERIC;
  v_total_credit NUMERIC;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    v_business_id := COALESCE(NEW.business_id, OLD.business_id);
    v_entry_id := COALESCE(NEW.id, OLD.id);
  ELSE
    v_business_id := COALESCE(NEW.business_id, OLD.business_id);
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  END IF;

  SELECT status INTO v_status
  FROM journal_entries
  WHERE business_id = v_business_id
    AND id = v_entry_id;

  IF v_status IS NULL OR v_status <> 'POSTED' THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(debit_paise), 0),
    COALESCE(SUM(credit_paise), 0)
  INTO v_line_count, v_total_debit, v_total_credit
  FROM journal_lines
  WHERE business_id = v_business_id
    AND journal_entry_id = v_entry_id;

  IF v_line_count < 2 THEN
    RAISE EXCEPTION 'trg_enforce_balanced_posted_journal: posted journal entry % must have at least 2 lines (found %)',
      v_entry_id, v_line_count
      USING ERRCODE = '23514';
  END IF;

  IF v_total_debit <= 0 OR v_total_debit <> v_total_credit THEN
    RAISE EXCEPTION 'trg_enforce_balanced_posted_journal: posted journal entry % is unbalanced (total_debit=% total_credit=%)',
      v_entry_id, v_total_debit, v_total_credit
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_balanced_posted_journal ON journal_entries;
CREATE CONSTRAINT TRIGGER trg_enforce_balanced_posted_journal
  AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION enforce_balanced_posted_journal();

DROP TRIGGER IF EXISTS trg_enforce_balanced_posted_journal_line ON journal_lines;
CREATE CONSTRAINT TRIGGER trg_enforce_balanced_posted_journal_line
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION enforce_balanced_posted_journal();

-- 6. Scoped SECURITY DEFINER helpers for background outbox relay worker
-- (avoids granting BYPASSRLS or cross-tenant SELECT to vyavora_app)
CREATE OR REPLACE FUNCTION claim_pending_outbox_events(p_batch_size INTEGER DEFAULT 50)
RETURNS TABLE (
  id UUID,
  business_id UUID,
  event_type TEXT,
  aggregate_type TEXT,
  aggregate_id TEXT,
  aggregate_version INTEGER,
  actor_type TEXT,
  actor_id TEXT,
  correlation_id TEXT,
  causation_id TEXT,
  payload_json JSONB,
  occurred_at TIMESTAMPTZ,
  attempts INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH claimed AS (
    SELECT oe.id
    FROM outbox_events oe
    WHERE oe.published_at IS NULL
    ORDER BY oe.created_at ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 500))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE outbox_events oe
  SET attempts = oe.attempts + 1
  FROM claimed c
  WHERE oe.id = c.id
  RETURNING
    oe.id,
    oe.business_id,
    oe.event_type,
    oe.aggregate_type,
    oe.aggregate_id,
    oe.aggregate_version,
    oe.actor_type,
    oe.actor_id,
    oe.correlation_id,
    oe.causation_id,
    oe.payload_json,
    oe.occurred_at,
    oe.attempts;
END;
$$;

CREATE OR REPLACE FUNCTION mark_outbox_event_published(p_event_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE outbox_events
  SET published_at = NOW(), last_error = NULL
  WHERE id = p_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION mark_outbox_event_failed(p_event_id UUID, p_error TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE outbox_events
  SET last_error = LEFT(p_error, 2000)
  WHERE id = p_event_id;
END;
$$;

REVOKE ALL ON FUNCTION claim_pending_outbox_events(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION mark_outbox_event_published(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION mark_outbox_event_failed(UUID, TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT EXECUTE ON FUNCTION claim_pending_outbox_events(INTEGER) TO vyavora_app;
    GRANT EXECUTE ON FUNCTION mark_outbox_event_published(UUID) TO vyavora_app;
    GRANT EXECUTE ON FUNCTION mark_outbox_event_failed(UUID, TEXT) TO vyavora_app;
  END IF;
END
$$;
