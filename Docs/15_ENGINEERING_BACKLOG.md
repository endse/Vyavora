# 15 — Engineering Backlog and Delivery Plan

This is an epic-level implementation backlog. Stories should be split into sprint-ready tasks after architecture decisions and repository standards are confirmed.

## EPIC 01 — Repository, CI and platform foundations (P0)
- Monorepo/module boundaries and coding standards.
- Local Docker Compose for API, Postgres, Redis, agent mock and object storage.
- CI lint/typecheck/unit/integration/migration pipeline.
- OpenAPI/event schema versioning and generated clients.
- Environment, secrets and feature flag model.

## EPIC 02 — Identity, business and RBAC (P0)
- Owner identity and session lifecycle.
- Business creation/switching and legal profile.
- Membership, roles, custom permissions and invitation.
- Business scope context middleware.
- MFA/step-up and session/device controls.
- Cross-business authorized reporting scope.

## EPIC 03 — Accounting kernel (P0, blocker)
- Chart of accounts and financial period.
- Journal header/line and balanced posting service.
- Immutable posted records/reversal service.
- Idempotency command framework.
- Transactional outbox.
- AR/AP subledger and allocation.
- Cash/bank and payment clearing accounts.
- Trial balance, GL, P&L, balance sheet and cash flow.
- Accountant review of chart/posting rules.

## EPIC 04 — Product, UOM and inventory (P0)
- Product/variant/SKU/barcode.
- UOM/conversion and stock mode.
- Inventory movement ledger.
- FIFO cost layer and consumption.
- Batch/expiry/serial model (prioritize per pilot segment).
- Stocktake/recount/approval.
- FEFO/manual physical selection and expiry controls.
- Inventory valuation and reconciliation.

## EPIC 05 — POS and sales (P0)
- Product search/barcode scan/cart.
- Price list and tax calculation engine.
- Discount authorization.
- Optional customer association and mobile lookup.
- Cash, split tender, partial payment and credit sale.
- Receipt/invoice issue and audit.
- Offline queue for supported sale types.

## EPIC 06 — Purchase and supplier core (P0)
- Supplier relationship/profile.
- Purchase order/draft.
- GRN/full and partial receipt.
- Supplier bill and payable.
- Purchase return/debit note.
- Supplier payment recording and allocation.
- Invoice attachment and basic extraction pipeline.

## EPIC 07 — Expense and reconciliation (P0/P1)
- Expense entry/categories/attachments.
- OCR/voice draft and duplicate flags.
- CSV bank statement import.
- Matching suggestions and unmatched queue.
- Manual reconciliation and approval.

## EPIC 08 — Agent runtime foundation (P0)
- Python runtime and llama.cpp adapter.
- Typed tool catalogue/JSON schema.
- Context scope propagation and tool auth.
- Session/run lifecycle.
- Read tools for sales, customer ledger, stock and reports.
- Draft/write tools for sale/receipt/purchase/expense.
- Policy/approval integration.
- Conversation/action history with retention.
- Model evaluation dataset and benchmark harness.

## EPIC 09 — AG-UI and registry-driven web workspace (P0/P1)
- AG-UI client/server adapter.
- Event schema and replay/reconnect.
- Component manifest/registry/version resolution.
- Core React renderer and approved component list.
- Workspace modes and layout persistence.
- Activity/task view and approvals.
- Permission/error boundaries.

## EPIC 10 — Native Android application (P0/P1)
- Kotlin/Compose app shell, navigation and auth.
- Home dashboard/role-aware workspace.
- Business scope selector.
- Native component renderer and API contracts.
- Camera/document capture.
- Offline store and sync engine.
- Push-to-talk voice prototype.
- Background active session with FGS policy review.
- Wake-word/system assistant research spike after core voice works.

## EPIC 11 — Voice, ASR and TTS (P1; benchmark gate)
- Audio transport spike (WebRTC vs secure WebSocket).
- Streaming ASR integration.
- VAD/AEC/NS/AGC evaluation.
- Streaming TTS provider/model adapter.
- Barge-in and turn detection.
- Live transcript and multilingual switching.
- Language-specific shop vocabulary tests.
- Native voice QA across Android devices.

## EPIC 12 — Business analytics (P0 basic, P2 proactive)
- Sales/purchase/expense/AR/AP dashboard queries.
- FIFO stock valuation and turnover.
- Customer/product/supplier read models.
- Explainable insight source links.
- Scheduled reports and notifications.
- Forecast models after sufficient quality data.

## EPIC 13 — Customer portal (P1)
- Global identity claim and OTP/Google link.
- Business customer relationship and historical matching.
- AI-free portal UI.
- Purchase/invoice/payment/statement views.
- Preferences and disconnection requests.
- Catalogue/order/payment/return features by shop toggles.

## EPIC 14 — Supplier portal (P1)
- Supplier organization/users/RBAC/verification.
- Invitation/registration.
- Quotes/PO accept/reject.
- Invoice/dispatch/delivery evidence.
- Payment statement and reconciliation/dispute.

## EPIC 15 — Autonomous procurement and payments (P2, gated)
- Supplier risk/policy engine.
- Quotation comparison and negotiated terms.
- Multichannel adapter framework.
- Telephony/TSP and regulatory clearance.
- Warm handoff provider capability.
- Recording/consent/retention.
- Payout provider and beneficiary verification.
- Risk policy, dual control and idempotency.
- Reconciliation and payment proof.

## EPIC 16 — Offline-first (P0 for agreed flows)
- Encrypted local persistence.
- Device sequence/idempotency envelope.
- Configurable offline capability matrix.
- Conflict event capture and reconciliation tasks.
- Network loss/recovery tests.

## EPIC 17 — Security, compliance and operations (P0)
- Tenant isolation/RLS tests.
- Threat model and dependency/SBOM pipeline.
- Data inventory/retention/consent model.
- Audit/security logs.
- Backup/PITR/object restore.
- Monitoring and alerting.
- Incident, recovery and runbook.
- GST, DPDP, WhatsApp and TSP legal review.

## EPIC 18 — Platform and marketplace (P3)
- Public/private API portal.
- OAuth/scoped keys/webhooks/SDK.
- Component signing/review/sandbox.
- Private registries and marketplace.
- Dedicated/self-hosted deployment automation.

## Definition of Done
A story is done only when: acceptance tests pass; authorization and tenant scope are tested; audit/idempotency implemented for writes; telemetry and error handling exist; docs/schema updated; migration/backfill considered; accessibility/localization reviewed where user-facing; security/privacy impact documented; and no unsupported UI or AI completion claim exists.
