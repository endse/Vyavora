-- The customer's own page behind a code, and messages after a bill or a payment.

-- --- Codes and sign-ins ---

CREATE TABLE customer_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  link_id UUID NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'SMS', 'EMAIL')),
  contact TEXT NOT NULL,
  -- Made with a key only the server has: six digits alone could be guessed from a plain hash.
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0 CHECK (tries BETWEEN 0 AND 5),
  status TEXT NOT NULL DEFAULT 'SENDING' CHECK (status IN ('SENDING', 'SENT', 'FAILED', 'UNKNOWN')),
  expires_at TIMESTAMPTZ NOT NULL,
  -- When it was entered correctly. It then proves that this contact was in the customer's hands.
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_otps_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_customer_otps_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_customer_otps_link FOREIGN KEY (business_id, link_id) REFERENCES payment_links(business_id, id)
);
CREATE INDEX idx_customer_otps_customer ON customer_otps (business_id, customer_id, created_at DESC);

CREATE TABLE customer_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  link_id UUID NOT NULL,
  -- One code opens the page once.
  otp_id UUID NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'SMS', 'EMAIL')),
  contact TEXT NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_customer_sessions_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_customer_sessions_link FOREIGN KEY (business_id, link_id) REFERENCES payment_links(business_id, id),
  CONSTRAINT fk_customer_sessions_otp FOREIGN KEY (business_id, otp_id) REFERENCES customer_otps(business_id, id)
);
CREATE INDEX idx_customer_sessions_customer ON customer_sessions (business_id, customer_id, created_at DESC);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_otps', 'customer_sessions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         USING (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)
         WITH CHECK (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)',
      'p_' || t || '_tenant', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO vyavora_app', t);
      EXECUTE format('REVOKE DELETE ON %I FROM vyavora_app', t);
    END IF;
  END LOOP;
END $$;

-- --- What the customer sets there themselves ---

ALTER TABLE customer_notification_preferences ALTER COLUMN updated_by_actor_id DROP NOT NULL;
ALTER TABLE customer_consents
  DROP CONSTRAINT customer_consents_how_check,
  ADD CONSTRAINT customer_consents_how_check CHECK (how IN ('IN_PERSON', 'ON_PHONE', 'IN_WRITING', 'ON_PAGE')),
  DROP CONSTRAINT ck_customer_consents_recorded,
  -- A yes comes from a person in the shop, or from the customer on their own page.
  ADD CONSTRAINT ck_customer_consents_recorded CHECK (NOT given OR (how = 'ON_PAGE') = (recorded_by_actor_id IS NULL));

-- --- Messages after a bill or a payment ---

ALTER TABLE customer_messages
  ADD COLUMN sale_id UUID,
  ADD COLUMN receipt_document_id UUID,
  ADD CONSTRAINT fk_customer_messages_sale FOREIGN KEY (business_id, sale_id) REFERENCES sales(business_id, id),
  ADD CONSTRAINT fk_customer_messages_receipt FOREIGN KEY (business_id, receipt_document_id) REFERENCES subledger_documents(business_id, id),
  DROP CONSTRAINT customer_messages_kind_check,
  ADD CONSTRAINT customer_messages_kind_check CHECK (kind IN ('REMINDER', 'NOT_RECEIVED', 'BILL', 'PAYMENT')),
  ADD CONSTRAINT ck_customer_messages_about CHECK ((kind = 'BILL') = (sale_id IS NOT NULL) AND (kind = 'PAYMENT') = (receipt_document_id IS NOT NULL));
-- One message for each bill and each payment, whatever crashes or runs twice.
CREATE UNIQUE INDEX uq_customer_messages_sale ON customer_messages (business_id, sale_id) WHERE kind = 'BILL' AND status <> 'FAILED';
CREATE UNIQUE INDEX uq_customer_messages_receipt ON customer_messages (business_id, receipt_document_id) WHERE kind = 'PAYMENT' AND status <> 'FAILED';

CREATE OR REPLACE FUNCTION guard_customer_message() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.business_id, NEW.customer_id, NEW.kind, NEW.started_by, NEW.started_by_actor_id, NEW.day, NEW.channel, NEW.contact, NEW.language, NEW.amount_paise, NEW.text, NEW.link_id, NEW.answer_id, NEW.sale_id, NEW.receipt_document_id, NEW.bills_hash, NEW.created_at)
    IS DISTINCT FROM
    (OLD.id, OLD.business_id, OLD.customer_id, OLD.kind, OLD.started_by, OLD.started_by_actor_id, OLD.day, OLD.channel, OLD.contact, OLD.language, OLD.amount_paise, OLD.text, OLD.link_id, OLD.answer_id, OLD.sale_id, OLD.receipt_document_id, OLD.bills_hash, OLD.created_at)
  THEN
    RAISE EXCEPTION 'What was sent never changes';
  END IF;
  IF OLD.status IN ('FAILED', 'SKIPPED') OR NEW.status IN ('SENDING', 'SKIPPED') THEN
    RAISE EXCEPTION 'This message is finished';
  END IF;
  RETURN NEW;
END $$;

-- Shops that send a message after a bill or a payment.
CREATE FUNCTION shops_with_updates() RETURNS TABLE (business_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.business_id FROM business_policies p
  WHERE p.policy_key = 'customer.reminders' AND p.is_active
    AND 'true' IN (p.config_json ->> 'sendBills', p.config_json ->> 'sendPayments')
  ORDER BY p.business_id
$$;
REVOKE ALL ON FUNCTION shops_with_updates() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT EXECUTE ON FUNCTION shops_with_updates() TO vyavora_app;
  END IF;
END $$;

-- --- The assistant ---

ALTER TABLE agent_actions DROP CONSTRAINT agent_actions_action_type_check;
ALTER TABLE agent_actions ADD CONSTRAINT agent_actions_action_type_check
  CHECK (action_type IN ('SALE', 'CUSTOMER_RECEIPT', 'EXPENSE', 'PURCHASE_ORDER', 'STOCKTAKE', 'CUSTOMER_PROMISE', 'PAYMENT_REQUEST',
    'CUSTOMER_REMINDER', 'REMINDER_PAUSE', 'ANSWER_SETTLEMENT', 'LINKS_OFF'));
