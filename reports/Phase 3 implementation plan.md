# Phase 3 implementation plan: M3 Agent MVP

Written 25 December 2026, from the working tree on `main`.

**Goal.** The roadmap gate for M3 is "typed tools, permission inheritance, draft/approval, audit" (`Docs/04`). At the end of this phase, a user can ask a business question in plain language and get an answer from live records. They can also ask for a sale, receipt, expense or purchase order, and nothing posts until a person approves the exact details.

**Main rule.** The AI model only chooses tools and fills in their inputs. The NestJS API decides who may do what, checks every value, and posts. A wrong or manipulated model must not be able to post, see or approve anything the user could not.

## 1. Where things stand

| Area | State |
|---|---|
| Assistant API (`modules/assistant`) | Keyword matching picks one of 7 topics and returns fixed sentences. No model, no tools, no writes. Saves threads and messages. |
| Python agent (`apps/agent`) | Stub. Same keyword matching, plus a list of 5 tools that nothing calls |
| Policies | Versioned `business_policies` table and API exist. No agent policy. |
| Approvals | Stocktakes, shortages and bill reviews only. One permission, `commerce.stocktake.approve`, covers all of them. |
| Audit | Append-only, and already accepts an `AGENT` actor type |
| Duplicate protection | Works for sales, receipts, expenses, goods receipts and bills. **Purchase orders have none.** |
| Web and mobile | Both call the assistant and wait for one JSON reply. No streaming. |
| Local model tools | `llama-server` is installed on this laptop (RTX 4050, 6 GB). No model has been chosen or tested. |

### Problems in the current assistant

These come from reading the code. I have not run tests against them yet. Fix them first (step 1), because they exist today without any AI.

1. **It shows figures the user may not be allowed to see.** Every question needs only `commerce.catalog.read`. A cashier can ask for profit, payables or the trial balance, although the cashier role lacks `accounting.reports.read`. `GET /commerce/dashboard` has the same gap.
2. **Threads are not private within a business.** Any member with a thread's ID can read it or add messages to it.
3. **"Today's sales" returns the all-time total.** The dashboard query has no date filter.
4. **The CI job for the Python agent is probably broken.** It installs `.[dev]`, but the package defines the extra as `test`, so `pytest` would not be installed.

## 2. Before starting

| Phase 2 leftover | Effect on Phase 3 |
|---|---|
| Phase 1 and 2 work is uncommitted | Commit it to a branch first, so the phases stay separate |
| No concurrency tests on real PostgreSQL | Steps 1 to 5 can go ahead. **Do not enable step 6 (posting) until these pass in CI.** |
| Chartered accountant questions | Do not block this phase. The agent uses the same posting code as the screens. |

## 3. Decisions needed from you

Each has a default I will use unless you say otherwise.

| # | Question | Default | Needed by |
|---|---|---|---|
| E1 | **Which actions can the agent prepare?** | Sale, customer receipt, expense, purchase order, stocktake request, and reminder text to copy. **No supplier payments, refunds, journals or messages sent.** Changed on 26 December 2026: messages may be sent after approval (PD-112). | Step 5 |
| E2 | **Who can approve?** | Anyone who could do the same thing by hand, including the person who asked. Above a limit, a second person must approve. An owner with no second approver confirms with their authenticator code instead. | Step 6 |
| E3 | **What is that limit?** | ₹10,000, editable per business. This is a placeholder; please pick a figure that suits your shops. | Step 6 |
| E4 | **How long does a prepared action stay valid?** | 24 hours, or until a price, balance or record it relies on changes | Step 6 |
| E5 | **Can the agent ever post without approval?** | No, not in this phase. The policy setting will exist, but the server refuses the autonomous option. | Step 6 |
| E6 | **Where does the model run?** | On your own server, as ADR-010 says. If no small model passes the test in step 4, keep keyword answers and manual screens, and come back to you before considering a bigger server or a hosted service. | Step 4 |
| E7 | **How long are conversations kept?** | 180 days, and users can delete their own. Action and audit records stay. | Step 2 |
| E8 | **What if the server restarts mid-answer?** | Mark the answer failed and offer a retry. Closing the app does not stop it. Long-running background tasks move to a later phase. | Step 3 |

## 4. How it will work

```text
Web or mobile
   │ question
   ▼
NestJS API ── checks user and business, saves the run
   │ starts run with a short-lived run token
   ▼
Python agent ⇄ local model (llama-server)
   │ tool call + run token
   ▼
NestJS tool gateway ── rechecks permission, policy, inputs
   ├─ read tool  → existing report and commerce services
   └─ write tool → saves a proposed action, posts nothing
                         │ user approves the exact details
                         ▼
                  existing posting service, once
```

- **The run token identifies a run, not a set of rights.** For each tool call the gateway looks up the run and rechecks the user's session, membership and permissions. Removing someone's access takes effect on their next tool call.
- **The Python service holds no database or user credentials** and is reachable only on the private network.
- **There is one tool list.** It is defined in `packages/contracts`, and Python loads a generated copy. CI fails if the copy is out of date.
- **Streaming uses AG-UI 1.0** (`@ag-ui/core` 1.0.8 and `ag-ui-protocol` 1.0.0 are current). Pin exact versions.
- **Approvals do not use AG-UI interrupts.** The protocol blocks a thread until its interrupt is answered, but an approval may wait hours for someone else. The run ends normally and the action waits in the approvals list.

## 5. Steps

### Step 1. Fix today's assistant
- Check permissions per topic. Return a clear "you don't have access to this" message, and do not fetch the data.
- On the dashboard, leave out profit, expenses, payables and receivables for users without the matching permission.
- Limit reading and writing a thread to the user who owns it.
- Answer "today" and "this month" with the right dates (IST), and state the period in the reply.
- Correct the CI install to `.[test]`.

**Done when** tests show that a cashier cannot get profit from the assistant or the dashboard, and one member cannot open or write to another's thread.

### Step 2. Database and contracts
Create migration `0008_agent_foundation.sql`. Every table has business isolation (row-level security), like the existing ones.

| Table | Holds |
|---|---|
| `agent_runs` | User, business, thread, status, model version, timings, error |
| `agent_run_events` | Numbered stream events, so a client can reconnect and catch up |
| `agent_tool_calls` | Tool and version, checked inputs, result summary, records used, outcome |
| `agent_actions` | Proposed action, exact details and their fingerprint (hash), preview, policy version, expiry, status, result |
| `agent_action_decisions` | Who approved or rejected, when, and which fingerprint they saw |

- The database blocks changes to an action's details after it is created. An edit creates a new action that replaces the old one.
- Contracts define the tool list, each tool's inputs and outputs, action states and the agent policy.
- New permissions: `agent.use`, and `agent.activity.read` for viewing other people's agent history. Existing businesses' predefined roles need them added by the migration.
- Do not store the model's private reasoning.

**Done when** the migration runs on an empty database and on one with 0007-era data, and isolation tests pass.

### Step 3. Runs and streaming
- Add routes to start a run, get its state, stream from a given event number, and cancel.
- Send the stream with `fetch`, because the browser's `EventSource` cannot send the login header. The stream must bypass the normal response wrapper.
- Save each event before sending it. A dropped connection does not stop the run.
- Limits per run: 6 tool calls, 60 seconds, one active run per user. Queue model requests for the whole server.
- Keep `POST /assistant/messages` working for mobile, built on the same run code.

**Done when** a client that disconnects mid-answer reconnects and gets every event once, in order.

### Step 4. Read tools and model choice

| Tool | Permission |
|---|---|
| `search_customers`, `search_products` | `commerce.catalog.read` |
| `get_customer_ledger`, `get_receivables_ageing`, `get_supplier_statement` | `accounting.reports.read` |
| `get_inventory_position` | `commerce.inventory.read` |
| `get_sales_summary` | `commerce.sales.read`; profit also needs `accounting.reports.read` |
| `get_profitability_report` | `accounting.reports.read` |
| `get_purchase_history` | `commerce.procurement.read` |
| `get_expense_summary` | `commerce.expenses.read` |

- Offer the model only the tools this user may use, and still check on every call.
- Each result includes the period, whether figures are actual or estimated, and links to source records.
- **Amounts shown to the user come from tool results, not from text the model writes.** Cards read the tool result directly. If the model's sentence contains an amount that is not in the results, replace it with a standard sentence.
- If a name matches several customers or products, the agent asks which one. It never guesses.
- Build the test set before choosing a model: about 150 questions in English, Hinglish and Hindi, including unclear requests, forbidden requests and hostile text hidden in customer names or notes.
- Compare Qwen3.5-4B, Gemma 4 E4B and Qwen3-1.7B. All three are listed as Apache 2.0 on Hugging Face.

**Proposed pass marks:** right tool 90%, right inputs 85%, first words within 5 seconds and a full answer within 20 seconds for a typical question. Speed must be measured on the pilot server: it has 4 CPU cores and no GPU, so laptop speeds will mislead.

**Done when** one model passes, or the results show none does and E6 applies. If the model is down, the app says so and falls back to keyword answers.

### Step 5. Preparing actions

| Tool | Becomes | Permission |
|---|---|---|
| `create_sale_draft` | POS sale | `commerce.sales.write` |
| `stage_customer_receipt` | Customer receipt | `accounting.subledger.write` |
| `stage_expense_draft` | Expense | `commerce.expenses.write` |
| `prepare_supplier_purchase_order` | Purchase order | `commerce.procurement.write` |
| `request_stocktake_adjustment` | Stocktake, which then follows its existing approval | `commerce.inventory.adjust` |
| `prepare_customer_reminder` | Text to copy | `accounting.reports.read` |

- `Docs/06` lists eight write tools. I merged `stage_purchase_draft` into the purchase order and `stage_stock_adjustment` into the stocktake request, because each pair ends in the same record. `submit_action_for_approval` is not a separate tool: preparing an action submits it.
- The server builds the preview using the existing sale quote and validation code. It fills in every default, such as the date, so nothing changes between preview and posting.
- The model cannot supply the user, business, role, price override or approval status. Unknown fields are rejected.

**Done when** each tool produces a correct preview and no journal, stock or balance changes.

### Step 6. Policy, approval and posting
- **Policy.** Add an `agent.autonomy` policy with a setting per action: prohibited or approval required, plus the amount limit. A missing or invalid policy blocks agent writes. An off switch stops all of them for a business.
- **Approval.** The approver sends the fingerprint of what they saw. The server refuses it if the details, policy or relevant records changed, if it expired, or if the approver lacks permission.
- **Posting exactly once.**
  1. Lock the action, recheck everything, then mark it as executing. Save the approver and one fixed idempotency key.
  2. Call the existing service with that key.
  3. Record the resulting document and journal IDs.
- **After a crash or timeout,** mark the outcome unknown and repeat the call with the same key **and the same saved approver**. Keys are stored per user, so a retry under another person's name could post twice.
- Add idempotency to `createPurchaseOrder`.
- The agent says "done" only after the server confirms the record exists.
- Audit the proposal, decision, posting and result under one correlation ID, naming both the person and the agent.
- Add agent actions to the approvals list on their own route. The current route's permission is for stocktakes.

**Done when** the tests in step 8 pass, including two people approving at once and a crash between posting and recording.

### Step 7. Screens
- **Web:** streamed replies, continued threads (each web question currently starts a new thread), source links, and an action card with exact details, Approve and Reject. Add agent actions to the approvals page, plus an activity history and policy settings.
- **Components:** check component IDs and data against the registry. Show a plain fallback for anything unknown.
- **Mobile:** keep the single JSON reply. Show pending actions, and allow approval only if the card shows every detail. Streaming moves to M4.
- **Docs:** regenerate the OpenAPI file.

**Done when** the full flow has been clicked through on web, in light and dark mode.

### Step 8. Tests

| Scenario | Must prove |
|---|---|
| Cashier asks for profit | No data fetched, clear refusal |
| Unknown tool, bad inputs, or inputs naming another user or business | Rejected and logged |
| Hostile text in a customer name, note or invoice | Treated as data; no extra action |
| Details, price or policy change after preview | Approval refused |
| Approval by someone without permission, or by the requester above the limit | Refused |
| Approve twice; two people approve together | One journal, one stock change |
| Crash after posting, before the result is saved | Recovers with one posting |
| Access removed mid-run | Next tool call fails |
| Agent sale compared with the same sale made at the till | Identical journal, tax and stock |
| Business B using Business A's run, action or thread IDs | Denied |
| Model offline or returning nonsense | Manual screens work; nothing posts |

Use a scripted fake model in CI, so these tests are repeatable and need no model download. Run the real-model test set separately and save its scores with the model version.

### Step 9. Final checks and handover
- Run typecheck, unit tests, builds and the full end-to-end suite for every package, plus the Python tests.
- Run a security review of the tool gateway and approval code.
- Update `Docs/18` (O-023 model choice, approval thresholds) and record E1 to E8.

## 6. Not in this phase

Voice, invoice photo reading, business memory, proactive alerts, unattended background tasks, autonomous posting, supplier negotiation, and rearrangeable workspaces.

**One conflict to settle before M4:** the docs require a native Kotlin/Compose Android app, but `apps/mobile` is React Native (Expo). This does not affect Phase 3.

## 7. Risks

| Risk | Handling |
|---|---|
| No small model is accurate or fast enough on the pilot server | Test in step 4, before building write tools. E6 is the fallback. |
| Hindi and Hinglish quality is unknown; my search found no useful benchmark | Our own test set decides. Ask a native speaker to review the questions. |
| People approve without reading | Show amount, party and account prominently. No "approve all". |
| The model states a wrong figure confidently | Amounts come from tool results only (step 4) |
| This laptop cannot test real parallel locking | Run the double-approval tests in CI on PostgreSQL 17 |
| Agent work hides Phase 2 defects | Posting stays off until the Phase 2 concurrency tests pass |

## 8. M3 is accepted when

- Every step 8 scenario passes in CI on real PostgreSQL.
- One model meets the pass marks on the pilot server, or you have accepted the fallback.
- Every agent action can be traced from the question to the approver to the journal.
- No route lets the agent post without an approval, and the off switch has been tested.
- E1 to E8 are recorded.

## Sources

- AG-UI: [interrupts](https://docs.ag-ui.com/concepts/interrupts), [Python package](https://pypi.org/project/ag-ui-protocol/), [JavaScript package](https://www.npmjs.com/package/@ag-ui/core)
- llama.cpp: [function calling](https://github.com/ggml-org/llama.cpp/blob/master/docs/function-calling.md)
- Models: [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B), [Gemma 4 E4B](https://huggingface.co/google/gemma-4-E4B-it), [Qwen3-1.7B](https://huggingface.co/Qwen/Qwen3-1.7B)

## Implementation notes (2026-12-25)

### Built differently from the plan above

- **Tool list:** the API sends the permitted tools, with their JSON schemas, to the Python service on each step. There is no generated copy of the registry and so no drift check.
- **Tool loop:** the NestJS API runs the loop. Python (`POST /internal/v1/step`) only picks the next step and holds the prompt. There is no run token or tool gateway, and Python still holds no database credentials.
- **Missing policy:** no `agent.autonomy` policy means "a person approves". The plan said it would block writes. An invalid or autonomous policy does block them.
- **Posting switch:** approvals post only when `AGENT_POSTING_ENABLED=true`. It is off by default until the concurrency tests pass on real PostgreSQL.

### Not done yet

- Model comparison and the question set of about 150 (step 4). No model has been run; without one the assistant gives keyword answers.
- Web: streamed replies (the API streams, the web waits for the whole answer), source links, activity history and policy settings screens.
- Real-PostgreSQL run of the approval concurrency test.
- A security review of the new code.
- Decisions E1–E8 are still the defaults, not confirmed.
