# 20 — System Integration Map and End-to-End Contracts

## 1. Purpose

This document connects the product surfaces, AG-UI, voice transport, agent runtime, authorization, policy/approval, domain services, PostgreSQL, event delivery, jobs, portals and external providers. It is the integration map for implementation and test planning.

## 2. The canonical architecture path

```mermaid
flowchart TD
  U[Owner / Staff / Customer / Supplier]
  C[Client: Android / React Web / Portal]
  AG[AG-UI stream for agent interaction]
  VM[Voice media channel for audio]
  GW[NestJS Gateway: authenticate + derive actor/business scope]
  AR[Python Agent Runtime: interpret + plan]
  TOOLS[Typed tools / domain commands]
  POL[RBAC + autonomy policy + approval + step-up auth]
  DOM[NestJS domain services]
  DB[(PostgreSQL authoritative records)]
  OB[Transactional outbox]
  Q[Redis/BullMQ and durable task worker]
  READ[Read-model / analytics projection]
  NOTIFY[Notification adapters]
  EXT[Provider adapters]
  U --> C
  C <--> AG
  C <--> VM
  AG <--> GW
  VM <--> AR
  GW --> AR
  AR --> TOOLS
  TOOLS --> POL
  POL --> DOM
  DOM --> DB
  DB --> OB
  OB --> Q
  Q --> READ
  Q --> NOTIFY
  DOM <--> EXT
  READ --> GW
  READ --> C
  NOTIFY --> U
```

Every write follows this path, regardless of whether it originated from a manual UI action, agent tool call, imported file or background trigger. No alternate “AI-only” write path exists.

## 3. System responsibility matrix

| System | Owns | Must not own |
|---|---|---|
| Android / React client | Presentation, local interaction, limited encrypted offline queue | Accounting authority or final authorization |
| AG-UI adapter | Run/message/tool/activity/state/workspace event stream | Durable jobs, audio frames, ledger entries |
| Voice gateway | Live media session, partial/final transcript events, TTS output and cancellation | Financial transaction execution |
| Agent runtime | Intent, planning, context selection, typed tool proposals, response | Direct SQL, permission grants, payment credentials |
| NestJS gateway | Authentication, server-derived business scope, request validation, rate limits | User-interface rendering or model reasoning |
| Policy/approval engine | Deterministic permission/autonomy/approval decision | Model-generated approval or accounting posting |
| Domain services | Business validations and transactional commands | Frontend session or LLM state |
| PostgreSQL | Durable business/accounting/task/audit records | Streaming transport or model prompts |
| Outbox/queue | Reliable post-commit event delivery and durable work dispatch | Truth of the transaction itself |
| Read models | Fast projections and analytics | Authoritative financial balances |
| Provider adapters | Translate external API/webhook contracts | Decide when an accounting transaction is valid |

## 4. Shared command envelope

Every write command should carry server-generated/trusted metadata:

```json
{
  "commandId": "cmd_uuid",
  "idempotencyKey": "stable-client-or-server-key",
  "actor": { "userId": "usr_uuid", "membershipId": "mem_uuid" },
  "businessId": "biz_uuid",
  "source": { "channel": "android|web|agent|import|provider", "sessionId": "optional" },
  "correlationId": "corr_uuid",
  "causationId": "optional-prior-event-or-command",
  "expectedAggregateVersion": 12,
  "payload": {}
}
```

`actor`, `businessId`, role and permission context are never trusted merely because they appear in a model-generated payload. Gateway derives and validates them from session/membership. Offline client sends a signed/authenticated device envelope; server revalidates membership and policy at sync.

## 5. Canonical transaction states

Use explicit states where applicable:
- `DRAFT`
- `PENDING_VALIDATION`
- `PENDING_APPROVAL`
- `APPROVED`
- `SUBMITTED` (e.g., sent to provider/supplier)
- `PENDING_CONFIRMATION`
- `CONFIRMED`
- `POSTED`
- `FAILED`
- `UNKNOWN` (external result ambiguous; reconcile before retry)
- `REVERSED` / `CANCELLED`

Not every aggregate needs every state. State transitions must be server-owned and validated. UI must not infer `POSTED` from the fact that an agent said “done.”

## 6. End-to-end integration flows

### 6.1 Sale / POS

`Android/React POS → NestJS sales API → price/tax/discount validation → policy check → sales domain service → PostgreSQL sale + journal + inventory movement + FIFO consumption + outbox → read model update → AG-UI/Realtime event → customer ledger/dashboard/receipt`.

- Customer association optional.
- If phone entered: resolve/create `business_customer`; account activation still requires OTP.
- Cash/credit receipt is separate from the sale; split tenders create individual payment/allocation records.
- Offline-eligible sale is committed to local queue with idempotency ID; later server validation posts/accepts or creates reconciliation issue.

### 6.2 Customer receipt / online collection

`Customer/Staff UI or payment link → payment intent API → provider adapter → provider result/webhook → signature/replay verification → payment reconciliation → payment + allocation domain command → journal + AR update + outbox → customer/owner view refresh`.

- Payment initiation is not settlement.
- Receipt allocation can be specific invoice, oldest-first or unallocated.
- Overpayment remainder credits customer advances liability.
- If provider status is ambiguous, state `UNKNOWN`, query/reconcile before retry.
- Screenshot upload is a proof request, not automatic payment completion.

### 6.3 Purchase / goods receipt / supplier bill

`Invoice photo/manual entry → object storage → OCR extraction → agent structured parse → supplier/product match → purchase draft → user review → approval policy → PO/GRN/supplier bill service → inventory movement/FIFO layer and AP journal according to receipt/invoice matching rule → outbox → stock/payables dashboard`.

- PO, goods receipt, bill and payment remain distinct.
- Partial receipt is supported.
- Duplicate invoice detection produces a warning/block according to policy.
- Mismatched received quantity/rate/tax produces a discrepancy case.

### 6.4 Expense capture

`Camera/text/voice → extraction/categorization proposal → expense draft → category/tax/duplicate validation → approval policy → expense posting + optional payable/cash settlement → outbox → P&L and cash flow projection`.

AI category is advisory. User/domain rule validates tax classification and ledger account.

### 6.5 Inventory adjustment and stocktake

`Scan/count → blind count record → discrepancy computation → recount/approval → inventory adjustment command → stock movement + balanced journal where value changes → outbox → inventory projection/valuation/alerts`.

A UI table cannot directly overwrite stock. Adjustment has reason, count session, actor, approval and source references.

### 6.6 Customer portal (later)

`Customer OTP/Google-linked identity → customer global UUID → business relationship claim → authorization to relationship → AI-free portal API → scoped read models and permitted requests → shop-side domain workflow`.

- Portal has no general agent endpoint or agent dock.
- Customer sees only relationships with verified/authorized access.
- Online order/portal payment controls read per-shop configuration.

### 6.7 Supplier portal (later)

`Supplier auth → organization user + role → authorized business-supplier relationship → portal APIs → quotation/PO/invoice/dispatch/delivery/dispute records → business-side procurement views and workflow`.

Supplier identity being global does not grant access to every business that uses Vyavora.

### 6.8 Background agent task

`Trigger/API → durable task row → queue dispatch → coordinator → specialist read/tools → policy/approval → domain service → DB commit/outbox → task checkpoint/result → notification → client reconnects and rehydrates task → AG-UI resumes progress/result`.

Closing Android or disconnecting SSE does not cancel a durable task. Explicit cancel is persisted. Already-posted domain effects are not erased; compensation is a new workflow.

### 6.9 Voice conversation

`Android wake/button → local audio engine → media session token → voice gateway → streaming ASR → transcript/event → agent runtime → tool/policy/domain flow → streaming TTS → media channel → Android playback/AEC → AG-UI updates workspace and transcript`.

AG-UI and audio channel share a `conversationId`, `runId`, `businessId` and correlation context, but have separate connection/reconnect semantics. Barge-in cancels uncommitted response generation; it does not roll back an already committed sale/payment.

### 6.10 Supplier call / warm handoff (later)

`Approved procurement task → telephony compliance gate → TSP/provider → call disclosure/consent → language detection → negotiation limits → supplier hold → private staff consult → transfer bridge → structured call outcome/transcript → PO draft/acceptance policy`.

Outbound automated calling is feature-flagged OFF until current TRAI provisions, TSP sender registration/CLI, consent, call windows and recording rules are confirmed. Provider must support true warm transfer; otherwise do not claim warm transfer functionality.

### 6.11 Cross-business action

`Owner explicit all/selected scope → coordinator enumerates authorized businesses → one plan per business → validate each policy/record version → operation-level all-or-nothing/partial rule → independent idempotent command + audit per business → separate results consolidated in UI`.

No single cross-business DB transaction may merge separate legal books. Any all-or-nothing behaviour must be implemented as a coordinated compensating workflow and described clearly, not assumed atomic across systems.

## 7. Event consumers

| Event | Consumer(s) | Purpose |
|---|---|---|
| `sales.sale.posted.v1` | dashboard, customer ledger, inventory/COGS projection, notifications | update sales and inventory read views |
| `payments.payment.confirmed.v1` | AR/AP projection, receipt, reminder cancellation | update balance after confirmation |
| `inventory.movement.recorded.v1` | stock projection, reorder monitor, valuation | refresh stock and alerts |
| `accounting.journal.posted.v1` | financial reports, close checklist | update statements |
| `approval.requested.v1` | Approval Centre, push/WhatsApp/email | notify authorized approver |
| `agent.task.progressed.v1` | AG-UI adapter/notification service | show progress to clients |
| `agent.task.completed.v1` | notification, task workspace | surface result |
| `customer.relationship.claimed.v1` | customer portal and owner CRM | activate permitted access |
| `supplier.po.accepted.v1` | procurement workspace and expected receipt | update supplier commitment |

Every consumer is idempotent and can rebuild its projection from source events/records.

## 8. Observability and tracing

Use one correlation chain across:
- user/session/request,
- AG-UI `threadId/runId`,
- voice session/conversation ID,
- agent task ID/subtask ID,
- tool-call ID,
- policy/approval ID,
- domain command ID,
- journal/sale/purchase/payment IDs,
- outbox event ID,
- external provider reference.

Do not log full audio, secrets, or unnecessarily complete personal/financial payloads in ordinary application logs. Audit/evidence stores follow retention and access policy.

## 9. Integration acceptance checklist

- Manual POS and agent POS produce the same accounting result.
- Android and web use the same authorized domain command semantics.
- AG-UI reconnect can rehydrate persistent task state.
- Voice barge-in cancels speech generation but not committed business operations.
- Every posted transaction emits an outbox event only after commit.
- Every event consumer is idempotent and tenant-aware.
- Customer/supplier portal access checks relationship-level authorization.
- Provider unknown state is reconciled before retry.
- Cross-business results preserve business identity and separate journal refs.
- Customer interface never loads agent endpoints/components.
