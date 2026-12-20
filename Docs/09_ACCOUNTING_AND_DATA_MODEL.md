# 09 — Accounting and Data Model Specification

## 1. Accounting invariants

1. Each business owns a separate legal/tax context and double-entry ledger.
2. Accrual accounting is the source of truth; cash-basis views are derived from actual money movements.
3. Every posted journal has equal debits and credits in INR.
4. Posted journal entries/lines are immutable; corrections use reversals and adjustment journals.
5. A customer/supplier balance is derived from posted ledger/subledger entries, not an editable balance field.
6. Sales, invoices, payments, receipts, inventory movements, goods receipts and supplier bills are distinct but linked records.
7. External payment success must be verified before clearing receivable/payable.
8. Every mutation has actor, business, source, idempotency key, timestamp and audit provenance.
9. Currency is INR only for the initial product; use paise/exact decimal storage.
10. No LLM-generated arithmetic is authoritative. The domain/accounting service calculates and validates.

## 2. Monetary and quantity types

Recommended storage:
- Monetary values: `BIGINT amount_paise` where all amounts are whole paise; alternatively `NUMERIC(19,2)` where sub-paise precision is not required. Select one convention consistently.
- Tax/percentage/rates: `NUMERIC` with declared precision and effective dates.
- Quantities/conversions/cost rates: `NUMERIC(20,6)` or a domain-appropriate precision; do not use binary float.
- Currency code: `INR` fixed for MVP, persisted for explicitness.
- All date-time values stored as UTC `timestamptz`, render in business timezone; business timezone is required in profile.

## 3. Entity model (conceptual)

### Identity and tenancy
- `users`
- `user_auth_identities`
- `sessions`, `devices`, `mfa_factors`
- `businesses` (legal name, display name, PAN/GST profile references, timezone, base currency)
- `business_memberships` (user, business, status)
- `roles`, `permissions`, `role_permissions`, `membership_roles`
- `business_policies` and policy versions

### Customer identity and relationship
- `customer_accounts` (global UUID, identity state)
- `customer_auth_providers` (verified phone, linked Google subject, provider metadata)
- `customer_profiles` (optional shared profile attributes/consent)
- `business_customers` (business ID, customer account ID nullable before claim, shop-side name/phone, status)
- `customer_consents`, `customer_notification_preferences`

### Supplier identity and relationship
- `supplier_accounts` (global UUID, organization identity)
- `supplier_profiles`, `supplier_users`, `supplier_auth_providers`
- `business_suppliers` (supplier to business relationship)
- `supplier_commercial_terms` (price/credit/lead-time agreement with effective dates)
- `supplier_beneficiaries` (verified payout destinations; protected/encrypted or provider token reference)
- `supplier_risk_assessments` and `supplier_trust_policy`

### Catalogue, pricing and inventory
- `products`, `product_variants`, `product_attributes`
- `units_of_measure`, `uom_conversions`
- `product_barcodes`, `product_business_settings`
- `price_lists`, `price_list_items`, `discount_rules`, `customer_price_agreements`
- `inventory_movements` (append-only stock event)
- `inventory_balances` (projection, rebuildable)
- `inventory_cost_layers` (FIFO layers)
- `inventory_cost_layer_consumptions` (link issue to cost layer)
- `inventory_batches` (lot/expiry), `serial_numbers`
- `stocktakes`, `stocktake_lines`, `stock_adjustment_requests`
- `repacking_jobs`

### Sales, purchasing and expenses
- `sales`, `sale_lines`, `sales_invoices`, `credit_notes`
- `orders` (future portal), `order_revisions`, `order_lines`, `stock_reservations`
- `payments`, `payment_allocations`, `refunds`, `refund_allocations`
- `purchases`, `purchase_lines`, `purchase_orders`, `po_lines`
- `goods_receipts`, `goods_receipt_lines`
- `supplier_bills`, `supplier_bill_lines`, `supplier_returns`, `debit_notes`
- `expenses`, `expense_attachments`, `expense_categories`
- `cash_accounts`, `bank_accounts`, `bank_transactions`, `reconciliation_sessions`, `reconciliation_matches`

### Accounting and tax
- `chart_of_accounts`
- `journal_entries`, `journal_lines`
- `accounting_periods`, `period_close_runs`, `period_reopen_requests`
- `tax_profiles`, `tax_codes`, `tax_rate_versions`, `invoice_tax_lines`
- `ar_documents`, `ap_documents` or domain subledger views/projections
- `audit_events`, `idempotency_keys`, `outbox_events`

### Agent, task and UI
- `agent_sessions`, `agent_messages` (retention-controlled)
- `agent_tasks`, `agent_task_checkpoints`, `agent_tool_invocations`
- `agent_memories` (scope/provenance/expiry/approval)
- `approval_requests`, `approval_decisions`
- `agent_action_records`
- `workspaces`, `workspace_layouts`, `workspace_instances`
- `component_registry`, `component_versions`, `component_permissions`

## 4. Core accounting flows

### 4.1 Credit sale
Example: taxable sale total ₹1,180; cost of goods sold ₹700; no immediate payment.

Illustrative journal:
- Dr Accounts Receivable ₹1,180
- Cr Sales Revenue ₹1,000
- Cr Output GST Payable ₹180

COGS journal:
- Dr Cost of Goods Sold ₹700
- Cr Inventory ₹700

A later customer receipt of ₹500:
- Dr Cash/Bank/Payment Clearing ₹500
- Cr Accounts Receivable ₹500 (or cash receipt clearing then allocation according to payment confirmation design)

Outstanding receivable after receipt = ₹680, derived from subledger/journals.

### 4.2 Customer overpayment
If customer pays ₹1,500 against ₹1,000 outstanding, allocate ₹1,000 to receivable; ₹500 remains customer advance:
- Dr Cash/Bank ₹1,500
- Cr Accounts Receivable ₹1,000
- Cr Customer Advances/Contract Liability ₹500

Future invoice allocation debits customer advances and credits receivables. It is not revenue until recognized against a valid sale.

### 4.3 Purchase on supplier credit
For inventory receipt and accepted supplier bill, accounting treatment depends on receipt/invoice recognition policy and applicable tax rules. A typical recognized inventory purchase may be:
- Dr Inventory/Inventory Received Not Invoiced (depending on GRNI design)
- Dr Eligible Input GST Credit (only when legally eligible/recognized)
- Cr Accounts Payable

Do not assume every purchase invoice creates stock immediately. GRN and invoice are separate; define GRNI clearing and mismatch workflow during accounting schema design.

### 4.4 Supplier payment
- Dr Accounts Payable
- Cr Bank/Cash
Payment service posts only after verified payment/provider settlement rules; payment initiation and successful settlement are different states.

### 4.5 Expense
Expense invoice/obligation is accrued separately from cash settlement. If paid immediately, Dr Expense/eligible ITC, Cr Cash/Bank; if unpaid, Cr AP/expense payable. Tax deductibility and ITC eligibility require applicable rule configuration and professional review.

## 5. FIFO costing

- Each stock receipt creates one or more cost layers keyed to product/variant/batch/UOM and receipt source.
- Sale/issue consumes available layers in FIFO receipt order. For batch-tracked physical picking, FEFO may choose which batch is picked; accounting FIFO cost-layer consumption remains a distinct policy question.
- Record layer quantity remaining and unit cost in paise/base UOM.
- Repackaging transfers quantity/cost between package/base stock with conversion and variance audit.
- Purchase return reverses the appropriate remaining/original layer where traceable; sale return restores stock cost based on original sale layer when traceable.
- Negative stock policy is an open choice. If offline conflicts produce a deficit, preserve sale and create shortage/reconciliation record; do not invent cost silently.

## 6. Journal posting transaction

Every posting service should use a single PostgreSQL transaction for:
1. Verify business scope, actor and domain object state/version.
2. Validate accounts, period open, tax/discount and balance invariants.
3. Acquire row/advisory locks or use optimistic version checks for contested resources.
4. Insert idempotency record/command result.
5. Insert journal header and balanced lines.
6. Insert inventory movement and layer consumption where applicable.
7. Update rebuildable projections/balances.
8. Insert audit and transactional outbox event.
9. Commit atomically.

For complex workflows spanning external payment providers, never hold a DB transaction open over a network request. Use an explicit pending state and saga/reconciliation steps.

## 7. Example constraints

- Unique `(business_id, document_type, normalized_document_number, supplier_id)` where suitable to detect duplicate supplier bills; allow controlled exceptions.
- Unique provider webhook event ID per provider/account.
- Unique idempotency `(business_id, actor_id, idempotency_key)` for commands.
- Journal line FK ensures account belongs to same business.
- Posted journal line records immutable with DB permission/trigger safeguards.
- One active policy version where needed; retain old versions.
- External beneficiary changes require verification and risk escalation.

## 8. Derived projections

For scale and UX, build read models for dashboard, AR/AP ageing, product sales, stock balances, FIFO valuation, supplier metrics and analytics. Each projection must identify source ledger sequence/time and be rebuildable. Stale projections display data freshness; they never become financial source of truth.

## 9. Data model open decisions

- Final chart of accounts and inventory/GRNI/COGS design with practicing accountant.
- Exact GST treatment and tax invoice numbering/branch/legal entity rules.
- Negative stock and backdated transaction policy.
- Payment clearing/settlement accounting for gateways and UPI.
- Fiscal-year default and statutory retention configuration.
- Whether amount storage is `BIGINT paise` or `NUMERIC(19,2)`; keep one canonical choice across APIs/database.
