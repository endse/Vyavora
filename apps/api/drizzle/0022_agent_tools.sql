-- The assistant may also prepare goods coming back, a money move and a new selling price.

ALTER TABLE agent_actions DROP CONSTRAINT agent_actions_action_type_check;
ALTER TABLE agent_actions ADD CONSTRAINT agent_actions_action_type_check
  CHECK (action_type IN ('SALE', 'CUSTOMER_RECEIPT', 'EXPENSE', 'PURCHASE_ORDER', 'STOCKTAKE', 'CUSTOMER_PROMISE', 'PAYMENT_REQUEST',
    'CUSTOMER_REMINDER', 'REMINDER_PAUSE', 'ANSWER_SETTLEMENT', 'LINKS_OFF', 'SALES_RETURN', 'MONEY_MOVE', 'PRICE_CHANGE'));
