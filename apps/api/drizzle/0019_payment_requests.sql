-- UPI QRs with a fixed amount: the shop's own UPI ID, and every payment asked for by QR.

ALTER TABLE businesses
  ADD COLUMN upi_id TEXT,
  ADD COLUMN upi_name TEXT,
  -- Four digits from the shop's bank. NULL when its own QR has none.
  ADD COLUMN upi_merchant_code TEXT CHECK (upi_merchant_code ~ '^[0-9]{4}$'),
  -- When a real payment to this ID arrived. No QR is made before that.
  ADD COLUMN upi_checked_at TIMESTAMPTZ,
  ADD CONSTRAINT ck_businesses_upi CHECK (
    (upi_id IS NULL) = (upi_name IS NULL)
    AND (upi_id IS NOT NULL OR (upi_merchant_code IS NULL AND upi_checked_at IS NULL)));

CREATE TABLE payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL,
  sale_id UUID,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  reference TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'OWN_UPI' CHECK (provider IN ('OWN_UPI')),
  -- Exactly what the QR said, whatever the shop's UPI ID becomes later.
  pay_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'ARRIVED', 'NOT_RECEIVED', 'REPLACED', 'CANCELLED')),
  -- The payment that closed it.
  receipt_document_id UUID,
  created_by_actor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  CONSTRAINT uq_payment_requests_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_payment_requests_receipt UNIQUE (business_id, receipt_document_id),
  CONSTRAINT fk_payment_requests_customer FOREIGN KEY (business_id, customer_id) REFERENCES business_customers(business_id, id),
  CONSTRAINT fk_payment_requests_sale FOREIGN KEY (business_id, sale_id) REFERENCES sales(business_id, id),
  CONSTRAINT fk_payment_requests_receipt FOREIGN KEY (business_id, receipt_document_id) REFERENCES subledger_documents(business_id, id),
  CONSTRAINT ck_payment_requests_arrived CHECK ((status = 'ARRIVED') = (receipt_document_id IS NOT NULL)),
  CONSTRAINT ck_payment_requests_closed CHECK ((status = 'WAITING') = (closed_at IS NULL))
);
-- A customer is asked for one amount at a time.
CREATE UNIQUE INDEX uq_payment_requests_waiting ON payment_requests (business_id, customer_id) WHERE status = 'WAITING';
CREATE INDEX idx_payment_requests_recent ON payment_requests (business_id, created_at DESC);

-- The QR is already in the customer's hands, so what it asked for never changes. Money may still
-- arrive on one that was closed, but recorded money is final.
CREATE FUNCTION guard_payment_request() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.business_id, NEW.customer_id, NEW.sale_id, NEW.amount_paise, NEW.reference, NEW.provider, NEW.pay_text, NEW.created_by_actor_id, NEW.created_at)
    IS DISTINCT FROM
    (OLD.id, OLD.business_id, OLD.customer_id, OLD.sale_id, OLD.amount_paise, OLD.reference, OLD.provider, OLD.pay_text, OLD.created_by_actor_id, OLD.created_at)
  THEN
    RAISE EXCEPTION 'What a payment request asked for never changes';
  END IF;
  IF OLD.status = 'ARRIVED' OR (OLD.status <> 'WAITING' AND NEW.status <> 'ARRIVED') THEN
    RAISE EXCEPTION 'This payment request is closed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_guard_payment_request BEFORE UPDATE ON payment_requests
  FOR EACH ROW EXECUTE FUNCTION guard_payment_request();

ALTER TABLE payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY p_payment_requests_tenant ON payment_requests
  USING (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid)
  WITH CHECK (business_id = NULLIF(current_setting('app.current_business_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    GRANT SELECT, INSERT, UPDATE ON payment_requests TO vyavora_app;
    REVOKE DELETE ON payment_requests FROM vyavora_app;
  END IF;
END $$;

-- The assistant may prepare a QR; a person still approves it.
ALTER TABLE agent_actions DROP CONSTRAINT agent_actions_action_type_check;
ALTER TABLE agent_actions ADD CONSTRAINT agent_actions_action_type_check
  CHECK (action_type IN ('SALE', 'CUSTOMER_RECEIPT', 'EXPENSE', 'PURCHASE_ORDER', 'STOCKTAKE', 'CUSTOMER_PROMISE', 'PAYMENT_REQUEST'));
