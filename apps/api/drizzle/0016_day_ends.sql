-- The owner's count of the drawer at the end of a day. Closing a day again adds a version; the
-- latest one counts. Nothing is locked: the figures it was closed with show what changed later.
CREATE TABLE day_ends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  day DATE NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  expected_paise BIGINT NOT NULL,
  counted_paise BIGINT NOT NULL CHECK (counted_paise >= 0),
  figures JSONB NOT NULL,
  note TEXT,
  -- Where the difference was recorded; none when the drawer was exact.
  journal_entry_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_day_ends_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_day_ends_biz_day_version UNIQUE (business_id, day, version),
  CONSTRAINT fk_day_ends_biz_journal FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries(business_id, id),
  CONSTRAINT ck_day_ends_journal CHECK ((counted_paise = expected_paise) = (journal_entry_id IS NULL))
);

ALTER TABLE day_ends ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_ends FORCE ROW LEVEL SECURITY;
CREATE POLICY p_day_ends_tenant ON day_ends
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT ON day_ends TO vyavora_app;
  END IF;
END $$;
