-- 0011_shop_daily_work.sql
-- What the shop's daily screens need: addresses to print on bills, and a note on items to check.

ALTER TABLE business_customers ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE business_suppliers ADD COLUMN IF NOT EXISTS address TEXT;
-- Set when an imported item needs the owner's attention; cleared once it has been checked.
ALTER TABLE products ADD COLUMN IF NOT EXISTS review_note TEXT;
