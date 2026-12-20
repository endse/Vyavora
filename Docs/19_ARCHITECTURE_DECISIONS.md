# 19 — Architecture Decision Records (ADRs)

Status values: **Accepted** = baseline decision; **Proposed** = recommendation for owner review; **Open** = needs a spike or external confirmation.

## ADR-001 — Modular monolith for business domain

**Status:** Accepted  
**Context:** Multiple business modules must share reliable accounting and inventory transaction boundaries. A microservice architecture would create early distributed-transaction and operational complexity.  
**Decision:** Use a NestJS modular monolith with Drizzle ORM and PostgreSQL 17, enforcing explicit module/service boundaries and PostgreSQL transactions. Extract services only when measured scaling/team boundaries justify it.  
**Consequences:** Easier atomic posting and initial deployment; modules must avoid direct table access across boundaries and use service contracts.

## ADR-002 — Separate Python agent runtime from NestJS domain API

**Status:** Proposed for MVP  
**Context:** Local LLM/ASR/TTS libraries and model serving are Python/native-oriented; business APIs and transaction rules are planned in NestJS.  
**Decision:** Run a Python agent runtime as a private internal service. It invokes typed, authenticated domain tools through NestJS/internal contracts. It has no database write credential.  
**Consequences:** Separate runtime deployment; requires strict request identity/context propagation and tracing.

## ADR-003 — PostgreSQL is the sole financial system of record

**Status:** Accepted product invariant  
**Decision:** Journals, subledgers, inventory movements and payments in PostgreSQL are authoritative. Redis, analytics projections, AG-UI state, component state and local caches are not authoritative.  
**Consequences:** Every visible financial figure must reconcile to ledger/read model with a freshness indicator.

## ADR-004 — Immutable posted journals and compensating entries

**Status:** Accepted product invariant  
**Decision:** Posted journal entries are not edited/deleted. Correct via reversal/adjustment entry with references and reason.  
**Consequences:** User experience may show “corrected” rather than disappearing record; ledger is auditable.

## ADR-005 — AG-UI for agent/frontend events, separate voice media channel

**Status:** Accepted product direction  
**Decision:** AG-UI carries agent messages, run/tool/activity/state and versioned workspace events. Voice frames use a dedicated real-time media transport. Durable task state is persisted outside stream.  
**Consequences:** Two coordinated but independent connections; stream reconnect must rehydrate task state. Audio transport is an open spike.

## ADR-006 — Registry-based generative UI, no arbitrary model-generated code

**Status:** Accepted product direction  
**Decision:** Agent selects a registered component ID + validated props. React web and Compose Android renderers implement approved components. Third-party components are later gated by signing, review and sandbox.  
**Consequences:** Component catalogue and schema/version management are first-class platform assets.

## ADR-007 — Global counterparty identity, business-specific relationship

**Status:** Accepted product direction  
**Decision:** Global customer/supplier UUID identifies the person/organization; financial/commercial relationships and permissions live in `business_customers` / `business_suppliers`.  
**Consequences:** One portal login can show multiple shops but never merges their ledgers; safe mobile claims and ambiguity handling required.

## ADR-008 — Business-scoped tenant isolation

**Status:** Accepted product invariant  
**Decision:** Each business is the isolation boundary for operational/financial records, memory, workspaces, permissions, files and tasks. Owner-level access is explicit and auditable.  
**Consequences:** Tenant IDs are server-derived; RLS and application-level authorization tested at every data boundary.

## ADR-009 — Durable tasks separate from AG-UI connection

**Status:** Accepted product direction  
**Decision:** Persist task state/checkpoints in PostgreSQL; Redis/BullMQ initially dispatches jobs. AG-UI is an ephemeral event stream.  
**Consequences:** User can close Android and return later; reconnect obtains persisted state before streaming.

## ADR-010 — Local AI runtime with model adapters

**Status:** Accepted product preference; models open  
**Decision:** Local/self-hosted inference is the target; no hosted AI inference API is assumed. Wrap LLM/ASR/TTS in adapters.  
**Consequences:** Need benchmark and model licence review. If KVM4 cannot satisfy latency, evaluate a larger self-hosted GPU deployment rather than silently switching to third-party inference.

## ADR-011 — React Native Expo Prebuild with native Kotlin Expo Modules and phased background invocation

**Status:** Accepted  
**Decision:** Build the Android client with React Native using Expo Prebuild (development builds, not Expo Go) paired with native Kotlin Expo Modules for performance- and OS-critical capabilities (voice engine/audio pipeline, encrypted offline store, biometrics/step-up auth, foreground service, and optional default-assistant/hotword hooks). Prioritize explicit user-started voice session and compliant background continuation; optional default-assistant/hotword mode is user-enabled and capability/policy gated.  
**Consequences:** Shares TypeScript domain contracts (`@vyavora/contracts`) and product velocity across clients while retaining full native Android audio, security, and background-service control. Need Android 17/API-level, OEM and Google Play validation. No unconditional always-on microphone guarantee.

## ADR-012 — One model runtime, logical specialist agents initially

**Status:** Proposed for MVP  
**Decision:** Coordinator and specialist roles are logical orchestration roles sharing one/few model processes under bounded concurrency.  
**Consequences:** Avoid six heavyweight models on 16GB/4vCPU; parallelize reads, serialize or lock conflicts.

## ADR-013 — Outbox for reliable business events

**Status:** Proposed for MVP  
**Decision:** Domain transaction writes outbox row atomically; publisher sends event after commit. Consumers are idempotent.  
**Consequences:** AG-UI, notifications and analytics projections consume committed events, not speculative LLM outputs.

## ADR-014 — Payment initiation is not payment settlement

**Status:** Accepted product invariant  
**Decision:** Payment/payout has explicit states; only provider confirmation/reconciliation settles corresponding accounting entry. Timeout is `UNKNOWN` and requires provider query/reconciliation before retry.  
**Consequences:** Robust webhook/idempotency adapter; no false success UI.

## ADR-015 — Offline transaction sync is event-based

**Status:** Accepted product direction  
**Decision:** Preserve valid offline sales with immutable device IDs/idempotency; conflicts create reconciliation tasks rather than silently deleting sales.  
**Consequences:** Possible negative/short inventory state requires explicit policy and accountant-approved cost treatment.

## ADR-016 — Initial deployment is Docker Compose, not Kubernetes

**Status:** Proposed  
**Decision:** One-host Docker Compose pilot with private internal network and backup separation; split services when measured pressure justifies it.  
**Consequences:** Simpler operations but KVM4 capacity constraints and single-node availability are explicit.

## ADR-017 — Currency and money precision

**Status:** Accepted  
**Decision:** INR-only. Store all monetary amounts as PostgreSQL `BIGINT` paise (serialized in JSON APIs/events as safe integer paise; never JSON float). Store quantities and unit costs as `NUMERIC(20,6)` and tax/percentage rates as `NUMERIC(7,4)`.  
**Consequences:** Exact integer arithmetic for all ledger postings and subledger balances with zero binary floating-point rounding drift; shared Zod schemas in `@vyavora/contracts` enforce integer paise and decimal-string precision at every API and event boundary.

## ADR-018 — Customer portal has no AI

**Status:** Accepted product invariant  
**Decision:** Customer portal uses conventional deterministic UI only. It must not expose a chat, voice or AI assistant.  
**Consequences:** Customer portal has a separate limited component catalogue and auth/permissions.

## ADR-019 — Supplier outbound call automation is disabled until compliance gate

**Status:** Accepted safety/launch gate  
**Decision:** Autonomous supplier calls are later phase and feature-flagged OFF until TSP/provider and legal review resolve current TRAI A2P/artificial voice requirements, sender/CLI declaration, consent, call timing and recording.  
**Consequences:** Portal/email/manual workflows can be built first; telephony adapter stays isolated.

## ADR-020 — Core-first MVP; full platform phased

**Status:** Accepted product decision  
**Decision:** Build accounting/POS/inventory/purchase/expense core and safe agent interaction first. Portals, full autonomous procurement/payouts, public marketplace, full seven-language quality and advanced distribution are released after core gates.  
**Consequences:** Architecture foundations exist early, but deferred features do not block MVP.
