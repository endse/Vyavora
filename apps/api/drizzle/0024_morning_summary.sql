-- One push in the morning with everything that waits for the owner.

ALTER TABLE notification_settings ADD COLUMN summary_on BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE morning_summaries (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The last day in India this was looked at. Saved before the push goes, so a day never gets two.
  day DATE NOT NULL,
  -- What was open when they were last told. Only something that is not in here is new. Saved after the push
  -- went, so what a failed one held is told the next day.
  told TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (business_id, user_id)
);

ALTER TABLE morning_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE morning_summaries FORCE ROW LEVEL SECURITY;
CREATE POLICY p_morning_summaries_tenant ON morning_summaries
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

-- Owners whose summary is due now: from the end of their quiet hours, or 8 am without any, and for four hours,
-- so a server that was off all morning does not say it at night. Only those with a phone it can reach.
CREATE FUNCTION owners_due_a_summary(p_now TIMESTAMPTZ) RETURNS TABLE (business_id UUID, user_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH india AS (SELECT (p_now AT TIME ZONE 'Asia/Kolkata')::date AS day, EXTRACT(HOUR FROM p_now AT TIME ZONE 'Asia/Kolkata')::int AS hour)
  SELECT DISTINCT m.business_id, m.user_id
  FROM india
  CROSS JOIN business_memberships m
  JOIN membership_roles mr ON mr.business_id = m.business_id AND mr.membership_id = m.id
  JOIN roles r ON r.business_id = mr.business_id AND r.id = mr.role_id AND r.is_system AND r.name = 'OWNER'
  LEFT JOIN notification_settings s ON s.business_id = m.business_id AND s.user_id = m.user_id
  CROSS JOIN LATERAL (SELECT CASE WHEN s.user_id IS NULL OR s.quiet_from = s.quiet_to THEN 8 ELSE s.quiet_to END AS hour) due
  WHERE m.status = 'ACTIVE' AND COALESCE(s.push_on AND s.summary_on, TRUE)
    AND india.hour >= due.hour AND india.hour < due.hour + 4
    AND EXISTS (SELECT 1 FROM push_devices d JOIN sessions x ON x.refresh_token_family_id = d.sign_in_id AND x.user_id = d.user_id
      WHERE d.user_id = m.user_id AND x.revoked_at IS NULL AND x.rotated_at IS NULL AND x.expires_at > NOW())
    AND NOT EXISTS (SELECT 1 FROM morning_summaries t WHERE t.business_id = m.business_id AND t.user_id = m.user_id AND t.day >= india.day)
$$;

REVOKE ALL ON FUNCTION owners_due_a_summary(TIMESTAMPTZ) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE ON morning_summaries TO vyavora_app;
    REVOKE DELETE ON morning_summaries FROM vyavora_app;
    GRANT EXECUTE ON FUNCTION owners_due_a_summary(TIMESTAMPTZ) TO vyavora_app;
  END IF;
END $$;
