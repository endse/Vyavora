# Web and mobile parity checklist

The pilot shop's owner must be able to do every job below on the web and on Android, with the same result. This list decides when a step is finished.

Status on 25 December 2026, after stage A (products, customers and billing). Stage A covers steps 3 and 4 except returns and customer payments, which moved to stage B with step 5. Stage C is step 6.

- **Yes**: works with a real shop's data and has been tested.
- **Part**: works, but something listed in the notes is missing.
- **No**: not built. The server may already support it.

## Shop and account

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Create an account and a shop | Yes | No | 3 | Mobile can add another shop, but only after signing in. |
| Sign in, including the authenticator code | Yes | Yes | 2 | |
| Stay signed in, and sign out everywhere it was used | Yes | Yes | 2 | The sign-in renews itself for up to 30 days of no use. The phone keeps it in secure storage. |
| Reset a forgotten password | No | No | 7 | Run on the server by us. |
| Edit shop details printed on bills | Yes | Yes | 2 | Name, legal name, address, phone, GSTIN, "Trial copy". |
| Switch between shops | Yes | Yes | 2 | |

## Products, customers and suppliers

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| See and search products | Yes | Yes | 3 | Filters for items to check, without a price and without stock. |
| Add and edit a product: price including GST, HSN, rate, unit | Yes | Yes | 3 | The unit cannot change once the item has stock. |
| Units and conversions, such as box to piece | No | No | 3 | |
| Import products from Excel | Yes | Not planned | 3 | The one agreed exception: web only. |
| See customers and what each one owes | Yes | Yes | 3 | Money paid ahead is taken off. |
| Add a customer | Yes | Yes | 3 | Also from inside a bill. |
| Edit a customer: address, GSTIN, credit limit | Yes | Yes | 3 |  |
| See a customer's bills, returns and payments with the balance after each | Yes | Yes | B | |
| See suppliers | Yes | Yes | 3 | |
| Add and edit a supplier | Yes | Yes | 3 |  |

## Sales

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Sell several items for cash | Yes | Yes | 4 | Walk-in customer unless one is chosen. |
| Sell by UPI, card, split payment or on credit | Yes | Yes | 4 | Credit needs a named customer. |
| See the server's tax and total before saving | Yes | Yes | 4 | The same five-item bill gave the same tax, stock and accounts from both. |
| See a past sale with its items and payments | Yes | Yes | 4 |  |
| Add, open and remove photos and PDFs on a bill | Yes | Yes | B | On a new or saved bill. The phone keeps a file until the server has it. |
| Add the customer to a bill after the sale | Yes | Yes | B | Fully paid walk-in bills only. |
| Edit a sale's notes | Part | No | B | Web has it only in the earlier sales screen, which is no longer linked. |
| Take back items from a sale | No | No | B |  |
| Receive a payment from a customer | No | Part | B | The web dialog cannot be submitted. Mobile takes cash only. It pays off the oldest bill first. |
| Print or share the bill as an A4 or A5 PDF | Yes | Yes | 4 | Not yet tried on the shop's own printer. |

## Purchases and stock

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Order from a supplier | No | No | 5 | |
| Receive goods | No | No | 5 | |
| Enter a supplier's bill | No | No | 5 | |
| Review a supplier's bill | Yes | Yes | 5 | |
| Pay a supplier | No | No | 5 | |
| Return goods to a supplier | No | No | 5 | |
| See stock and its value | Part | Part | 5 | Mobile shows only the total value. |
| Count stock | No | No | 5 | |
| Approve a count difference | Yes | Yes | 5 | |

## Books and reports

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Enter opening stock | No | No | 6 | The server accepts it. The Excel import in step 3 uses it. |
| Enter opening cash, bank, customer and supplier balances | No | No | 6 | |
| Record an expense | Yes | No | 6 | Mobile cannot choose a category yet. |
| Day-end totals: sales, cash, UPI, credit | No | No | 6 | |
| Trial balance and balance sheet | Part | Part | 6 | Both say whether the books balance, without the full report. |
| Profit and loss, cash flow, ledger, ageing | No | No | 6 | |
| GST register | No | No | 6 | |

## Assistant and approvals

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Ask the assistant a typed question | Yes | Yes | 6 | |
| Approve or reject what the assistant prepared | Yes | Yes | 6 | |
| Speak to the assistant | No | No | Later | Both voice screens are simulated. They must be hidden or labelled before the pilot. |

## To clear up before the pilot

- Web screens that still say "prototype" or "fictional": customers, purchases, invoice review, voice, analytics and the supplier profile. Each goes when its screen is rebuilt.
- Mobile's sample sale, purchase, return and count forms are deleted. The demo shop button shows only in development.
- Mobile's More tab says purchases, returns, stock counts and expenses are coming next. That line goes with stages B and C.

## For the shop's CA

- On each item, an odd paisa of GST goes to CGST. On a bill with many items, CGST and SGST can therefore differ by a few paise. Is that acceptable, or must they be equal on every bill?
- Opening stock is credited to Owner's Capital (3100). Is that right for this shop?
- The chart of accounts, bill numbering, GST on lost stock and the cost of oversold items also need the CA's approval.
