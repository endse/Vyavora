# Web and mobile parity checklist

The pilot shop's owner must be able to do every job below on the web and on Android, with the same result. This list decides when a step is finished.

Status on 25 December 2026, during stage C. Stage A covered steps 3 and 4 except returns and customer payments, which moved to stage B with step 5. Stage C (step 6: expenses, cash and bank, starting balances, day end and reports) is on both apps; the sample day in `Stage C sample day.md` gives the same figures on each.

The stage B screens were tried in a browser and on a real phone, against a copy of the test shop. The same purchase entered on both gave the same tax, total and accounts.

- **Yes**: works with a real shop's data and has been tested.
- **Part**: works, but something listed in the notes is missing.
- **No**: not built. The server may already support it.

## Shop and account

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Create an account and a shop | Yes | Yes | 3 | Close sign-up to strangers before the server goes on the internet. |
| Sign in, including the authenticator code | Yes | Yes | 2 | |
| Stay signed in, and sign out everywhere it was used | Yes | Yes | 2 | The sign-in renews itself for up to 30 days of no use. The phone keeps it in secure storage. |
| Reset a forgotten password | No | No | 7 | Run on the server by us. |
| Edit shop details printed on bills | Yes | Yes | 2 | Name, legal name, address, phone, GSTIN, "Trial copy". |
| Switch between shops | Yes | Yes | 2 | |
| See today's sales, the money that came in and what needs attention | Yes | Yes | UX 2 | Money in counts old dues paid today, exactly as Day end does. |
| Hide the amounts on Today | Yes | Yes | UX 2 | Kept on each device until the eye is pressed again. Other screens still show amounts. |
| Show the accounts behind a bill, purchase or payment | Yes | Yes | UX 3 | Read only. A payment's accounts open beneath it in the list. |
| Find a customer, supplier, item, bill or page from one place | Yes | Yes | UX 2 | Ctrl+K or the search button on the web, the search button on the phone. |
| Read how to do each job, with drawn pictures | Yes | Yes | Help 1 | `?` on every screen, the Help page, and quick search. |
| Be shown a job step by step on the real screen | Yes | Yes | Help 2 | New bill, receive payment, add purchase, paper bills, add item, add expense and day end. |
| Take a short tour of the app | Yes | Yes | Help 2 | Offered once on Today, then always in Help. |
| Help for collecting dues, promised dates, statements, UPI QR, reminders, customer answers, morning summary, app lock and the business card | Yes | Yes | Dues 5 | App lock is only on the phone; on web its guide says so. |

## Products, customers and suppliers

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| See and search products | Yes | Yes | 3 | Filters for items to check, without a price, without stock and running low. |
| Add and edit a product: price including GST, HSN, rate, unit | Yes | Yes | 3 | The unit cannot change once the item has stock. |
| Be told when an item's stock falls to a limit | Yes | Yes | UX 2 | Only for items where the owner set the limit. |
| Units and conversions, such as box to piece | No | No | 3 | |
| Import products from Excel | Yes | Not planned | 3 | The one agreed exception: web only. |
| See customers and what each one owes | Yes | Yes | 3 | Money paid ahead is taken off. |
| Add a customer | Yes | Yes | 3 | Also from inside a bill. |
| Edit a customer: address, GSTIN, credit limit, email, usual days to pay | Yes | Yes | 3 | Email and usual days to pay came with Dues 1. |
| Tell apart customers with the same name | Yes | Yes | Dues 1 | Each has a number such as C-0042. A similar name asks first. |
| Record how a customer agreed to get reminders | Yes | Yes | Dues 1 | Reminders go only by the ways recorded here. |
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
| Photograph paper bills and type them in later | Yes | Yes | B | Each photo is a bill of its own. Nothing changes in stock, GST or money owed until it is saved. The phone also takes them without internet. |
| Add the customer to a bill after the sale | Yes | Yes | B | Fully paid walk-in bills only. |
| Edit a sale's notes | Yes | Yes | B | On the bill page. |
| Take back items from a sale | Yes | Yes | B | Reduces what the customer owes first, then gives money back. |
| Set the day a credit bill is to be paid | Yes | Yes | Dues 1 | Filled from the customer's usual days. |
| See who to collect from, and call them | Yes | Yes | Dues 1 | Collect dues, under Sell. Today shows how many. |
| Record the day a customer promised to pay | Yes | Yes | Dues 1 | Shows "Promise missed" if the day passes unpaid. |
| Statement of a customer or supplier for any dates, as a PDF | Yes | Yes | Dues 1 | Not yet tried on the shop's own printer. |
| Receive a payment from a customer | Yes | Yes | B | Pays off the oldest bill first. Anything over is kept as an advance. |
| Add the shop's own UPI QR | Yes | Yes | Dues 2 | In Settings, from a photo or picture. On only after a ₹1 payment. The real ₹1 is still to be tried. |
| Show a customer a UPI QR with the exact amount | Yes | Yes | Dues 2 | From Receive payment, a saved bill and a new bill. Still to be tried in the main UPI apps. |
| Record that a QR's money arrived, or did not | Yes | Yes | Dues 2 | QR payments, from Collect dues and Today. Records one payment only, and asks when the rest will come. |
| UPI QR on an unpaid bill's PDF and on a statement | Yes | Yes | Dues 2 | Not on trial copies. Says which day the amount is from. |
| Set the shop's rules for reminders | Yes | Yes | Dues 3 | In Settings. Only a test list gets anything until live sending is on. No message has really been sent yet. |
| Send a reminder now, to one customer or to all who are due | Yes | Yes | Dues 3 | Shows what each one gets before it goes. |
| See messages to a customer, pause reminders, switch off payment links | Yes | Yes | Dues 3 | On the customer's page. |
| PDF of all unpaid bills | Yes | Yes | Dues 3 | Its total equals what the customer owes. |
| Check and settle what a customer said on the payment page, with their proof | Yes | Yes | Dues 3 | From Today, Collect dues, the bell or a notification. Never enters money by itself. |
| Send each new bill, and say when a payment is recorded | Yes | Yes | Dues 3b | Two switches in Settings, off at first. Not really sent yet. |
| See when a customer last opened their own page | Yes | Yes | Dues 3b | On the customer's page. The page itself is on the web only, for the customer's own phone. |
| Bell with notifications, and quiet hours | Yes | Yes | Dues 3 | |
| Morning summary: one push with what waits, with its own switch | Switch only | Yes | Dues 5 | The push itself is for the phone. |
| Business card: one picture with name, phone, address and UPI QR | Yes | Yes | Dues 5 | Web can share or download it, the phone shares it. |
| Push notification on the phone | No | Yes | Dues 3 | Needs the Firebase key's location on the server. Browser push waits for the https server. |
| Print or share the bill as an A4 or A5 PDF | Yes | Yes | 4 | Not yet tried on the shop's own printer. |

## Purchases and stock

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Order from a supplier | Yes | Yes | 5 | |
| Receive goods | Yes | Yes | 5 | With or without an order. The bill can be added later. |
| Enter a supplier's bill | Yes | Yes | 5 | Adds the stock too, unless the goods were received earlier. |
| Review a supplier's bill | Dropped | Dropped | 5 | It was only a mark on the bill. The owner is the only user and enters the bills. |
| Pay a supplier | Yes | Yes | 5 | |
| Return goods to a supplier | Yes | Yes | 5 | From the supplier's bill. The credit reduces what is owed; a cash refund cannot be entered. |
| See stock and its value | Yes | Yes | 5 | |
| Count stock | Yes | Yes | 5 | Items added after a count starts are not in it. |
| Approve a count difference | Yes | Yes | 5 | Now part of the count itself. |

## Books and reports

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Enter opening stock | No | No | 6 | The server accepts it. The Excel import in step 3 uses it. |
| Enter opening cash, bank, customer and supplier balances | Yes | Yes | 6 | More, Starting balances. |
| Record an expense, with or without a GST bill, paid now or later | Yes | Yes | 6 | The owner can add kinds of expense. |
| Cancel an expense or a money entry | Yes | Yes | 6 | Needs a reason. Both entries stay in the books. |
| Move money: cash to bank, cash from bank, owner took, owner added | Yes | Yes | 6 | |
| Day-end totals and drawer count | Yes | Yes | 6 | A closed day is marked changed when something is entered for it later. |
| Balance sheet | Yes | Yes | 6 | |
| Trial balance | Part | Part | 6 | On screen it says whether the books balance. The accounts are in the Excel file. |
| Profit, dues by age, stock value, GST by rate | Yes | Yes | 6 | Stock value is as of today only. |
| Excel file for the CA | Yes | Yes | 6 | Downloaded on web, shared from mobile. |
| GST register, bill by bill and by HSN code | Yes | Yes | 6 | In the Excel file. |

## Assistant and approvals

| Job | Web | Mobile | Step | Notes |
|---|---|---|---|---|
| Ask the assistant a typed question | Yes | Yes | 6 | |
| Approve or reject what the assistant prepared | Yes | Yes | 6 | |
| Lock the app with the phone's fingerprint or PIN | Not needed | Yes | | Android only. The browser and computer have their own lock. |
| Speak to the assistant | No | No | Later | Both voice screens are simulated. They must be hidden or labelled before the pilot. |

## To clear up before the pilot

- Web screens that still say "prototype" or "fictional": invoice review, voice and analytics. Each goes when its screen is rebuilt.
- Mobile's sample sale, purchase, return and count forms are deleted. The demo shop button shows only in development.

## For the shop's CA

- On each item, an odd paisa of GST goes to CGST. On a bill with many items, CGST and SGST can therefore differ by a few paise. Is that acceptable, or must they be equal on every bill?
- Opening stock is credited to Owner's Capital (3100). Is that right for this shop?
- When a supplier rounds their bill, up to ₹1 of rounding goes into the cost of the goods. Is that acceptable?
- A purchase from a supplier without a GST number claims no input GST. Is that right?
- The chart of accounts, bill numbering, GST on lost stock and the cost of oversold items also need the CA's approval.
