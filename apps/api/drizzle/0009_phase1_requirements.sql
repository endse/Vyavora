-- 0009_phase1_requirements.sql
-- Advance refunds, one stored form per mobile number, and sign-in alerts.

-- 1. A refund consumes a customer advance and pays it back out.
ALTER TABLE subledger_documents DROP CONSTRAINT IF EXISTS subledger_documents_doc_type_check;
ALTER TABLE subledger_documents ADD CONSTRAINT subledger_documents_doc_type_check
  CHECK (doc_type IN ('INVOICE', 'BILL', 'RECEIPT', 'PAYMENT', 'ADVANCE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REFUND'));

-- 2. Sign-in looks numbers up as +91XXXXXXXXXX. Numbers two accounts would then share are left
--    as they are: those accounts keep signing in by email.
WITH normalised AS (
  SELECT id, '+91' || RIGHT(REGEXP_REPLACE(phone, '\D', '', 'g'), 10) AS phone
  FROM users
  WHERE REGEXP_REPLACE(phone, '[\s().-]', '', 'g') ~ '^(\+?91|0)?[6-9][0-9]{9}$'
), usable AS (
  SELECT id, phone, COUNT(*) OVER (PARTITION BY phone) AS sharing FROM normalised
)
UPDATE users u SET phone = n.phone
FROM usable n
WHERE n.id = u.id AND n.sharing = 1 AND u.phone <> n.phone;

-- 3. Alerts belong to a person, not a business, so like sessions they carry no tenant.
CREATE TABLE IF NOT EXISTS security_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('NEW_DEVICE_LOGIN', 'ACCOUNT_LOCKED', 'SESSION_TOKEN_REUSED', 'MFA_DISABLED')),
  device_info JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_security_alerts_user ON security_alerts (user_id, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    REVOKE ALL ON security_alerts FROM vyavora_app;
    GRANT SELECT, INSERT, UPDATE ON security_alerts TO vyavora_app;
  END IF;
END $$;
