# Vyavora — Product & Technical Documentation

**Documentation set:** v1.0-draft  
**Research baseline:** 20 December 2026  
**Product status:** Discovery completed; implementation specification draft  
**Brand status:** *Vyavora* is the working product/brand name. Trademark, company-name and domain clearance are not complete.

## Purpose

This repository is the implementation-oriented source of truth for Vyavora, an agent-driven business operating system initially targeting Indian retail and wholesale businesses. It converts user-confirmed requirements into connected product, UX, architecture, data, API, security, deployment and delivery specifications.

## How to read the documents

| Order | Document | Primary audience |
|---|---|---|
| 00 | [Product overview](00_PRODUCT_OVERVIEW.md) | Everyone |
| 01 | [Master PRD](01_MASTER_PRD.md) | Product, design, engineering |
| 02 | [Functional requirements](02_FUNCTIONAL_REQUIREMENTS.md) | Product, QA, engineering |
| 03 | [Personas and journeys](03_PERSONAS_AND_JOURNEYS.md) | Product, design, engineering |
| 04 | [MVP scope and roadmap](04_MVP_SCOPE_AND_ROADMAP.md) | Product, delivery |
| 05 | [System architecture](05_SYSTEM_ARCHITECTURE.md) | Engineering |
| 06 | [Agent orchestration](06_AGENT_ORCHESTRATION.md) | AI/platform engineering |
| 07 | [AG-UI and component platform](07_AG_UI_AND_COMPONENT_PLATFORM.md) | Frontend/platform engineering |
| 08 | [Android and real-time voice](08_ANDROID_AND_VOICE.md) | Android/voice engineering |
| 09 | [Accounting and data model](09_ACCOUNTING_AND_DATA_MODEL.md) | Backend/accounting engineering |
| 10 | [APIs, events and integrations](10_APIS_EVENTS_AND_INTEGRATIONS.md) | Backend/integration engineering |
| 11 | [Security, privacy and compliance](11_SECURITY_PRIVACY_AND_COMPLIANCE.md) | Security, product, legal |
| 12 | [Deployment and operations](12_DEPLOYMENT_AND_OPERATIONS.md) | Platform/SRE |
| 13 | [UX and design system](13_UX_AND_DESIGN_SYSTEM.md) | Product design/frontend/Android |
| 14 | [Test strategy and acceptance](14_TEST_STRATEGY_AND_ACCEPTANCE.md) | QA/engineering |
| 15 | [Engineering backlog](15_ENGINEERING_BACKLOG.md) | Engineering/product |
| 16 | [Product decision register](16_PRODUCT_DECISION_REGISTER.md) | Everyone |
| 17 | [Research and source notes](17_RESEARCH_AND_SOURCE_NOTES.md) | Product/engineering/legal |
| 18 | [Open decisions and risks](18_OPEN_DECISIONS_AND_RISKS.md) | Product/architecture |
| 19 | [Architecture decision records](19_ARCHITECTURE_DECISIONS.md) | Architecture/engineering |
| 20 | [System integration map](20_SYSTEM_INTEGRATION_MAP.md) | Architecture/backend/platform/QA |

## Normative language

- **MUST / MUST NOT**: requirement for correctness, safety, security or release acceptance.
- **SHOULD / SHOULD NOT**: recommended default; a deviation requires an explicit decision.
- **MAY**: optional capability.
- **Confirmed**: explicitly selected by the product owner during discovery.
- **Proposed**: detailed design recommendation added to make the confirmed requirement implementable; it is not yet user-approved unless called out as a safe engineering default.
- **Open**: a question or external dependency requiring confirmation.

## Core product principles

1. The business owner and authorized staff get the AI assistant; the customer portal is intentionally AI-free.
2. The accounting ledger and domain services are authoritative. An LLM is never a ledger, calculator of record, authorization engine or direct SQL client.
3. Every business is an independent accounting and data-isolation boundary. Owner-level aggregation is a reporting layer, not merged books.
4. AG-UI connects agent activity/state to the user interface. It is not the audio transport, durable workflow engine or financial transaction authority.
5. Native Android is a first-class product, not a WebView wrapper. Android background microphone and wake-word functionality is capability- and policy-constrained.
6. Self-hosted AI is the intended baseline. Actual language coverage, latency, concurrency and memory use require benchmarks; the KVM 4 is a pilot target, not a performance guarantee.
7. Financial writes use typed tools, server-side permissions, policy evaluation, approval where required, domain transactions, idempotency and audit records.
8. External integrations are adapters. A third-party provider's success status is reconciled before financial records are finalized.

## Baseline architecture summary

- **Android:** Kotlin, Jetpack Compose, native audio lifecycle and platform integration.
- **Business web:** React + TypeScript; agent-first dynamic workspace.
- **Customer/supplier portals:** responsive web/PWA, with separate permissions and no customer-facing AI.
- **API/domain:** NestJS modular monolith, PostgreSQL, transactional outbox, Redis/BullMQ for jobs.
- **Agent/AI:** Python runtime, shared local LLM runtime, typed tools and logical specialist agents.
- **Agent UI protocol:** AG-UI 1.0, initially HTTP/SSE.
- **Voice media:** separate WebRTC or secure streaming transport; selection is an open technical spike.
- **Persistence:** PostgreSQL is the system of record; object storage for documents/audio; encrypted local Android storage and an offline command queue.

## Important status caveats

- This is a substantial first-pass specification, not a final legal, tax, accounting, security or telephony certification.
- Publicly available standards and platform rules can change. The legal and technology sources document the research snapshot; re-check before production release.
- No repository has been changed, no server purchased, and no provider account or payment integration configured as part of this work.
- The working brand name has not been cleared by a trademark professional or registrar.
