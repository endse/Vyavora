# 18 — Open Decisions, Risks and Clarifications

This register distinguishes genuinely unresolved product choices from implementation recommendations. A draft should not silently decide these points.

## 1. Product and scope

| ID | Open item | Why it matters | Proposed default / next step |
|---|---|---|---|
| O-001 | First pilot business type (kirana, hardware, apparel, wholesale, etc.) | Determines test data, POS and inventory details | Select one retail and one wholesale pilot profile |
| O-002 | Exact MVP subset of Android background voice | User requested native/full duplex/background, while core-first MVP is also confirmed | MVP: push-to-talk/foreground active session; background continuation only after platform spike; wake-word later gated |
| O-003 | Whether full native Android is required on day one of pilot | Adds delivery cost vs web core | Confirm native app MVP schedule and thin feature parity |
| O-004 | Business onboarding mandatory fields and first-run defaults | Needed for ready-to-use setup | Define during UX sprint; legal name/tax profile and chart setup gates |
| O-005 | Dashboard KPI formulas and reporting calendar | Different accounting interpretations can change “profit” | CA-approved metric dictionary and business timezone |

## 2. Accounting / tax

| ID | Open item | Why it matters | Proposed next step |
|---|---|---|---|
| O-010 | Final chart of accounts and posting map | All P&L/balance sheet values depend on it | Review with practicing Indian CA |
| O-011 | GRNI and purchase invoice/receipt recognition | Avoid double-count stock/AP | Choose receipt accrual and invoice matching model |
| O-012 | Negative stock/backdating rules | Offline conflicts and late posting impact FIFO | Implemented as a working default, pending confirmation: the sale is kept, a shortage is queued, and its cost is posted when goods arrive (or at an estimate on approval) |
| O-013 | Amount storage canonical form (paise BIGINT vs NUMERIC) | API/schema consistency | Prefer integer paise if every INR amount limited to 2 decimals; rates/taxes NUMERIC |
| O-014 | GST profiles, HSN/SAC, rate rules, exemptions and e-invoice eligibility | Legal tax correctness | Effective-dated configuration and CA sign-off |
| O-015 | Statutory retention defaults and period-close obligations | Compliance and deletion workflow | Legal review, record type matrix and legal holds |
| O-016 | Invoice sequence/document numbering per business/legal entity | Tax/document compliance | Define policy with CA; never reset or collide after failed issuance |

Phase 2 working defaults, not yet confirmed by the owner or CA:

- **D1 (written-off stock):** record the reason and an estimated input GST credit to reverse; warn at period close; post no tax entry.
- **D2 (oversold cost):** post it when the goods arrive (see O-012).
- **D3 (serial numbers):** deferred to P1.
- **D4 (offline device queue):** stays in M4.

## 3. Voice and AI

| ID | Open item | Why it matters | Proposed next step |
|---|---|---|---|
| O-020 | WebRTC vs secure WebSocket audio transport | Full-duplex/mobile network reliability | Prototype both; compare barge-in, reconnect, latency and ops burden |
| O-021 | ASR model/engine for seven languages | Indic and Haryanvi quality | Build native-speaker test corpus and benchmark Whisper/alternatives |
| O-022 | TTS voice/model/licences | Piper list did not confirm all languages | Voice-provider shortlist; verify commercial licence and language coverage |
| O-023 | Local LLM model/size and quantization | KVM4 CPU latency/memory | Benchmark 3B/4B/7B tool-use accuracy, tokens/s, RAM, concurrent loads. Not yet run: the model server interface and agent tools exist (Phase 3), no model is chosen |
| O-024 | Full-duplex numeric latency/quality targets | Cannot claim “ChatGPT Live-like” without evidence | Define pilot P50/P95 after prototype on real networks/devices |
| O-025 | Custom wake phrase training strategy | Arbitrary wake words may not be feasible | Default phrase only until on-device custom phrase benchmark |
| O-026 | Android default assistant application/Play review | Permission, foreground service and OEM constraints | Legal/policy spike with target Android APIs/devices |
| O-027 | Background session support across OS versions | Android 17 changed audio/background expectations | Test API matrix; implement user-started compliant FGS and fallback |
| O-028 | Offline local speech model/device minimum specs | Battery/RAM/storage | Offer capability tier and optional download |

## 4. Integrations and compliance

| ID | Open item | Why it matters | Proposed next step |
|---|---|---|---|
| O-030 | Payment provider selection and product (collections vs payouts) | KYB, fees, limits, UPI/bank coverage | Select provider(s), sandbox contract tests and counsel review |
| O-031 | Bank data provider/AAFI selection | AA access and consent | Select regulated AA ecosystem partner/FIP/FIU arrangement; AA does not transfer funds |
| O-032 | WhatsApp provider/business verification/templates | Messaging terms and templates | Use official platform/provider, record opt-in, test template approval |
| O-033 | SMS/email/push provider | Delivery, cost and consent | Provider comparison and failure policy |
| O-034 | Outbound AI supplier telephony | TRAI 2026 A2P/artificial voice requirements | Do not enable until TSP/counsel confirms PE registration, CLI, category, consent, time and recording rules |
| O-035 | Supplier call recording legal basis/consent UX | Audio is personal/business-sensitive data | Explicit notice/consent and no recording if denied |
| O-036 | Supplier verbal PO enforceability and evidence | Legal dispute and acceptance | Prefer digital confirmation; verbal-only policy requires legal review and clear status |
| O-037 | GSTN e-invoice/e-way bill integration route | Authorized provider/API access | Evaluate GSP/ASP and current GSTN rules |

## 5. Architecture/platform

| ID | Open item | Why it matters | Proposed next step |
|---|---|---|---|
| O-040 | Multi-tenant DB schema topology (shared schema vs schema/database per tenant) | Isolation/scale/ops | Shared business_id schema + RLS initial SaaS, benchmark; dedicated DB edition later |
| O-041 | Durable workflow engine | Long-running agent tasks and recovery | DB-persisted task + BullMQ initial; evaluate Temporal if complexity/scale warrants |
| O-042 | Object storage: MinIO/local/S3 provider | Documents/audio and backup | S3-compatible abstraction; pilot local object store with off-host backup |
| O-043 | PostgreSQL supported version | Lifecycle and extension ecosystem | Select at project start after compatibility/lifecycle check |
| O-044 | Search/indexing | Product/customer search and reports | Start Postgres indexes; add search engine only when required |
| O-045 | Marketplace sandbox design | Arbitrary third-party code risk | Start declarative components; web sandbox and signed package later |
| O-046 | Native Android/web parity boundaries | Some voice/UI capabilities are platform-specific | Shared API/schema; native renderer per platform |
| O-047 | SaaS metering/billing provider | Business subscriptions and usage | Decide after pilot packaging and economics |

## 6. Product settings needing defaults

- Initial default visibility for customer catalogue (confirmed OFF) and product publication (OFF).
- Exact offline-enabled operation matrix by role and transaction type.
- Approval thresholds for sale discount, stock adjustment, refund, supplier payment and beneficiary change.
- Customer/supplier data profile sharing fields and claim conflict workflow.
- Returns window, delivery charges, stock reservation TTL and order cancellation rules by shop.
- Notification quiet hours/frequency defaults.
- Business timezone, financial year start and invoice numbering.
- Loyalty point expiry/reward accounting policy (later phase).
- Supplier risk score inputs/thresholds; must be explainable and deterministic for block/approval.

## 7. Key risks and mitigations

### R-001: Server capacity vs full-duplex voice
KVM 4 has limited CPU. Simultaneous ASR + LLM + TTS + DB may not meet desired latency. Mitigation: benchmark and keep inference replaceable; pilot targets only.

### R-002: Android always-on wake-word feasibility
System role, FGS, background restrictions, OEM behaviour and Play policy vary. Mitigation: active-session MVP first; optional assistant/hotword only on supported devices and explicit opt-in.

### R-003: Seven-language capability claim
ASR/TTS availability and dialect quality differ. Mitigation: per-language measured pass/fail; no blanket launch claim.

### R-004: Accounting model gaps
GRNI, tax, rounding, inventory returns and negative stock can corrupt results if not accountant-reviewed. Mitigation: CA-reviewed posting matrix and golden test fixtures.

### R-005: Autonomous payments/procurement abuse
Supplier compromise, beneficiary changes, prompt injection and duplicate payout risk. Mitigation: separate deterministic policy, dual control, limits, provider idempotency, verification and human escalation.

### R-006: Telecom compliance for AI calls
TRAI 2026 rules expressly address application-initiated/artificial voice call framework. Mitigation: hard feature flag off until written counsel/TSP clearance.

### R-007: Customer mobile identity ambiguity
Shared/recycled phone numbers may expose wrong historical records. Mitigation: OTP plus claim review/ambiguity workflow; no name-only auto-merge.

### R-008: Multi-tenant data leakage
A single missed scope condition could expose financial data. Mitigation: defense-in-depth, RLS, object-level tests, queue/cache/storage scope and independent penetration test.

### R-009: Marketplace code execution
Third-party component can steal data or execute unsafe actions. Mitigation: MVP first-party only, signed declarative contracts; later sandbox/permissions/review.

### R-010: “AI answer” mistaken for actual transaction
Mitigation: explicit `draft/pending/approved/submitted/confirmed/failed/reconciled` states; never display completed until server/provider verification.

## 8. Required owner clarifications before implementation lock

1. First pilot vertical and real pilot shop profile.
2. Exact MVP commitment for active background full-duplex voice vs push-to-talk baseline.
3. Accounting conventions: chart, GRNI and opening-balance migration with CA.
4. Provider choices for payouts, messaging, telephony and object storage.
5. Voice performance target and allowed external telephony dependency.
6. Hostinger KVM4 purchase terms and whether any external storage/GPU is acceptable (no purchase implied).
7. Brand/domain/trademark clearance result.
