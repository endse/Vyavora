-- 0001_foundation_and_accounting.sql
-- Vyavora Phase 1 foundation schema: Identity, Tenancy, Accounting, Platform

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Global identity tables
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  phone TEXT UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL
);

-- Tenant root
CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  gstin TEXT,
  pan TEXT,
  base_currency CHAR(3) NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  fiscal_year_start_month SMALLINT NOT NULL DEFAULT 4,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_businesses_currency_inr CHECK (base_currency = 'INR'),
  CONSTRAINT chk_businesses_fy_start_month CHECK (fiscal_year_start_month >= 1 AND fiscal_year_start_month <= 12)
);

CREATE TABLE IF NOT EXISTS business_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_business_memberships_biz_user UNIQUE (business_id, user_id),
  CONSTRAINT uq_business_memberships_biz_id UNIQUE (business_id, id)
);

CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_roles_biz_name UNIQUE (business_id, name),
  CONSTRAINT uq_roles_biz_id UNIQUE (business_id, id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  role_id UUID NOT NULL,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_role_permissions_biz_role
    FOREIGN KEY (business_id, role_id)
    REFERENCES roles(business_id, id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS membership_roles (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  membership_id UUID NOT NULL,
  role_id UUID NOT NULL,
  PRIMARY KEY (membership_id, role_id),
  CONSTRAINT fk_membership_roles_biz_membership
    FOREIGN KEY (business_id, membership_id)
    REFERENCES business_memberships(business_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_membership_roles_biz_role
    FOREIGN KEY (business_id, role_id)
    REFERENCES roles(business_id, id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS business_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  policy_key TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_business_policies_biz_key_ver UNIQUE (business_id, policy_key, version)
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
  refresh_token_hash TEXT NOT NULL,
  device_info JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mfa_factors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  factor_type TEXT NOT NULL DEFAULT 'TOTP',
  secret_encrypted TEXT NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Accounting core tables
CREATE TABLE IF NOT EXISTS accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  closed_at TIMESTAMPTZ,
  closed_by_actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_accounting_periods_biz_code UNIQUE (business_id, code),
  CONSTRAINT uq_accounting_periods_biz_id UNIQUE (business_id, id),
  CONSTRAINT chk_accounting_periods_status CHECK (status IN ('OPEN', 'CLOSED')),
  CONSTRAINT chk_accounting_periods_dates CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL,
  normal_balance TEXT NOT NULL,
  parent_account_id UUID,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_chart_of_accounts_biz_code UNIQUE (business_id, code),
  CONSTRAINT uq_chart_of_accounts_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_chart_of_accounts_biz_parent
    FOREIGN KEY (business_id, parent_account_id)
    REFERENCES chart_of_accounts(business_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_chart_of_accounts_type
    CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')),
  CONSTRAINT chk_chart_of_accounts_normal_balance
    CHECK (normal_balance IN ('DEBIT', 'CREDIT'))
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  period_id UUID NOT NULL,
  entry_number TEXT NOT NULL,
  entry_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  description TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'MANUAL',
  source_id TEXT,
  reversal_of_entry_id UUID,
  created_by_actor_id UUID NOT NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_journal_entries_biz_number UNIQUE (business_id, entry_number),
  CONSTRAINT uq_journal_entries_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_journal_entries_biz_period
    FOREIGN KEY (business_id, period_id)
    REFERENCES accounting_periods(business_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_journal_entries_biz_reversal
    FOREIGN KEY (business_id, reversal_of_entry_id)
    REFERENCES journal_entries(business_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_journal_entries_status CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  CONSTRAINT chk_journal_entries_currency_inr CHECK (currency = 'INR')
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  journal_entry_id UUID NOT NULL,
  line_number INTEGER NOT NULL,
  account_id UUID NOT NULL,
  debit_paise BIGINT NOT NULL DEFAULT 0,
  credit_paise BIGINT NOT NULL DEFAULT 0,
  memo TEXT,
  quantity NUMERIC(20, 6),
  unit_cost_paise NUMERIC(20, 6),
  tax_rate_percent NUMERIC(7, 4),
  party_type TEXT,
  party_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_journal_lines_biz_entry_line UNIQUE (business_id, journal_entry_id, line_number),
  CONSTRAINT fk_journal_lines_biz_entry
    FOREIGN KEY (business_id, journal_entry_id)
    REFERENCES journal_entries(business_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_journal_lines_biz_account
    FOREIGN KEY (business_id, account_id)
    REFERENCES chart_of_accounts(business_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_journal_lines_line_number_pos CHECK (line_number > 0),
  CONSTRAINT chk_journal_lines_one_sided_positive
    CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);

-- Platform tables: audit, idempotency, transactional outbox
CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  actor_type TEXT NOT NULL,
  actor_id UUID,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'api',
  correlation_id TEXT NOT NULL,
  causation_id TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL DEFAULT 200,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  CONSTRAINT uq_idempotency_keys_biz_actor_key UNIQUE (business_id, actor_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL DEFAULT 1,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  causation_id TEXT,
  payload_json JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_journal_entries_biz_date
  ON journal_entries (business_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_journal_lines_biz_account
  ON journal_lines (business_id, account_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_biz_created
  ON audit_events (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_events_unpublished
  ON outbox_events (created_at)
  WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions (user_id)
  WHERE revoked_at IS NULL;
