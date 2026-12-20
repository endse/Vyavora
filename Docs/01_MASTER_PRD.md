# 01 — Master Product Requirements Document (PRD)

**Status:** Draft v1.0  
**Baseline:** User-confirmed discovery decisions through the product/UX interview  
**Primary release:** Core-first MVP

## 1. Vision

Build a reliable, voice-first and agent-driven business operating system that helps Indian retail and wholesale businesses record transactions, run day-to-day operations and make better decisions—without sacrificing accounting correctness, business control or data privacy.

## 2. Problem statement

Small and medium retail/wholesale businesses frequently distribute their operational data across notebooks, spreadsheets, POS applications, messaging threads, invoices and personal knowledge. Owners have difficulty seeing a trustworthy, current picture of sales, purchases, stock, profit, customer receivables and supplier payables. Routine data entry and follow-up consume time; current tools can also require users to navigate many screens and understand accounting terminology.

Vyavora provides a single transaction system, a conversational agent for business users, and role-specific workspaces. The agent can find evidence and prepare/execute authorized work; the system of record remains deterministic and auditable.

## 3. Goals

### MVP goals
- Record sales/POS, customer credits and payments.
- Manage products, variants, units, stock, FIFO cost layers and stock adjustments.
- Record purchases, supplier invoices/receipts and supplier payables.
- Record expenses and cash/bank transactions.
- Maintain per-business accrual double-entry books with INR-only monetary amounts.
- Provide customer/supplier identity foundations, even before portals launch.
- Provide a first-party AI assistant supporting text, image/document input and a practical voice workflow.
- Provide role-based dashboards, reports, approvals, audit and offline-safe transaction capture.
- Support native Android and agent-first web workspace.

### Later goals
- Full-duplex native Android background voice and optional wake-word/system assistant.
- Seven-language business speech quality, including Haryanvi dialect quality.
- Customer and supplier portals; orders, returns, loyalty and delivery.
- Autonomous supplier procurement, outbound calling, warm handoff and autonomous payouts.
- Full business intelligence and proactive execution.
- Public developer marketplace and third-party component ecosystem.
- Dedicated and customer-operated self-hosted editions.

## 4. Non-goals for MVP
- Customer-facing AI, voice assistant or chatbot.
- Supplier-facing AI assistant.
- Public extension marketplace.
- Native iOS application.
- Payroll/attendance/leave management.
- Multi-location inventory; one inventory location per business.
- Multi-currency accounting; INR only.
- Autonomous outbound supplier telephone calls or autonomous bank payouts.
- Full GST return filing, e-invoicing and e-way bill submissions (architecture support and later integrations only).
- Restaurant/service-business vertical workflows.

## 5. Primary personas

- Owner/operator: needs consolidated multi-business visibility, approvals, proactive intelligence and fast voice entry.
- Cashier/sales staff: needs fast POS, customer lookup, receipts and permitted payment recording.
- Accountant: needs ledger, reconciliation, GST records, receivables/payables and period close.
- Inventory manager: needs product, batch, expiry, stocktake and reorder views.
- Customer: needs conventional self-service for their own shop records; no AI.
- Supplier: needs conventional PO, invoice, dispatch, delivery, payment and dispute collaboration.

## 6. Product surfaces

1. Native Android business app (Kotlin/Compose).
2. Business web workspace (React/TypeScript).
3. Customer portal PWA (English/Hindi, AI-free).
4. Supplier portal PWA (conventional self-service).
5. Future platform/operations console.

## 7. Core requirements

### 7.1 Identity, businesses and tenancy
- One owner identity may administer multiple independent businesses.
- Every business has independent legal/tax configuration, chart of accounts, journals, inventory, suppliers, customer relationships, employees, policies and integrations.
- Customer and supplier global UUIDs may be related to several businesses through business-specific relationship records.
- Business-level isolation applies to DB rows, APIs, caches, files, queue jobs, agent memory and component state.
- Owner-level reports can aggregate authorized metrics without merging journals.

### 7.2 Sales and POS
- Support quick billing and full POS workflows, product/barcode search, quantities, units, pricing, discounts, GST, customer association optional, walk-in sale, multiple tender methods and partial tender payments.
- A sale posts through deterministic accounting services and creates inventory movements/cost-layer consumption.
- Cash/credit sale and receipt/payment are distinct events.
- Mobile number lookup may create/link a business customer record; portal access requires later OTP verification.

### 7.3 Customers and receivables
- Business-scoped customer profile/ledger and outstanding balance.
- Record invoices/sales, receipts, allocation, unallocated advances, refunds, disputes and statement history.
- Customer credit balances are derived from journals/subledger, not editable customer columns.
- Reminder automation is later phase and must respect channel consent and frequency limits.

### 7.4 Inventory
- Product catalogue, variants, SKU/barcode, configurable UOM and conversions.
- Configurable base-unit, packaging or hybrid stock tracking.
- Single physical inventory location per business in initial release.
- FIFO inventory costing. Physical stock picking supports product-configurable FIFO/FEFO/manual, with FEFO default for expiry-tracked stock.
- Optional batch, expiry, serial tracking.
- Repacking, goods receipt, sales, returns, wastage and adjustments are inventory movements.
- Stock count supports blind counts, recount, approval and auditable adjustments.

### 7.5 Purchases and suppliers
- Supplier master/relationship, manual purchases, invoice capture/OCR, purchase orders, goods receipt, partial receipt, supplier invoice, return, debit/credit adjustments and payables.
- Supplier credit terms and due dates are business-specific.
- Purchase order, receipt, supplier invoice and supplier payment are separate states/events.

### 7.6 Expenses
- Manual expense creation, category, date, amount, vendor, tax treatment, attachment, payment state and approval.
- OCR/voice extraction may prepare a draft; deterministic validation is mandatory.

### 7.7 Accounting and finance
- Accrual double-entry is the source of truth. Cash-basis reports are derived views.
- INR only; store money in integer paise or exact decimal, never float.
- Posted journals are immutable. Corrections use reversal/adjustment journals.
- Every journal must balance (debits = credits) before posting.
- Receivables/payables, advances, deposits, inventory, GST and payment allocations use explicit accounts/subledgers.
- Bank/cash reconciliation, financial period closing, locking and controlled reopening.

### 7.8 GST
- Initial foundation supports GST profile, GSTIN where applicable, HSN/SAC, CGST/SGST/IGST, inclusive/exclusive price treatment, purchase/sales registers, input tax records and tax reports.
- Filing, e-invoice/IRN and e-way bill integrations are later scope and must be implemented against current applicability and provider/government rules.
- Do not hard-code tax rates/thresholds as permanent constants; store effective-dated tax rules and approvals.

### 7.9 Agent
- Text, voice and image/document input for business users.
- Typed tool catalogue; no direct model SQL or arbitrary API execution.
- Agent requests context only for the authorized business scope.
- Every write uses the same domain services as manual UI.
- Autonomy per action: prohibited, approval required, or autonomous within explicit policy.
- New business defaults to monitor/recommend/prepare; autonomous execution is opt-in.
- Durable tasks survive mobile app closure; execution is server-side, checkpointed and auditable.
- Logical specialist roles share a model runtime initially; bounded concurrency.
- Business-specific memory with explicit scope and retention; no cross-business leakage.

### 7.10 AG-UI and dynamic workspace
- AG-UI 1.0 carries agent lifecycle, messages, tool-call/activity, state and custom workspace events.
- A versioned component registry controls which components the agent can request.
- No arbitrary generated executable UI/code.
- Web components render in React; Android has native Compose equivalents using shared schemas.
- Customer and supplier portals do not receive a general agent dock.

### 7.11 Android voice
- Native Kotlin/Compose application.
- Hybrid voice processing: local wake/VAD/audio preprocessing; server-side ASR, LLM and TTS initially.
- Dedicated audio transport (WebRTC vs secure WebSocket remains a technical spike); AG-UI is not the audio transport.
- Full-duplex, streaming transcription/TTS, echo cancellation, barge-in and adaptive voice UI are targets.
- Background microphone sessions only after explicit user start and within Android foreground-service requirements.
- Optional default system assistant and on-device wake word; device/OEM/Android/Play policy capability-gated.
- Default phrase “Hey Vyavora”; custom phrases only if supported by the detection model.
- Inactivity timeout starts at 20 seconds, adaptively up to 60 seconds; does not interrupt active speech or pending actions.
- Lock-screen financial privacy defaults to redaction; wake-word detection is not authentication.

### 7.12 Analytics and proactive intelligence
- Owner reports: revenue, sales, collections, expenses, profit, COGS, receivables, payables, stock valuation/turnover, supplier performance and customer/product patterns.
- Cross-business consolidated reporting with source business labels.
- Every material insight shows sources, period, method, data completeness and actual/estimate/forecast distinction.
- AI recommendations do not replace ledger-derived figures.
- Proactive tasks follow owner-configured schedules, thresholds, autonomy and notification preferences.

### 7.13 Portals (later phase)
- Customer portal: global account, verified mobile OTP, optional linked Google auth, multi-shop relationships, historical records after safe account claim, product catalogue, purchases, payments, orders, returns/refunds/rewards; English/Hindi; no AI.
- Supplier portal: global supplier organization, multiple users/RBAC, verified relationship per business, PO/quotation/invoice/dispatch/delivery/payment/return/dispute capabilities; no unrestricted business data.
- Shop-level feature toggles for catalogue visibility, ordering, payments, pickup/delivery and other settings.

## 8. UX requirements

- Agent-first desktop workspace with persistent navigation, dynamic canvas and agent dock.
- Android adaptive home with role/context metrics, daily briefing, insights, approvals and voice entry.
- Adaptive layout: inline components, multi-panel workspace, task workspaces.
- Component interactions include filters/search/editing and typed actions, but all writes pass through backend.
- Owner can select current business, selected businesses or all businesses; scope is visible in header/composer and conversational changes.
- Real-time event updates, offline/sync states, accessibility and adaptive density.

## 9. Quality attributes

- Correctness: no unbalanced journals, no duplicate posted commands, no unauthorized tenant access.
- Reliability: durable task/queue recovery and verified backups.
- Security: server-side authorization, RLS or equivalent isolation, scoped object storage and protected secrets.
- Performance: establish measured SLOs via pilot; don't guarantee sub-second voice before benchmark.
- Accessibility: screen readers, scaling, contrast, reduced motion, keyboard navigation, clear recovery and localized UI.
- Offline: configurable local transaction capture and conflict resolution; no false payment confirmation.
- Observability: correlation IDs across UI → agent → tool → domain transaction → ledger/event.

## 10. Success metrics

Metric definitions and targets to be agreed after pilot baseline. Measure activation, completion of POS/purchase workflows, accounting reconciliation variance, stock accuracy, voice latency and WER per language, agent execution/correction rates, approval turnaround, offline sync integrity, reliability, retention and support burden.

## 11. Assumptions and constraints

- MVP boundaries in the roadmap supersede the larger long-term vision.
- KVM 4 is initial pilot/development target and is not validated for simultaneous seven-language full-duplex production workloads.
- External voice/telephony, payments, WhatsApp, email, banking, GST and tax integrations need provider approval, legal review, cost and test credentials.
- Product and brand availability are not cleared.

## 12. Acceptance principle

A feature is not complete merely because the agent can describe it. It is complete only when a normal user can perform it through the UI or authorized agent, the backend validates it, the system of record records the correct result, retries are safe, permissions are enforced, and the result is visible/auditable on supported clients.
