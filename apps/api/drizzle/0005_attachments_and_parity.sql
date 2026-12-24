-- Migration 0005: Attachments (RustFS S3), Assistant Threads/Messages, User Preferences,
-- and additive parity columns for products, variants, supplier_bills, and sales.

-- 1. Additive parity columns
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS reorder_level NUMERIC(20,6) NOT NULL DEFAULT 5.000000;

ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS reorder_level NUMERIC(20,6);

ALTER TABLE supplier_bills
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'REVIEW'
  CHECK (review_status IN ('REVIEW', 'APPROVED', 'CORRECTION'));

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS description TEXT;

-- 2. Unified document attachments (metadata in PG, binaries in RustFS / S3)
CREATE TABLE IF NOT EXISTS document_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('SALE', 'SUPPLIER_BILL', 'EXPENSE', 'GRN')),
  entity_id UUID NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'document')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  storage_bucket TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  sha256_hex TEXT NOT NULL,
  uploaded_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_document_attachments_biz_id UNIQUE (business_id, id)
);

CREATE INDEX IF NOT EXISTS idx_doc_attachments_entity
  ON document_attachments(business_id, entity_type, entity_id, created_at DESC);

-- 3. Persistent AI Assistant / Voice threads & messages (read-only AG-UI history)
CREATE TABLE IF NOT EXISTS assistant_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'WEB' CHECK (channel IN ('WEB', 'MOBILE', 'VOICE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_assistant_threads_biz_id UNIQUE (business_id, id)
);

CREATE INDEX IF NOT EXISTS idx_assistant_threads_biz_user
  ON assistant_threads(business_id, user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  thread_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'agent')),
  text TEXT NOT NULL,
  component_id TEXT,
  component_payload JSONB,
  activity_steps JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_assistant_messages_biz_thread
    FOREIGN KEY (business_id, thread_id) REFERENCES assistant_threads(business_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_thread_time
  ON assistant_messages(business_id, thread_id, created_at ASC);

-- 4. Business-scoped user preferences (theme, voice language, dashboard arrangement)
CREATE TABLE IF NOT EXISTS user_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  voice_language TEXT NOT NULL DEFAULT 'English (India)',
  dashboard_mode TEXT NOT NULL DEFAULT 'priority' CHECK (dashboard_mode IN ('priority', 'performance', 'operations')),
  keep_voice_context BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_preferences_biz_user UNIQUE (business_id, user_id)
);

-- 5. Enable & FORCE Row Level Security on all 4 new business-scoped tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'document_attachments',
    'assistant_threads',
    'assistant_messages',
    'user_preferences'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid) WITH CHECK (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO vyavora_app', tbl);
  END LOOP;
END
$$;
