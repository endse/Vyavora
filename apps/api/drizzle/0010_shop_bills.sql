-- 0010_shop_bills.sql
-- What a printed bill needs: the seller's address and phone, and items in the order they were billed.

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS phone TEXT;
-- While a shop still bills from its old system, bills from here must not pass as a second tax invoice.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS bill_trial_copy BOOLEAN NOT NULL DEFAULT TRUE;

-- Older sales never recorded an order, so their lines all keep 0.
ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 0;
