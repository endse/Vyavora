-- M3 Agent MVP: runs, stream events, tool calls, proposed actions and their decisions.

CREATE TABLE agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL,
  thread_id UUID,
  status TEXT NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','SUCCEEDED','FAILED','CANCELLED')),
  input_text TEXT NOT NULL,
  model TEXT,
  answer_message_id UUID,
  error_code TEXT,
  tool_call_count INTEGER NOT NULL DEFAULT 0,
  deadline_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  CONSTRAINT uq_agent_runs_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_agent_runs_thread FOREIGN KEY (business_id, thread_id)
    REFERENCES assistant_threads(business_id, id) ON DELETE SET NULL (thread_id)
);
-- One active run per user in a business.
CREATE UNIQUE INDEX uq_agent_runs_active ON agent_runs (business_id, user_id) WHERE status = 'RUNNING';
CREATE INDEX idx_agent_runs_user ON agent_runs (business_id, user_id, created_at DESC);

CREATE TABLE agent_run_events (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  run_id UUID NOT NULL,
  seq INTEGER NOT NULL,
  event JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, seq),
  CONSTRAINT fk_agent_run_events_run FOREIGN KEY (business_id, run_id)
    REFERENCES agent_runs(business_id, id) ON DELETE CASCADE
);

CREATE TABLE agent_tool_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  run_id UUID NOT NULL,
  tool_id TEXT NOT NULL,
  tool_version TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
  outcome TEXT NOT NULL CHECK (outcome IN ('OK','REJECTED','ERROR')),
  error_code TEXT,
  result_summary TEXT,
  record_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_agent_tool_calls_run FOREIGN KEY (business_id, run_id)
    REFERENCES agent_runs(business_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_agent_tool_calls_run ON agent_tool_calls (business_id, run_id, created_at);

CREATE TABLE agent_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  run_id UUID NOT NULL,
  requested_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action_type TEXT NOT NULL CHECK (action_type IN ('SALE','CUSTOMER_RECEIPT','EXPENSE','PURCHASE_ORDER','STOCKTAKE')),
  payload JSONB NOT NULL,
  payload_hash TEXT NOT NULL,
  preview JSONB NOT NULL,
  amount_paise BIGINT CHECK (amount_paise >= 0),
  basis_hash TEXT NOT NULL,
  policy_version INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL','EXECUTING','SUCCEEDED','REJECTED','EXPIRED','FAILED','UNKNOWN')),
  executing_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  result JSONB,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_agent_actions_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_agent_actions_run FOREIGN KEY (business_id, run_id) REFERENCES agent_runs(business_id, id)
);
CREATE INDEX idx_agent_actions_status ON agent_actions (business_id, status, created_at DESC);

CREATE TABLE agent_action_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  action_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('APPROVED','REJECTED')),
  payload_hash TEXT NOT NULL,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_agent_decisions_action FOREIGN KEY (business_id, action_id) REFERENCES agent_actions(business_id, id)
);
CREATE INDEX idx_agent_decisions_action ON agent_action_decisions (business_id, action_id);

-- What was proposed can never be edited: an edit is a new action.
CREATE FUNCTION prevent_agent_action_rewrite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.business_id, NEW.run_id, NEW.requested_by_user_id, NEW.action_type, NEW.payload, NEW.payload_hash,
         NEW.preview, NEW.amount_paise, NEW.basis_hash, NEW.policy_version, NEW.expires_at)
     IS DISTINCT FROM
     ROW(OLD.business_id, OLD.run_id, OLD.requested_by_user_id, OLD.action_type, OLD.payload, OLD.payload_hash,
         OLD.preview, OLD.amount_paise, OLD.basis_hash, OLD.policy_version, OLD.expires_at) THEN
    RAISE EXCEPTION 'agent action details are immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_prevent_agent_action_rewrite BEFORE UPDATE ON agent_actions
  FOR EACH ROW EXECUTE FUNCTION prevent_agent_action_rewrite();

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'agent_runs', 'agent_run_events', 'agent_tool_calls', 'agent_actions', 'agent_action_decisions'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY p_%I_tenant ON %I USING (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid) WITH CHECK (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)',
      tbl, tbl);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE ON agent_runs, agent_actions TO vyavora_app;
    GRANT SELECT, INSERT, DELETE ON agent_run_events, agent_tool_calls TO vyavora_app;
    GRANT SELECT, INSERT ON agent_action_decisions TO vyavora_app;
  END IF;
END $$;

-- Permissions. Roles that could already use the assistant keep it.
INSERT INTO permissions (code, description) VALUES
  ('agent.use', 'Ask the assistant and prepare actions within your own permissions'),
  ('agent.activity.read', 'View other members'' assistant activity and prepared actions')
ON CONFLICT (code) DO NOTHING;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (business_id, role_id, permission_id)
SELECT rp.business_id, rp.role_id, new_perm.id
FROM role_permissions rp
JOIN permissions old_perm ON old_perm.id = rp.permission_id AND old_perm.code = 'commerce.catalog.read'
JOIN permissions new_perm ON new_perm.code = 'agent.use'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (business_id, role_id, permission_id)
SELECT r.business_id, r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'agent.activity.read'
WHERE r.is_system AND r.name IN ('OWNER', 'MANAGER')
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
