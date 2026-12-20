# 04 — MVP Scope, Release Plan and Roadmap

## 1. Release strategy

**Confirmed:** Core-first MVP. The complete long-term architecture is designed with clear extension points, but the first release is deliberately narrower. Native Android and agent-first web are primary surfaces. Customer/supplier portals and autonomous external actions are later releases.

## 2. MVP release definition (P0)

### Must ship
- Business owner account, one/multiple business foundations, business switching and tenant isolation.
- Staff profiles, predefined/custom roles and basic authorization.
- Customer/supplier masters and business relationships; customer UUID created from sale mobile lookup, supplier UUID foundation.
- Product master, variants, SKU/barcode, UOM/conversion, one location per business.
- Sales/POS, split payment, cash/UPI manual marking as appropriate, credit sale and receipt.
- Purchase/GRN and supplier payable entry; invoice attachment and basic OCR draft can be included after core posting tests.
- Basic expense entry and attachment.
- Double-entry accrual ledger, INR-only, FIFO cost layers, AR/AP, cash/bank, trial balance/GL/P&L, initial GST calculations/registers.
- Stocktake/adjustment with approvals for material changes.
- Manual customer/supplier payment reconciliation and bank CSV import; external bank integrations are later.
- Role-aware dashboard and basic business analytics.
- Business AI text interaction, typed tools, read/report and draft/approval workflow; local LLM pilot and one benchmarked ASR/TTS path before marketing full duplex.
- AG-UI protocol adapter, component registry and initial React component renderer.
- Native Android Kotlin/Compose app for core transactions, voice push-to-talk and adaptive workspace; background full-duplex/hotword subject to technical and policy proof.
- Offline queue for explicitly approved low-risk transaction classes; idempotent server sync.
- Audit, backups, security baseline and observability.

### Should ship if validated without blocking core correctness
- OCR invoice ingestion.
- Android streaming transcription.
- Local wake word in foreground/active session.
- Multi-language text and initial Hindi/English speech support.
- Custom dashboard layouts.
- Supplier quote collection as manual/draft workflow.

## 3. Not MVP (P1/P2)

### P1 — Portals and workflows
- AI-free customer PWA: OTP/Google link, purchase records, invoices, payment history, customer advances, statements, orders, return/cancel requests, rewards, preferences.
- Supplier PWA: org/user management, quotation, PO, invoice, dispatch/delivery, payments, returns/disputes.
- Shop catalogue/order toggles, customer online payments, customer proof upload and delivery proof.
- Full multilingual voice quality for all seven target languages after benchmarks (initial release may ship only the languages that pass the quality gate; do not claim unsupported languages).
- Advanced stock batch/expiry/serial and stocktake controls if not included in P0.

### P2 — Autonomous business agents
- Persistent agent task orchestration with proactive event triggers.
- Multi-agent UI transparency.
- Supplier procurement negotiation across portal/email/WhatsApp/phone.
- Supplier call recordings/transcripts, warm transfer and multilingual voice calls; only after telecom/provider/legal compliance review.
- Autonomous supplier payouts via licensed provider integration, risk engine and strong approvals.
- Advanced cash/bank integrations, consent-based Account Aggregator, payment reconciliation.
- Collections automation, proactive analytics, demand forecast and cash-flow forecast.
- Loyalty, wholesale/distribution features and richer GST preparation.

### P3 — Platform ecosystem and expansion
- Public extension marketplace and third-party UI components.
- Dedicated SaaS and customer-managed self-hosted packages at scale.
- iOS native app.
- Multi-location inventory, payroll, multi-currency, services/restaurants (all outside initial confirmed scope; new product decisions required).

## 4. Suggested milestone gates

| Milestone | Gate | Exit evidence |
|---|---|---|
| M0 Foundation | Domain and security base | Tenant isolation tests, auth, migrations, observability, CI |
| M1 Accounting core | Ledger correctness | Journals balance, invoice/payment flows, reconciliation tests |
| M2 Commerce core | Sell/buy/stock | POS, purchases, FIFO layers, returns and stocktake acceptance |
| M3 Agent MVP | Safe tool interaction | Typed tools, permission inheritance, draft/approval, audit |
| M4 Android/web UX | Usable multi-platform workflow | Native app plus agent-first web, sync and component rendering |
| M5 Pilot | Real shop usage | Reconciled books, user feedback, recoverability, language/voice benchmarks |
| M6 Portals | Customer/supplier self-service | Portal object-level security, no AI on customer portal |
| M7 Autonomy | Controlled business automation | Risk policies, provider certifications, telephony/legal sign-off |

## 5. Release quality gates

No release may bypass these gates:
- Double-entry journal balance, correct inventory/COGS and idempotency.
- Cross-tenant and object-level authorization testing.
- Offline reconciliation and no duplicate financial writes.
- Restore from backup test.
- Payment provider webhook verification and ambiguous status reconciliation.
- Android foreground microphone policy review and device matrix tests.
- Voice performance and ASR quality by language; no unsupported language advertised as production-ready.
- Legal review for WhatsApp, telephony, GST, data privacy and payment flow.

## 6. KVM 4 pilot constraints

Hostinger KVM 4 (4 vCPU/16 GB RAM) remains a possible initial single-business/pilot node. It is not an evidence-backed production target for concurrent ASR + 7B LLM + streaming TTS + OCR + database + queues. Keep model generation concurrency low, benchmark quantized 3B/4B and 7B models, cap OCR workers and separate external integrations. Define scale-up trigger when latency, memory pressure, queue age or uptime violates measured pilot targets.

## 7. Prioritization rule

P0 is judged by transaction correctness and real shop utility, not feature volume. Do not delay ledger and POS integrity for autonomous supplier calling, public marketplace, advanced wake-word or predictive analytics.
