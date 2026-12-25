# Build every reversal from original records

A small Indian retail/wholesale core needs one principle above all others: **freeze tax, discount and cost on each posted line, then derive every return, write-off and correction from that frozen record**, never from today's rate, price or stock cost. Three GST rules decide whether returns are right in December 2026. A tax credit note must be declared by 30 November after the financial year of the original supply. Output tax falls only if a registered buyer has reversed its input tax credit (ITC) or, for other buyers, the tax burden was not passed on. Post-sale discounts have needed no prior agreement since 1 November 2026. Invoice numbers are capped at 16 characters, so `INV/2026-27/000001` is illegal. In stock accounting, sales made below zero need an estimated cost and a separately posted true-up, supplier price differences must be split between stock on hand and cost of goods sold (COGS), and returns re-enter at their original cost. In operations, credit limits, return caps and billed quantities must be checked inside the posting transaction. ITC is blocked today on lost, stolen, written-off, expired and sample stock. A Bill easing part of that passed the Lok Sabha on 24 December 2026, but it is not law and would start on 1 April 2027.

This report separates three kinds of rule. **Law** is cited to statute, rules or circulars. **Accounting** is cited to Ind AS 2 or AS 2. **Design** is a recommendation, often informed by how ERPNext, Odoo or Microsoft Dynamics behaves, and is labelled as such. It did not review the Vyavora code. A chartered accountant (CA) should confirm the open points listed before the conclusion.

## Six GST rules shape every sales invoice

**Choose the tax type from two States, not from the customer's GSTIN alone.** A supply is inter-State when the supplier's location and the place of supply differ, and supplies to or by an SEZ unit are always inter-State ([IGST s.7](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_IGST_Act/active/chapteriv/section7_v1.00.html)). Where goods move, the place of supply is where movement ends for delivery. For an unregistered buyer it is the address on the invoice, and recording only the State name counts; with no address, it is the supplier's location ([IGST s.10](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_IGST_Act/active/chapterv/section10_v1.00.html)). If billing and delivery addresses differ, the delivery address governs ([Circular 209/3/2024](https://gstcouncil.gov.in/sites/default/files/2024-09/circular-no-209-03-2024.pdf)). So an anonymous counter sale is CGST+SGST, while typing an out-of-State address for a walk-in customer turns the sale into IGST. Warn the cashier, and store `place_of_supply_state` on the document.

**Number documents within 16 characters.** Rule 46 requires a consecutive serial, in one or more series, using only letters, digits, "-" and "/", and unique within the financial year ([Rule 46](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html)). The e-invoice portal also rejects numbers starting with 0, "/" or "-" ([NIC API](https://einv-apisandbox.nic.in/version1.03/generate-irn.html)). Because multiple series are allowed, each offline till can own one.

| Format | Length | Result |
|---|---|---|
| `INV/2026-27/000001` | 18 | Not permitted |
| `INV/26-27/000001` | 16 | Valid, no room for a till code |
| `A1/2627/000001` | 14 | Valid, "A1" identifies the till |

**Issue the right document with the right details.** An unregistered buyer's name, address and State are mandatory once taxable value is ₹50,000 or more; a registered buyer's details are always required ([Rule 46](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html)). Below ₹200, an unregistered buyer who does not want an invoice can be covered by a consolidated daily invoice. Exempt goods and composition dealers need a bill of supply instead ([CGST s.31](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section31_v1.00.html)). A mixed taxable and exempt basket can use one invoice-cum-bill of supply only for an unregistered buyer ([Rule 46A](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46a_v1.00.html)). HSN needs 4 digits on B2B invoices up to ₹5 crore turnover (optional on B2C) and 6 digits on all invoices above it, per a secondary reproduction of the CBIC clarification ([CAclubindia](https://www.caclubindia.com/news/cbic-clarifies-hsn-code-rule-mandatory-for-b2b-optional-for-b2c-below-rs-5-crore-turnover-24935.asp)).

**Extract tax from MRP after discounts.** Rule 35 sets tax as inclusive value × rate ÷ (100 + sum of rates) ([Rule 35](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter4/rule35_v1.00.html)). A discount at sale lowers taxable value only if recorded on the invoice ([CGST s.15](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section15_v1.00.html)). Deduct the line discount, allocate the bill discount by value, compute each tax, then get taxable value by subtraction. At 5%, ₹99.00 gives CGST 2.36, SGST 2.36 and taxable 94.28, which still totals ₹99.00. MRP is also a ceiling: selling a packaged commodity above its retail sale price is barred by Rule 18(2) of the Packaged Commodities Rules ([consolidated text, Khaitan & Co](https://www.khaitanco.com/sites/default/files/2026-03/Legal%20Metrology%20%28Packaged%20Commodities%29%20Rules%202011.pdf)), so no upward price override should cross it.

**Round tax to paise per line and the bill once.** Section 170 rounds tax payable under the Act to the nearest rupee but does not mention invoice lines ([CGST s.170](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter21/section170_v1.00.html)). The e-invoice schema sums item taxes and carries a separate round-off field ([NIC API](https://einv-apisandbox.nic.in/version1.03/generate-irn.html)). Follow that structure, and keep the round-off outside taxable value and tax. No ruling found settles line versus invoice rounding.

**Store rates with effective dates.** The main goods rates are now nil, 5%, 18% and 40%, plus special rates of 3%, 1.5% and 0.25% ([TaxGuru summary](https://taxguru.in/goods-and-service-tax/summary-cgst-rate-notification-issued-post-56th-council-meeting.html)). The last 28% entries ended on 1 February 2026, when most tobacco products also moved to valuation on retail sale price ([West Bengal GST](https://comtax.wb.gov.in/GST/GST_PPU/GST_Updates_Dec_2025.pdf)). Keep 12% and 28% available for historical returns.

Official texts pull apart on sales that straddle a rate change. Section 14 weighs supply, invoice and payment dates ([CGST s.14](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section14_v1.00.html)), and the government's September 2025 FAQ repeated that test for "goods/services or both" ([PIB FAQ](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2163560)). Yet Notification 66/2017 makes non-composition suppliers of goods pay at the invoice-based time of supply "including in the situations attracting the provisions of section 14" ([Notification 66/2017](https://gstcouncil.gov.in/sites/default/files/2024-05/notfctn-66-central-tax-english.pdf)). Under that notification, an advance does not fix the rate for goods. **Both readings give the same rate if the invoice is issued on time, at or before removal and on the same side of the change.** So use the invoice-date rate, enforce timely invoicing, and send straddling cases to review.

## Returns reverse the original line, within a deadline

A sales return is a supplier-issued credit note tied to the original invoice. Rule 53(1A) requires the invoice reference, the tax rate and the tax credited ([Rule 53](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule53_v1.00.html)). One note may cover several invoices. It must be declared by **30 November after the financial year of supply, or the annual return date if earlier** ([CGST s.34](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html)). Supplies from FY 2025-26 are therefore already closed; FY 2026-27 supplies close on 30 November 2027 at the latest. After the deadline a credit note may still be issued, but tax liability cannot be adjusted ([Circular 72/46/2018](https://gstcouncil.gov.in/sites/default/files/2024-06/circular-no-72_new.pdf)). The system should still accept the goods and refund, using a commercial credit note with no tax effect.

The original rate applies because the note adjusts the tax charged on that invoice. This follows from the structure of section 34; no CBIC text was found that states it outright. Copy HSN, rate, tax split and place of supply from the sold line. Credit `cumulative share − already returned`, so the last partial return absorbs the paise and totals never exceed the sale.

Since 1 October 2025, output tax cannot be reduced if a registered buyer has not reversed the ITC it took, or if any other buyer has had the tax burden passed on to it ([CGST s.34](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html)). For B2B, track the buyer's reversal as pending, accepted or rejected. For B2C, refund price plus tax and record the tax refunded. Since 1 November 2026 the same credit note route covers post-sale discounts, without the earlier need for a prior agreement ([CGST s.15](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section15_v1.00.html)).

**Purchase returns run the other way, and the buyer cannot issue the GST document.** The Act defines a credit note as one issued under section 34(1), and its debit note covers a supplier who under-charged ([CGST s.2](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter1/section2_v1.00.html)). Call the buyer's paper a "purchase return note", hold the claim as awaiting the supplier's credit note, and reverse ITC only to the extent it was taken ([GSTN advisory](https://www.mahagst.gov.in/public/uploads/gstnadvisory/1760528794_371%20Advisory%20New%20Changes%20in%20Invoice%20Management%20System%20%28IMS%29.pdf)). A registered customer outside the composition scheme can instead return goods as a fresh supply on its own invoice ([Circular 72/46/2018](https://gstcouncil.gov.in/sites/default/files/2024-06/circular-no-72_new.pdf)).

**Stock losses carry a tax cost.** Section 17(5)(h) blocks ITC on goods "lost, stolen, destroyed, written off or disposed of by way of gift or free samples" ([CGST s.17](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter5/section17_v1.00.html)). These reversals go in GSTR-3B Table 4(B)(1) and cannot be reclaimed ([Circular 170/02/2022](https://www.gstcouncil.gov.in/sites/default/files/2024-06/cir-170-02-2022-cgst.pdf)). The pending Bill would release free samples, and expired goods destroyed or written off as a law requires, from 1 April 2027 ([Bill text](https://prsindia.org/files/bills_acts/bills_parliament/2026/CGST_%28A%29_Bill_2026.pdf)). The Lok Sabha passed it on 24 December ([The Federal](https://thefederal.com/category/news/parliament-winter-session-2026-live-lok-sabha-to-take-up-three-gst-amendment-bills-267264)); no Rajya Sabha passage or assent was found. Drive the treatment from an effective-dated reason code.

| Adjustment reason | Reverse ITC today? | If the Bill is enacted |
|---|---|---|
| Theft, breakage, fire | Yes | Yes |
| Unexplained stocktake shortage | Yes, as the cautious default | Yes |
| Expired, disposal required by law | Yes | No |
| Free sample | Yes | No |
| Gift | Yes | Yes |
| Miscount or unit correction | No | No |

## FIFO stays accurate when corrections are separate entries

**Keep layer value, not just unit cost.** Store each FIFO layer's remaining quantity and remaining value in paise. An issue takes a rounded share of what is left, and the issue that empties the layer takes everything. Odoo 17 works this way ([source](https://github.com/odoo/odoo/blob/17.0/addons/stock_account/models/product.py)). Three units bought for ₹10.00 then cost ₹3.33, ₹3.34 and ₹3.33, with nothing left over. Layer cost excludes recoverable GST and is net of trade discounts ([Ind AS 2, para 11](https://webtel.in/image/INDAS2.pdf)). A composition dealer, who cannot recover the tax, must include it.

**Block negative stock by default, but design for it.** If a permitted sale goes below zero, record a shortage and estimate cost from the last layer consumed, then the last receipt, then the item's default. ERPNext stops the document when no valuation rate exists ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/stock/stock_ledger.py)); copy that rather than post zero COGS. When goods arrive, settle the oldest shortage first and post the difference as its own journal. Suppose 2 units are on hand at ₹100, 5 are sold, and 10 later arrive at ₹120:

| Event | Debit | Credit |
|---|---|---|
| Sale of 5 (3 at estimate) | COGS 500 | Inventory 500 |
| Receipt of 10 | Inventory 1,200 | Goods received not invoiced (GRNI) 1,200 |
| True-up, 3 × ₹20 | COGS 60 | Inventory 60 |

Inventory ends at ₹840, which is 7 units at ₹120. Ind AS 2 puts the cost of goods sold in the period the revenue is recognised ([para 34](https://webtel.in/image/INDAS2.pdf)). So date the true-up at the sale if that period is open, otherwise on the first open date. Microsoft Business Central moves such corrections into the next open period ([docs](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-cost-adjustment)) and refuses to close an inventory period with open negative stock ([docs](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-inventory-periods)).

**Separate the batch picked from the cost charged.** Staff should pick the earliest-expiring batch while cost follows FIFO. Specific identification is inappropriate for large numbers of interchangeable items ([Ind AS 2, para 24](https://webtel.in/image/INDAS2.pdf)), and [AS 2](https://resource.cdn.icai.org/69232asb55316-as2.pdf) says substantially the same. Neither standard mentions expiry-based picking by name, so record this as an accounting policy.

**Return goods at the cost that left.** Business Central normally brings returns back at the unit cost at which they were sold, not at current cost ([docs](https://learn.microsoft.com/en-us/dynamics365/business-central/sales-how-process-sales-returns-cancellations)). Create a new layer at the original allocated cost plus any later true-ups. If the item is damaged, reverse the original COGS first, then write down to net realisable value. A full write-off also triggers the ITC reversal above, which links the return screen to the tax ledger. For purchase returns, relieve the original receipt layer. If it is already consumed, take the oldest remaining layer and send the difference to a purchase-return variance within COGS.

**Split supplier price differences by where the goods are.** Clear GRNI at receipt value. Then send the difference on unsold units to Inventory and on sold units to COGS. If 10 units are received at ₹100, 6 are sold and the bill arrives at ₹110, the entry is Dr GRNI 1,000, Dr Inventory 40, Dr COGS 60, Cr Payable 1,100. With its landed-cost setting off, ERPNext instead leaves such a variance sitting in GRNI ([Frappe docs](https://docs.frappe.io/erpnext/why-does-a-purchase-receipt-or-invoice-post-cogs-or-rate-variance-entries)). With several bills, recompute the cumulative layer cost and post only the change.

**Post stocktake variance as a movement.** Compare the count with book stock at the moment of counting, then apply the difference to current stock. If book is 50, the count is 47 and 4 more are sold before approval, the result is 43. Overwriting with 47 would invent stock. If applying the variance would go below zero, reject the line and recount.

**Repacking must create no profit.** Input cost plus direct cost equals output cost plus abnormal loss. Abnormal waste is excluded from inventory cost ([Ind AS 2, para 16](https://webtel.in/image/INDAS2.pdf)). A ₹2,500 bag of 50 kg with 2% normal loss that yields 48 one-kilogram packs puts ₹2,448.98 into stock and ₹51.02 into expense.

## Controls fail unless the server enforces them

**Price and discount.** Resolve price on the server in a fixed order: customer price, assigned list, default list, item price. Within a level, pick the highest quantity break met. Measure one effective discount from the final net rate against the resolved price, covering line discounts, bill discounts and overrides together. ERPNext closes this loophole by rejecting a rate below the permitted floor as well as an excessive discount percentage ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/controllers/selling_controller.py)). Tie each approval to the exact cart, so that any later change voids it.

**Credit.** Exposure is open invoices, less unapplied receipts and credits, plus uninvoiced commitments, plus the unpaid part of the current bill. ERPNext blocks unless a designated role overrides ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/selling/doctype/customer/customer.py)), while Odoo only warns ([source](https://github.com/odoo/odoo/blob/19.0/addons/account/models/account_move.py)). Block with a manager override. Lock the customer row and recompute inside the posting transaction, because two tills can each pass an earlier check. Keep "no limit set" distinct from a limit of zero.

**Returns at the counter.** Cap quantity at sold minus already returned, under a lock. Reduce the invoice's unpaid balance first, then refund only the excess actually paid, to the original tender. Microsoft warns that no-receipt returns skip validation and recommends restricting them ([docs](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-returns)). Require a manager, offer store credit only, and do not reduce output tax automatically, because there is no invoice to reference.

**Purchasing.** Default over-receipt tolerance to zero, and record accepted and rejected quantities separately. Offer "close" for a balance that will never arrive, distinct from "cancel". Match bills three ways, with cumulative billed quantity no greater than accepted less returned. Control quantity and price separately, since an amount-only check lets extra units through at a lower price. Block duplicate bills by supplier, normalised bill number and the **financial year of the supplier's invoice date**. ERPNext uses the posting date's year ([source](https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/purchase_invoice/purchase_invoice.py)), which would let a March bill be entered again in April.

**Stocktakes.** Hide expected quantities, as Odoo does by default because showing them invites copying ([docs](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/barcode/operations/adjustments.html)). Separate counter from approver, with a logged exemption for a one-person shop. Leave uncounted items unchanged. Square's full count sets them to zero ([docs](https://squareup.com/help/gb/en/article/8249-conduct-full-inventory-counts-with-square-for-retail)), a dangerous default for a partial count.

**Offline sales.** Give each sale a permanent UUID on the device before the first send, and enforce uniqueness in the database, as Odoo does ([source](https://github.com/odoo/odoo/blob/19.0/addons/point_of_sale/models/pos_order.py)). A replay with the same content returns the original result; different content is a conflict. A completed cash sale is a fact, so accept it even if it drives stock negative, and raise an exception for review. This is the one automatic exception to the negative-stock block. Keep credit sales, returns and over-limit discounts online-only. No vendor source reviewed documents this conflict policy, so treat it as engineering judgement.

These starting limits have no external authority and should be shop settings:

| Control | Suggested default |
|---|---|
| Cashier / manager discount | 5% / 15% |
| Bill price variance without approval | Lower of 1% or ₹100 per line |
| Stocktake recount trigger | Over 5% of quantity or ₹500 |
| Return window | 7–15 days |
| Unsynced sale warning | 24 hours |

## Eight points need a CA or a date check

| Open point | Safe interim behaviour |
|---|---|
| Section 14 versus Notification 66/2017 for goods | Invoice on time; review straddling sales |
| Out-of-State registered buyer collecting at the counter | Configurable, recorded choice; "or the recipient" in s.10 supports IGST |
| Name and address on credit notes to walk-in customers (Rule 53 has no ₹50,000 threshold) | Capture name and State where possible |
| What proves the buyer's ITC reversal | Store status and evidence per note |
| When to reverse ITC if goods leave before the supplier's note | Move it to a "to be reversed" account on dispatch |
| Retail shrinkage found at stocktake | Reverse ITC by default; no higher-court ruling found |
| Discount agreed before 1 November 2026, note issued after | Manual review |
| Write-down reversals for entities on AS rather than Ind AS | Confirm policy; AS 2 has no matching paragraph |

Two dates need watching. From 1 January 2027, e-invoicing reportedly extends to reverse-charge purchases from unregistered persons ([TaxGuru](https://taxguru.in/?p=1097734)), based on a secondary source. The ITC Bill needs a status check in January. The e-invoice turnover threshold, its reporting deadline and the B2C QR threshold were not verified, and e-way bills and Rule 31D's tobacco formula were outside the research. Confirm each before relying on it. Ind AS 2 was read from a republished copy because the ministry's site was unreachable.

## Conclusion

The tax, stock and control rules meet at a few shared records. If the sale line stores its tax split, allocated discount and FIFO allocations, then returns, late true-ups, supplier variances and ITC reversals become arithmetic on known values. If it does not, no later reporting layer can rebuild them. That makes the data captured at posting the first thing to audit in the existing build, ahead of any screen or report.

The second lesson is that rules here change by date, not by release. Credit-note conditions changed in October 2025, goods rates in February 2026 and discount rules in November 2026, and the ITC block may change in April 2027. Rates, ITC reason codes and credit-note conditions therefore belong in effective-dated tables, so that a March 2027 write-off and an April 2027 write-off can follow different law in the same version of the software.
