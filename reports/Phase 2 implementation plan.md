# Phase 2 implementation plan: finish M2 Commerce core

Written 25 December 2026, from the working tree on `main`.

**Goal.** The roadmap gate for M2 is "POS, purchases, FIFO layers, returns and stocktake acceptance" (`Docs/04`). Most of the design and about half of the service code exist. What remains is to make the API compile, rewrite purchasing, connect the new services, and prove it all with tests.

**Rules behind the design:** `reports/Commerce core GST and stock rules.md`.

> **Update, 25 December 2026:** steps 1 to 9 are implemented with the D1 to D4 defaults. Local run: 82 of 83 API end-to-end tests pass (the upload test needs RustFS).
> Still open: concurrency tests on real PostgreSQL, web and mobile screens for the new features, the CA questions, and committing the work. The table below describes the state before implementation.

## 1. Where things stand

| Area | State |
|---|---|
| Migration 0007, schema, contracts | Written. Contracts typecheck. |
| Stock, inventory, sales, catalog services | Rewritten, never run |
| Purchasing (`procurement.service.ts`) | Old code; calls two inventory functions that no longer exist |
| Routes and module | `StockService` is not registered; new features have no routes |
| Expenses, dashboard, approvals, product update | Old code; does not follow the new rules |
| API typecheck | **Fails, 13 errors**: purchasing 5, sales 5, controller 2, dev seeder 1 |
| API unit tests | 22 of 22 pass, but none cover `commerce-rules.ts` |
| Web and mobile typecheck | Pass |
| Phase 2 end-to-end tests | Not run; the API must compile first |

Phase 1 and Phase 2 changes are all uncommitted on `main`.

## 2. Decisions needed from you

Work can start without these. Each has a default I will use unless you say otherwise.

| # | Question | Default | Needed by |
|---|---|---|---|
| D1 | **GST credit on lost or written-off stock.** The research says it must be reversed. No code does this, and the earlier step list missed it. | Record a reason and an estimated reversal, show it as a warning at period close, and post no tax entry until a chartered accountant (CA) confirms the method | Step 6 |
| D2 | **Cost of oversold items.** The research suggests estimating it at sale. `Docs/09` says not to invent cost silently, and the code follows the docs: cost is posted when goods arrive. | Keep the code as it is. Profit is overstated until then, so label it on the dashboard. | Step 5 |
| D3 | **Serial numbers.** FR-INV-007 lists them, but nothing exists in the schema. The roadmap allows advanced tracking to move to P1. | Defer to P1 | Step 9 |
| D4 | **Offline sales.** The API side (duplicate-safe posting, shortage records) belongs here. The device queue belongs with M4. | Keep the device queue out of Phase 2 | Step 9 |

## 3. Steps

### Step 1. Fix sales types
- In `sales.service.ts`, fix the `parseWithZod` input/output type mismatch (lines 177 and 335) and type `issues` as `IssueResult[]` (line 354).
- Fix the type at its source if that does not disturb other callers.

**Done when** `sales.service.ts` has no type errors.

### Step 2. Rewrite purchasing on `StockService`
Build in this order, because each part relies on the one before.

1. **Purchase orders.** Store base-unit quantities. Add detail, accept, cancel and close. Acceptance follows the supplier's verbal/digital setting. Closing needs a reason and differs from cancelling.
2. **Goods receipts.**
   - Match lines to the order's supplier, item and open quantity, capped by `overReceiptPercent`.
   - Record rejected quantities and reasons. Require batch and expiry where the product tracks them.
   - Create stock, then settle open shortages, oldest first.
3. **Supplier bills.**
   - With a receipt: clear Goods Received Not Invoiced (GRNI) at the received value. A non-final bill may not exceed open GRNI.
   - A final bill that differs needs `varianceReason`. Split the difference: unsold units to stock value, sold units to cost of goods sold (COGS). A layer never goes below zero.
   - Without a receipt: debit GRNI, not Inventory. A later receipt with `billId` clears it and may not exceed the uncleared amount.
   - Due date is bill date plus supplier terms. Duplicate check uses supplier, normalised number and financial year.
4. **Purchase returns.**
   - Require a receipt or a bill. Cap at received minus already returned. Prefer the original layers. Reject if stock is short.
   - Unbilled: debit GRNI, no tax. Billed: debit note against that bill, then the supplier's other open bills; keep any remainder for later bills.
   - Use the bill's tax mode. Send the cost-versus-credit difference to COGS.

**Lock order.** `createSale` locks the customer row before stock. The rule for every service is therefore: **customer, then variants, then documents, then subledger**. Nothing may lock a customer after variants. The earlier notes omitted the customer.

**Done when** purchasing typechecks and no code calls the removed inventory functions.

### Step 3. Connect routes and module
- Register `StockService` in `commerce.module.ts`.
- Pass the new arguments to `createStocktake`, `submitStocktakeCount` and `repack`, including the idempotency key for repack. Fix the dev seeder call.
- Add routes, each with an explicit permission:

| Routes | Permission |
|---|---|
| Sale quote | `commerce.sales.write` |
| Batches | `commerce.inventory.read` |
| Stocktake detail | `commerce.inventory.read` (hides expected quantities on blind counts) |
| Stocktake recount, cancel | `commerce.stocktake.approve` |
| Purchase order detail | `commerce.procurement.read` |
| Purchase order accept, cancel, close | `commerce.procurement.write` |
| Price lists, read / write | `commerce.catalog.read` / `commerce.catalog.write` |

**Done when** `tsc --noEmit` passes for the whole API and the app starts in the test harness.

### Step 4. First full test run
Run the existing end-to-end tests now, before changing more behaviour. This is the first time migration 0007 and the rewritten services run together. Fix real defects, and list expectations that changed on purpose for step 7.

### Step 5. Close the gaps in older services
- **Products:** create and update must write dated rows to `product_tax_rates`. Today an update changes only the product's current rate.
- **Approvals:** `resolveApproval` must call `resolveShortage` and `cancelStocktake`. Today, approving a shortage marks it resolved without posting any cost.
- **Customers and suppliers:** price list, credit terms and acceptance method.
- **Expenses:** unpaid needs a supplier; warn on likely duplicates unless `confirmDuplicate`; write an audit record.
- **Dashboard:** use real open balances from the subledger. Exclude GST and returns from sales. Use Indian dates.
- **Period close:** subtract unallocated debit notes from payables. Without this, every partly used debit note shows a false mismatch.

### Step 6. Stock-loss tax record (D1)
- Add a reason to stock write-offs: theft or damage, expired, sample or gift, unexplained shortage, miscount.
- Store the estimated GST credit to reverse. Receipts hold no tax, so the estimate uses the linked bill, or the dated product rate where there is none.
- Cover stocktake losses, written-off sales returns and expensed repacking loss.
- Show the total as a period-close warning. Post nothing to the tax accounts.

This needs new columns. Add them to 0007 only if no lasting database has applied it; otherwise create 0008.

### Step 7. Tests
**Unit:** tax-inclusive prices, partial-return shares, weighted splits, batch picking, price breaks, credit-note deadline, tax mode.

**End to end,** each checking that the trial balance balances and stock value equals the Inventory account:

| Scenario | Must prove |
|---|---|
| Partial receipts, then partial and final bills | GRNI ends at zero |
| Bill price above receipt, some units sold | Difference splits between stock and COGS |
| Bill before goods | Later receipt clears GRNI, no double stock |
| Oversell, then receipt | Shortage settles once, at the arriving cost |
| Return of an oversold line, restocked and written off | No cost created or lost |
| Three partial returns of one line | Total equals the original to the paisa |
| Purchase return, unbilled and billed | Correct tax and payable effect; excess rejected |
| Earliest-expiry batch picked | FIFO cost unchanged; expired stock blocked without override |
| Stocktake with sales during the count | Difference applied, stock not overwritten |
| Self-approval, over-receipt, credit limit | Controls hold on the server |
| Repeated idempotency key | One journal, one stock change |
| Business B using Business A's ids on every new route | Denied |

**Expectations to update:** 18-character numbers in `accounting-core` e2e and the mobile Phase 2 spec; the `10667` purchase-return cost in `commerce-core` e2e, which relied on current FIFO stock rather than the original layer.

### Step 8. Web, mobile and API description
- **Mobile quick sale** works out GST itself at a fixed 18%, so the tender total is wrong for any other rate. Use the new quote route.
- Check the other mobile and web callers against the new required fields.
- Regenerate the OpenAPI file.

### Step 9. Final checks and handover
- Typecheck, unit tests and builds for every package, plus the full end-to-end suite.
- Update `Docs/18` item O-012 (negative stock) and record D1 to D4.
- Give you the CA question list (section 5).

## 4. Risks

| Risk | Handling |
|---|---|
| **Two tills selling at once is untested here.** The local harness uses an embedded database that does not exercise real parallel locking. | Add concurrency tests (last item, credit limit, double return) that run in CI, which has PostgreSQL 17 and Redis. Do not call M2 accepted until they pass there. |
| Migration 0007 rewrites existing rows (tax splits, bill keys, batches) | Test it on a database with 0006-era data, not only an empty one |
| All work is uncommitted | Commit to a branch once step 3 compiles, Phase 1 separate from Phase 2 where files allow |
| Purchasing is the largest unwritten part and touches stock, tax and payables | Build and test its four parts one at a time |

One known local failure is expected: the file upload test needs a storage server that is not on this machine.

## 5. Questions for a chartered accountant

1. How should GST credit be reversed on stock losses, and does it apply to unexplained shortages? (D1)
2. Is posting the cost of oversold items when goods arrive acceptable, including across a period end? (D2)
3. When goods go back before the supplier's credit note arrives, when should the credit be reversed?
4. What proves that a business customer reversed its credit on a return?
5. Which tax type applies when an out-of-state registered buyer collects at the counter?

The research report lists three further points, on rate changes, credit-note details and pre-November 2026 discounts.

## 6. M2 is accepted when

- Every check in step 9 passes, apart from the known upload test locally.
- The concurrency tests pass in CI on real PostgreSQL.
- In every scenario the books balance, stock value matches the Inventory account, and GRNI clears.
- D1 to D4 are recorded, and the CA questions are answered or explicitly accepted as open.
