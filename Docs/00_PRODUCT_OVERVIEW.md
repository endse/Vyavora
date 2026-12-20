# 00 — Product Overview

## 1. Product definition

**Vyavora** is an agent-driven business operating system for Indian retail and wholesale businesses. It unifies point-of-sale, sales, customer ledgers, inventory, purchasing, suppliers, expenses, accounting, collections and business intelligence under one business workspace. The business owner and authorized employees can operate it through voice, text, images and conventional interfaces. Customers and suppliers receive conventional self-service portals without an AI assistant.

The long-term product extends into AI-assisted procurement, supplier communication, controlled autonomous payments, proactive business intelligence, customer ordering, supplier collaboration, developer extensions and multiple deployment models.

## 2. Product promise

A business owner should be able to ask Vyavora to understand a business problem, see evidence from authoritative business records, prepare an action, obtain approval when required and execute the operation through deterministic domain services—with a complete audit trail.

Examples:
- “What did I sell today, what did I actually collect, and what is my gross profit?”
- “Show customers whose balances have been overdue for more than 30 days.”
- “Review this supplier invoice, match the products and prepare the purchase.”
- “Which stock should I reorder, and which approved supplier has the best landed cost?”
- “Compare revenue and receivables across all my businesses.”

## 3. Target segment

Initial target market:
- Kirana, grocery and general stores.
- Convenience and neighbourhood retailers.
- Clothing, electronics, hardware and similar retailers.
- Wholesalers, distributors and small trading businesses.

Initial geography/currency: India / INR. Initial customer-portal languages: English and Hindi. Business-side AI language target: English, Hindi, Haryanvi, Punjabi, Gujarati, Marathi and Bengali, subject to per-language quality gates.

Service businesses and restaurants are not initial launch targets.

## 4. Users and surfaces

| User | Surface | AI access |
|---|---|---|
| Business owner | Native Android, business web | Yes, full authorized agent |
| Manager/accountant/sales/inventory staff | Native Android, business web | Yes, limited by role and policy |
| Customer | Customer portal PWA | **No AI** |
| Supplier owner and supplier staff | Supplier portal PWA | No customer-facing/supplier-facing AI in MVP; communication may be with business-side agent through approved channels later |
| Delivery person | Restricted mobile web/native view | No general AI access |
| Platform operator | Admin operations | Administrative tools, separate privileged access |

## 5. Product pillars

1. **Business transaction system:** POS, sales, purchases, expenses, inventory and returns.
2. **Accounting core:** Accrual double-entry books, receivables, payables, cash/bank, GST foundations, close and reconciliation.
3. **Agent operating layer:** Voice, chat, vision, task orchestration, memory, tool use and approvals.
4. **Generative workspace:** AG-UI event stream plus a controlled component registry and adaptive workspaces.
5. **Counterparty portals:** AI-free customer and supplier self-service.
6. **Business intelligence:** Operational and financial metrics, explainable insights and forecasts.
7. **Platform layer:** Multi-tenant SaaS, dedicated/self-hosted deployments, API and extension model.

## 6. Experience principles

- Agent-first, not chat-only: the agent can load relevant tables, ledgers, forms, dashboards and approval cards.
- Manual-first fallback: every critical operation also has a conventional workflow.
- Voice-native on Android: push-to-talk and active full-duplex conversation first; optional wake-word/system-assistant integration only where supported and user-enabled.
- Evidence before recommendation: financial claims link to source records and show time period, method and completeness.
- Explicit boundaries: customer UI contains no AI assistant; cross-business scope is visible; approvals and payment states are explicit.
- Accessible by default: readable, multilingual, touch-friendly, screen-reader compatible and low-bandwidth tolerant.

## 7. Commercial model (confirmed direction)

Tiered subscription per business, with a base seat allowance, additional-user pricing where appropriate, usage allowances/add-ons for AI, voice telephony, messaging and storage, and separate dedicated/self-hosted editions. A permanent limited free plan and optional paid-plan trial are planned. Prices, limits and packaging remain open.

## 8. Success measures (proposed)

Product outcome metrics should include:
- Time to complete a common sale, purchase entry and customer-payment recording.
- Reconciliation accuracy and number/value of unresolved ledger differences.
- Inventory accuracy and stockout/expiry rates.
- Agent task completion rate, correction rate and human-escalation rate.
- Voice endpointing latency, first-audio latency, interruption latency and language-specific word error rate.
- Offline sync success and duplicate-write rate.
- Retention by business cohort and weekly active business users.
- Support tickets per active business and onboarding completion.

Targets must be set after instrumented pilot baselines; do not invent performance targets before measurement.

## 9. Documentation governance

The Master PRD states intent; the FRS makes requirements testable; journeys show end-to-end behaviour; architecture and ADRs define system boundaries; data/API documents define contracts; test strategy maps requirements to release evidence; the decision register captures user choices; and the open-decision register identifies unresolved items. If a change affects multiple documents, update the decision register and traceable requirement IDs in the same change.
