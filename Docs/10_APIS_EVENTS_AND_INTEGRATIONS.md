# 10 — API, Events and Integration Specification

## 1. API conventions

- REST/JSON for business CRUD and command APIs.
- Version APIs (`/api/v1/...`) and publish OpenAPI specs.
- OAuth/session/JWT or equivalent short-lived credentials; service-to-service credentials scoped and rotated.
- All business endpoints derive actor and authorized scope from verified server identity.
- Every mutating command accepts an idempotency key.
- Use explicit status resources for long-running operations.
- Standard error envelope includes machine code, safe message, correlation ID and retryability.
- Monetary values use integer paise or exact decimal string (choose one canonical API convention); never JSON float.

## 2. Example endpoint groups

```text
POST   /api/v1/businesses
GET    /api/v1/businesses
GET    /api/v1/businesses/{businessId}/overview

GET    /api/v1/customers
POST   /api/v1/customers
GET    /api/v1/customers/{customerId}/ledger
POST   /api/v1/customers/{customerId}/receipts

GET    /api/v1/products
POST   /api/v1/products
GET    /api/v1/inventory/positions
POST   /api/v1/inventory/adjustment-requests
POST   /api/v1/stocktakes

POST   /api/v1/sales/drafts
POST   /api/v1/sales/{saleId}/post
POST   /api/v1/purchases/drafts
POST   /api/v1/goods-receipts
POST   /api/v1/supplier-bills
POST   /api/v1/expenses

GET    /api/v1/accounting/journals
GET    /api/v1/reports/profit-loss
GET    /api/v1/reports/trial-balance
GET    /api/v1/reports/receivables-ageing
POST   /api/v1/reconciliation/sessions

POST   /api/v1/approvals/{approvalId}/approve
POST   /api/v1/approvals/{approvalId}/reject
GET    /api/v1/agent/tasks/{taskId}
POST   /api/v1/agent/tasks/{taskId}/cancel
GET    /api/v1/workspaces/{workspaceId}

POST   /api/v1/webhooks/{provider}
```

Endpoints are illustrative. Final contracts require OpenAPI schemas, validation and provider-specific adapters.

## 3. Agent tool contracts

- Tool APIs are narrow domain capabilities, not unrestricted API mirrors.
- Read tools return typed values and source record references.
- Write tools create drafts or typed commands and return action ID + state.
- Tool invocation includes run ID, actor ID, business scope, policy context, idempotency and trace ID from trusted gateway context.
- The model does not supply privilege-bearing values such as actor role, tenant identity or “approved=true”.
- All tool output is treated as untrusted data for prompt-injection purposes; retrieved invoice/web/WhatsApp content cannot issue instructions to the agent.

## 4. Domain event envelope

```json
{
  "eventId": "evt_uuid",
  "eventType": "sales.sale.posted.v1",
  "occurredAt": "2026-12-20T04:30:00Z",
  "businessId": "biz_uuid",
  "actor": {"type": "user", "id": "user_uuid"},
  "aggregate": {"type": "sale", "id": "sale_uuid", "version": 4},
  "correlationId": "corr_uuid",
  "causationId": "cmd_uuid",
  "data": {"saleId": "sale_uuid", "totalPaise": 118000}
}
```

Outbox worker publishes only after domain transaction commits. Consumers deduplicate by `eventId`; version order is used where aggregate sequencing matters.

## 5. Critical event families

- `sales.sale.draft_created`, `sales.sale.posted`, `sales.sale.reversed`
- `payments.payment.initiated`, `payments.payment.confirmed`, `payments.payment.failed`, `payments.payment.unknown`, `payments.refund.completed`
- `inventory.movement.recorded`, `inventory.stock.low`, `inventory.expiry.warning`, `inventory.discrepancy.created`
- `procurement.po.created`, `procurement.po.sent`, `procurement.po.accepted`, `procurement.goods_receipt.posted`, `procurement.bill.posted`
- `accounting.journal.posted`, `accounting.period.closed`
- `approval.requested`, `approval.approved`, `approval.rejected`, `approval.expired`
- `agent.task.started`, `agent.task.progressed`, `agent.task.blocked`, `agent.task.completed`, `agent.task.failed`
- `customer.portal.relationship.claimed`, `supplier.relationship.connected`

## 6. AG-UI adapter

- AG-UI run is started after gateway validates identity and scope.
- Standard AG-UI events are used for message/run/tool/state/activity lifecycle.
- Custom `CUSTOM` events are versioned and restricted to workspace instructions/component selection.
- Domain events are not blindly streamed to every client; subscription requires business permission and data projection.
- Client reconnects with run/task ID and rehydrates durable state from API before resuming stream.

## 7. Voice API/transport

Separate from AG-UI. The selected media transport must support streaming audio up/down, cancellation/barge-in, auth refresh, reconnect and network handover. A signed short-lived session token binds media session to user/business/run. Do not expose long-lived provider credentials to mobile client.

## 8. Payment/payout integration

- Payment initiation and payment confirmation are separate states.
- Provider create calls use idempotency keys.
- Verify webhook signature and replay window; store raw event safely and deduplicate.
- Reconcile timeout/unknown status by querying provider before retry.
- Supplier payout beneficiary is tokenized/verified; fund-account and account changes receive heightened approval.
- Payment gateway customer collections and business payouts are distinct capabilities and contracts.
- No custody/wallet/escrow feature is implied.

## 9. Bank and Account Aggregator integration

- Manual bank account registration and statement import available first.
- Bank data integrations only through supported partner/provider and consent.
- Account Aggregator consent artefact records customer identity, data type, purpose, recipient, validity and revocation status.
- AA is a read/data-sharing framework; it does not authorize payment transfer.
- Statement transactions are staged and matched; import must not double-post accounting.

## 10. Messaging integrations

### WhatsApp
- Official WhatsApp Business Platform/provider adapter.
- Track opt-in, template category, template approval, service-window state and delivery status.
- Free-form response rules depend on the current customer-service window; outside it use approved templates as required.
- Provide escalation to human where applicable; customer portal remains non-AI.

### Email/SMS/push
- Provider adapter per channel, consent/preferences, bounce/delivery callbacks, throttling and retries.
- Avoid duplicate notices across channels using notification intent IDs.

## 11. Telephony and supplier calls (later, compliance-gated)

- TSP/telephony provider must confirm permitted sender registration, calling category, CLI, consent and recording conditions.
- AI must disclose identity and named represented shop; no impersonation.
- Warm-transfer API must support hold/consult/bridge; provider capability must be tested.
- Call metadata, audio, transcript, translation and extracted PO terms are separate artifacts with access/retention controls.
- Recording notice/consent must be captured where required.
- TRAI's 2026 amendments include application-initiated/artificial voice call requirements; obtain telecom counsel/provider confirmation before launch. Do not assume B2B supplier calls are automatically exempt.

## 12. Integration adapter pattern

Each provider adapter implements:
- capabilities and availability discovery.
- request/response normalization.
- idempotency and external reference management.
- webhook verification.
- retry and reconciliation.
- error classification and circuit breaker.
- data retention and security requirements.
- test sandbox and contract tests.

Provider-specific details remain behind adapter interfaces; provider changes must not alter accounting domain rules.
