-- Cash taken out of the bank for the drawer.

ALTER TABLE money_moves DROP CONSTRAINT money_moves_kind_check;
ALTER TABLE money_moves ADD CONSTRAINT money_moves_kind_check
  CHECK (kind IN ('CASH_TO_BANK', 'BANK_TO_CASH', 'OWNER_TOOK', 'OWNER_ADDED'));
ALTER TABLE money_moves DROP CONSTRAINT ck_money_moves_place;
ALTER TABLE money_moves ADD CONSTRAINT ck_money_moves_place
  CHECK ((kind IN ('CASH_TO_BANK', 'BANK_TO_CASH')) = (place IS NULL));
