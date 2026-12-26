# 16 — Product Decision Register

**Purpose:** condensed record of user-confirmed decisions. The conversational discovery contained approximately 150 numbered requirements/UX prompts; this register groups related answers for maintainability. If a conflict exists, this consolidated baseline plus the explicit scope/roadmap should be treated as the current draft and reviewed by the product owner before build.

## A. Product and market

| ID | Confirmed decision |
|---|---|
| PD-001 | Working brand is **Vyavora**; trademark/domain/company name are not cleared. |
| PD-002 | Indian retail + wholesale businesses are the initial target. |
| PD-003 | Product positioning is Indian-rooted, globally recognizable and AI-native. |
| PD-004 | Core-first MVP release strategy. |
| PD-005 | Hybrid deployment vision: shared SaaS, dedicated deployments and self-hosted editions. |
| PD-006 | INR-only accounting and payments initially. |
| PD-007 | Retail, wholesale and distribution workflows are initial market focus; service businesses/restaurants later. |

## B. Business identity and scope

| ID | Confirmed decision |
|---|---|
| PD-010 | One owner identity can manage multiple independent businesses. |
| PD-011 | Each business has separate legal/tax identity and accounting books. |
| PD-012 | Owner-level consolidated management/analytics is required without merging ledgers. |
| PD-013 | Business scope supports current, selected and all authorized businesses. |
| PD-014 | Scope selector in header, composer and natural-language interactions. |
| PD-015 | Cross-business writes create per-business execution plans and approvals. |
| PD-016 | Cross-business failure policy configurable by operation, with retries/idempotency and audit. |

## C. Customers, suppliers and portals

| ID | Confirmed decision |
|---|---|
| PD-020 | Customer identity is global UUID; business-customer relationship and ledger are per shop. A typed phone number never joins two customers: each new customer gets a new UUID, and a visible number such as C-0042 in the shop. Changed on 26 December 2026; see `reports/Khatabook comparison and dues plan.md`. |
| PD-021 | Customer record may be created during purchase from mobile; portal registration requires OTP verification. |
| PD-022 | Google account can be linked only after mobile-based account verification. |
| PD-023 | Customer can have one global account across multiple shops. |
| PD-024 | Verified customers can claim eligible historical purchases after safe mobile matching. |
| PD-025 | Customers can hide/request disconnect; accounting history is retained. Reconnection requires verified approval/prompt. |
| PD-026 | Customer portal has full self-service scope but **no AI features**. |
| PD-027 | Customer portal language English/Hindi initially. |
| PD-028 | Customer global notification defaults may have per-shop overrides. |
| PD-029 | Customer controls optional profile details shared with each shop. |
| PD-030 | Supplier identity is global UUID; business-supplier commercial relationships remain independent. |
| PD-031 | Supplier portal is full self-service, with supplier org/users/RBAC and verification. |
| PD-032 | Supplier can join by independent registration or shop invitation; relationship access requires explicit authorization. |

## D. Sales, orders and pricing

| ID | Confirmed decision |
|---|---|
| PD-040 | Complete hybrid POS and sales engine: quick billing/full POS, barcode, discounts, GST, split payments, credit. |
| PD-041 | Customer association is optional; mobile lookup can create/link business record. |
| PD-042 | Advanced configurable pricing/discount engine including wholesale/customer prices, promotions and approval thresholds. |
| PD-043 | Online ordering is per-shop toggle and OFF by default. |
| PD-044 | Catalogue visibility and ordering are independent toggles; both start OFF. |
| PD-045 | New products unpublished by default; owner controls product/category publishing. |
| PD-046 | Price, availability and exact stock visibility are independently configurable. |
| PD-047 | Customer payment supports online provider payments and manual proof submission; proof alone does not settle. |
| PD-048 | Payment allocations support invoice-specific, oldest-first and general account payment. |
| PD-049 | Overpayment becomes customer advance liability/credit; staff may apply or refund under policy. |
| PD-050 | Returns/cancellations follow shop policy and approvals; credit note, stock and refund events are auditable. |
| PD-051 | Pickup/delivery individually configured by shop; delivery may be shop-managed with future third-party providers. |
| PD-052 | Delivery staff use individual account or temporary secure link; proof methods configurable. |
| PD-053 | Partial fulfilment and substitutions require explicit customer acceptance; no automatic acceptance. |
| PD-054 | Cancellation and refund policy configurable by shop and order/payment state. |
| PD-055 | Loyalty is per-shop configurable; points/cashback/store credit are separate from advances and payments. |
| PD-056 | Reminders about dues go by WhatsApp, SMS or email by fixed rules the owner sets, only to customers whose permission is recorded for that channel. AI never decides to send one. Agreed on 26 December 2026; see `reports/Khatabook comparison and dues plan.md`. |
| PD-057 | A UPI QR carries one fixed amount for one payment request. The owner confirms that the money arrived; a QR that was shown or sent is never counted as paid. Agreed on 26 December 2026. |
| PD-058 | A payment link opens without sign-in and shows only the shop, the amount and the QR. Bills, history and PDFs on the page need an OTP. Agreed on 26 December 2026. |

## E. Inventory, purchasing and wholesale

| ID | Confirmed decision |
|---|---|
| PD-060 | Product variants, multiple UOM, conversion factors, SKU/barcode supported. |
| PD-061 | Stock tracking configurable per product: base unit, packaging or hybrid. |
| PD-062 | One inventory location per business initially. |
| PD-063 | FIFO inventory cost valuation. |
| PD-064 | Physical picking configurable FIFO/FEFO/manual; FEFO default for expiry-tracked products. |
| PD-065 | Batch, expiry and serial tracking configurable per product. |
| PD-066 | Advanced stocktake, blind count, recount, variance approval and accounting adjustment. |
| PD-067 | AI replenishment and supplier reorder is long-term target; approvals/risk policies required. |
| PD-068 | Supplier communication target includes portal, WhatsApp, email and phone, subject to legal/provider gates. |
| PD-069 | Supplier-specific configurable autonomy for PO, price, budget, quantity and payment terms. |
| PD-070 | Supplier-specific trust policy based on verification/history/relationship frequency; anomalies force human escalation. |
| PD-071 | Payment infrastructure target includes manual, UPI and bank payout providers, with separate authorization. |
| PD-072 | Treasury may have multiple verified accounts, limits and whitelisted beneficiaries. |
| PD-073 | Bank data access/AA and payment initiation are separate. |
| PD-074 | Wholesale engine should support tiered pricing, credit terms, MOQ, sales reps, territories and distribution features in phases. |

## F. Accounting, GST and finance

| ID | Confirmed decision |
|---|---|
| PD-080 | Accrual double-entry ledger is source of truth; cash-basis reporting derived. |
| PD-081 | Posted journals immutable; corrections via reversal/adjustment. |
| PD-082 | All businesses use INR only at initial release. |
| PD-083 | Full phased GST foundation; basic GST in MVP, filing/e-invoice/e-way bill later. |
| PD-084 | Configurable financial period close, locks, reopen and audit. |
| PD-085 | Full business reporting: sales, purchases, stock, profit, expenses, receivables, payables, customer/product/supplier patterns. |
| PD-086 | Reconciliation supports manual, statement import and later authorized integrations. |
| PD-087 | Supplier portal includes payment statements, disputes and reconciliation. |
| PD-088 | Employee management basic profiles/roles in MVP; payroll/attendance deferred. |

## G. AI, agent and intelligence

| ID | Confirmed decision |
|---|---|
| PD-100 | Business interaction is adaptive multimodal: voice, text, image and conventional dashboard. |
| PD-101 | Customers receive no AI. |
| PD-102 | Agent tool execution is subject to user permissions and approval policy. |
| PD-103 | Owner configures autonomy by operation/risk/role/amount; new business defaults to monitor/recommend/prepare. |
| PD-104 | Coordinator + specialist agents; initially logical specialists sharing model runtime. |
| PD-105 | Adaptive transparency exposes specialist/task activity as appropriate. |
| PD-106 | Durable tasks continue server-side after app closes with checkpoints, retries, pause/resume/cancel. |
| PD-107 | Proactive AI may start monitor/investigate/draft/execute tasks within explicit policy. |
| PD-108 | Business memory configurable and isolated by business, with inspect/expiry/deletion and approval for sensitive learned rules. |
| PD-109 | Complete AI action history, reversible operations and compensating financial entries. |
| PD-110 | Explainable insights show source records, method, data completeness, actual/estimated/forecast. |
| PD-111 | Intelligence delivery supports in-app, schedule, real-time alerts, WhatsApp/email/push and quiet hours. |
| PD-112 | The assistant may prepare a message to a customer, sent only after a person approves it. This replaces "no messages sent" (E1) in the Phase 3 plan. Every shop feature has an assistant tool or a written reason for having none. Agreed on 26 December 2026; see `reports/Khatabook comparison and dues plan.md`. |

## H. AG-UI, component ecosystem and UX

| ID | Confirmed decision |
|---|---|
| PD-120 | AG-UI 1.0 used as agent/frontend event protocol, not voice or ledger authority. |
| PD-121 | Agent-first dynamic workspace. |
| PD-122 | Registry-based, versioned, schema-validated components; web React renderer and native Compose renderer. |
| PD-123 | Agent can adaptively compose, resize, filter, pin and open approved components. |
| PD-124 | First-party, business-custom and verified third-party extension ecosystem; marketplace later. |
| PD-125 | Adaptive workspace: single canvas, multi-panel and task workspaces. |
| PD-126 | Personal and shared role-based workspace templates with cross-device logical sync. |
| PD-127 | Components are interactively editable where allowed; all writes through domain services. |
| PD-128 | Adaptive approval experience: inline, full-screen and central Approval Centre. |
| PD-129 | Adaptive home, role/context-aware and multi-business overview. |
| PD-130 | Real-time event-driven updates for critical transactions; background refresh for analytics. |
| PD-131 | Dashboard can be personalized, saved and synchronized. |
| PD-132 | Warm paper light look by default with bright lime buttons, full dark graphite option, adaptive density and comprehensive accessibility. Changed on 26 December 2026; see `reports/UX update plan.md`. |

## I. Android and voice

| ID | Confirmed decision |
|---|---|
| PD-140 | Android app in React Native with native Kotlin modules (ADR-011); not a WebView wrapper. |
| PD-141 | Full-duplex voice and explicit background session support desired. |
| PD-142 | Optional wake-word/system-assistant integration; existing Google assistant remains unless user switches. |
| PD-143 | Default wake phrase “Hey Vyavora”; custom phrases only when model supports. |
| PD-144 | Adaptive conversation with 20s initial inactivity, up to 60s max. |
| PD-145 | Context-aware lock-screen privacy; sensitive information redacted by default. |
| PD-146 | Adaptive voice UI: immersive, compact dock and background notification/mini panel. |
| PD-147 | Live transcription configurable; multilingual response, code-switching and optional translation. |
| PD-148 | Configurable voice personality and supplier-formal communication style. |
| PD-149 | Hybrid voice processing: local wake/VAD/preprocessing; server ASR/LLM/TTS initially. |
| PD-150 | Offline intelligent fallback with encrypted queue, pending state and no false financial completion. |
| PD-151 | Capability-based Android compatibility; iOS later with native implementation. |

## J. Commercial, governance and delivery

| ID | Confirmed decision |
|---|---|
| PD-160 | Subscription tier per business, base seats plus add-ons/usage. |
| PD-161 | Permanent limited free tier, optional full trial and assisted onboarding. |
| PD-162 | Data migration from spreadsheet/PDF/scanned/handwritten and supported accounting tools with human review/reconciliation. |
| PD-163 | Public/private API, webhook, SDK/OAuth and extension ecosystem planned. |
| PD-164 | Comprehensive privacy/data retention/export/deletion governance; financial/statutory records protected. |
| PD-165 | Employee management limited to profile and role in MVP. |
| PD-166 | Core-first MVP; customer/supplier portals and autonomous procurement/payouts phased later. |
| PD-167 | Visual design and accessibility are adaptive across Android/web/portals. |

## Conflicts and clarifications

- The detailed discovery approved many advanced features, but the release strategy was explicitly **core-first MVP**. Roadmap controls release scope; confirmed long-term features are not automatically MVP requirements.
- Question 110 initially received “D” where only A–C existed; clarified and confirmed C (adaptive session lifecycle).
- The brand Vyavora is a working selection, not cleared. Earlier Vyaaro overlap was identified; no legal conclusion about Vyavora is implied.
- User selected broad offline configurable operation; exact transaction matrix needs final approval in open decisions.
