# 06 — Agent Orchestration and Autonomy Specification

## 1. Purpose

The agent is the conversational orchestration layer for authorized business operations. It interprets intent, retrieves evidence, plans work, invokes typed tools, stages changes, requests approval and reports verified outcomes. It is not the business system of record and cannot bypass backend policy.

## 2. Logical agent model

### Coordinator
- Maintains user intent, business scope, task plan and response.
- Delegates tasks to logical specialists.
- Prevents duplicate/conflicting writes.
- Combines specialist results and returns a unified explanation.

### Specialist roles (initially logical, sharing one model runtime)
- Sales/POS agent.
- Accounting/collections agent.
- Inventory/replenishment agent.
- Procurement/supplier agent.
- Expenses/reconciliation agent.
- Analytics/forecasting agent.

Do not run independent heavyweight models for every specialist on the initial 16 GB server. Use role-specific prompts/tool allowlists and a shared inference queue. Concurrent reads may run in parallel; mutations are serialized/locked by domain resource and policy.

## 3. Agent lifecycle

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> CONTEXT_RESOLVED
  CONTEXT_RESOLVED --> PLANNING
  PLANNING --> TOOL_RUNNING
  TOOL_RUNNING --> EVIDENCE_READY
  EVIDENCE_READY --> PROPOSED: write required
  EVIDENCE_READY --> RESPOND: read-only
  PROPOSED --> POLICY_CHECK
  POLICY_CHECK --> BLOCKED: prohibited
  POLICY_CHECK --> AWAITING_APPROVAL: approval required
  POLICY_CHECK --> EXECUTING: autonomous allowed
  AWAITING_APPROVAL --> EXECUTING: valid approval
  AWAITING_APPROVAL --> REJECTED
  EXECUTING --> VERIFYING
  VERIFYING --> SUCCEEDED
  VERIFYING --> UNKNOWN: outcome ambiguous
  VERIFYING --> FAILED
  UNKNOWN --> RECONCILING
  RECONCILING --> SUCCEEDED
  RECONCILING --> FAILED
  SUCCEEDED --> RESPOND
  FAILED --> RESPOND
  BLOCKED --> RESPOND
  REJECTED --> RESPOND
  RESPOND --> [*]
```

## 4. Tool contract

Each tool MUST declare:
- Stable tool ID and version.
- Description and JSON input/output schema.
- Read/write classification.
- Required business scopes and permissions.
- Risk category and reversibility.
- Whether approval is mandatory under default policy.
- Idempotency requirements.
- Timeout/retry/reconciliation behaviour.
- Data access classification and audit event.

### Initial read tools
- `search_customers`
- `get_customer_ledger`
- `search_products`
- `get_inventory_position`
- `get_sales_summary`
- `get_profitability_report`
- `get_receivables_ageing`
- `get_supplier_statement`
- `get_purchase_history`
- `get_expense_summary`

### Initial draft/write tools (all server-validated)
- `create_sale_draft`
- `stage_customer_receipt`
- `stage_purchase_draft`
- `stage_expense_draft`
- `stage_stock_adjustment`
- `request_stocktake_adjustment`
- `prepare_customer_reminder`
- `prepare_supplier_purchase_order`
- `submit_action_for_approval`

Tools must not include arbitrary SQL, shell execution or generic unrestricted HTTP requests.

## 5. Autonomy policy

Per business/action policy enum:
- `PROHIBITED`
- `APPROVAL_REQUIRED`
- `AUTONOMOUS_WITHIN_POLICY`

New business defaults: monitor/recommend/prepare enabled; autonomous write disabled until explicitly enabled. Policy may include:
- user/role, business, action/tool, target entity/supplier/category.
- amount, quantity, frequency, date/time, budget and per-period caps.
- reversibility, risk score, anomaly thresholds and beneficiary.
- allowed provider/payment account.
- approval count, maker-checker, step-up auth.
- policy version, activation, expiry and emergency disable.

Policy evaluation must be deterministic and persisted. The LLM can explain a policy result but cannot override it.

## 6. Approval and execution binding

Approval object binds exact canonical payload hash, business ID, actor, action type, amount/currency, supplier/customer, beneficiary, record versions, policy version, supporting evidence IDs and expiry. Any material mutation invalidates prior approval. A human approves a concrete action, not a vague task description.

## 7. Multi-agent concurrency

- Independent read/analysis tasks may execute concurrently within server quotas.
- Mutating commands use domain-level locks/optimistic version checks.
- Stock reservations and payment execution use appropriate serializable/locking semantics.
- Coordinator tracks dependencies and joins results.
- Duplicate tool calls share an idempotency key or are rejected.
- Specialist agent cannot grant another agent permissions.
- Cancellation stops future work but does not erase already committed transactions; compensating action is a separate workflow.

## 8. Durable tasks

Persist fields:
- task ID, run ID, parent task ID, business scope, actor, role snapshot and scope version.
- task type, input reference, plan version, status, progress, checkpoint and retry count.
- policy snapshot and approval references.
- deadline, next-run time, cancellation request and result reference.
- trace/correlation IDs and timestamps.

A task may outlive the client connection. AG-UI is a stream, not durable task persistence. Reconnected clients fetch the task snapshot and then resume event streaming.

## 9. Memory model

Separate scopes:
- business operating memory (approved preferences, policy facts, SOPs).
- supplier relationship memory (contact, language, terms, history).
- staff/user preferences.
- session conversation context.
- task-specific evidence.

Memory records carry provenance, confidence, owner, scope, creation/expiry, sensitivity, approval status and deletion policy. Learned high-risk rules remain suggestions until owner approval. Never infer “trusted supplier” from memory alone; risk policy must evaluate current transaction facts.

## 10. Explainability and action history

Store user request, selected business scope, interpreted intent, tool IDs/versions, validated arguments, model/runtime version, supporting record references, policy/approval results, transaction IDs, outcome and any corrections. Redact sensitive data according to retention/access policy. Avoid storing hidden model chain-of-thought; store concise decision rationale and evidence instead.

## 11. Proactive agent triggers

Trigger examples: inventory threshold, demand signal, overdue receivable, supplier price variance, unusual expense, margin decline, upcoming payable, scheduled briefing. All triggers enter the same workflow and autonomy policy. Deduplicate repeated alerts, rate-limit task creation and support user pause/quiet hours.

## 12. Supplier procurement agent (later phase)

- Supplier discovery and quotation comparison.
- Multichannel communication adapter.
- Explicit AI identity and shop representation.
- Language preference with automatic detection; original transcript + optional translation.
- Negotiation envelope and hard limits.
- Warm handoff and timeout/fallback policy.
- Supplier-specific PO confirmation method.
- Supplier-risk/payment-risk deterministic policy.
- Telephony regulatory and provider approval gates.
- No call recording without required disclosure/consent.

## 13. Failure policy

- Model unavailable: provide manual workflows; mark AI unavailable.
- Tool timeout: retrieve/verify action state before retrying.
- Provider response ambiguous: status `UNKNOWN` and reconciliation, no blind duplicate payout.
- Approval expired: require new approval.
- Scope changed: invalidate plan and re-evaluate.
- Agent hallucination: reject invalid schema/records; show source evidence.
