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

### Added for steps 4 to 6 (agreed 25 December 2026)

| Topic | Decision | Reason |
|---|---|---|
| Taking photos | Each photo is a waiting bill of its own and the camera opens again straight away. More pages can be added later. | Fast in a rush |
| No internet | The phone keeps the photos and sends them later | Nothing is missed |
| Payment | Nothing is chosen beforehand; it must be chosen before saving | A wrong guess would change the money owed |
| Total on the paper | Optional. A difference is shown, and the bill can still be saved. | Finds typing mistakes |
| Closing the day | Warns about paper bills not typed in, but allows it | The shop must be able to close |
| Date | Starts as today, clearly shown, and can be changed to the paper's date | |
| Mistaken photo | Can be removed from the list and put back | |
| AI test | Small models on the owner's computer and one or two outside services, for the test only. The cost is told before any is spent. | `Docs/19`, ADR-010: own servers are the target |
| AI pass mark | At least 8 of 10 lines fully right (item, quantity and price), and at most 1 in 50 wrong without being marked unsure. Otherwise bills stay typed by hand. | Slow checking is worse than typing |
| AI in the code | Behind one adapter, described below | A reader can be changed without touching the screens |

## Reading a bill: one adapter, several readers

Nothing of this is built yet. It comes with steps 5 and 6.

Every reader takes the photos of one bill and gives the same answer: date, bill number, total, and lines with item, quantity and price. Each field also says how sure the reader is. Matching items to the shop's products and marking unsure fields happens after the adapter, the same way for every reader. No reader can save a bill.

| Reader | How it works | For | Against |
|---|---|---|---|
| On the phone | Google ML Kit reads the text, then our own rules or a small text model sorts it into lines | Free, private, should work without internet | Its pages do not promise handwriting. It gives only text and positions. |
| On our own computer or server | A small vision model reads the photo | Private | Needs a graphics card. This computer has 6 GB. |
| Outside service | A hosted vision model reads the photo | Likely the most accurate | Costs money per bill, and photos leave the shop. Needs the owner's explicit choice. |

ML Kit [reads Hindi (Devanagari)](https://developers.google.com/ml-kit/vision/text-recognition/v2/languages) with a separate library that adds [about 4 MB for each script and processor type](https://developers.google.com/ml-kit/vision/text-recognition/v2/android). It is therefore worth testing, but handwritten mixed Hindi and English is its hardest case. All readers are measured on the same photos.

## Assumptions

- The pilot does not wait for AI. Without it, the owner fills in the same form by hand.
- Files can be JPEG, PNG, WebP or PDF, up to 10 MB each and 10 per bill. Large phone photos are shrunk first.
- When the owner corrects an item name, the shop's wording is remembered. Bills mix Hindi and English.
- A repeated paper bill number shows a warning.

## Steps

1. **Finish the current work.** Test it, then stop for approval to commit.
2. **Server.** Fix the 1 MB request limit, tighten file types and permissions, and add hidden removal, the customer link, the timeline and the "To complete" list. Check: tests on real PostgreSQL and file storage, including access from another shop.
3. **Files and customer history on web and Android.** Check: browser and the owner's phone. Stop for review.
4. **Photo-first bills, filled in by hand.** Check: photo taken on the phone, finished on the web, with stock changing once. Stop for review. *Built on 25 December 2026 and checked in the browser and on the owner's phone; review with real handwritten bills is left.*
5. **AI test** on about 30 bills. Stop for the owner to choose the AI and its cost.
6. **AI pre-fill,** measured on bills not used in the test. Stop for final review.

## Needed

- **Owner, before step 5:** about 30 clear photos of real bills, with names and phone numbers covered.
- **CA, before step 4 goes live:** if the customer already has a numbered paper bill, can Vyavora give the same sale a second number? Can bill numbers be out of date order when paper bills are entered late?
