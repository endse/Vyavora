# 05 — System Architecture

## 1. Architecture goals

- One coherent domain model across Android, business web and the two later portals.
- Modular, auditable business transactions before agent autonomy.
- Shared SaaS, dedicated and self-hosted deployment modes without separate business logic.
- Self-hosted AI baseline, with model runtime replaceable behind adapters.
- AG-UI for agent/frontend events; separate audio and durable-task infrastructure.
- Multi-business ownership without sharing independent accounting books.
- Horizontal extension points without premature microservices.

## 2. High-level architecture

```mermaid
flowchart TB
  subgraph Clients
    AND[Native Android\nKotlin + Compose]
    WEB[Business Web\nReact + TypeScript]
    CUST[Customer PWA\nAI-free - later]
    SUP[Supplier PWA\nLater]
  end
  subgraph Edge[Edge and Application Boundary]
    CDN[Static asset/CDN]
    PROXY[TLS reverse proxy / WAF]
    API[NestJS API Gateway\nAuth / Scope / RBAC / Rate limits]
    AGUI[AG-UI adapter\nHTTP/SSE]
    AUDIO[Voice Gateway\nWebRTC or secure WS spike]
  end
  subgraph App[Application Services]
    DOMAIN[NestJS Modular Monolith\nSales / Accounting / Inventory / Procurement / Identity]
    POLICY[Policy + Approval Engine]
    AGENT[Python Agent Runtime\nCoordinator + typed tools]
    JOBS[Durable Workflow / Job Worker]
    INTEGRATIONS[Provider Adapters\nPayments / Messaging / Banking]
  end
  subgraph Data[Persistence]
    PG[(PostgreSQL\nSystem of record)]
    REDIS[(Redis\nQueue / cache / short-lived state)]
    OBJ[(Encrypted object storage\nInvoices / images / audio)]
    OUTBOX[Transactional Outbox]
  end
  AND --> PROXY
  WEB --> PROXY
  CUST --> PROXY
  SUP --> PROXY
  PROXY --> API
  API --> DOMAIN
  API --> AGUI
  AGUI <--> AGENT
  AND <--> AUDIO
  AUDIO <--> AGENT
  AGENT --> POLICY
  AGENT --> DOMAIN
  DOMAIN --> PG
  DOMAIN --> OUTBOX
  OUTBOX --> REDIS
  JOBS <--> REDIS
  JOBS --> DOMAIN
  DOMAIN --> INTEGRATIONS
  DOMAIN --> OBJ
  AGENT --> OBJ
```

## 3. Service boundaries

### 3.1 Edge/API gateway (NestJS)
Responsibilities:
- Authentication/session verification.
- Server-derived actor, tenant and business scope.
- RBAC and object-level authorization enforcement.
- Request validation, rate limiting and idempotency boundary.
- REST API and webhook ingress.
- AG-UI run/session gateway and connection lifecycle.
- Correlation ID and audit context propagation.
- Never accept an untrusted model-provided tenant ID as authority.

### 3.2 NestJS modular monolith (business domain)
Initial modules:
- Identity, organizations and memberships.
- Business/legal/tax profiles.
- Customers and supplier relationships.
- Product/catalogue/UOM/pricing.
- Sales/POS/invoices/receipts.
- Inventory movements/cost layers/stocktake.
- Procurement/PO/GRN/supplier invoice/payables.
- Expenses and cash/bank.
- Accounting journals/period close/reconciliation.
- Approval and autonomy policy.
- Notifications and preferences.
- Audit and outbox.
- Reporting read models.

Use module-level service interfaces and explicit transaction boundaries. Keep one deployable application initially; extract services only after measurable load/team boundaries justify it.

### 3.3 Python agent runtime
Responsibilities:
- Conversation/session orchestration.
- Intent parsing and entity-resolution proposals.
- Tool planning and typed arguments.
- LLM inference via llama.cpp-compatible adapter.
- ASR/TTS adapters and stream coordination where appropriate.
- Logical specialist-agent roles.
- Agent memory access under business scope.
- AG-UI event generation.

It MUST NOT have direct write access to business tables. Tools call authenticated NestJS internal APIs or a narrowly scoped service contract. A model response is a proposal, not an authorization.

### 3.4 Durable task worker
- Stores task definition, owner, business scope, policy snapshot, idempotency, checkpoints, retries, deadlines, cancellation and result reference.
- Continues after client disconnect.
- Uses PostgreSQL as durable source of task state; Redis/BullMQ is execution/dispatch infrastructure.
- Retry policy distinguishes transient from permanent errors.
- Avoid duplicate external side effects by using provider idempotency and reconciliation.

### 3.5 Voice gateway
- Dedicated real-time media path; do not push raw audio through AG-UI SSE.
- Authenticates the active session and binds it to actor/business context.
- Manages streaming audio, ASR partial/final transcript, TTS chunks, barge-in cancellation and session events.
- Must support interruption and reconnection semantics independently of the web workspace.
- Exact transport (WebRTC vs secure binary WebSocket) is an implementation spike.

## 4. Canonical end-to-end request flow

```mermaid
sequenceDiagram
  participant U as User (Android/Web)
  participant G as NestJS Gateway
  participant A as Agent Runtime
  participant P as Policy/Approval
  participant D as Domain Service
  participant DB as PostgreSQL
  participant O as Outbox/Event Worker
  participant UI as AG-UI Client
  U->>G: Authenticated request + current context
  G->>G: Derive actor, business scope, permissions
  G->>A: Start/resume agent run with scoped context
  A->>D: Read via typed business tool
  D->>DB: Authorized query
  DB-->>D: Authoritative records
  D-->>A: Typed result + record references
  A-->>UI: AG-UI message/activity/state events
  A->>P: Proposed write action (if needed)
  P->>P: Policy, role, amount, risk, step-up decision
  P-->>UI: Approval request or blocked result
  U->>G: Approve exact bound action (if required)
  G->>P: Verify actor, step-up auth, approval binding
  P->>D: Authorized execution token/command
  D->>DB: Transaction, locks, journal + inventory + idempotency + outbox
  DB-->>D: Commit result and IDs
  O->>UI: Business event / updated read model
  UI-->>U: Display verified committed state
```

## 5. System-of-record and state ownership

| State | Authority |
|---|---|
| Business identity, users, memberships | PostgreSQL identity/business modules |
| Accounting/AR/AP/payments | PostgreSQL ledger and subledgers |
| Stock and FIFO layers | PostgreSQL inventory ledger/cost layers |
| Approval decision | Approval service persisted in PostgreSQL |
| Durable agent task | Workflow/task persistence in PostgreSQL; Redis dispatch |
| Transient stream | AG-UI connection state; recover via persisted task/run snapshot |
| Audio recording/document | Encrypted object storage + metadata in PostgreSQL |
| Workspace layout | User/business workspace preference store |
| LLM prompt context/cache | Ephemeral and scoped; never authoritative |
| External payout result | Provider webhook/API plus reconciliation record |

## 6. Data isolation model

- `business_id` is mandatory on all business-owned records.
- `owner_id` does not replace business-level tenant isolation.
- Customer/supplier global IDs are global identity keys only; relationship and financial records stay in business scope.
- PostgreSQL row-level security (RLS) is defence-in-depth, not the sole enforcement mechanism.
- API authorization checks ownership/membership and object relationship.
- Redis keys, object paths, queue payloads, agent memory and report caches include tenant/business scope.
- Background workers revalidate scope and membership at execution time, not just task creation.
- Cross-business owner aggregation must use an explicit authorized scope and read-model boundary.

## 7. Deployment topology

### MVP pilot
One Linux host may run:
- Reverse proxy/TLS.
- NestJS API.
- Python agent runtime.
- llama.cpp model server.
- PostgreSQL.
- Redis/BullMQ.
- ASR/TTS/OCR workers with strict concurrency caps.
- Monitoring and encrypted backup agent.

Model files and data volumes must be persistent. Data stores and model server are private. Public exposure is limited to HTTPS and restricted admin access.

### SaaS/dedicated later
Separate edge/API, database, agent inference, media and workers based on measured bottlenecks. Use per-tenant quotas, workload isolation, storage policy and migration automation. Do not introduce Kubernetes before the deployment/operations team needs it.

## 8. Resilience

- Transactional outbox for business events.
- Idempotency key on every retriable command.
- Provider webhooks verified and stored with deduplication.
- Durable task checkpoint and bounded retries.
- Database backup/PITR plus independent object-store backup.
- Offline client event queue.
- Explicit pending/unknown provider state.
- Circuit breaker for unavailable provider/model.
- Manual workflow remains available when AI runtime is unavailable.

## 9. Architecture decision records required

Before implementation lock:
1. Audio transport: WebRTC vs secure WebSocket.
2. ASR streaming engine/models for seven languages.
3. Streaming TTS voices and licensing for seven languages.
4. Durable workflow choice: BullMQ + DB checkpoint initially vs Temporal/other orchestration later.
5. PostgreSQL version and RLS operational model.
6. Object storage implementation (S3-compatible provider vs local filesystem for pilot).
7. Multi-tenant schema and shared/dedicated migration design.
