# 03 — Personas, Roles and End-to-End Journeys

## 1. Personas

### Owner/operator
Needs a trustworthy global overview across businesses, fast voice workflows, clear approvals, collections, stock/procurement insights and control over agent autonomy.

### Cashier/sales staff
Needs fast product search, customer lookup, billing, split tender, receipts and offline-safe capture. Cannot view owner-only financial reports unless granted.

### Accountant
Needs ledgers, tax data, receivables/payables, reconciliation, period close and controlled journal correction.

### Inventory manager
Needs variant/UOM stock, batches/expiry/serials, receipts, stocktake, reorder, cost layers and adjustments.

### Customer
Needs to view only own shop-linked purchases, invoices, payments, balances, order/return state and preferences. **No AI interface.**

### Supplier organization user
Needs assigned purchase orders, quotation, invoice upload, dispatch/delivery, payments and disputes according to role and buyer relationship.

### Delivery person
Needs minimal assigned-delivery details, status updates and configured proof of delivery.

## 2. Common transaction pattern

Every agent-led write MUST follow this shared sequence:

1. **Understand:** Resolve user intent, entity and requested operation.
2. **Scope:** Confirm authenticated actor and business scope from server-side session; never trust a model-provided tenant ID alone.
3. **Retrieve:** Fetch only records allowed by object-level permissions.
4. **Prepare:** Build typed draft/action proposal and show material fields.
5. **Validate:** Domain rules, stock/credit/tax/period constraints, duplicates, limits and current record version.
6. **Policy:** Evaluate autonomy mode, role, thresholds, risk and approval requirements.
7. **Authenticate/approve:** Step-up auth and maker-checker where required.
8. **Execute:** Domain service opens database transaction, locks required rows, posts journals/stock movement, stores idempotency key and outbox event.
9. **Verify:** Read back authoritative result or verify provider confirmation.
10. **Present:** AG-UI updates workspace and reports the verified state. If pending, say pending—not completed.
11. **Audit:** Preserve request, user, tools, policy decisions, approvals, transaction/event IDs and result.

## 3. Journey: owner asks for daily business performance

**Trigger:** “Give me today's sales, collections and profit.”

- Determine current/selected/all business scope.
- Query sales ledger, payment receipts, COGS, expenses and date boundaries.
- Compute financial metrics from deterministic reporting services.
- Produce dashboard components and evidence links.
- Explain distinction between sales booked, money collected, gross profit and net profit.
- Mark any data latency or incomplete reconciliation.

**Acceptance:** Revenue is not described as cash collected; COGS method is FIFO; report lists business scope and time zone/date interval.

## 4. Journey: POS sale with customer credit

- Cashier scans/selects products; variant and UOM are resolved.
- Price engine selects retail/wholesale/customer agreement and calculates discount/tax.
- Customer lookup is optional. Mobile can create/link business customer; no portal account activation is implied.
- Cashier selects split tender/partial payment/credit.
- Server validates stock, price, tax, role and approval threshold.
- Sale posts journal; inventory consumes FIFO cost layers; receipt/payment records post separately.
- Customer ledger and dashboard update through outbox events.
- Offline mode records only locally permitted transaction class and later synchronizes idempotently.

## 5. Journey: supplier invoice and partial receipt

- Staff captures invoice image/PDF or adds manual purchase.
- OCR/LLM extracts vendor, document number, date, tax, lines, quantities and rates into a draft.
- Supplier/product match confidence and discrepancies are shown.
- Goods receipt may be full or partial and is distinct from the supplier invoice.
- Domain validates totals, units, GST treatment, duplicate supplier invoice and stock receipt.
- Authorized approval is collected if policy requires.
- Receipt increases stock and creates FIFO cost layer; supplier invoice/payable is posted as a separate supported event.
- Payment later reduces payable and cash/bank through a separate payment posting.

## 6. Journey: customer claims historic records

- Customer signs up with mobile OTP.
- Server searches exact normalized verified-mobile relationships but does not merge solely by name.
- Ambiguous/recycled/shared-number or conflicting profile cases go to controlled resolution.
- Customer sees connected shops and available records only after safe claim.
- Optional Google identity is linked only after mobile account verification.
- Customer can hide/request disconnection; financial records remain in the business books.

## 7. Journey: customer orders from shop (later phase)

- Shop owner enables catalogue/order features separately; default OFF.
- New products are unpublished unless owner publishes or configures allowed auto-publishing.
- Customer browses only published catalogue and exposed price/availability fields.
- Customer creates order choosing enabled pickup/delivery method.
- Policy determines whether stock reserves on submission, acceptance or manual allocation.
- Shop accepts, rejects or proposes modifications.
- Substitutions/quantity changes require explicit customer acceptance; no auto-accept.
- No response follows configured timeout: reject changed items, hold or cancel.
- Fulfilment and payment events remain separate; final sale/invoice is posted at the correct configured point.

## 8. Journey: outbound supplier procurement (later, compliance-gated)

- Inventory/forecast agent identifies need; owner policy controls proactive preparation.
- Agent queries approved suppliers and compares landed price, terms, reliability and lead time.
- It may contact supplier through approved portal/email/WhatsApp/telephone adapter only after channel-specific legal, consent, provider and business authorization checks.
- On call, agent identifies itself as AI representing named shop; recording only after required disclosure/consent.
- Agent detects language from saved preference and conversation; preserves original transcript and optional translation.
- Negotiation stays within per-supplier limits; unusual terms trigger warm handoff: supplier on hold, private owner/staff briefing, then transfer.
- PO is prepared and confirmed using supplier-specific verbal/digital/both policy.
- Digital acceptance state is not inferred from verbal agreement. Supplier commitment is recorded with evidence/status.
- Payment authority uses separate risk policy. Trust history never overrides changed beneficiary/anomaly/duplicate/high-risk checks.
- Delivery, GRN, supplier invoice and payment remain separate lifecycle events.

## 9. Journey: autonomous payout (future phase)

- Payment request linked to approved PO/invoice and verified beneficiary.
- Deterministic risk engine evaluates supplier verification, relationship history, frequency, amount, beneficiary change, duplicates, invoice/PO match, terms and limits.
- Policy returns blocked, approval required or autonomous within cap.
- Payout provider is called with idempotency key; credentials are protected; webhook signature verified.
- Timeout/ambiguous result enters reconciliation state; do not retry blindly.
- Only verified provider result posts cash/bank settlement and clears payable.

## 10. Journey: warm call handoff

- Escalation rule detects negotiation outside agent's policy or supplier requests human.
- Agent informs supplier and places call on hold using provider-supported warm-transfer mechanism.
- Agent privately calls/alerts owner/authorized staff and provides a concise brief (supplier, order, terms, price, blocker, transcript pointer).
- Human accepts; provider bridges call; AI leaves the live path but preserves event history.
- If no answer: bounded retry, eligible alternate, then callback; supplier is never held indefinitely.
- If transfer fails, agent cannot claim that a human accepted.

## 11. Journey: offline conflict

- Device A and B each record a permitted offline sale with device-local sequence and idempotency ID.
- Both upload signed/authenticated sync envelopes when online.
- Server accepts each legitimate sale once, preserving original event times and received times.
- Inventory becomes negative/short if the combined sales exceed stock.
- System creates reconciliation task and adjustment proposal; no sale is silently deleted or rewritten.

## 12. Journey: cross-business batch operation

- User explicitly selects current/selected/all scope or requests all businesses conversationally.
- Coordinator compiles one plan per business.
- Each plan validates role, policy, record versions and tax/price rules.
- Operation-level policy defines all-or-nothing vs partial execution.
- Independent idempotency and audit IDs are retained per business.
- Result shows successes, failures, pending approvals and compensating actions; successful business records are not silently rolled back because another business failed unless operation policy requires a safe transactional boundary.
