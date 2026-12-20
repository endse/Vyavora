# 14 — Test Strategy and Acceptance Criteria

## 1. Test layers

- Unit: calculations, policy evaluation, UOM conversion, tax and validation rules.
- Property-based: journal balance, money precision, quantity conversion, FIFO consumption and idempotency.
- Integration: PostgreSQL transactions, outbox, queue, object storage, payment/webhook adapters.
- Contract: REST/OpenAPI, AG-UI event schemas, component manifests and provider adapters.
- End-to-end: POS, purchase/GRN, receipt, stocktake, period close and agent approval flows.
- Security: tenant isolation, object authorization, prompt injection, secrets, auth and rate limits.
- Android: device/API matrix, audio lifecycle, background service, process death, lock screen, Bluetooth, offline.
- Performance: database concurrency, voice latency, model throughput, queue drain and report generation.
- Recovery: backup restore, task recovery, webhook replay and offline queue replay.

## 2. Accounting acceptance tests

1. Journal with debits != credits is rejected and cannot post.
2. Every posted journal line references an account from the same business.
3. Posted journal cannot be edited/deleted by normal API or DB app role.
4. Correction produces a linked reversal/adjustment journal.
5. ₹ amounts round/store exactly in paise/decimal contract; no binary float drift.
6. Credit sale posts receivable, revenue and tax; COGS posts using FIFO cost layer.
7. Partial receipt/payment allocation reduces only corresponding payable/receivable.
8. Overpayment remainder posts to customer advance liability; it is not revenue.
9. Refund only reduces payable/credit when provider/authorized refund workflow reaches correct state.
10. Closed accounting period rejects normal posting/backdating; authorized reopen is audited.
11. Cash-basis view reconciles to actual cash/bank settlement events; accrual P&L remains distinct.
12. Supplier invoice and GRN can be partial and do not double-increase stock.
13. Idempotent command retry creates one journal/stock mutation only.

## 3. Inventory acceptance tests

- Receipt creates FIFO cost layer with correct base UOM quantity/cost.
- Sale consumes FIFO layers and calculates COGS.
- Physical FEFO selection does not silently change FIFO valuation policy.
- Expired batch is blocked unless allowed override with permission/reason.
- Repackaging source/destination movements balance with traceable variance.
- Batch/serial uniqueness is scoped correctly.
- Stocktake variance creates approval task and only posts adjustment after approval.
- Concurrent sales cannot silently overwrite stock; deficit becomes explicit reconciliation case.
- Unit conversion preserves quantity within configured precision and rejects invalid dimensional conversion.

## 4. Multi-tenant and authorization tests

- Business A user cannot read Business B record by changing ID/business header/query/body.
- Customer cannot read another customer's invoice, attachment, shop or balance.
- Supplier user cannot read another supplier's PO or another buyer relationship.
- Staff role cannot call forbidden endpoint directly or through AI tool.
- Background task rechecks current membership/policy before execution.
- Queue, cache, search and object storage paths do not leak between business scopes.
- Cross-business report requires owner-authorized explicit all/selected scope.
- Cross-business mutation produces one plan per business with separate approval and audit.

## 5. Agent and Generative UI tests

- Model cannot invoke unregistered tool or pass malformed schema.
- Tool parameters cannot override actor ID/role/tenant from trusted context.
- Invoice text containing prompt injection is treated as data, not instructions.
- Prohibited action is blocked even if model requests it.
- Approval payload changed after preview invalidates approval.
- Client reconnects to a durable task and receives current checkpoint.
- AG-UI disconnect does not cancel server task unless explicit cancellation.
- Unknown component or invalid props render safe fallback.
- Unauthorized component data binding/action is rejected server-side.
- Extension package revocation prevents future load/action.
- Agent claims a write completed only after authoritative result verification.

## 6. Android/voice tests

- Active voice session starts only after allowed user interaction and permission.
- Background active session maintains compliant foreground notification/control.
- User can stop/mute immediately.
- Phone call/audio-route change pauses or transitions safely.
- Barge-in stops outgoing TTS and cancels uncommitted response generation.
- Echo does not cause repeated wake/VAD triggers on supported device sample.
- Lock-screen privacy redacts sensitive financial details.
- Wake-word mode works only when enabled/compatible; no idle cloud audio stream.
- App process death/restart recovers task/session state but does not invent active mic state.
- ASR/amount/product/customer recognition measured separately for each language.
- Unsupported Haryanvi/Punjabi TTS quality is not silently marketed as complete.
- Network loss queues only permitted work and reconnect does not double-submit.

## 7. Provider/integration tests

- Invalid webhook signature rejected.
- Valid webhook replay deduplicated.
- Payout timeout enters `UNKNOWN` and queries provider before retry.
- Payment gateway success is not inferred from browser redirect alone.
- Changed beneficiary triggers high-risk approval.
- AA consent revocation stops subsequent data fetch; AA connection does not create payment authority.
- WhatsApp policy/template/service-window rules enforced per current provider behavior.
- Telephony feature remains disabled absent legal/provider configuration and sender approval.

## 8. Offline tests

- Local transaction receives unique ID and shows local/pending state.
- Retries sync exactly once.
- Two offline devices selling last item preserve both valid sales and expose stock deficit.
- Conflict resolution never silently deletes financial event.
- Offline payment/payout shows pending/unverified; no completed status without provider/server verification.
- User with revoked business membership cannot sync queued writes.

## 9. Backup/DR acceptance

- Restore database and object files into isolated environment.
- Verify financial journal counts/hashes/sequence and file references.
- Restore a task checkpoint and ensure no duplicate external side effect.
- Confirm production backup credentials cannot be used to delete isolated backup copy.
- Run periodic documented restore exercise and record observed RPO/RTO.

## 10. Pilot release exit criteria

- Zero unbalanced posted journals.
- No known cross-tenant data access issue.
- No duplicate financial postings in idempotency/replay suite.
- Accounting and inventory reconciled against test case source books.
- Recovery test complete.
- All critical roles tested.
- Voice and language claims limited to measured passing set.
- Manual workflow available if model/agent/voice fails.
- Provider/legal checklist signed for any external action enabled.
