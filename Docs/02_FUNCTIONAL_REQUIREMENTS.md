# 02 — Functional Requirements Specification (FRS)

This document defines externally observable system behaviour. IDs are stable references for backlog/test traceability.

## 1. Identity, tenant and business context

- **FR-IDENT-001**: The platform MUST support one owner identity linked to multiple independent businesses.
- **FR-IDENT-002**: Each business MUST have a unique immutable ID and independent legal/tax profile, chart of accounts, journals, product catalogue, inventory, staff, suppliers, customer relationships and policies.
- **FR-IDENT-003**: Every request, background job, stored object and agent task MUST carry a server-validated business scope.
- **FR-IDENT-004**: Owner scope MUST support current business, explicitly selected businesses and all authorized businesses.
- **FR-IDENT-005**: Staff MUST only access businesses and objects permitted by their assignments and roles.
- **FR-IDENT-006**: Cross-business analytics MUST label contributing businesses and MUST NOT combine underlying ledgers.
- **FR-IDENT-007**: Cross-business writes MUST create separate business-scoped execution plans and approval/evidence records.

## 2. Authentication and access control

- **FR-AUTH-001**: Business users MUST support mobile/email identity and configurable MFA.
- **FR-AUTH-002**: System MUST support session/device listing, revocation, login alerts and suspicious access controls.
- **FR-AUTH-003**: Sensitive actions MUST trigger step-up authentication based on risk policy.
- **FR-AUTH-004**: RBAC MUST support predefined and custom roles, scoped to a business.
- **FR-AUTH-005**: Permissions MUST distinguish view/create/edit/approve/delete/export where relevant.
- **FR-AUTH-006**: AI tool execution MUST inherit the initiating user's effective permissions and cannot elevate them.
- **FR-AUTH-007**: Approval separation-of-duties rules MUST prevent self-approval where configured.

## 3. Customer and supplier identity

- **FR-REL-001**: Customer and supplier global identities MUST use immutable UUIDs.
- **FR-REL-002**: Business-specific customer/supplier relationship records MUST hold commercial data and ledgers; global identity does not merge business records.
- **FR-REL-003**: New customer records may be created from a mobile number at checkout; portal activation requires OTP verification.
- **FR-REL-004**: Customer Google account linking MUST occur only after verifying the mobile-based identity.
- **FR-REL-005**: Customer historical records MUST be linked only after safe verified identity claim and ambiguity checks.
- **FR-REL-006**: Recycled/shared number conflicts MUST be escalated; name-only merging is prohibited.
- **FR-REL-007**: Hiding or disconnecting a portal relationship MUST NOT delete accounting records.
- **FR-REL-008**: Supplier orgs MUST support multiple individual users and business-scoped RBAC.

## 4. Sales and POS

- **FR-SALES-001**: POS MUST support product search, SKU/barcode scan, variants, quantities and configured UOM.
- **FR-SALES-002**: POS MUST support retail/wholesale/customer-specific price lists, discounts and approval thresholds.
- **FR-SALES-003**: Customer association MUST be optional; anonymous walk-in sales are supported.
- **FR-SALES-004**: Cashier may search/link/create a customer via mobile number without activating portal access.
- **FR-SALES-005**: Sale, invoice, receipt and payment MUST be distinct but linked domain records/events.
- **FR-SALES-006**: Checkout MUST support cash, UPI, card, bank transfer and customer credit where enabled, including split tender and partial payment.
- **FR-SALES-007**: Sales posting MUST invoke inventory movements and FIFO COGS calculations via domain services.
- **FR-SALES-008**: Discount authorization and tax calculations MUST be deterministic and server-side.
- **FR-SALES-009**: Reversal/return MUST create linked credit/refund/stock events, not erase the original sale.

## 5. Customer receivables and payments

- **FR-AR-001**: Customer balance MUST be derived from posted journals/subledger, not a manually editable balance field.
- **FR-AR-002**: Receipt allocation MUST support invoice-specific, oldest-first and unallocated account receipt.
- **FR-AR-003**: Excess receipts MUST create customer advance liability/credit, not revenue.
- **FR-AR-004**: Advance may be allocated to later invoices or refunded through controlled workflow.
- **FR-AR-005**: Offline payment proof MUST remain pending until authorized staff verification.
- **FR-AR-006**: Online payments MUST be confirmed server-side through provider response/webhook and reconciliation.
- **FR-AR-007**: Reminder task MUST stop on confirmed payment or dispute and obey consent/frequency/quiet-hour policy.

## 6. Product and inventory

- **FR-INV-001**: Product supports variants, attributes, SKU/barcode, purchase/selling UOM and conversion definitions.
- **FR-INV-002**: Stock mode may be base-unit, packaging-level or hybrid per product.
- **FR-INV-003**: Inventory MUST support one initial location per business.
- **FR-INV-004**: All stock changes MUST be represented as immutable movement events with source references.
- **FR-INV-005**: FIFO cost layers MUST be created on eligible receipts and consumed on issue/sale.
- **FR-INV-006**: Physical allocation policy MUST support FIFO/FEFO/manual per product; FEFO is default for expiry-controlled stock.
- **FR-INV-007**: Product may enable batch, expiry and/or serial tracking.
- **FR-INV-008**: Expired stock MUST be blocked by default; authorized override requires reason and audit.
- **FR-INV-009**: Repacking MUST atomically decrease source packaging/bulk and increase resulting package stock; variance is recorded.
- **FR-INV-010**: Stocktakes MUST support blind count, partial count, barcode, batch/serial checks, recount and approval.
- **FR-INV-011**: Inventory adjustments MUST create stock movement and corresponding accounting treatment.
- **FR-INV-012**: Offline duplicate/concurrent sales MUST preserve legitimate transactions and create reconciliation/shortage cases; no silent deletion.

## 7. Procurement and suppliers

- **FR-PROC-001**: Purchase order, goods receipt, supplier invoice and supplier payment MUST be separate records/states.
- **FR-PROC-002**: Purchase entry MUST support manual capture and invoice attachment/OCR draft.
- **FR-PROC-003**: Goods receipt MUST support partial receipt and discrepancies.
- **FR-PROC-004**: Supplier credit terms, payable due dates, limits and price agreements MUST be business-specific.
- **FR-PROC-005**: Supplier statements, payment allocation, advances, returns and debit/credit adjustments MUST be supported.
- **FR-PROC-006**: Purchase order acceptance method MUST be configurable per supplier: verbal, digital, or both; evidence/status is explicit.
- **FR-PROC-007**: Autonomous supplier ordering is later phase and requires a supplier-specific autonomy policy.
- **FR-PROC-008**: Outbound supplier calls/Messaging MUST use approved providers, consent/disclosure, regulatory checks, and handoff controls.

## 8. Expenses and reconciliation

- **FR-EXP-001**: Expense record MUST include business, date, amount, category, tax treatment, vendor, payment state and optional attachment.
- **FR-EXP-002**: Recurring and approval features may be phased, but data model must support them.
- **FR-EXP-003**: OCR/AI categorization is advisory; duplicates are flagged, not silently discarded.
- **FR-REC-001**: Bank/payment statement imports MUST be staged before reconciliation.
- **FR-REC-002**: System MUST support match suggestions, split/partial matches, unmatched queue and approved adjustments.
- **FR-REC-003**: Duplicate imported transactions MUST be detected idempotently.
- **FR-REC-004**: Account Aggregator is consent-based data access; it MUST NOT be treated as permission to initiate transfers.

## 9. Accounting, GST and period close

- **FR-ACC-001**: Each business MUST use its own accrual double-entry journal.
- **FR-ACC-002**: Posting MUST enforce debit=credit and valid account/business ownership.
- **FR-ACC-003**: Posted journal lines are immutable; corrections use reversal/adjustment entries.
- **FR-ACC-004**: Monetary amounts MUST use integer paise or exact numeric values, never floating-point.
- **FR-ACC-005**: Cash-basis reports MUST be derived from cash/bank movements while accrual books remain source of truth.
- **FR-ACC-006**: System MUST support trial balance, GL, P&L, balance sheet, cash flow, AR/AP ageing and inventory valuation reports.
- **FR-GST-001**: Initial tax foundation MUST support GST profile, HSN/SAC, CGST/SGST/IGST, effective-dated rate/configuration and registers.
- **FR-GST-002**: GSTR filing, IRN and e-way bill integrations are later scope; current legal applicability MUST be checked at launch.
- **FR-CLOSE-001**: Financial periods can be closed/locked by authorized roles.
- **FR-CLOSE-002**: Reopening requires permission, reason and audit event.
- **FR-CLOSE-003**: Pre-close checks include bank/cash, inventory, AR/AP, tax and unresolved suspense items.

## 10. Agent and generative UI

- **FR-AI-001**: Business agent supports text, voice and image/document input.
- **FR-AI-002**: Agent may call only typed, registered tools with JSON schema validation.
- **FR-AI-003**: Model MUST NOT have direct SQL/database credentials.
- **FR-AI-004**: Tool execution MUST use current business scope, user identity, permissions, policy, idempotency and domain services.
- **FR-AI-005**: New business default autonomy is monitor/recommend/prepare; autonomous actions require explicit enablement.
- **FR-AI-006**: Specialist agents are logical roles initially sharing a local model runtime; concurrency is bounded.
- **FR-AI-007**: Durable background tasks MUST persist checkpoints, retries, status and cancellation independently of UI connection.
- **FR-AI-008**: Memory MUST be scoped by business/supplier/user/session with retention/inspect/delete controls.
- **FR-AI-009**: AI insight MUST link to supporting source data and distinguish actual/estimate/forecast.
- **FR-UI-001**: Agent may select only approved versioned component IDs from registry.
- **FR-UI-002**: Component schemas, permission requirements and dependencies MUST be validated before loading.
- **FR-UI-003**: Components MUST not execute arbitrary LLM-generated code.
- **FR-UI-004**: Web React and Android Compose renderers share contracts, not necessarily view implementations.

## 11. Native Android and voice

- **FR-AND-001**: Android is native Kotlin/Compose.
- **FR-AND-002**: Active full-duplex session may continue after explicit user start while app is backgrounded, subject to compliant microphone FGS requirements.
- **FR-AND-003**: Wake-word/default assistant mode is optional and device/system-role gated.
- **FR-AND-004**: Local wake-word detection must not continuously stream audio to server.
- **FR-AND-005**: Voice pipeline supports streaming ASR/TTS, interruption, VAD, echo cancellation and live transcription where quality gates pass.
- **FR-AND-006**: Lock-screen responses redact sensitive values by default; wake word is not authentication.
- **FR-AND-007**: Session timeout begins at 20 seconds, adaptively capped at 60 seconds, user configurable.
- **FR-AND-008**: Offline fallback labels queued/pending actions and never claims unconfirmed payments are completed.

## 12. Portals and ordering (later phase)

- **FR-CUST-001**: Customer portal is AI-free.
- **FR-CUST-002**: Customer account supports global identity, OTP and verified Google linking.
- **FR-CUST-003**: Customer sees only own records for authorized business relationships.
- **FR-CUST-004**: Shop independently configures catalogue visibility, ordering, price/availability/stock visibility and payment methods.
- **FR-CUST-005**: Ordering and catalogue default OFF/unpublished for new shops/products as confirmed.
- **FR-CUST-006**: Order flow supports customer order, shop acceptance, configurable stock reservation, pickup/delivery, partial fulfilment and explicit customer approval for substitutions.
- **FR-CUST-007**: Return/refund requests follow shop policy and approval; original sale remains immutable.
- **FR-SUP-001**: Supplier portal supports PO, quotation, invoice, dispatch, delivery, payment, returns and dispute capabilities.
- **FR-SUP-002**: Supplier access is per organization/user and business relationship; no cross-supplier or cross-business exposure.

## 13. Notifications, offline and data governance

- **FR-NOT-001**: Notification channels are per-business configurable and customer global defaults can be overridden per shop.
- **FR-NOT-002**: Channel/category/quiet-hours, consent and delivery status MUST be tracked.
- **FR-OFF-001**: Offline-enabled transactions are encrypted locally and assigned stable idempotency IDs.
- **FR-OFF-002**: Offline sync preserves legitimate operations and detects conflicts; conflicting stock creates reconciliation work.
- **FR-OFF-003**: Provider-dependent payments/payouts require online confirmation.
- **FR-DATA-001**: Data subject export/correction/deletion workflows respect legal retention/hold obligations.
- **FR-DATA-002**: Audio recordings, transcripts, financial data and operational logs have separate retention/access policies.

## 14. Marketplace and platform extensibility (later phase)

- **FR-EXT-001**: Public/private APIs and webhook event contracts are versioned.
- **FR-EXT-002**: External components declare capabilities, schemas, permissions and version compatibility.
- **FR-EXT-003**: Third-party packages require identity verification, signing, review, sandboxing, quotas and revocation.
- **FR-EXT-004**: Marketplace is not an MVP dependency.
