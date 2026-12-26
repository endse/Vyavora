# UX update plan

Agreed with the owner on 26 December 2026. It takes the useful parts of the research document "Vyavora Universal UX and Navigation".

**Goal:** the owner does every daily job quickly, sees the shop's position at a glance and enjoys using the app, while the CA can still check the accounts.

**It worked when** the five main jobs start within two taps from any section, web and phone offer the same things, and the owner has used it for a real day without asking where something is.

## Decisions

| Topic | Agreed |
|---|---|
| For whom | The owner, in simple English, with space left for Hindi later |
| Sections | Today, Sell, Stock, Books, with a + button in the middle |
| Look | Warm off-white page, white cards, bright lime buttons with dark lettering. Dark mode stays |
| Colour rules | Green only for money in, red only for overdue or problems, amber only for waiting. Lime is never used for words on a light page: they use a deep green |
| Feel | Small, warm touches. Money, customer bills and errors stay serious |
| Extras | Hide amounts, quick search, accounting proof |
| Old screens | Accounts moves to Books. Charts, Approvals and the assistant leave the menus; their code stays |
| Phone sign-up | Added. Closed to strangers before the server goes on the internet |

- **Today:** sales, money in, 3 big buttons, what needs you, dues, recent bills
- **Sell:** bills, paper bills, customers, payments, returns
- **Stock:** products, stock count, purchases, suppliers
- **Books:** expenses, cash and bank, day end, reports, starting balances, "For your CA"
- **+ button:** new bill, photograph paper bills, receive payment, purchase, expense
- **Shop badge:** settings, switch shop, sign out

## Stages

Each ends with all tests, a check on web and phone, an APK, and the owner's review.

1. **New look and layout:** colours, sections, + button, phone sign-up. Every current screen can still be reached.
2. **Today and speed:** new Today screen, hide amounts, quick search (Ctrl+K on web, a button on the phone). "Money in" must include old dues paid today and match Day end.
3. **Proof and polish:** "Show accounts" on bills, purchases and payments; springy + button, a tick that draws itself, totals that count up, a light buzz, a greeting, drawings on empty screens. Movement stops when the device is set to reduce it.

## Progress

- **Stage 1, built on 26 December 2026, installed on the owner's phone.** The old web Accounts page showed a wrong cash figure, an empty ledger and made-up trend lines, so "For your CA" is a new page with the real trial balance and entries.

- **Stage 2, built on 26 December 2026, installed on the owner's phone.** Choices made while building:
  - "Needs you" lists paper bills to complete, the last day not closed (or changed after closing), a stock count to finish, and items running low.
  - An item has a new optional field, "Tell me when stock falls to". Without it the item never counts as running low.
  - Hidden amounts cover the Today screen only.
  - Search results never show amounts.
  - The server now keeps running when it loses its database connection.

- **Stage 3, built on 26 December 2026, approved by the owner.** Choices made while building:
  - "Show accounts" is at the end of each bill and purchase. A payment has no page of its own, so its accounts open beneath it, in the customer's history and on the supplier's page.
  - It shows the saved entries, with returns and cancellations, and cannot change anything. Every ready-made role may see it, because each may already see entries.
  - Totals count up on Today only, from the amount seen before. Amounts on bills and reports never move.
  - The tick and light buzz come when something is saved, never with an error. The buzz stays when movement is turned off.

## Not included

Hindi and other languages, voice, AI, offline billing, barcode, staff logins, Tally keys, a mascot, sounds, and a native Kotlin rewrite.

## Assumptions

- "Running low" appears only for items where the owner set a limit; every item has a default of 5 that nobody chose.
- Hidden amounts stay hidden until the eye is tapped again.
- No saved data changes, and no database update is expected.
