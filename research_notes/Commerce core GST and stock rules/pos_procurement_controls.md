# Transaction controls in mature POS and procurement systems

Accessed 24 Dec 2026. "Source code" citations are to ERPNext `version-15` and Odoo `19.0` branches, which show actual enforcement rather than documentation claims. Recommended defaults are under **Inferences**: they are design judgements for a small Indian shop, not vendor facts. Specific numbers marked (judgement) have no source.

## 1. Price lists: precedence, breaks, dates, manual override

### Takeaway
Systems split into "most specific wins" (ERPNext, Odoo) and "lowest valid price wins" (Business Central). Use most-specific-wins with a deterministic tie-break, resolve on the server, and treat a cashier's price edit as a permissioned discount.

### Cited Findings
- **ERPNext item price:** filters by price list, unit and validity on the transaction date. It matches the customer's own price or a general price, sorting the customer price first, then the latest `valid_from`. — [get_item_details.py, `get_item_price`](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/get_item_details.py)
- **ERPNext unit rule:** a party's own price in the stock unit beats a general price in the row's unit. — [get_item_details.py, `get_party_price_in_stock_uom`](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/get_item_details.py)
- **ERPNext pricing rules:** the highest `priority` wins. If several rules still match, it throws "Multiple Price Rules exists with same criteria, please resolve conflict by assigning priority". — [pricing_rule/utils.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/pricing_rule/utils.py)
- **ERPNext conditions:** rules carry minimum/maximum quantity and amount plus Valid From / Valid Up To; a blank date is open-ended. — [Pricing Rule docs](https://docs.frappe.io/erpnext/pricing-rule)
- **Odoo:** pricelist rules are ordered `applied_on, min_quantity desc, categ_id desc, id desc` (rule scope first, then the largest quantity break, with id as final tie-break). — [product_pricelist_item.py](https://github.com/odoo/odoo/blob/19.0/addons/product/models/product_pricelist_item.py)
- **Odoo:** pricelists can target customers, groups or periods, but "can always be overridden on the sales order". — [Odoo 19 pricelists](https://www.odoo.com/documentation/19.0/applications/sales/sales/products_prices/prices/pricing.html)
- **Business Central:** best price = "the lowest price with the highest line discount allowed on a given date". It checks customer or group agreement, item, date, unit and minimum quantity. If nothing matches, it uses the item-card price or last direct cost. — [Record special sales prices](https://learn.microsoft.com/en-us/dynamics365/business-central/sales-how-record-sales-price-discount-payment-agreements)
- **Business Central dates:** invoices and credit memos use Posting Date; other documents use Order Date. Two lines with the same settings but different prices raise a message when the list is activated. — [same page](https://learn.microsoft.com/en-us/dynamics365/business-central/sales-how-record-sales-price-discount-payment-agreements)
- **TallyPrime (Indian norm):** price levels such as Wholesaler, Retailer and Dealer, each with an Applicable From date and quantity range. A default level can be set on the party ledger. — [TallyHelp price lists](https://help.tallysolutions.com/set-up-price-list/)
- **Zoho Inventory (search summary, page not opened):** a list applied to one line replaces the transaction-level list for that item; items absent from the list fall back to the default rate. — [Zoho price lists](https://www.zoho.com/us/inventory/help/items/price-list.md)
- **Override, Odoo POS:** optional "Restrict Price Modifications to Managers". — [pos_config.py](https://github.com/odoo/odoo/blob/19.0/addons/point_of_sale/models/pos_config.py)
- **Override, ERPNext:** "Allow User to Edit Price List Rate in Transactions" defaults to off. — [selling_settings.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/selling/doctype/selling_settings/selling_settings.json)
- **Override, Dynamics 365 Commerce:** works only for products configured to allow it. — [POS pricing functions](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-pricing-functions)
- **Override, older AX 2012 docs:** the permission has four levels: higher and lower, higher only, lower only, none. — [POS position permissions](https://learn.microsoft.com/en-us/previous-versions/dynamicsax-2012/pos-position-permissions-form)

### Inferences
- **Recommended order:**
  1. Customer-specific price
  2. Price list assigned to the customer (e.g. wholesale)
  3. Shop default retail list
  4. Item base price
- **Within a tier:** same unit, valid on the document date, highest minimum quantity that is met, latest start date, then id. Reject overlapping identical rows when the price is saved.
- **Trade-off:** most-specific-wins can charge a named customer more than a cheaper general offer. Business Central's rule avoids that but makes a price harder to explain. Show the source of the price.
- **Override:** store `resolved_price`, `price_source_id`, `final_price`, `override_by` and `reason`. Never let it change the master price. Default to no permission for cashiers.
- **Server:** re-resolve the price from item, customer, quantity, unit and date. Do not trust the client's "list price".

### Gaps
- No source states how Business Central ranks an all-customers price beyond "lowest wins".
- MRP (maximum retail price) as a legal ceiling in India was not researched here. It should cap upward overrides on packaged goods, subject to confirmation.

## 2. Discount approval thresholds

### Takeaway
Mature systems set separate per-line and whole-bill limits by role. To close the override loophole, compare the final rate with the reference price, as ERPNext does, not just the discount field.

### Cited Findings
- **Dynamics 365 Commerce:** separate permission-group maximums for line discount amount, line discount percent, total discount amount and total discount percent. If a total discount exceeds the limit, it "is blocked, and no permission override flow is triggered". — [POS pricing functions](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-pricing-functions)
- **ERPNext anti-bypass:** `validate_max_discount` throws if the discount percentage exceeds the item's maximum **or** if `rate < reference_rate × (1 − max%)`, where the reference is the list price (with margin). A lowered rate is therefore caught too. — [selling_controller.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/controllers/selling_controller.py)
- **ERPNext floor:** an optional setting validates the selling price against purchase or valuation rate; default off. — [selling_settings.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/selling/doctype/selling_settings/selling_settings.json)
- **ERPNext approval:** Authorization Rules can require an approver by Grand Total, Net Total or discount %, including average, customer-wise and item-wise discount. — [Authorization Rule](https://docs.frappe.io/erpnext/authorization-rule)
- **ERPNext POS:** "Allow User to Edit Discount" defaults to off. — [pos_profile.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/pos_profile/pos_profile.json)
- **Shopify POS (search summary):** "Apply custom discounts" can be allowed, denied or approval-required. With approval, a manager enters their own PIN. — [POS permissions](https://help.shopify.com/en/manual/your-account/users/roles/permissions/pos-permissions)

### Inferences
- **Calculate one effective discount:** `1 − (final net after line discount, price override and allocated bill discount) ÷ server-resolved price`. Check each line and the whole bill. This also stops stacking a permitted line discount with a permitted bill discount.
- **System promotions** should lower the reference price or be excluded, so that they do not consume the cashier's limit.
- **Defaults (judgement):** cashier 5% per line and per bill; manager 15%; owner unlimited with a reason. Warn on sale below cost for managers; block it for cashiers.
- **Authorisation record:** approver id (not the cashier's session), requester, limit, actual discount, reason, time, and a hash or version of the cart. Any cart change invalidates the approval. Make it single-use, and prevent approving your own request unless you are the owner.

### Gaps
- No vendor documentation found on exactly which audit fields are stored for a manager PIN approval, or on invalidating approval after a cart change.
- Whether a Dynamics 365 price override counts toward the discount cap is unclear. The current page lists the cap only for discount operations, though one search summary claimed otherwise.

## 3. Customer credit limits

### Takeaway
Exposure is normally the net receivable balance (so advances and unapplied credits reduce it) plus uninvoiced commitments. ERPNext blocks with a role override, Odoo and Business Central only warn, and Zoho makes it a preference.

### Cited Findings
- **ERPNext exposure:** `sum(debit) − sum(credit)` over the customer's ledger entries, plus outstanding sales orders and unbilled delivery notes. It blocks when exposure exceeds the limit unless the user holds the configured override role. A limit of 0 or blank means no check. — [customer.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/selling/doctype/customer/customer.py)
- **ERPNext precedence:** customer, then customer group, then company. There is an optional extra block on overdue amount, and an option to skip the check at sales order. — [Credit Limit docs](https://docs.frappe.io/erpnext/credit-limit)
- **Odoo:** partner credit + amount still to invoice + current document. It returns a message for a "yellow banner", i.e. a warning and not a block. — [account_move.py, `_build_credit_warning_message`](https://github.com/odoo/odoo/blob/19.0/addons/account/models/account_move.py)
- **Business Central (search summaries, third-party):** exposure is balance + outstanding orders + shipped-not-invoiced + outstanding invoices, and the standard check only warns. Blocking needs an approval workflow. — [Stoneridge](https://stoneridgesoftware.com/managing-credit-limits-business-central-implementing-credit-limit-approval-process/), [Sana](https://support.sana-commerce.com/Content/ERP-User-Guide/D365BC/Customers/Credit-Limits-D365BC.htm)
- **Zoho Books:** sales orders can be included in the limit. Exceeding it either warns or prevents saving, "depending on the credit limit preference". — [Zoho Books FAQ](https://www.zoho.com/in/books/kb/sales-order/include-sales-orders-amount-in-customers-credit-limit.html)
- **Race handling primitive:** PostgreSQL offers row locks (`SELECT … FOR UPDATE`) and transaction-level advisory locks. — [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)

### Inferences
- **Formula:** open invoices − unapplied receipts, advances and credit notes + confirmed uninvoiced orders/deliveries (if used) + the unpaid part of this bill. Do not count amounts tendered now.
- **Default:** block with a manager override and reason; make warn-only a shop setting. Distinguish `NULL` (no limit set) from `0` (no credit). ERPNext treats both as unlimited, which is a trap.
- **Race:** lock the customer row inside the posting transaction, recompute exposure, then insert. A check before the transaction is only a UI hint. Use a fixed lock order (customer, then stock rows by id) to avoid deadlocks. Return an "available credit changed" error rather than retrying silently.
- **Uncleared cheques:** do not release credit until cleared, if cheques are tracked.
- **Walk-in customers** cannot buy on credit.

### Gaps
- No vendor documentation found on credit-check concurrency. The locking advice is engineering judgement.
- No official SAP Business One page was opened for its credit/commitment limit detail.

## 4. Sales returns

### Takeaway
Tie returns to the original line, cap at sold less already returned under a lock, and reuse the original price, discount and tax. Handle no-receipt returns as a separate, more restricted flow.

### Cited Findings
- **Dynamics 365 cap:** return quantity must be ≤ "Available to return"; the screen shows original and previously returned quantities; a reason code is required. — [POS returns](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-returns)
- **Odoo cap:** raises "You cannot refund more than the outstanding quantity for this product", summing earlier non-cancelled refunds. Products refunded together must come from one order. — [pos_order.py](https://github.com/odoo/odoo/blob/19.0/addons/point_of_sale/models/pos_order.py)
- **ERPNext cap:** compares quantities in the stock unit against original less already returned. It also requires the same party, currency and exchange rate, and a return date after the original. — [sales_and_purchase_return.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/controllers/sales_and_purchase_return.py)
- **Tender, ERPNext:** the return copies the original payment rows as negative amounts, net of change given. — [sales_and_purchase_return.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/controllers/sales_and_purchase_return.py)
- **Tender, Dynamics 365:** refund payment policies can limit the methods used; refund to the original card depends on the processor. — [POS returns](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-returns)
- **Tender, Shopify (search summary):** store credit must be enabled; a refund can be all store credit or split with the original method. — [Shopify store credit returns](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/payment-management/store-credit/returns-and-exchanges)
- **Unpaid invoices, ERPNext:** docs ask whether the original is unpaid, part-paid or paid, and say not to cancel the original just because it is unpaid where a credit note is required. — [Sales Return](https://docs.frappe.io/erpnext/sales-return)
- **Tax on partial returns, Dynamics 365:** an optional feature makes tax across several partial returns equal the tax originally charged. — [POS returns](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-returns)
- **No receipt, Dynamics 365:** "Return product" does no validation against the original sale; Microsoft recommends restricting it or requiring a manager override. — [POS returns](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-returns)
- **No receipt, Shopify:** needs a specific permission and a customer with email or phone. Refund is capped at the current price and goes only to a gift card: no cash, card or store credit. — [Unverified returns](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/order-management/unverified-returns)
- **GST credit note:** issued for returned goods; must be declared by 30 November after the financial year of supply or the annual return date, whichever is earlier. Output tax cannot be reduced if a registered recipient has not reversed the credit. — [CGST s.34, CBIC](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html)
- **Recent change:** CBIC shows s.15(3)(b) (post-supply discounts) substituted, and s.34 extended to cover such discounts, from 1 Nov 2026 by the Finance Act 2026. — [CGST s.15, CBIC](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section15_v1.00.html), [s.34](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html)

### Inferences
- **Refund order:**
  1. Reduce the invoice's open balance.
  2. Refund only the excess actually paid, to the original tender (cap each tender at paid less already refunded).
  3. Offer store credit if the customer agrees, or if the original tender is impossible.
- **Proration:** store the allocated bill discount, taxable value and each tax on every sale line at the time of sale. Return `cumulative share − already returned` so the final return absorbs rounding and totals never exceed the original.
- **Stock:** record condition (resaleable, damaged). Only resaleable goods return to sellable stock.
- **No receipt (defaults, judgement):** try phone, item and date lookup first. Otherwise manager approval, customer phone, price at the lowest recent selling price, store credit only, and a value cap. No linked invoice means the GST adjustment needs an accountant's decision; do not automatically reduce output tax.
- **Return window:** configurable; 7–15 days (judgement).

### Gaps
- No vendor documentation found on exactly how a bill-level discount is prorated on a partial return. ERPNext copies the full original discount as a negative when mapping a return, so its behaviour on partial returns should not be copied without testing.
- The CBIC s.15 page still prints the old sub-clauses (i) and (ii) under the new text. Confirm the consolidated wording before relying on it.

## 5. Purchase orders and goods receipts

### Takeaway
Track receiving and billing progress separately, set over-receipt tolerance to 0% by default, record accepted and rejected quantities, and offer "close" (balance will never arrive) as distinct from "cancel".

### Cited Findings
- **States, ERPNext:** Draft, On Hold, To Receive and Bill, To Bill, To Receive, Completed, Cancelled, Closed, Delivered. — [purchase_order.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/buying/doctype/purchase_order/purchase_order.json)
- **Close vs cancel, ERPNext:** use Close "when the remaining balance will never be received or billed". Closing does not reverse stock or accounting already posted, and linked receipts or invoices may prevent cancellation. Material changes use cancel-and-amend. — [Purchase Order docs](https://docs.frappe.io/erpnext/purchase-order)
- **Over-receipt, ERPNext:** percentage allowance per item, else global (no preset, so 0). Beyond it, the system throws unless the user has the over-receive role, in which case it warns. — [status_updater.py](https://github.com/frappe/erpnext/blob/version-15/erpnext/controllers/status_updater.py), [stock_settings.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/doctype/stock_settings/stock_settings.json)
- **Over-receipt, Business Central:** codes carry a tolerance %, can require approval, and can be assigned to an item or vendor. Above tolerance is not allowed; the excess must be handled another way, such as return to vendor. The excess is stored in its own field. — [Over-receipt codes](https://learn.microsoft.com/en-us/training/modules/receive-invoice-dynamics-d365-business-central/receive-more-items-over-receipt-codes)
- **Rejected goods, ERPNext:** separate accepted and rejected quantities and warehouses, so damaged units do not appear as usable stock. The receipt does not create the supplier payable; the invoice does. — [Purchase Receipt](https://docs.frappe.io/erpnext/purchase-receipt)
- **Trap, ERPNext:** "Bill for Rejected Quantity in Purchase Invoice" defaults to **on**. — [buying_settings.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/buying/doctype/buying_settings/buying_settings.json)

### Inferences
- **Minimal lifecycle:** Draft → (Pending approval) → Ordered → Partially received → Received → Closed; Cancelled only when nothing has been received or billed. Derive receipt and billing status from line quantities, not manual flags.
- **Receipt line:** `ordered, previously received, delivered, accepted, rejected/damaged, reason`, with `delivered = accepted + rejected`. Short = ordered − cumulative accepted (still open until closed). Only accepted quantity enters sellable stock.
- **Match enforcement:** supplier must equal the order's supplier; each line must reference an order line with the same item. Unordered items need a separate direct receipt with permission. Lock the order lines while posting.
- **Tolerance default:** 0%; allow per-item values (e.g. 2–5% for loose or weighed goods, judgement).
- **Short-close:** require a reason; do not touch posted receipts. A late delivery needs a reopen or a new order.

### Gaps
- Free or scheme goods (common in Indian distribution, "10+1") were not covered in sources opened. They need a zero-price line rather than over-receipt.

## 6. Matching supplier bills and duplicate detection

### Takeaway
Two-way matching compares bill to order price; three-way also compares billed quantity to received quantity. Default to three-way for goods. Block exact duplicates per supplier per Indian financial year (April–March), and warn on near-duplicates.

### Cited Findings
- **Dynamics 365 Finance:** three-way checks price against the order and quantity against receipts. Price tolerances can be set by item, item group, vendor, vendor group, combination or legal entity. Price-total tolerance may combine a percentage and an amount, and exceeding **either** is a discrepancy. — [Invoice matching](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/accounts-payable-invoice-matching)
- **Dynamics 365 cumulative check:** the line total includes previously posted and pending invoices for that order line. — [same page](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/accounts-payable-invoice-matching)
- **Dynamics 365 defaults (search summary):** the company default price tolerance is 0%, and posting with discrepancies can be set to require approval. — [Set up matching validation](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/tasks/set-up-accounts-payable-invoice-matching-validation)
- **Odoo:** goods default to billing on received quantities. With 3-way matching on, an edited bill becomes "Exception" under Should Be Paid, but Odoo "does not block the changes". — [Control bills](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/purchase/manage_deals/control_bills.html)
- **ERPNext:** "Maintain Same Rate" has a Stop or Warn action (Stop preset, the feature itself off) plus an override role. Requiring an order or receipt before a bill is optional. — [buying_settings.json](https://github.com/frappe/erpnext/blob/version-15/erpnext/buying/doctype/buying_settings/buying_settings.json)
- **Duplicates, ERPNext:** optional (default off). Blocks the same `bill_no` + supplier within the fiscal year of the posting date, ignoring cancelled bills. It compares the text as entered, with no normalisation in the check. — [purchase_invoice.py, `validate_supplier_invoice`](https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/purchase_invoice/purchase_invoice.py)
- **Duplicates, Zoho Books:** the same number is allowed only from a different vendor, or from the same vendor in the next financial year. — [Zoho FAQ](https://www.zoho.com/en-ng/books/kb/bills/repeat-bill-number.html)
- **Duplicates, Odoo:** flags the same reference from the same supplier in the same **calendar** year, and also a different reference with the same supplier, amount and date. — [account_move.py, `_fetch_duplicate_reference`](https://github.com/odoo/odoo/blob/19.0/addons/account/models/account_move.py)
- **Duplicates, Dynamics 365:** parameter "Check the invoice number used" can be set to Reject duplicate. — [Vendor invoices overview](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/vendor-invoices-overview)
- **Business Central:** a setting makes the vendor's external document number mandatory for posting. — [Record purchases](https://learn.microsoft.com/en-us/dynamics365/business-central/purchasing-how-record-purchases)

### Inferences
- **Quantity:** block if cumulative billed > cumulative accepted, less returns. Tolerance 0. Bills arriving before goods stay as draft or "on hold".
- **Price:** no action within the lower of 1% or ₹100 per line (judgement); above that, require manager approval with a reason. Compare net unit price before tax, after discount. Price decreases warn only. Allow a rounding difference of ₹1 per bill.
- **Duplicate key:** store the number exactly as printed for GST, plus a normalised key: uppercase, trim, remove spaces and separators. Unique constraint on `(business, supplier, financial year of the supplier's invoice date, normalised key)` where not cancelled.
- **Do not strip leading zeros for the hard block.** Removing separators can also merge real numbers (`1/23` and `12/3`). Safer: hard-block on case and whitespace normalisation, warn on the aggressive form and on the Odoo-style same amount + date.
- **Use invoice date, not posting date:** a March bill posted in April would otherwise escape ERPNext's scope. Match on supplier GSTIN too, in case the supplier was created twice.

### Gaps
- TallyPrime's duplicate supplier-invoice behaviour was not confirmed from official help. SAP Business One's warn/block option appears only in old community threads.

## 7. Stocktakes

### Takeaway
Count blind, submit for review, have someone else approve, and support partial counts as the norm. Uncounted items must never be zeroed silently.

### Cited Findings
- **Blind by default, Odoo 19:** expected quantity is hidden by default because showing it "can result in users relying on this count instead of performing a new count". It can be shown per request. — [Barcode adjustments](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/barcode/operations/adjustments.html)
- **Blind sheet, Business Central:** the recording report has empty quantity fields. Count recordings are separate from the order that holds expected quantities, and several people can count different subsets. — [Count with documents](https://learn.microsoft.com/en-us/dynamics365/business-central/inventory-how-count-inventory-with-documents)
- **Not blind, Shopify:** review shows Expected and Counted side by side. — [Shopify counts](https://help.shopify.com/en/manual/inventory-and-locations/inventory-counts/performing-and-reviewing-counts)
- **Separation, Shopify:** staff who can only count cannot complete or approve. Managers can reject individual items, which then need a new count. Approval cannot be undone. — [Shopify counts](https://help.shopify.com/en/manual/inventory-and-locations/inventory-counts/performing-and-reviewing-counts)
- **Review, Square:** reviewers sort by quantity or cost variance, override a line, or send the count back. — [Square counts](https://squareup.com/help/gb/en/article/8249-conduct-full-inventory-counts-with-square-for-retail)
- **Full vs cycle, Square:** a full count sets uncounted stock to **zero**; a cycle count leaves other items unchanged. Square recommends counting each variation at least every 90 days. — [Square counts](https://squareup.com/help/gb/en/article/8249-conduct-full-inventory-counts-with-square-for-retail)
- **Movement during the count, Odoo:** a line is flagged outdated ("Quantity has been moved since last count") and applying it opens a conflict dialog. — [stock_quant.py](https://github.com/odoo/odoo/blob/19.0/addons/stock/models/stock_quant.py)
- **Movement during the count, Business Central:** keep the originally calculated lines; do not recalculate expected quantity mid-count. — [Count using journals](https://learn.microsoft.com/en-us/dynamics365/business-central/inventory-how-count-adjust-reclassify)

### Inferences
- **Flow:** Draft → Counting → Submitted → (Recount) → Approved/posted, or Cancelled.
- **Movement:** snapshot expected quantity when the line is counted, and post `variance = counted − expected at count time` as a movement. Never overwrite the current quantity. This allows selling during a count.
- **Recount trigger (judgement):** variance above 5% of quantity **or** ₹500 in value, or any variance on high-value items. A second count is blind to the first, preferably by another person.
- **Approver ≠ counter** by default. A one-person shop needs an explicit owner exemption that is logged.
- **Uncounted:** treat as "not counted" and leave unchanged. Zeroing needs an explicit, listed confirmation. Allow a counted 0, distinct from blank.
- **Cycle:** fast or high-value items monthly, the rest quarterly (judgement; consistent with Square's 90 days).

### Gaps
- No official source among those reviewed gives a numeric recount threshold.

## 8. Offline POS sync

### Takeaway
The device creates a permanent UUID per sale, the server enforces uniqueness and returns the original result on replay. A completed cash sale is accepted as a fact and conflicts go to review; risky operations stay online-only.

### Cited Findings
- **Odoo:** each order has a `uuid` with a database `unique (uuid)` constraint. On sync, an existing non-draft order is not reprocessed and its id is returned; a draft is updated. Lines also carry UUIDs so they are not recreated. — [pos_order.py](https://github.com/odoo/odoo/blob/19.0/addons/point_of_sale/models/pos_order.py)
- **Square:** same key + same request returns the original response; same key + changed request returns an error (behaviour can vary by API). — [Idempotency](https://developer.squareup.com/docs/build-basics/common-api-patterns/idempotency)
- **Shopify offline:** manual discounts and cash work. Discount codes, automatic discounts, returns, exchanges, voids, gift cards and customer lookup/creation do not. Logging out or powering off offline can lose orders. — [Offline features](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/selling-offline/offline-features)
- **Square offline:** payments process on reconnection within 24 hours, no later than 72 hours. — [Square offline payments](https://squareup.com/help/us/en/article/7777-process-card-payments-with-offline-mode)
- **Dynamics 365 returns:** if headquarters is unreachable, the POS uses locally synced return quantities and warns they may be out of date. A resulting over-return may surface as an error at statement posting. When fully offline, only transactions created offline and still on that device can be returned. — [POS returns](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-returns)

### Inferences
- **Identity:** generate the UUID when the sale is completed, persist it with the payload **before** the first send, and never regenerate it on retry. Add device id and a device sequence to reveal missing sales.
- **Server:** unique `(business, client_sale_id)` plus a payload hash. Same hash → original response; different hash → conflict (409). Write the key, sale, stock and ledger in one transaction. Keep the key as long as the sale; do not rely on an expiring cache.
- **Price conflict:** honour the price charged (the customer has left). Recompute on the server using the price-list version and sale time, store the difference and flag it. Do not alter the sale.
- **Stock conflict:** accept, allow negative stock for that sale, and raise an exception for review. Rejecting it would make cash and records disagree.
- **Time:** store both device sale time and server receipt time; flag large clock drift and sales dated in a closed period.
- **Offline limits (default):** cash and externally confirmed UPI/card only. No new credit sales, returns, store credit redemption, or discounts above the cashier's limit. Block sign-out while sales are unsynced. Warn after 24 hours unsynced (judgement).
- **Invoice number:** use a separate number series per device or a reserved block, because a printed number cannot change on sync. Check this against the GST invoice-numbering rules.

### Gaps
- No vendor source reviewed documents how price or stock conflicts are resolved on sync. The conflict rules above are engineering judgement.
- GST invoice-series rules were outside this assignment.
