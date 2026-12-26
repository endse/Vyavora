-- Reminders to customers, the payment page they open, what customers answer there, and telling the owner.

-- --- Settings that already exist ---

ALTER TABLE customer_notification_preferences
  ADD COLUMN paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN paused_until DATE,
  ADD COLUMN pause_reason TEXT,
  ADD CONSTRAINT ck_customer_preferences_pause CHECK (paused OR (paused_until IS NULL AND pause_reason IS NULL));

-- NULL when the customer replied STOP. Only a person can record a yes.
ALTER TABLE customer_consents ALTER COLUMN recorded_by_actor_id DROP NOT NULL,
  ADD CONSTRAINT ck_customer_consents_recorded CHECK (NOT given OR recorded_by_actor_id IS NOT NULL);

ALTER TABLE customer_promises ALTER COLUMN created_by_actor_id DROP NOT NULL,
  ADD COLUMN set_by TEXT NOT NULL DEFAULT 'SHOP' CHECK (set_by IN ('SHOP', 'CUSTOMER')),
  ADD CONSTRAINT ck_customer_promises_actor CHECK ((set_by = 'SHOP') = (created_by_actor_id IS NOT NULL));

-- --- The private address in each message ---

CREATE TABLE payment_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  -- Whoever reads this table cannot open the pages.
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  switched_off_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payment_links_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_payment_links_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id)
);
CREATE INDEX idx_payment_links_customer ON payment_links (business_id, customer_id) WHERE switched_off_at IS NULL;

-- --- Payment requests made on that page ---

ALTER TABLE payment_requests ALTER COLUMN created_by_actor_id DROP NOT NULL,
  ADD COLUMN link_id UUID,
  ADD CONSTRAINT fk_payment_requests_link FOREIGN KEY (business_id, link_id) REFERENCES payment_links(business_id, id),
  ADD CONSTRAINT ck_payment_requests_maker CHECK ((created_by_actor_id IS NULL) = (link_id IS NOT NULL)),
  DROP CONSTRAINT payment_requests_status_check,
  ADD CONSTRAINT payment_requests_status_check CHECK (status IN ('WAITING', 'SAID_PAID', 'ARRIVED', 'NOT_RECEIVED', 'REPLACED', 'CANCELLED')),
  DROP CONSTRAINT ck_payment_requests_closed,
  ADD CONSTRAINT ck_payment_requests_closed CHECK ((status IN ('WAITING', 'SAID_PAID')) = (closed_at IS NULL));

CREATE OR REPLACE FUNCTION guard_payment_request() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.business_id, NEW.customer_id, NEW.sale_id, NEW.amount_paise, NEW.reference, NEW.provider, NEW.pay_text, NEW.created_by_actor_id, NEW.link_id, NEW.created_at)
    IS DISTINCT FROM
    (OLD.id, OLD.business_id, OLD.customer_id, OLD.sale_id, OLD.amount_paise, OLD.reference, OLD.provider, OLD.pay_text, OLD.created_by_actor_id, OLD.link_id, OLD.created_at)
  THEN
    RAISE EXCEPTION 'What a payment request asked for never changes';
  END IF;
  IF NOT (
    OLD.status = 'WAITING'
    -- They may have paid by a QR that was replaced or cancelled since.
    OR (OLD.status IN ('REPLACED', 'CANCELLED') AND NEW.status IN ('SAID_PAID', 'ARRIVED'))
    OR (OLD.status = 'SAID_PAID' AND NEW.status IN ('ARRIVED', 'NOT_RECEIVED', 'CANCELLED'))
    OR (OLD.status = 'NOT_RECEIVED' AND NEW.status = 'ARRIVED')
  ) THEN
    RAISE EXCEPTION 'This payment request is closed';
  END IF;
  RETURN NEW;
END $$;

-- --- What customers say on that page ---

CREATE TABLE customer_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  link_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('PAID', 'PAID_EARLIER', 'AMOUNT_WRONG')),
  status TEXT NOT NULL DEFAULT 'WAITING'
    CHECK (status IN ('WAITING', 'ARRIVED', 'NOT_RECEIVED', 'ALREADY_RECORDED', 'CORRECTED', 'KEPT')),
  payment_request_id UUID,
  amount_paise BIGINT CHECK (amount_paise > 0),
  paid_on DATE,
  paid_how TEXT CHECK (paid_how IN ('UPI', 'CASH', 'BANK', 'OTHER')),
  upi_reference TEXT CHECK (upi_reference ~ '^[0-9]{12}$'),
  note TEXT,
  promise_id UUID,
  receipt_document_id UUID,
  settled_by_actor_id UUID,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_answers_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_customer_answers_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_customer_answers_link FOREIGN KEY (business_id, link_id) REFERENCES payment_links(business_id, id),
  CONSTRAINT fk_customer_answers_request FOREIGN KEY (business_id, payment_request_id) REFERENCES payment_requests(business_id, id),
  CONSTRAINT fk_customer_answers_promise FOREIGN KEY (business_id, promise_id) REFERENCES customer_promises(business_id, id),
  CONSTRAINT fk_customer_answers_receipt FOREIGN KEY (business_id, receipt_document_id) REFERENCES subledger_documents(business_id, id),
  CONSTRAINT ck_customer_answers_request CHECK ((kind = 'PAID') = (payment_request_id IS NOT NULL)),
  CONSTRAINT ck_customer_answers_arrived CHECK ((status = 'ARRIVED') = (receipt_document_id IS NOT NULL)),
  CONSTRAINT ck_customer_answers_settled CHECK ((status = 'WAITING') = (settled_at IS NULL)),
  CONSTRAINT ck_customer_answers_ways CHECK (
    status = 'WAITING' OR (kind = 'AMOUNT_WRONG') = (status IN ('CORRECTED', 'KEPT')))
);
CREATE UNIQUE INDEX uq_customer_answers_request ON customer_answers (business_id, payment_request_id);
-- Saying the same thing again before it is settled adds nothing.
CREATE UNIQUE INDEX uq_customer_answers_waiting ON customer_answers (business_id, customer_id, kind)
  WHERE status = 'WAITING' AND kind <> 'PAID';
CREATE INDEX idx_customer_answers_customer ON customer_answers (business_id, customer_id, created_at DESC);
CREATE INDEX idx_customer_answers_reference ON customer_answers (business_id, upi_reference) WHERE upi_reference IS NOT NULL;

CREATE FUNCTION guard_customer_answer() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.business_id, NEW.customer_id, NEW.link_id, NEW.kind, NEW.payment_request_id, NEW.amount_paise, NEW.paid_on, NEW.paid_how, NEW.note, NEW.created_at)
    IS DISTINCT FROM
    (OLD.id, OLD.business_id, OLD.customer_id, OLD.link_id, OLD.kind, OLD.payment_request_id, OLD.amount_paise, OLD.paid_on, OLD.paid_how, OLD.note, OLD.created_at)
    OR (OLD.upi_reference IS NOT NULL AND NEW.upi_reference IS DISTINCT FROM OLD.upi_reference)
  THEN
    RAISE EXCEPTION 'What a customer said never changes';
  END IF;
  -- Money called not received may still come, and recorded money is final.
  IF OLD.status <> 'WAITING' AND NOT (OLD.status = 'NOT_RECEIVED' AND NEW.status = 'ARRIVED') THEN
    RAISE EXCEPTION 'This answer is already settled';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_guard_customer_answer BEFORE UPDATE ON customer_answers
  FOR EACH ROW EXECUTE FUNCTION guard_customer_answer();

ALTER TABLE document_attachments ALTER COLUMN uploaded_by_actor_id DROP NOT NULL,
  ADD COLUMN uploaded_by_link_id UUID,
  ADD CONSTRAINT fk_document_attachments_link FOREIGN KEY (business_id, uploaded_by_link_id) REFERENCES payment_links(business_id, id),
  ADD CONSTRAINT ck_document_attachments_uploader CHECK (
    (uploaded_by_actor_id IS NULL) = (uploaded_by_link_id IS NOT NULL)
    AND (uploaded_by_link_id IS NULL OR entity_type = 'PAYMENT_CLAIM')),
  DROP CONSTRAINT document_attachments_entity_type_check,
  ADD CONSTRAINT document_attachments_entity_type_check
    CHECK (entity_type IN ('SALE', 'SUPPLIER_BILL', 'EXPENSE', 'GRN', 'PHOTO_BILL', 'PAYMENT_CLAIM'));
CREATE INDEX idx_document_attachments_proofs ON document_attachments (business_id, sha256_hex) WHERE entity_type = 'PAYMENT_CLAIM';

-- --- Every message, sent or not ---

CREATE TABLE customer_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('REMINDER', 'NOT_RECEIVED')),
  started_by TEXT NOT NULL CHECK (started_by IN ('RULE', 'PERSON')),
  started_by_actor_id UUID,
  day DATE NOT NULL,
  channel TEXT CHECK (channel IN ('WHATSAPP', 'SMS', 'EMAIL')),
  contact TEXT,
  language TEXT CHECK (language IN ('EN', 'HI')),
  amount_paise BIGINT NOT NULL,
  text TEXT,
  link_id UUID,
  answer_id UUID,
  bills_hash TEXT,
  status TEXT NOT NULL CHECK (status IN ('SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'UNKNOWN', 'SKIPPED')),
  reason TEXT,
  provider_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_messages_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_customer_messages_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_customer_messages_link FOREIGN KEY (business_id, link_id) REFERENCES payment_links(business_id, id),
  CONSTRAINT fk_customer_messages_answer FOREIGN KEY (business_id, answer_id) REFERENCES customer_answers(business_id, id),
  CONSTRAINT ck_customer_messages_starter CHECK ((started_by = 'PERSON') = (started_by_actor_id IS NOT NULL)),
  CONSTRAINT ck_customer_messages_sent CHECK (
    status = 'SKIPPED' OR (channel IS NOT NULL AND contact IS NOT NULL AND language IS NOT NULL AND text IS NOT NULL AND link_id IS NOT NULL)),
  CONSTRAINT ck_customer_messages_answer CHECK ((kind = 'NOT_RECEIVED') = (answer_id IS NOT NULL))
);
-- The row is saved before anything is sent, so these two make a second message impossible, whatever
-- crashes or runs twice. Only one that surely did not go may be tried again.
CREATE UNIQUE INDEX uq_customer_messages_reminder ON customer_messages (business_id, customer_id, day)
  WHERE kind = 'REMINDER' AND status NOT IN ('FAILED', 'SKIPPED');
CREATE UNIQUE INDEX uq_customer_messages_answer ON customer_messages (business_id, answer_id)
  WHERE kind = 'NOT_RECEIVED' AND status NOT IN ('FAILED', 'SKIPPED');
CREATE UNIQUE INDEX uq_customer_messages_provider ON customer_messages (channel, provider_id) WHERE provider_id IS NOT NULL;
CREATE INDEX idx_customer_messages_customer ON customer_messages (business_id, customer_id, created_at DESC);
CREATE INDEX idx_customer_messages_sending ON customer_messages (updated_at) WHERE status = 'SENDING';
CREATE INDEX idx_customer_messages_contact ON customer_messages (channel, contact) WHERE status <> 'SKIPPED';

CREATE FUNCTION guard_customer_message() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.business_id, NEW.customer_id, NEW.kind, NEW.started_by, NEW.started_by_actor_id, NEW.day, NEW.channel, NEW.contact, NEW.language, NEW.amount_paise, NEW.text, NEW.link_id, NEW.answer_id, NEW.bills_hash, NEW.created_at)
    IS DISTINCT FROM
    (OLD.id, OLD.business_id, OLD.customer_id, OLD.kind, OLD.started_by, OLD.started_by_actor_id, OLD.day, OLD.channel, OLD.contact, OLD.language, OLD.amount_paise, OLD.text, OLD.link_id, OLD.answer_id, OLD.bills_hash, OLD.created_at)
  THEN
    RAISE EXCEPTION 'What was sent never changes';
  END IF;
  IF OLD.status IN ('FAILED', 'SKIPPED') OR NEW.status IN ('SENDING', 'SKIPPED') THEN
    RAISE EXCEPTION 'This message is finished';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_guard_customer_message BEFORE UPDATE ON customer_messages
  FOR EACH ROW EXECUTE FUNCTION guard_customer_message();

-- --- Telling the owner ---

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ANSWER', 'WILL_PAY')),
  customer_id UUID NOT NULL,
  answer_id UUID,
  promise_id UUID,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  -- NONE: in the app only. DROPPED: settled, or switched off, before it went.
  push_status TEXT NOT NULL DEFAULT 'NONE' CHECK (push_status IN ('NONE', 'WAITING', 'SENDING', 'SENT', 'FAILED', 'DROPPED')),
  push_at TIMESTAMPTZ,
  push_quiet BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_notifications_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_notifications_answer FOREIGN KEY (business_id, answer_id) REFERENCES customer_answers(business_id, id),
  CONSTRAINT fk_notifications_promise FOREIGN KEY (business_id, promise_id) REFERENCES customer_promises(business_id, id),
  CONSTRAINT ck_notifications_about CHECK ((kind = 'ANSWER') = (answer_id IS NOT NULL) AND (kind = 'WILL_PAY') = (promise_id IS NOT NULL)),
  CONSTRAINT ck_notifications_push CHECK (push_status <> 'WAITING' OR push_at IS NOT NULL),
  -- One event tells one person once.
  CONSTRAINT uq_notifications_answer UNIQUE (business_id, user_id, answer_id),
  CONSTRAINT uq_notifications_promise UNIQUE (business_id, user_id, promise_id)
);
CREATE INDEX idx_notifications_user ON notifications (business_id, user_id, created_at DESC);
CREATE INDEX idx_notifications_push ON notifications (push_at) WHERE push_status = 'WAITING';

CREATE TABLE notification_settings (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  push_on BOOLEAN NOT NULL,
  quiet_from INTEGER NOT NULL CHECK (quiet_from BETWEEN 0 AND 23),
  quiet_to INTEGER NOT NULL CHECK (quiet_to BETWEEN 0 AND 23),
  PRIMARY KEY (business_id, user_id)
);

-- Belongs to a sign-in like `sessions`, not to a shop. A sign-in gets a new session row at every refresh, so
-- it is kept by the family of those rows. Signing out ends the last one, and with it the pushes.
CREATE TABLE push_devices (
  sign_in_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('ANDROID')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_push_devices_user ON push_devices (user_id);

-- --- Each shop sees only its own ---

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['payment_links', 'customer_answers', 'customer_messages', 'notifications', 'notification_settings'] LOOP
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
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON push_devices TO vyavora_app;
  END IF;
END $$;

-- --- The few questions that cannot start from one shop ---

-- Which shop and customer a payment page belongs to. Nothing for a link that ended.
CREATE FUNCTION find_payment_link(p_token_hash TEXT)
RETURNS TABLE (business_id UUID, link_id UUID, customer_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.business_id, l.id, l.customer_id FROM payment_links l
  WHERE l.token_hash = p_token_hash AND l.switched_off_at IS NULL AND l.expires_at > NOW()
$$;

-- Shops whose automatic reminders are on.
CREATE FUNCTION shops_with_reminders() RETURNS TABLE (business_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.business_id FROM business_policies p
  WHERE p.policy_key = 'customer.reminders' AND p.is_active AND p.config_json ->> 'on' = 'true'
  ORDER BY p.business_id
$$;

-- A message whose sending was cut off may or may not have gone, so it is never sent again.
CREATE FUNCTION give_up_on_stuck_messages() RETURNS INTEGER
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH stuck AS (
    UPDATE customer_messages SET status = 'UNKNOWN', reason = 'The server stopped while sending', updated_at = NOW()
    WHERE status = 'SENDING' AND updated_at < NOW() - INTERVAL '10 minutes' RETURNING 1
  ) SELECT COUNT(*)::int FROM stuck
$$;

-- Which message a delivery update is about.
CREATE FUNCTION find_customer_message(p_channel TEXT, p_provider_id TEXT)
RETURNS TABLE (business_id UUID, message_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.business_id, m.id FROM customer_messages m WHERE m.channel = p_channel AND m.provider_id = p_provider_id
$$;

-- Whom a STOP reply is from: every customer this server wrote to at that number.
CREATE FUNCTION find_messaged_customers(p_channel TEXT, p_contact TEXT)
RETURNS TABLE (business_id UUID, customer_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT m.business_id, m.customer_id FROM customer_messages m
  WHERE m.channel = p_channel AND m.contact = p_contact AND m.status <> 'SKIPPED'
$$;

-- Shops with a push whose time has come.
CREATE FUNCTION shops_with_waiting_pushes() RETURNS TABLE (business_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT n.business_id FROM notifications n WHERE n.push_status = 'WAITING' AND n.push_at <= NOW()
$$;

REVOKE ALL ON FUNCTION find_payment_link(TEXT), shops_with_reminders(), give_up_on_stuck_messages(),
  find_customer_message(TEXT, TEXT), find_messaged_customers(TEXT, TEXT), shops_with_waiting_pushes() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT EXECUTE ON FUNCTION find_payment_link(TEXT), shops_with_reminders(), give_up_on_stuck_messages(),
      find_customer_message(TEXT, TEXT), find_messaged_customers(TEXT, TEXT), shops_with_waiting_pushes() TO vyavora_app;
  END IF;
END $$;

-- --- Permissions and the assistant ---

INSERT INTO permissions (code, description) VALUES
  ('commerce.messages.read', 'View reminders sent to customers and the rules for them'),
  ('commerce.messages.send', 'Send, pause and switch off reminders to customers')
ON CONFLICT (code) DO NOTHING;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (business_id, role_id, permission_id)
SELECT r.business_id, r.id, p.id FROM roles r
JOIN permissions p ON p.code IN ('commerce.messages.read', 'commerce.messages.send')
WHERE r.is_system AND r.name IN ('OWNER', 'MANAGER')
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE agent_actions DROP CONSTRAINT agent_actions_action_type_check;
ALTER TABLE agent_actions ADD CONSTRAINT agent_actions_action_type_check
  CHECK (action_type IN ('SALE', 'CUSTOMER_RECEIPT', 'EXPENSE', 'PURCHASE_ORDER', 'STOCKTAKE', 'CUSTOMER_PROMISE', 'PAYMENT_REQUEST',
    'CUSTOMER_REMINDER', 'REMINDER_PAUSE', 'ANSWER_SETTLEMENT'));
