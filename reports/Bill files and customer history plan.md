# Bill files, photo-first bills and customer history

Agreed with the owner on 25 December 2026. It covers web and Android, and follows stage A (billing) of the shop pilot.

**Goal:** the owner can attach photos or PDFs to any sales bill, start a bill from a photo of handwritten paper, and see each customer's full history.

**Done when** all three work on the web and on the owner's phone with real files, and the parity checklist says "Yes" for each.

## Scope

**In:** files on sales bills, a "To complete" list, AI pre-fill, adding a customer to a walk-in bill, and a customer timeline.

**Out:** supplier bill files (pilot step 5, using the same files section), old bills kept only for records, customer PDF statements, and AI saving a bill by itself.

## Decisions

| Topic | Decision | Reason |
|---|---|---|
| Customer | Optional, can be added later. The printed buyer details do not change. | Keeps counter sales quick; FR-SALES-003 |
| History | Bills, payments and returns, with no 50-entry limit | Explains the amount owed |
| Removing files | Hidden, but kept with who and when | `Docs/11` |
| Adding files | While making a bill or afterwards. A failed upload never loses the sale. | Owner's choice |
| Photo-only bill | Waits on the server, with no effect on stock, GST or money owed until it is saved | A sale needs items and tax |
| Completed bill | Uses the paper's date, gets a Vyavora number and keeps the paper number | It is a new sale |
| AI | Pre-fills the form and marks unsure fields. The owner always checks and saves. | Misread prices would reach the books |
| AI location | Chosen after a test on real bills | `Docs/19` says own servers only; no model is chosen |

### Added for step 3 (agreed 25 December 2026)

| Topic | Decision | Reason |
|---|---|---|
| History lines | Each shows the balance after it, and whether a return was paid back or taken off what the customer owes | Settles disputes |
| Failed upload | The phone keeps its copy until the server has it and retries when the app opens. The web offers "Try again" and warns before leaving the page. | The paper bill may be gone |
| Camera | The phone's normal camera, the gallery or a PDF. A document scanner may be tried in step 5. | Least that can go wrong |
| Gallery copy | None | Bills hold customer details |
| Wrong customer | A customer added after the sale can be corrected on fully paid bills, with who and when recorded. One chosen while billing cannot: their name is on the bill. | Fixes a wrong tap without moving money owed |

## Assumptions

- The pilot does not wait for AI. Without it, the owner fills in the same form by hand.
- Files can be JPEG, PNG, WebP or PDF, up to 10 MB each and 10 per bill. Large phone photos are shrunk first.
- When the owner corrects an item name, the shop's wording is remembered. Bills mix Hindi and English.
- A repeated paper bill number shows a warning.

## Steps

1. **Finish the current work.** Test it, then stop for approval to commit.
2. **Server.** Fix the 1 MB request limit, tighten file types and permissions, and add hidden removal, the customer link, the timeline and the "To complete" list. Check: tests on real PostgreSQL and file storage, including access from another shop.
3. **Files and customer history on web and Android.** Check: browser and the owner's phone. Stop for review.
4. **Photo-first bills, filled in by hand.** Check: photo taken on the phone, finished on the web, with stock changing once. Stop for review.
5. **AI test** on about 30 bills. Stop for the owner to choose the AI and its cost.
6. **AI pre-fill,** measured on bills not used in the test. Stop for final review.

## Needed

- **Owner, before step 5:** about 30 clear photos of real bills, with names and phone numbers covered.
- **CA, before step 4 goes live:** if the customer already has a numbered paper bill, can Vyavora give the same sale a second number? Can bill numbers be out of date order when paper bills are entered late?
