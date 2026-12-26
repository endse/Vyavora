-- Collecting dues: which customer is which, how the shop may reach them, and when they promised to pay.

-- --- Who is who ---

-- Nobody has proved a phone number yet, so none may be stored as verified, and two shops' customers
-- must not share one global identity because someone typed the same number.
UPDATE customer_accounts SET verified_phone = NULL WHERE verified_phone IS NOT NULL;

DO $$
DECLARE
  shared RECORD;
  fresh UUID;
BEGIN
  FOR shared IN
    SELECT id FROM (
      SELECT id, row_number() OVER (PARTITION BY customer_account_id ORDER BY created_at, id) AS n
      FROM business_customers WHERE customer_account_id IS NOT NULL
    ) c WHERE n > 1
  LOOP
    INSERT INTO customer_accounts DEFAULT VALUES RETURNING id INTO fresh;
    UPDATE business_customers SET customer_account_id = fresh WHERE id = shared.id;
  END LOOP;
END $$;

-- One way to write phone numbers. Where a shop has the same number twice, only one row can take the
-- new form; the other is left as typed for the owner to put right.
CREATE FUNCTION pg_temp.one_phone(phone TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN typed LIKE '+%' THEN typed
    WHEN length(ltrim(typed, '0')) = 10 THEN '+91' || ltrim(typed, '0')
    ELSE '+' || ltrim(typed, '0')
  END FROM (SELECT regexp_replace(phone, '[^0-9+]', '', 'g') AS typed) t
$$;
UPDATE business_customers c SET phone = pick.phone
FROM (
  SELECT id, pg_temp.one_phone(phone) AS phone,
    row_number() OVER (
      PARTITION BY business_id, pg_temp.one_phone(phone)
      ORDER BY (phone = pg_temp.one_phone(phone)) DESC, created_at, id
    ) AS n
  FROM business_customers WHERE phone IS NOT NULL
) pick
WHERE pick.id = c.id AND pick.n = 1 AND c.phone <> pick.phone;
UPDATE business_suppliers SET phone = pg_temp.one_phone(phone) WHERE phone <> pg_temp.one_phone(phone);

ALTER TABLE business_customers
  ADD COLUMN customer_number INTEGER,
  -- NULL means nothing was agreed.
  ADD COLUMN credit_terms_days INTEGER CHECK (credit_terms_days BETWEEN 0 AND 365);
UPDATE business_customers c SET customer_number = o.n
FROM (SELECT id, row_number() OVER (PARTITION BY business_id ORDER BY created_at, id) AS n FROM business_customers) o
WHERE o.id = c.id;
ALTER TABLE business_customers
  ALTER COLUMN customer_number SET NOT NULL,
  ADD CONSTRAINT ck_business_customers_number CHECK (customer_number > 0),
  ADD CONSTRAINT uq_business_customers_number UNIQUE (business_id, customer_number);

-- The lock makes customers added at the same moment take turns. Customers are never deleted, so no
-- number is used twice.
CREATE FUNCTION give_customer_number() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.customer_number IS DISTINCT FROM OLD.customer_number THEN
      RAISE EXCEPTION 'A customer number never changes';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('customer_number:' || NEW.business_id::text, 0));
  SELECT COALESCE(MAX(customer_number), 0) + 1 INTO NEW.customer_number
  FROM business_customers WHERE business_id = NEW.business_id;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_give_customer_number BEFORE INSERT OR UPDATE OF customer_number ON business_customers
  FOR EACH ROW EXECUTE FUNCTION give_customer_number();

-- --- How the shop may reach them ---

CREATE TABLE customer_notification_preferences (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  reminders_on BOOLEAN NOT NULL DEFAULT FALSE,
  channel_order TEXT[] NOT NULL,
  language TEXT NOT NULL DEFAULT 'EN' CHECK (language IN ('EN', 'HI')),
  updated_by_actor_id UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, customer_id),
  CONSTRAINT fk_customer_preferences_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT ck_customer_preferences_channels CHECK (
    cardinality(channel_order) = 3 AND channel_order @> ARRAY['WHATSAPP', 'SMS', 'EMAIL'])
);

-- Every yes and no is kept. The latest one for a channel counts, and only for the number or address
-- it was given for.
CREATE TABLE customer_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'SMS', 'EMAIL')),
  given BOOLEAN NOT NULL,
  contact TEXT,
  how TEXT CHECK (how IN ('IN_PERSON', 'ON_PHONE', 'IN_WRITING')),
  recorded_by_actor_id UUID NOT NULL,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_customer_consents_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT ck_customer_consents_given CHECK (NOT given OR (contact IS NOT NULL AND how IS NOT NULL))
);
CREATE INDEX idx_customer_consents_latest ON customer_consents (business_id, customer_id, channel, seq DESC);

-- --- When they promised to pay ---

-- The newest row counts; one without a date takes the promise away.
CREATE TABLE customer_promises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  promised_on DATE,
  -- The amount named, or everything owed when the promise was made.
  amount_paise BIGINT CHECK (amount_paise > 0),
  note TEXT,
  created_by_actor_id UUID NOT NULL,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_promises_biz_id UNIQUE (business_id, id),
  CONSTRAINT fk_customer_promises_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT ck_customer_promises_amount CHECK ((promised_on IS NULL) = (amount_paise IS NULL))
);
CREATE INDEX idx_customer_promises_latest ON customer_promises (business_id, customer_id, seq DESC);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_notification_preferences', 'customer_consents', 'customer_promises'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         USING (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)
         WITH CHECK (business_id = NULLIF(current_setting(''app.current_business_id'', true), '''')::uuid)',
      'p_' || t || '_tenant', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE ON customer_notification_preferences TO vyavora_app;
    GRANT SELECT, INSERT ON customer_consents, customer_promises TO vyavora_app;
    -- What was said is never rewritten.
    REVOKE UPDATE, DELETE ON customer_consents, customer_promises FROM vyavora_app;
  END IF;
END $$;

-- The assistant may prepare a promise; a person still approves it.
ALTER TABLE agent_actions DROP CONSTRAINT agent_actions_action_type_check;
ALTER TABLE agent_actions ADD CONSTRAINT agent_actions_action_type_check
  CHECK (action_type IN ('SALE', 'CUSTOMER_RECEIPT', 'EXPENSE', 'PURCHASE_ORDER', 'STOCKTAKE', 'CUSTOMER_PROMISE'));
