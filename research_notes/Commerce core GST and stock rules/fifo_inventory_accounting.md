# Perpetual FIFO inventory accounting: edge cases

Scope notes for the writer:
- Checked 24 Dec 2026. ERP behaviour marked "source" was read from public code: ERPNext `version-15`, Odoo `17.0` and `19.0`. Those are moving branches, so pin a commit before quoting lines.
- Worked entries are **ex-GST** and in INR. They are my own illustrations unless marked as from a vendor doc. "Inventory" is the stock asset account and "GRNI" is goods received not invoiced.
- Rules under "Inferences" are design recommendations derived from the findings. They are not quoted from a standard or vendor.
- **Odoo changed model in v19.** The `stock.valuation.layer` file used in 17.0 returns 404 on the 19.0 branch, and "vacuum" no longer appears in the four 19.0 valuation files read. Statements about Odoo's vacuum are true for 17.0, not 19.0.

## 1. Negative stock: COGS at sale, and settlement by a later receipt

### Takeaway
All three ERPs post COGS at sale using an estimated cost, then post a separate correction when the real cost arrives. Never re-price the receipt itself. Send `(actual − estimate) × quantity settled` to COGS, dated in the original period if it is open and otherwise in the first open period.

### Cited Findings
**Estimate used at sale time**
- Odoo 17 values the uncovered quantity at the last FIFO price used, or the product's standard price if there is none. It stores a negative `remaining_qty` on the outgoing layer; the code comment says a correction entry follows when the vacuum runs. — [Odoo 17 product.py, `_run_fifo`](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)
- ERPNext keeps a negative bin in the FIFO queue at the rate of the last bin consumed. — [ERPNext valuation.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/valuation.py)
- If the ERPNext queue is empty, the fallback order is: last stock-ledger valuation rate, item valuation rate, item standard rate, then buying price. If none exists it blocks the document with "Valuation Rate Missing". — [ERPNext stock_ledger.py, `get_valuation_rate`](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/stock_ledger.py)

**Settlement**
- Odoo 17 vacuum: oldest negative layers first, matched against later receipts. It takes `min(receipt remaining, shortage)`, reduces the receipt's remaining quantity and value, and creates a zero-quantity correction layer worth `estimate − actual`. A partial receipt leaves the rest of the shortage open. No entry is made if the difference is zero. — [Odoo 17 product.py, `_run_fifo_vacuum`](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)
- Odoo's own code example: buy 8 @ 10, deliver 10, then buy 2 @ 12. Correction: Cr Stock Valuation 4, Dr Stock Interim (Delivered) 4, then Dr Expense 4, Cr Stock Interim 4. — [same file](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)
- ERPNext documented example: item with no stock and valuation rate 100; delivery note for 1 posts COGS 100; a later purchase receipt at 300 is valued in stock at 100, and the 200 difference is booked to Stock Adjustment / COGS **on the purchase receipt**. — [Frappe docs, negative stock](https://docs.frappe.io/erpnext/stock-adjustment-cogs-with-negative-stock)
- If that receipt is instead **backdated before the delivery**, ERPNext creates a Repost Item Valuation and rewrites the delivery note's COGS from 100 to 300. — [same](https://docs.frappe.io/erpnext/stock-adjustment-cogs-with-negative-stock)
- Business Central (BC): the inbound entry pushes its cost onto the open outbound entry. — [BC item application](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-item-application). Cost adjustment then updates COGS on historic sales with new value entries. — [BC cost adjustment](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-cost-adjustment)

**Date and closed periods**

| System | Date of the correction | Closed period |
|---|---|---|
| Odoo 17 | Expense entry is dated today unless a period date is forced ([source](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)) | Avoided by using the current date |
| ERPNext, later-dated receipt | On the receipt document ([docs](https://docs.frappe.io/erpnext/stock-adjustment-cogs-with-negative-stock)) | Not affected |
| ERPNext, backdated receipt | Original sale's ledger is rewritten ([docs](https://docs.frappe.io/erpnext/stock-adjustment-cogs-with-negative-stock)) | Repost is **refused** if it would touch a closed period, a period-closing voucher or a closing stock balance ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/doctype/repost_item_valuation/repost_item_valuation.py)) |
| BC | Posting date of the related entry; in its example a February charge adjusts the January sale on the January date ([docs](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-cost-adjustment)) | Moves to the first date of the next open period ([docs](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-cost-adjustment)) |

- BC will not let an inventory period close while it has open outbound entries (negative inventory) or unadjusted costs. — [BC inventory periods](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-inventory-periods)
- ERPNext (v15 onward) does not allow negative stock for serial or batch items through the general setting. Batches have a separate setting. — [Frappe docs, Batch](https://docs.frappe.io/erpnext/batch)
- Ind AS 2 para 34: the carrying amount of inventory sold is an expense in the period in which the related revenue is recognised. — [Ind AS 2 text](https://webtel.in/image/INDAS2.pdf)

### Inferences
**Recommended rules**
1. Default: block negative stock. If allowed by permission, record a `shortage` row: sale line, quantity open, estimated unit cost, estimate source.
2. Estimate order: last layer consumed, then last receipt cost, then item default cost. If none, block the sale. Never post a zero cost silently.
3. On receipt, settle open shortages oldest first, **before** the layer becomes available for new sales. Record receipt layer, shortage, quantity, actual cost and estimated cost.
4. Post the full receipt value to Inventory, then the true-up as its own journal linked to both documents. Do not edit the original sale journal.
5. Date the true-up at the original sale date if that period is open, otherwise the first open date. A simpler alternative, used by Odoo and by ERPNext for later-dated receipts, is always to use the receipt date. The simple option leaves COGS in the wrong month when sale and receipt straddle a month-end.
6. Period close: warn or block while shortages exist. If closing anyway, re-estimate at the best known cost.

**Worked example.** On hand 2 @ ₹100. Sell 5. Later receive 10 @ ₹120.

| Event | Dr | Cr |
|---|---|---|
| Sale (2 @ 100 + 3 estimated @ 100) | COGS 500 | Inventory 500 |
| Receipt 10 @ 120 | Inventory 1,200 | GRNI 1,200 |
| Settle 3 × (120 − 100) | COGS 60 | Inventory 60 |

Check: 200 − 500 + 1,200 − 60 = ₹840 = 7 left × ₹120.

- Partial receipt: with only 2 received @ 120, post COGS 40 and leave a shortage of 1.
- If the estimate was too high, the entry reverses direction (Dr Inventory, Cr COGS).
- A later supplier bill at a different price must also reach the settled quantity (section 5).

### Gaps
- The exact unit cost BC uses for a sale with no open receipt was not confirmed in its documentation.
- How Odoo 19 trues up COGS already posted after a negative sale was not established. Its `_run_fifo` extrapolates uncovered quantity at the last known price ([source](https://github.com/odoo/odoo/blob/19.0/addons/stock_account/models/product.py)).
- Whether a material catch-up in a later year is a change in estimate or a prior-period error (Ind AS 8 / AS 5) was not researched. Needs an accountant's view.

## 2. Physical picking (FEFO or manual batch) versus FIFO costing

### Takeaway
For ordinary interchangeable goods, cost need **not** follow the picked batch. FIFO layers can be consumed independently, and both Ind AS 2 and AS 2 call specific identification inappropriate for large numbers of interchangeable items. ERPs differ, so this must be an explicit policy.

### Cited Findings
**Standards**
- Ind AS 2 para 23–24: specific identification is for items not ordinarily interchangeable or segregated for specific projects. It is "inappropriate when there are large numbers of items of inventory that are ordinarily interchangeable", because selection could produce predetermined profit effects. — [Ind AS 2 text](https://webtel.in/image/INDAS2.pdf)
- Ind AS 2 para 25: all other inventory uses FIFO or weighted average, with the same formula for inventories of similar nature and use. Para 26: a difference in location alone does not justify a different formula. Para 27: FIFO **assumes** the first items purchased are sold first. — [same](https://webtel.in/image/INDAS2.pdf)
- AS 2 paras 14–17 say substantially the same. Para 16 adds that the formula should reflect "the fairest possible approximation to the cost incurred". — [ICAI AS 2 (revised 2016)](https://resource.cdn.icai.org/69232asb55316-as2.pdf)

**ERPs**

| System | Batch cost behaviour |
|---|---|
| BC | Lot tracking without the "Specific" costing method: cost does **not** follow the lot number; it follows the selected method. "Specific" fixes all applications to the tracked receipt. ([docs](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-costing-methods)) |
| Odoo 19 | FEFO and other removal strategies affect picking only, "not the valuation method" ([docs](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/cheat_sheet.html)). Optional per-product "Valuation by Lot/Serial number" makes cost follow the lot ([docs](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/valuation_by_lots.html)). |
| ERPNext | New batches default to batch-wise valuation unless disabled in Stock Settings ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/doctype/batch/batch.py)). Issues are then priced at that batch's own average rate ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/serial_batch_bundle.py)). |

### Inferences
**Recommended rules**
1. Keep two independent allocations per issue: `batch_allocations` (quantity, expiry, recall) and `cost_allocations` (FIFO layers).
2. Only their totals must agree, per item and valuation scope. Do not derive a batch's book value from the layers that arrived with it.
3. Offer specific identification only for serialised, non-interchangeable goods, such as individually costed jewellery or used devices. Fix it per item and lock it once stock moves exist.
4. Do not offer a cost choice to the person picking. That is the profit-selection risk both standards describe.
5. Expired-batch write-offs also take FIFO cost, unless specific identification applies.

**Worked example.** Batch A: 10 @ ₹100, expires in June. Batch B: 10 @ ₹120, received later, expires in March. FEFO picks 4 from B.
- FIFO costing: Dr COGS 400, Cr Inventory 400. Quantities: A 10, B 6. Layers: 6 @ 100 and 10 @ 120.
- Batch-following costing would give COGS 480.

### Gaps
- No standard text read addresses FEFO by name. The conclusion comes from paras 23–27.
- Whether batches with materially different remaining life are still "ordinarily interchangeable" is a judgement for the entity and its auditor.

## 3. Customer returns

### Takeaway
Restock at the cost originally charged to COGS, not at current cost. For damaged goods, reverse the original cost first, then write down to net realisable value (NRV) as a separate expense.

### Cited Findings
- BC: returned items typically go back "at the unit cost that they were sold at, not at their current unit cost" (exact cost reversing). — [BC sales returns](https://learn.microsoft.com/en-us/dynamics365/business-central/sales-how-process-sales-returns-cancellations)
- BC also forwards later cost changes to the return. In its example a freight charge moves both the sale and its credit memo from 1,000 to 1,100. — [BC item application](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-item-application)
- Odoo 17 uses the original move's layers, including later correction layers, divided by quantity. — [Odoo 17 stock_move.py](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/stock_move.py). Odoo 19 also values the return pro rata from the original outgoing move. — [Odoo 19 stock_move.py](https://github.com/odoo/odoo/blob/19.0/addons/stock_account/models/stock_move.py)
- ERPNext, for a FIFO item returned against a document, uses the original ledger entry's `abs(stock value difference / quantity)`. Without a source document it falls back to an incoming-rate lookup. A setting can value a standalone return of an expired batch at zero. — [ERPNext sales_and_purchase_return.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/controllers/sales_and_purchase_return.py)
- Ind AS 2 para 9: lower of cost and NRV. Para 28: cost may not be recoverable if goods are damaged. Para 34: write-downs and all losses are expensed when they occur. Para 33: write-downs are reversed, up to the original amount, if NRV recovers. — [Ind AS 2 text](https://webtel.in/image/INDAS2.pdf)
- AS 2 para 20 has the same damaged-goods principle. — [ICAI AS 2](https://resource.cdn.icai.org/69232asb55316-as2.pdf)
- Ind AS 115 para B25: a right-to-recover asset is initially measured at the product's former carrying amount, less expected recovery costs, "including potential decreases in the value to the entity of returned products". — [Ind AS 115 text](https://ca2013.com/rule/indian-accounting-standard-ind-115/)

### Inferences
**Recommended rules**
1. Require the original sale line. Cap the returned quantity at sold minus already returned.
2. Cost = the original allocations plus any true-ups posted since. If a sale used several layers, unwind them in a fixed order. Last-consumed-first is a sensible default.
3. Create a **new** layer dated at the return, storing `source_issue_id`. Do not reinsert it into the old layer.
4. If the original sale is still an unsettled shortage, cancel the shortage before creating a layer.
5. No source sale: use the latest known cost, flag it, and require approval.
6. Damaged stock goes to a non-saleable location so FIFO sales cannot consume it. Goods with no value get a full write-off.

**Worked example.** One unit originally cost ₹100; current cost is ₹120; sold at ₹150.

| Case | Entries |
|---|---|
| Saleable | Dr Sales returns 150, Cr Customer/Cash 150. Dr Inventory 100, Cr COGS 100 |
| Damaged, NRV ₹30 | As above, then Dr Inventory write-down 70, Cr Inventory 70 (or an allowance) |
| Unsaleable | As above, then Dr Damaged goods loss 100, Cr Inventory 100 |

### Gaps
- Revenue-side treatment under AS 9, for entities not on Ind AS, was not researched.
- GST credit-note rules and input-tax-credit reversal on destroyed goods are outside this note.

## 4. Purchase returns

### Takeaway
Return at the cost of the **original receipt**, not the oldest layer. If that layer is already consumed, relieve what remains and send the difference from the supplier's credit to COGS or a purchase-return variance account.

### Cited Findings
- BC: linking a FIFO purchase return to its receipt returns the goods at the correct cost. In its example, a return of the second purchase (20.00) would otherwise be "incorrectly valued" at 10.00 from the first. — [BC item application](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-item-application)
- BC: if the linked entry is already fully applied, the old application is undone and reapplied to use the fixed link. — [same](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-item-application)
- ERPNext searches the FIFO queue for a bin at the original rate and consumes it. If no bin matches, it consumes the oldest. — [ERPNext valuation.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/valuation.py). Any gap between document value and stock value goes to the default expense account, or on a return to the item's expense account if one is set that is not GRNI. — [ERPNext purchase_receipt.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/doctype/purchase_receipt/purchase_receipt.py)
- Odoo 17 values the outgoing return through normal FIFO, so the oldest layer. — [Odoo 17 stock_move.py](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/stock_move.py). It then posts the difference from the original receipt between the expense and stock-input accounts. — [Odoo 17 purchase_stock](https://github.com/odoo/odoo/blob/17.0/addons/purchase_stock/models/stock_move.py)
- Ind AS 2 para 11: purchase cost is net of trade discounts, rebates and similar items. — [Ind AS 2 text](https://webtel.in/image/INDAS2.pdf)

### Inferences
**Recommended rules**
1. Require the receipt line. Cap at received minus already returned.
2. Relieve the original layer first. If it is short, take the oldest remaining layers.
3. Debit GRNI for the unbilled part and Accounts Payable for the billed part.
4. Any difference goes to COGS (sub-account "Purchase return variance"). BC's unwind-and-reapply gives the same profit effect without rewriting old allocations.
5. A supplier restocking fee is an expense, not part of the cost of remaining stock.
6. Block the return if physical stock is insufficient.

**Worked example.** L1 10 @ ₹100, L2 10 @ ₹120.

| Case | Dr | Cr |
|---|---|---|
| Return 2 from L2, still on hand, billed | Payable 240 | Inventory 240 |
| Return 2 from L1, but L1 fully consumed | Payable 200, COGS variance 40 | Inventory 240 (from L2) |
| Return 2 from L2, supplier credits only 220 | Payable 220, Purchase return loss 20 | Inventory 240 |

### Gaps
- No standard read prescribes the P&L line for this difference. COGS is a policy choice consistent with ERP practice.

## 5. GRNI / GR-IR: supplier bill differs from receipt value

### Takeaway
Clear GRNI at the **receipt** value. Split the price variance by where the goods are now: on hand goes to Inventory, already issued goes to COGS. Leaving it in GRNI, which is ERPNext's result when its landed-cost setting is off, creates a balance that must be cleared by hand.

### Cited Findings
- Frappe documented example: receive 10 @ 100, sell 6, billed @ 80. With "Set Landed Cost Based on Purchase Invoice Rate" **off**, GRNI keeps a credit of 200, the 4 on hand stay at 400, and COGS stays at 600. With it **on**, the receipt is revalued to 80 and every later entry is reposted. — [Frappe docs, rate variance](https://docs.frappe.io/erpnext/why-does-a-purchase-receipt-or-invoice-post-cogs-or-rate-variance-entries)
- For a leftover GRNI balance, Frappe advises a journal entry to an account the accountant chooses. — [same](https://docs.frappe.io/erpnext/why-does-a-purchase-receipt-or-invoice-post-cogs-or-rate-variance-entries)
- Odoo 17 splits it. For quantity already out, it posts between expense and the bill's stock account. For quantity on hand, it adds a correction layer and raises the parent layer's remaining value. — [Odoo 17 account_move_line.py](https://github.com/odoo/odoo/blob/17.0/addons/purchase_stock/models/account_move_line.py)
- Odoo 17 partial bills: it replays receipts, returns, bills and refunds in time order to know which bill covers which layer, and attributes billed quantity to already-issued units first. It creates no variance for more than the received, not-yet-billed quantity. — [same](https://github.com/odoo/odoo/blob/17.0/addons/purchase_stock/models/account_move_line.py)
- BC, with expected-cost posting on: receipt posts Dr Inventory (Interim) 95, Cr Inventory Accrual (Interim) 95. The invoice at 100 reverses both and posts Dr Inventory 100, Cr Direct Cost Applied 100. — [BC expected cost](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-expected-cost-posting). Cost adjustment then forwards the change to sales already applied. — [BC cost adjustment](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-cost-adjustment)
- For actual-cost methods BC values receipts at acquisition cost. "Variance" in its docs means actual minus **standard** cost. — [costing methods](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-costing-methods), [variance](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-variance)
- Odoo 19: perpetual accounting affects the stock valuation account at invoice level, and a closing entry handles bills to receive. — [Odoo 19 cheat sheet](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/cheat_sheet.html). Receipt value is taken from posted bills first, then the purchase order for the unbilled quantity. — [Odoo 19 purchase_stock](https://github.com/odoo/odoo/blob/19.0/addons/purchase_stock/models/stock_move.py)
- Double-billing control in ERPNext: a multiple-billing check per receipt line, by **amount** normally and by **quantity** when bill-rate landed cost is on. — [ERPNext purchase_invoice.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/purchase_invoice/purchase_invoice.py). Over-billing beyond an allowance is refused unless the user holds a specific role. — [ERPNext purchase_receipt.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/doctype/purchase_receipt/purchase_receipt.py)

### Inferences
**Recommended rules**
1. Each bill line references a receipt line. Enforce `billed_qty + this_qty ≤ received_qty − returned_unbilled_qty` inside a transaction that locks the receipt line.
2. Control by quantity, not amount. An amount check blocks legitimate price increases and lets extra quantity through at a lower price. Price differences get their own tolerance and approval.
3. Add a unique key on supplier + supplier invoice number + financial year to stop the same bill being entered twice.
4. GRNI debit = billed quantity × receipt unit cost. When the line is fully billed or returned, its GRNI balance must be exactly zero, so the last bill takes the residue.
5. Several bills at different prices: recompute the layer's **cumulative** cost as `billed amounts + unbilled quantity × receipt rate`, split by current location, and post only the change from what was already posted. The result does not depend on bill order. This differs from Odoo 17's issued-first matching.
6. Send the issued share to wherever each unit went: sales to COGS, write-offs to the loss account, repacks to the output layer and onward, returned units back to Inventory. If a customer return created a new layer, revalue that layer too.
7. Bill arrives in a later period: post the COGS share at the bill date. Accrue at period end if a price change is already known.

**Worked example A.** Receive 10 @ ₹100, sell 6, billed @ ₹110.

| Event | Dr | Cr |
|---|---|---|
| Receipt | Inventory 1,000 | GRNI 1,000 |
| Sale | COGS 600 | Inventory 600 |
| Bill | GRNI 1,000, Inventory 40, COGS 60 | Payable 1,100 |

**Worked example B (billed @ ₹80).** Dr GRNI 1,000; Cr Payable 800, Cr Inventory 80, Cr COGS 120.

**Worked example C (two bills, 6 of 10 sold).**
- Bill 1, 5 @ ₹110: cumulative cost 550 + 500 = 1,050, or 105 a unit. Dr GRNI 500, Dr COGS 30, Dr Inventory 20, Cr Payable 550.
- Bill 2, 5 @ ₹90: cumulative cost 1,000, or 100 a unit. Dr GRNI 500; Cr Payable 450, Cr COGS 30, Cr Inventory 20.
- Net variance is zero, because the average price was ₹100.

### Gaps
- Whether Odoo 19 re-prices COGS already posted when a later bill differs was not established from the code read.
- BC's checks against billing one receipt line twice were not researched.

## 6. Stocktake with sales between snapshot and approval

### Takeaway
No freeze is needed. Compute variance against the book quantity **at the moment of counting**, then apply that difference to current stock. Never overwrite current stock with the counted number.

### Cited Findings
- BC computes expected quantity into a journal and posts the difference between counted and calculated quantity. It warns to keep the originally calculated lines and **not** recalculate, because expected inventory might change and give wrong levels. — [BC physical inventory](https://learn.microsoft.com/en-us/dynamics365/business-central/inventory-how-count-adjust-reclassify)
- Odoo 17 flags a count as outdated if on-hand changed since counting, and asks the user to choose. "Keep Counted Quantity" recomputes the difference against current stock. "Keep Difference" applies the original difference to current stock. — [conflict wizard](https://github.com/odoo/odoo/blob/17.0/addons/stock/wizard/stock_inventory_conflict.py), [stock_quant.py](https://github.com/odoo/odoo/blob/17.0/addons/stock/models/stock_quant.py)
- ERPNext sets quantity and valuation rate as of a chosen posting date and time, with the value difference going to Stock Adjustment by default. — [Frappe docs](https://docs.frappe.io/erpnext/stock-reconciliation)
- For a non-batch FIFO item, ERPNext's reconciliation replaces the whole queue with a single layer at the reconciled rate. — [ERPNext stock_ledger.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/stock_ledger.py)
- Cost of gains: Odoo 17 uses the product's standard price for an inbound move without its own price ([source](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/stock_move.py)); for FIFO items that field is maintained as stock value ÷ quantity ([source](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)). For lot-valued items Odoo 19 uses that lot's most recent cost. — [Odoo lots](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/valuation_by_lots.html)
- BC: backdating an inventory decrease does **not** reapply existing entries to restore true FIFO flow. — [BC costing methods](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-costing-methods)
- Ind AS 2 para 34: all losses of inventories are expensed in the period the loss occurs. — [Ind AS 2 text](https://webtel.in/image/INDAS2.pdf)

### Inferences
**Recommended rules**
1. Store `counted_at` per line, not just per session. `book_at_count` = ledger quantity at that time.
2. `variance = counted − book_at_count`. This is fixed at counting and applied as a movement on approval: `new on hand = current on hand + variance`.
3. Recompute `book_at_count` if a movement with an earlier effective time syncs later, such as an offline sale made before the count. Show the change to the approver.
4. Loss: consume FIFO layers. Gain: add a new layer at the weighted average cost of layers on hand, else last known cost, else require a cost entry. Do not collapse existing layers.
5. If a gain corrects an earlier shrinkage on the same item, reversing at that shrinkage cost is a reasonable refinement.
6. Post on the approval date. For a year-end count approved later, post on the count date while that period is open.

**Can a loss exceed available layers?** A loss alone cannot exceed the book quantity at the count, because counted ≥ 0. Movements after the count can cause it. If `current on hand + variance < 0`, more was sold afterwards than was physically present plus received, so the count or a timestamp is wrong. Reject the line and require a recount. Do not create a shortage from a stocktake.

**Worked example.** Book 50 at 10:00, counted 47, then 4 sold. Current book is 46. Oldest layer is ₹100.
- Variance −3. Dr Stock shrinkage 300, Cr Inventory 300. New on hand 43.
- Overwriting with 47 would post a false **gain** of 1 and leave stock overstated by 4.
- Gain case: variance +2, average cost ₹110. Dr Inventory 220, Cr Stock adjustment gain 220.
- Rejected case: book 10, counted 2 (variance −8), then 5 sold. Current 5 − 8 = −3, so recount.

### Gaps
- BC's cost for a positive physical-inventory adjustment was not confirmed.
- No standard text read prescribes the cost of found stock. Average cost on hand is a policy choice.

## 7. Repacking and bulk breaking

### Takeaway
A repack moves cost and creates no profit. Output cost equals the FIFO cost of inputs plus direct repacking cost. Normal wastage stays in the output's unit cost and abnormal wastage is expensed.

### Cited Findings
- Ind AS 2 para 16(a) excludes "abnormal amounts of wasted materials, labour or other production costs" from inventory cost. Para 10 and 12 include conversion costs. Para 14 allows a rational and consistent split, such as relative sales value, when several products come from one process. — [Ind AS 2 text](https://webtel.in/image/INDAS2.pdf)
- AS 2 para 13(a) has the same abnormal-waste exclusion. — [ICAI AS 2](https://resource.cdn.icai.org/69232asb55316-as2.pdf)
- ERPNext Repack: finished rate = (outgoing cost − manually rated outputs) ÷ finished quantity. With several finished goods, rates must be set manually. Additional costs are shared by basic amount. — [ERPNext stock_entry.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/doctype/stock_entry/stock_entry.py)
- BC assembly: components are consumed and output is posted at **actual** cost, never expected cost. Later component cost changes are forwarded to the output. — [BC assembly posting](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-assembly-order-posting)

### Inferences
- The ERPNext repack formula spreads **all** input cost over the actual output, so abnormal waste would be capitalised unless the user separates it. Your design should separate it.

**Recommended rules**
1. One atomic document: input issue, output receipt and loss lines. Assert `input cost + direct costs = output cost + abnormal loss`, to the paisa.
2. Each recipe stores a normal loss percentage. `Expected output = input × (1 − normal %)`. Unit cost = total cost ÷ expected output. Shortfall below expected output × unit cost is abnormal loss.
3. If actual output beats expected, divide total cost by actual output. Do not book a gain.
4. Several output sizes of the same goods: allocate by base quantity (kg, litre). Use relative sales value where outputs differ in kind.
5. Source shortage: block the repack, or reduce it to available stock. Do not allow negative input, because an estimated cost would spread into new layers and then into their sales.
6. Store the input-to-output link so that later bill variances can flow through.

**Worked example.** A 50 kg bag costs ₹2,500. Normal loss is 2% (1 kg). Actual output is 48 packs of 1 kg.
- Unit cost 2,500 ÷ 49 = ₹51.0204. Good output 48 × 51.0204 = ₹2,448.98. Abnormal loss (1 kg) = ₹51.02.
- Dr Inventory (1 kg packs) 2,448.98, Dr Abnormal wastage 51.02, Cr Inventory (bulk) 2,500.00.
- With 49 packs, the whole ₹2,500 goes to the packs and there is no expense.

### Gaps
- Odoo's repack flow (manufacturing or unbuild orders) was not examined.
- The normal-loss threshold is a business estimate. No default was found in the standards.

## 8. Rounding residue when a layer is depleted

### Takeaway
Store each layer's remaining **value**, not only a unit cost. The issue that empties a layer takes everything left, so quantity zero always means value zero.

### Cited Findings
- BC, non-average methods: the residue is calculated once the receipt is fully applied, and posted as a **separate** rounding entry dated at the receipt's last invoiced value entry. Example: 3 units costing 10.00 issue at 3.33 each, then a −0.01 rounding entry. — [BC rounding](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-rounding). Rounding posts between Inventory and Inventory Adjustment. — [BC accounts](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-accounts-in-the-general-ledger)
- Odoo 17 keeps `remaining_value` on the layer. Each issue takes a rounded share of remaining value ÷ remaining quantity, so the last issue takes the balance. — [Odoo 17 product.py](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)
- ERPNext forces stock value to zero when quantity reaches zero, so the residue falls into that entry's value difference. — [ERPNext stock_ledger.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/stock_ledger.py)

### Inferences
**Recommended rules**
1. Store money as integer paise and quantity as fixed-precision decimal. Derive unit cost only for display.
2. `issue_value = remaining_value` if `qty = remaining_qty`, otherwise `round(remaining_value × qty ÷ remaining_qty)`. No separate rounding account is needed.
3. Add a database check: `remaining_qty = 0` implies `remaining_value = 0`, and neither goes below zero.
4. Reconcile regularly: sum of layer values, less the estimated value of open shortages, equals the Inventory GL balance.
5. Use the same last-piece rule for GRNI clearing, return allocations and repack outputs.

**Worked example.** 3 units for ₹10.00, sold singly:

| Issue | Calculation | COGS | Layer left |
|---|---|---|---|
| 1 | 10.00 ÷ 3 | 3.33 | 6.67 |
| 2 | 6.67 ÷ 2 = 3.335, half-up | 3.34 | 3.33 |
| 3 | all remaining | 3.33 | 0.00 |

### Gaps
- None material. The size of the residue is immaterial, but the zero-quantity, zero-value invariant matters for reconciliation.

## 9. Source quality and open verification points

### Takeaway
The findings rest on vendor documentation, vendor source code and standards text. A few official hosts were unreachable, so two standards citations use republished copies.

### Cited Findings
- AS 2 was read from [ICAI's own PDF](https://resource.cdn.icai.org/69232asb55316-as2.pdf).
- Ind AS 2 was read from a [republished copy](https://webtel.in/image/INDAS2.pdf), and Ind AS 115 B25 from [ca2013.com](https://ca2013.com/rule/indian-accounting-standard-ind-115/).

### Inferences
- Ind AS 2's own comparison appendix lists only presentation and numbering differences from IAS 2 ([text](https://webtel.in/image/INDAS2.pdf)), so IAS 2 guidance should carry over on these questions.
- AS 2 as published by ICAI goes from NRV (para 25) straight to Disclosure ([text](https://resource.cdn.icai.org/69232asb55316-as2.pdf)). It has no counterpart to Ind AS 2 para 33's explicit write-down reversal or para 34's "all losses" wording. Label rules that rely on those paragraphs as Ind AS rules, and confirm the policy for AS entities.

### Gaps
- mca.gov.in returned HTTP 403, so the notified text was not checked directly. Confirm no later amendment changes the quoted paragraphs.
- GST effects of returns, write-offs, free samples and price differences are not covered here.
