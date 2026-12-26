# Khatabook comparison, and the plan to add what is missing

**Status on 26 December 2026:** agreed with the owner. Stages 1, 2, 3, 3b and 4 are built. Stage 5 has started: the app lock, cash taken out of the bank and the morning summary are built. **Decided later the same day: WhatsApp carries sign-in codes, reminders and updates, with email as the second way. SMS and its DLT registration wait.** Where this plan says SMS, read it as later. **Pushes to the owner's phone work through Firebase. No message to a customer has really been sent yet:** the server writes them to its log until the accounts in section 4 exist. Two checks from stage 2 still need the owner: a real ₹1 payment to the shop's merchant QR, and the fixed amount in Google Pay, PhonePe, Paytm and BHIM. The messages after a bill or payment were moved from stage 4 into 3b.

## Context

You asked for every Khatabook feature compared with Vyavora, and a plan to add the missing ones so that AI agents can use them later.

**Result:** Vyavora is already ahead on GST, stock, purchases and accounts. Khatabook is ahead on **getting dues paid**: reminders, promised dates, statements, UPI QR. This plan closes that gap first, on web and Android.

**Your decisions (26 December 2026)**

| Topic | Decision |
|---|---|
| First focus | Collecting dues |
| Reminders | Sent automatically by WhatsApp, SMS or email, set per customer in their profile |
| Customer identity | Every customer has their own UUID, with no ambiguity |
| UPI | A **dynamic QR with a fixed amount** for each payment, to the shop's merchant UPI ID. Starts at the full due; the owner can change it. The owner confirms the money arrived; a provider can be added later |
| Paying less than the full due | The customer chooses the amount on the payment page: from the shop's minimum (₹100 to start) up to the full due. Each amount gets its own fixed QR |
| The rest | The page asks for a date, up to 30 days ahead. Reminders wait for it. The customer may set a date once per due; after that only the owner can |
| Not paying | The page offers "Amount is wrong", "I already paid" and "I'll pay later". The first two stop reminders until the owner settles them |
| "I have paid" | Reminders wait until the owner checks. If not received, they resume, and the owner may send a ready message |
| Payment proof | The customer may add a screenshot, the 12-digit UPI reference number, or both. Optional. It helps the owner check and never settles a payment by itself (PD-047) |
| Links | Every reminder has its own unique link, which works for 30 days and always shows the current due. Paying needs no sign-in |
| History and details | Behind an OTP sent by SMS, WhatsApp or email. Shows this shop only: view only, plus the customer's own reminder settings |
| PDF of unpaid bills | One file: a summary page, then each unpaid bill in full. Attached on WhatsApp and email with the first reminder, and again only when the unpaid bills change. On the page it opens only after the OTP |
| Staff | Owner only. No staff screens, attendance or salary |

## 1. Feature comparison

**Limits of this list:** Khatabook's Play Store page and home page came back empty, so I used its App Store page, its blog (2020), a Similarweb copy of the store text and review sites. Features marked † come only from review sites or a competitor. Please check the list against the app on a phone.

| Khatabook feature | Vyavora today | Plan |
|---|---|---|
| **Dues** | | |
| Customer ledger with running balance | Yes | - |
| Supplier ledger† | Part: bills and payments, no running balance | Stage 1 |
| You gave / You got, without a bill | Part: money received yes; cash given to a customer no | Stage 5, needs CA answer |
| Photo on an entry | Yes, on bills | - |
| Collection date | **No.** The server stores a due date, but the bill screens never ask for it | Stage 1 |
| Statement as PDF | **No** | Stage 1 |
| WhatsApp and SMS reminders, automatic | **No.** The assistant only writes text to copy | Stage 3 |
| Reminder to many customers at once | **No** | Stage 3 |
| Message to the customer on every entry | **No** | Stage 3b |
| Call the customer from the app | **No** | Stage 1 |
| Automated reminder calls† | No | Not planned: telecom rules (`Docs/18` O-034) |
| **Payments** | | |
| UPI QR and payment request | **No** | Stage 2 |
| Cards, wallets, confirmed payments | No | Not now: needs a payment provider |
| **Bills and stock** | | |
| GST and non-GST bills, PDF, sharing | Yes | - |
| Stock, low-stock alert, item reports | Yes | - |
| Cash book | Yes, with day end | - |
| Expenses | Yes | - |
| **Shop and app** | | |
| Several khatas or shops | Yes | - |
| Phone and web, several devices | Yes | - |
| App lock | **No.** The fingerprint module exists but no shop screen uses it | Stage 5 |
| 10+ languages | No, English only | Stage 3: messages in Hindi. Stage 5: app in Hindi |
| Automatic backup | **No** | Already in pilot step 7 (server) |
| Works offline† | Part: paper-bill photos only | Not now: you chose online only |
| Business card | No | Stage 5, small |
| Staff access†; attendance and salary (separate Pagarkhata app) | Server roles only | Not planned: owner only |
| Personal khata | No | Not planned: mixes private money into shop books |
| Loans, referral rewards, quiz | No | Not planned: outside the vision |

E-invoice and e-way bills belong to **Biz Analyst**, Khatabook's separate Tally product. They stay a later GST phase (PD-083).

**Only in Vyavora:** double-entry books, FIFO cost, purchase orders, returns with GST, stock counts, balance sheet, the CA's Excel file, and an assistant whose actions need approval.

## 2. Rules for every stage

1. **One service, three users.** Web, Android and the assistant call the same API service. No business rule lives in a screen or a prompt.
2. **A feature is not finished without its agent tool**, in `packages/contracts/src/agent.ts`, with permission and strict input. Reads answer directly. Writes prepare an action that a person approves.
3. **A coverage test** lists every feature with its tool, or a written reason for having none. It fails when a feature is added without either.
4. **AI never decides to send a reminder.** Fixed rules set by the owner do. The assistant can explain, list and prepare.
5. Customers never get AI (PD-101). Messages use fixed templates.

## 3. Stages

Each ends with tests, a check on web and your phone, and your review. I ask before committing and push only when told.

### Stage 1. Who owes, by when, and how to reach them

**Identity.** Each customer already has a UUID (`business_customers.id`) and all records use it. The ambiguity is in `counterparties.service.ts`:
- A new customer is attached to a global account by typed phone number, stored as `verified_phone` although nobody verified it. A mistyped or reused number can join two people across shops.
- **Fix:** every new customer gets a new global UUID, and `verified_phone` stays empty until an OTP check exists. Phone numbers are saved in one format (+91…).
- People cannot read a UUID, so each customer also gets a short number such as **C-0042**, shown in lists, search, statements and the assistant's "which one?" question.
- Adding a similar name shows a warning with the existing customer.

**Customer profile** (`parties.tsx` on web and mobile): email, usual days to pay, reminders on/off, channel order (WhatsApp, SMS, email), message language (English or Hindi), and permission for each channel with date and how it was given. Reminders are **off until permission is recorded**.

**Dues**
- "Pay by" date on credit bills, filled from the customer's usual days.
- "Promised to pay on" date with an optional amount and note. The owner can set or change it at any time. If it passes unpaid, the customer shows as "Promise missed".
- A **Collect dues** page under Sell: late, due today, promised, later. Each row has Call, Receive payment and Statement.
- Today shows "3 customers to collect from" through `needsYou` in `today.ts`.
- Statement PDF for any dates, for customers and suppliers. Reuse `CustomerHistoryService` and split the shared layout out of `bill-pdf.ts`.

**Agent tools:** `list_dues_to_collect`, `get_customer_history`, `get_customer_contact_settings` (read); `record_promise_to_pay` (approval).

### Stage 2. Dynamic UPI QR with a fixed amount

**Setup.** In shop settings, add the merchant UPI ID by scanning or uploading the shop's existing QR, so the ID, name and merchant code are read exactly. A real ₹1 payment must succeed before the QR is switched on.

**Each payment gets its own request and QR**
- It holds the customer, exact amount, a reference such as `C-0042 INV-00118`, and a status: waiting, customer says paid (stage 3), money arrived, not received, replaced or cancelled.
- The amount starts at everything the customer owes. Typing another amount makes a new QR and marks the old request replaced. For a new bill, it is that bill's UPI part.
- The QR gives `am` (amount) and leaves out `mam` (minimum). NPCI's linking spec 1.6 says the amount should then **not be editable**. The payer's app applies this, so we test it in the main UPI apps.
- Shown on: Receive payment, a saved bill, an unpaid bill's PDF and the statement. Printed QRs keep the amount from the day they were printed, and say so.

**Confirming**
- The owner checks the money arrived and presses **Money arrived**. This opens the normal receipt form with customer, amount and reference filled in. Saving it closes the request, once only.
- A QR shown, scanned or sent is never counted as paid.
- If less or more arrived, the owner enters the amount that really came. It settles the oldest bill first and anything extra is kept as an advance, as today.
- Money can still arrive on a replaced or cancelled QR, so the owner can press Money arrived on those too.
- If the customer still owes something after a payment, the receipt form offers a "Promised to pay on" date for the rest.
- **Not received** closes the request and leaves the due unchanged.
- Today lists requests still waiting.

**Limits to accept:** our own QR cannot be cancelled or expire inside the customer's UPI app. It is also unsigned, and the spec tells apps to show a warning for unsigned codes. A provider's QR can solve both.

**Room for a provider later:** requests go through a `PaymentRequestProvider` interface. The first version, `OwnUpi`, needs a person to confirm. A provider version would confirm by signed webhook and use the same request, receipt and screens.

**Build:** one shared function in contracts makes the UPI text from paise. The API makes the image with the `qrcode` package it already uses.

**Agent tools:** `list_payment_requests` (read); `prepare_payment_request` (approval). The existing `stage_customer_receipt` records the money. The assistant can never mark money as arrived by itself.

**As built, where the plan left it open**
- The QR on a new bill that is not saved yet, and the printed QRs, make no request to check. The first ends with the bill itself; a printed one may never be used. Their money is entered on the bill or as an ordinary payment.
- A QR can ask for the full due at most. One customer has at most one waiting QR.
- Trial copies carry no QR. A statement carries one only when it ends on the current due.
- The ₹1 test is not entered in the books.
- A shop QR without the bank's shop code is accepted with a warning that it may be a personal UPI ID. Bharat QR codes from card machines are not read; the plain UPI QR is needed.
- The assistant's receipts now go through the same service as the payment screen.

### Stage 3. Automatic reminders

**Shop rules,** stored with the existing `business_policies` under `customer.reminders`: main on/off switch, days before and after the due date, gap between reminders, maximum number, smallest amount, sending hours (default 10:00 to 19:00).

**Before each send, the server checks again:**
- The customer still owes the money, reminders are on, and permission exists for that channel.
- No promise date is still ahead, no pause is set, no customer answer or "I have paid" is waiting for the owner, and it is within sending hours.
- This reminder was not already sent. A unique key per customer, kind and day blocks duplicates.

**Sending**
- One adapter per channel behind a common interface: WhatsApp official API, SMS, email (SMTP). Development and tests use a sender that only writes to the log.
- Try the first channel. Move to the next only after a definite failure. An unclear result becomes "Unknown" and is not resent.
- Delivery updates arrive by webhook with the signature checked. A customer's STOP reply withdraws permission for that channel.
- Scheduled jobs use BullMQ, already used for the outbox. Finding work across shops needs a narrow database function, like `claim_pending_outbox_events`, because each shop's rows are isolated.

**Screens:** message history on the customer page (sent, delivered, failed, skipped and why); **Send now** for one customer; send to selected customers after a review list.

**Payment link:** WhatsApp and SMS may not open UPI links directly, so messages use a small HTTPS page showing shop name, amount, QR and a Pay button. Every reminder gets its own random address, which works for 30 days. Older links keep working until they expire, and the owner can switch off a customer's links at any time. Without an OTP the page shows no phone number, items or history. The page always works from the **current** due: it never asks for more than is still owed, and says "Nothing to pay" once the due is cleared. Test the Pay button with the merchant UPI ID, because one source says links to personal IDs are blocked.

**What the customer can do on the page**

| Customer taps | What happens |
|---|---|
| Pay ₹5,000 | QR fixed at the full due |
| Pay another amount | They type an amount from the shop's minimum (a shop setting, ₹100 to start) up to the full due, and get a new fixed QR. If the due is below the minimum, only the full due is offered |
| I have paid | They may add a screenshot, the UPI reference number, or both. Request becomes "customer says paid". Reminders wait. Today shows "Check ₹2,000 from Ramesh" at the top until the owner presses Money arrived or Not received. For a part payment, the page then asks when they will pay the rest |
| Amount is wrong | They can add a short note. Reminders stop. Today asks the owner to settle it: correct the bill, or keep the amount and resume reminders |
| I already paid | They can add when, how, and the same proof. Reminders stop. The owner records the receipt, or marks it not received |
| I'll pay later | They choose a date up to 30 days ahead, and reminders wait until then |

- **Date limit:** the customer may set one date per due, whether for the full amount or the rest. If it passes unpaid, reminders resume and the owner sees "Promise missed". The count starts again when the customer's balance reaches zero. If they skip the date, reminders continue after the normal gap.
- **Not received:** the due stays the same, the date set with that payment is dropped, and reminders resume after the normal gap. The app offers a ready message, "We have not received ₹2,000 yet. Please check with your bank.", which goes only if the owner sends it. A dropped date still counts as the customer's one date.
- **Checking proof:** the owner sees the screenshot and number beside the expected amount, and compares them with the bank or UPI app. The app warns when the same number or the identical file was used before. An edited or re-saved screenshot is a different file, so the number is the stronger check. After Money arrived, the proof and number stay with the receipt.
- **Proof files** use the existing `StorageService` checks and limits, but photos only (JPEG, PNG, WebP) and up to 3 per claim. The page can add a proof but never show one back.
- **The page never changes the books.** It cannot change a due, make a receipt or cancel a bill. Someone holding a forwarded link can only make a QR, or send an answer, date or proof to the owner. Requests are rate limited, and notes are shown as plain text and treated as untrusted by the assistant.

**PDF of unpaid bills**
- Page 1 lists each unpaid bill with date, total, paid or returned, and still due. Any due without a bill and any advance get their own lines, so the grand total equals the current due. The full bills follow. It shows the date it was made.
- Built on the server from the parts of `bill-pdf.ts` shared in stage 1. The owner can also open and share it from the customer page.
- WhatsApp and email attach it to the first reminder for a due, and again only when the unpaid bills have changed. "Send now" can always add it. SMS cannot carry files, so it sends only the link.
- Anyone the customer forwards the message to can read the PDF.

**Safety during the trial:** only numbers on a test list receive anything until you switch on live sending. Trial books beside your real ones could otherwise remind someone who has already paid.

**Agent tools:** `list_customer_messages`, `list_customer_answers` (including payment claims and whether proof was added), `explain_reminder_status` (read); `send_customer_reminder`, `pause_customer_reminders`, `settle_customer_answer` (approval). Settling an answer never records money; that stays with `stage_customer_receipt`.

### Stage 3, addition: notifications for the owner (agreed 26 December 2026)

When a customer answers on the payment page, the owner hears about it at once, in the app and as a push on the phone.

| Topic | Decision |
|---|---|
| What notifies | "I have paid", "I already paid" and "Amount is wrong", with or without proof. "I'll pay later" shows in the app only |
| Proof added later | Updates the same notification. A push that has already gone is replaced quietly |
| Wording | "Ramesh says they paid ₹2,000. Check your bank." Never "received", because the shop's own QR tells us nothing |
| Tapping it | Opens the check screen of that answer: amount, proof, the customer and their unpaid bills, with Money arrived and Not received |
| Lock screen | Name and amount. Never the phone number, UPI number, note or screenshot |
| Quiet hours | No push from 10 pm to 8 am, then one push for what is still unsettled. The owner can change the hours. The app shows it straight away |
| Push route | Android through Firebase, straight from our server. Browser push later, on the same service |
| Who gets it | People with the Owner role, on every phone where they are signed in. Signing out stops it |
| Effect on the books | None. Reading one settles nothing, and the Today row stays until the answer is settled |

- One record per event and person, read or unread. The list in the app and the push both use it, and later features can too.
- If Firebase is down the notification is still in the app.
- The assistant can list notifications, and can't send or dismiss them.
- Out of scope for now: browser push, iPhone, and notifications about anything else.
- The owner creates the Firebase project; its private key goes only in the server's settings. A log-only sender is used until then.

**As built, stage 3**
- One table, `customer_answers`, holds all of a customer's answers, instead of `customer_answers` and `payment_claims`. The payment page, Today, notifications and the assistant treat them alike, so two tables would only repeat each other.
- Sending by hand follows the same checks as the rules, except the main switch, the days before and after, the smallest amount, the most reminders and the gap. Sending hours apply to both. Nobody gets two reminders on one day.
- SMS has no provider yet, so it stays "not set up" even in production.
- A link never goes out in a real message unless the payment page's address starts with https.
- The bell looks for news every 30 seconds while the page is open, and Today then loads again.
- On Android a tapped notification opens the answer also when the app was closed, or belongs to another of the person's shops. Taps were checked on a real phone by imitating them; a real push waits for Firebase.
- The Android app needs a new full build, because notifications add native code.

**WhatsApp templates to submit.** The server fills the values by position: {{1}} customer, {{2}} amount, {{3}} shop, {{4}} link, {{5}} total due now. Each is needed in English (`en`) and Hindi (`hi`). Do not type them by hand: `pnpm whatsapp:templates` in `apps/api` prints them from the same words the server uses, and with `--create` it submits the missing ones to Meta.

| Name | English | Hindi |
|---|---|---|
| `payment_reminder` | Namaste {{1}}, {{2}} is due at {{3}}. To pay or reply: {{4}} Reply STOP to stop. | नमस्ते {{1}}, {{3}} में आपके {{2}} बाकी हैं। भुगतान करने या जवाब देने के लिए: {{4}} बंद करने के लिए STOP लिखकर भेजें। |
| `payment_reminder_bills`, with a document header | Namaste {{1}}, {{2}} is due at {{3}}. Your unpaid bills are attached. To pay or reply: {{4}} Reply STOP to stop. | नमस्ते {{1}}, {{3}} में आपके {{2}} बाकी हैं। बाकी बिल साथ में हैं। भुगतान करने या जवाब देने के लिए: {{4}} बंद करने के लिए STOP लिखकर भेजें। |
| `payment_not_received` | Namaste {{1}}, {{3}} has not received {{2}} yet. Please check with your bank. To reply: {{4}} Reply STOP to stop. | नमस्ते {{1}}, {{3}} को {{2}} अभी तक नहीं मिले हैं। कृपया अपने बैंक से पता करें। जवाब देने के लिए: {{4}} बंद करने के लिए STOP लिखकर भेजें। |
| `new_bill`, with a document header | Namaste {{1}}, your bill of {{2}} from {{3}} is attached. Total due now: {{5}}. To see your bills or pay: {{4}} Reply STOP to stop. | नमस्ते {{1}}, {{3}} से आपका {{2}} का बिल साथ में है। अभी कुल बाकी: {{5}}। बिल देखने या भुगतान करने के लिए: {{4}} बंद करने के लिए STOP लिखकर भेजें। |
| `payment_recorded` | Namaste {{1}}, {{3}} has recorded your payment of {{2}}. Thank you. Total due now: {{5}}. To see your bills: {{4}} Reply STOP to stop. | नमस्ते {{1}}, {{3}} ने आपका {{2}} का भुगतान दर्ज कर लिया है। धन्यवाद। अभी कुल बाकी: {{5}}। बिल देखने के लिए: {{4}} बंद करने के लिए STOP लिखकर भेजें। |
| `page_code`, an authentication template with a copy button | Written by Meta | Written by Meta |

**WhatsApp, for real messages**
1. Put the server on a public address that starts with https. Real messages stay off without it.
2. At developers.facebook.com, create an app with WhatsApp, and add the shop's number. Ask Meta whether business verification is needed for the number of messages planned.
3. Make a lasting access token for the app, not the one-day test token.
4. On the server only, set `MESSAGES_MODE=real`, `PAY_PAGE_URL`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCOUNT_ID` and `WHATSAPP_APP_ID`. Never paste them in a chat.
5. In Meta's webhook settings, enter `https://<server>/api/v1/hooks/whatsapp` and the same verify token, and subscribe to `messages`.
6. Run `pnpm whatsapp:templates --create`, and wait until Meta approves them. Run it without `--create` to see how they stand.
7. Put your own number on the test list and try a reminder, a bill, a payment and a code. Only then switch on "Send to real customers".

**Firebase, for real pushes**
1. At console.firebase.google.com, create a project. Google Analytics is not needed.
2. Add an Android app with the package name `com.vyavora.app`. Download `google-services.json` and put it in `apps/mobile/`. Git ignores it.
3. Under Project settings, Service accounts, choose Generate new private key. Keep that file on the server only, outside the project folder. Never send it to anyone or paste it in a chat.
4. Set `FIREBASE_SERVICE_ACCOUNT_FILE` on the server to that file's full path, and restart it with `MESSAGING_WORKER_ENABLED=true`.
5. Build the Android app again with the Google services step added to its Android project, then check a real push with the app open, in the background and closed.

### Stage 3b. The customer's own page, behind an OTP

The payment page gets a **See my bills and history** button.

- **Sign-in:** the customer picks SMS, WhatsApp or email. The code goes only to the number or address the shop already holds, shown partly hidden. They cannot type a new one there; if theirs has changed, they contact the shop.
- **Code rules:** 6 digits, 5 minutes, 5 tries, a wait before resending, and hourly limits per customer and per network address. Only a hash is stored.
- **Session:** ends after 30 minutes without use, and covers only this customer in this shop. It is separate from the owner's sign-in and can never call the shop's API.
- **They see:** bills, payments, returns, current due, dates, and PDFs of one bill, the unpaid bills or a statement.
- **They can change:** reminder channel, language, and stopping reminders. Turning a channel on or off is recorded as permission given or withdrawn.
- **Not included:** other shops, orders, editing bills, or any AI (PD-026, PD-101). One account across shops stays in the later portal phase, and this sign-in is built so that it can grow into it.
- A successful OTP proves control of that contact, so it is recorded as checked on this customer. It does not join them to customers in other shops.

**Agent tools:** `get_customer_page_access` (read: last sign-in, links still working); `switch_off_customer_links` (approval). The assistant never sees or sends an OTP.

**As built, stage 3b**
- The code goes by WhatsApp or email. It needs no permission for reminders, because the customer asks for it at that moment. While live sending is off, it goes only to the test list.
- Limits: one code a minute and 5 an hour for each customer, 20 an hour for each network address, and 10 an hour for one phone or email over all shops. A new code ends the older one.
- The page also closes after 12 hours, when the shop switches the links off, and when the shop changes the contact the code went to.
- Every request checks the link and the sign-in again. The browser keeps the sign-in for that tab only.
- What the customer chooses there is recorded as "Chose it on their page". The shop cannot record that way itself.
- **Messages after a bill or a payment** are two switches in Settings, both off at first. The server looks every minute for bills and payments of the last day that nothing was sent about. It sends only between 8 am and 10 pm, once, to people who agreed. One that failed is not tried again. Nothing from before the switch, and no bill dated earlier than yesterday, is sent.
- A payment message has no PDF, because the app makes no receipt PDF yet.
- WhatsApp was tested against made-up answers from Meta, never against Meta itself.

### Stage 4. Bill messages and the rest of the agent's tools

- Optional message with the PDF after a bill or payment: done in stage 3b.
- Read tools for features that have none: cash and bank book, day end, GST summary, stock running low, stock value, balance sheet, paper bills waiting.
- Prepare tools: sales return, money move, product price change. **Supplier payments stay out**, as Phase 3 decided.
- Fix first: in `actions.service.ts`, setting one action to "prohibited" switches off **all** agent actions.

**As built, stage 4**
- Prohibiting one kind of action now stops only that kind: the assistant is not offered it, cannot prepare it, and one already waiting cannot be approved. A policy that asks for acting without approval still stops everything, because that is not built.
- **Read:** `get_money_book`, `get_day_end`, `list_day_ends`, `get_gst_summary`, `list_low_stock` (also items sold without stock), `get_balance_sheet`, `list_paper_bills`. Stock value was already in `get_inventory_position`.
- **Added to the plan:** `find_bills` and `get_bill`, because a return needs the bill and its items.
- **Prepare, with approval:** `prepare_sales_return`, `prepare_money_move`, `prepare_price_change`. Each uses the same service and permission as its screen.
- A return is worked out by the server without saving, and the approval shows what comes off the due and what is given back. If the bill is paid in between, the approval is refused.
- A money move warns when the books show less than the amount. It does not show the balance, because every new bill would then cancel the approval.
- A price change is for items sold in one form only. It never overwrites a price someone set after it was prepared.
- The model service accepted at most 40 tools, and there are now 45. The limit is 80, and a test keeps both sides equal.
- Not tested with a real model: whether it picks the right one of 46 tools.

### Stage 5. Later, each needing your go-ahead

App lock with fingerprint or PIN; app in Hindi; cash given to a customer; cash taken out of the bank; business card.

**As built, app lock (Android only)**
- Off at first. Settings has a switch, and changing it needs an unlock.
- It uses the phone's own fingerprint, face, PIN, pattern or password. Vyavora keeps no PIN of its own.
- It asks when the app opens and after a minute away. The minute leaves time for the camera, sharing and payment apps. What was typed stays.
- While the app is away its screens are covered. On Android 13 and later the list of recent apps shows no picture of it.
- If the phone's own lock is removed, the lock screen says so and offers signing out, which switches the app lock off.
- Tried on Android 15 with a fingerprint and the phone's PIN. Not tried: a phone whose lock was removed, and Android 14 or older. The picture in recent apps is still to be looked at.
- Fixed on the way: leaving with Back and opening again could show the sign-in page although the person was still signed in.
- **No agent tool:** it is a setting of one phone, and the assistant must not be able to open or change it.

**As built, cash taken out of the bank**
- One more choice under Move money on web and Android: Cash taken from bank. It lowers the bank and raises the drawer, and warns when the books show less in the bank. Profit does not change.
- The day end shows it on a line of its own. Days closed before this line existed do not count as changed.
- The assistant can prepare it with `prepare_money_move`, with approval.

### Notifications, second part (questions answered 26 December 2026)

| Topic | Decision |
|---|---|
| Customer answers | Still come at once |
| Everything else | One morning summary: customers to collect from, missed promises, reminders that failed, a day not closed, items running low |
| When | When the quiet hours end, joined with the answers of the night. At 8 am if quiet hours are off |
| How often | Only when something is new since the last summary. It then lists everything open |
| Locked phone | Counts only once anything besides customer answers is in it: no names, no totals |
| Browser push | Later: it needs the https server |

The order after this was the business card, then the app in Hindi. On 26 December 2026 Hindi was put off to its own branch, until somebody needs it.

### As built, morning summary (26 December 2026)

- One push for each owner and shop, such as "This morning at Asha Stores: 3 customers to collect from, 1 reminder did not arrive". It has its own switch under the notification settings, on at first, and its own kind in the phone's settings. A tap opens Today. It is not in the bell.
- It goes when the quiet hours end, or at 8 am without any. If the server was off then, it still goes within four hours, and after that not at all that day.
- "New" means a customer, promise, day or item that was not open when the owner was last told. Something that was cleared and comes back is new again. A push that failed does not count as told, so it is said the next morning.
- When something is new, the answers of the night go inside it as a count. When nothing is, they come by themselves with name and amount, as before.
- Today now also shows missed promises and reminders that did not arrive. Both open Collect dues, where the customer has a line about it. Someone who missed a promise is also among those to collect from, so they are counted in both lines.
- A reminder counts as not arrived when the last one to that customer surely failed, in the past 7 days, and they still owe. One whose result is unclear does not count.
- An owner who never closes a day hears about the last one every working morning, because each day is a new one.
- Assistant: `get_morning_summary` reads the same counts. It cannot send.
- Code: `morning.service.ts`, `notifications.service.ts`, migration `0024_morning_summary.sql`. Tests: `morning.e2e-spec.ts`.
- **Real pushes work:** on 26 December 2026 the server sent a customer answer and a morning summary through Firebase to the owner's phone (Android 15), with the app open, in the background and closed, and with the phone locked. Each opened the right page.

### As built, business card (26 December 2026)

- One picture with the shop's name, phone number, address and UPI QR. It is under Settings, then Business card, and in search, on web and Android. The person shares it; on web it can also be downloaded.
- The QR has no fixed amount, so the customer types what they pay. It is on the card only after the shop's ₹1 test. If the UPI ID changes, the new one needs its own test before it is on the card.
- The page says what is missing: phone number, address or QR. The card can be shared without them.
- Cards already sent stay as they were, so after a change the owner has to send the new one. The page says so.
- Money paid with the card is not recorded by itself. The owner records it as an ordinary payment.
- It can be written in English and Hindi letters. Small pictures (emoji) are left out. With other letters the page says which detail has them, and makes no card.
- Assistant: `get_business_card` tells what is on the card, what is missing and where to share it. It cannot send it.
- Code: `shop-card.ts` in the API, routes `commerce/business-card` and `commerce/business-card.png`. New packages: `@resvg/resvg-js` makes the picture, `fontkit` places the letters (already used by the bill PDFs). No migration.

### As built, help guides (26 December 2026)

- Main, with the help guides and walkthroughs, is joined into `feat/collect-dues`.
- Eleven new guides: collecting dues, promised dates, statements, UPI QR payments, reminding a customer, customer answers, adding the shop's QR, automatic reminders, the morning summary, app lock and the business card. The credit sale guide now mentions the pay-by date.
- They open from `?` on each new screen, from Help and from quick search. They have no walkthrough on the real screen yet.
- App lock is only on the phone, and its guide on web says so.

## 4. What you need to do

Start these early, because approval times are outside our control.

| Task | For | Notes |
|---|---|---|
| Send me the shop's existing merchant QR, and be ready for a ₹1 test payment | UPI QR | Needed at stage 2 |
| Meta business verification, a WhatsApp number, template approval | WhatsApp | Secondary sources quote about ₹0.115 per utility message plus GST and any provider fee. Meta decides the category. Check its current rates |
| Later: register the shop on a DLT portal: business, sender name, exact message text | SMS | In the shop's legal name. One source quotes about ₹5,900 + GST; others differ |
| Give a sending email address. An SMS provider later | Email, SMS | Confirm how DLT classes payment reminders |
| Get the `page_code` template approved | Customer sign-in | Submitted with the others. Each code sent may cost money; check current rates |
| Public HTTPS server (pilot step 7) | Delivery updates, payment page, customer sign-in | Stages 1 and 2 do not need it |
| Ask customers for permission | All channels | Record it in their profile |
| CA: how to enter cash given to a customer without a bill | Stage 5 | |

Suggested order: email first to prove the system, then WhatsApp. SMS only if it is still needed.

## 5. Technical notes

**Where to work.** Another session has unfinished work on `feat/help-guides` in the main folder. Use a new worktree and branch `feat/collect-dues` from `origin/main`, with its own database, ports and Redis number. Join the help guides once they are merged, and add a guide per new feature.

**First file:** `reports/Khatabook comparison and dues plan.md`, holding this plan. Record the changed decisions in `Docs/16` (messages may be sent with approval, replacing E1's "no messages sent") and update the parity checklist each stage.

**Migrations:** next free numbers after 0017, following `0016_day_ends.sql` for isolation and grants.

| Table or column | Holds |
|---|---|
| `business_customers` + `customer_number`, `credit_terms_days` | Number unique per shop; existing customers numbered by date added |
| `businesses` + `upi_id`, `upi_name`, `upi_merchant_code`, `upi_checked_at` | Shop's UPI, and when its ₹1 test passed |
| `customer_notification_preferences` | Reminders on/off, channel order, language, pause and reason |
| `customer_consents` | Channel, given or withdrawn, when, how. Add-only |
| `customer_promises` | Date, amount, note, status, set by owner or customer, payment request if any |
| `customer_answers` (stage 3) | Everything a customer says on the payment page: kind, amount, payment request if any, UPI reference number, note, status, how and when the owner settled it, and the receipt. Proof files are `document_attachments` of type `PAYMENT_CLAIM`, recorded as made through a link, not by a user |
| `customer_messages` | Kind, channel, exact recipient, amount and text, status, provider ID, unique key |
| `payment_requests` (stage 2) | Customer, bill if any, fixed amount, unique reference, status, provider, receipt that closed it. Amount and customer cannot be changed after creation |
| `payment_links` (stage 3) | Hashed token, customer, the message it was sent in, expiry, switched off when. One link can make several payment requests |
| `notifications`, `notification_settings`, `push_devices` (stage 3) | One record per event and person; push on or off and quiet hours; the phones where each person is signed in |
| `customer_otps`, `customer_sessions` (stage 3b) | Hashed code or token, customer, contact used, tries, expiry |

**Main files**
- API: new `modules/messaging/`; `commerce/counterparties.service.ts`, `parity.service.ts`, `shop-reports.service.ts` (`dues()` currently hides dates still ahead), `sales.service.ts`, `bill-pdf.ts`; `agent/tools.service.ts`, `agent/actions.service.ts`; `business/rbac-catalog.ts`.
- Contracts: new `collections.ts`, `messaging.ts`, `upi.ts`; `agent.ts`, `today.ts`, `shop-billing.ts`.
- Web and mobile: `parties.tsx`, `new-bill.tsx`, `home.tsx`, `history.tsx`, `payments.tsx`, `sections.ts`, plus new `collect.tsx` in each app.

**Agent wiring:** new action types also need the `agent_actions.action_type` database check, `AgentPolicySchema`, `WRITE_TOOL_ACTIONS`, and the `toPayload`, `describe` and `execute` cases. New permissions `commerce.messages.read` and `commerce.messages.send` must be added to existing shops' Owner and Manager roles. Approval still depends on `AGENT_POSTING_ENABLED`, which stays off until its tests pass on real PostgreSQL.

**Secrets:** provider keys only in server environment settings, never in the database, logs or repository.

## 6. How we check it

Run typecheck, unit, build and e2e for every package on real PostgreSQL, Redis and RustFS, then click through both apps on web and your phone.

| Must prove | Stage |
|---|---|
| Two customers with the same name stay separate in bills, dues, messages and the assistant | 1 |
| The same typed phone in two shops creates two separate UUIDs | 1 |
| Statement's last balance equals the customer page and the dues report | 1 |
| QR read back by a scanner gives the right UPI ID, reference and exact paise; a real ₹1 payment works | 2 |
| On a real phone, Google Pay, PhonePe, Paytm and BHIM show the fixed amount and do not let it be changed; results written down per app | 2 |
| Changing the amount replaces the old request; pressing Money arrived twice makes one receipt | 2 |
| Payment page after a part payment asks only for what is left, and nothing once cleared | 3 |
| Page refuses an amount below the minimum or above the current due, also when the request skips the page | 3 |
| Part payment with a date: no reminder until the date, then reminders resume and "Promise missed" shows | 3 |
| A second date from the customer is refused; the owner can still set one; the count resets at zero balance | 3 |
| "Amount is wrong", "I already paid" and "I have paid" stop reminders at once and never change the books | 3 |
| Not received: due unchanged, date dropped, reminders resume, nothing sent unless the owner sends it | 3 |
| Money on a replaced QR can still be recorded, once | 2 |
| A screenshot or UPI number never makes a receipt; a repeated number or identical file shows a warning; non-photos are refused | 3 |
| Two reminders give two different links; both show the current due; an expired or switched-off link shows nothing | 3 |
| Combined PDF total equals the customer's due, with part payments, returns, an advance and several bills | 3 |
| PDF attached to the first reminder, not repeated until the unpaid bills change | 3 |
| A link without the OTP never shows items, history or a PDF, also when the API is called directly | 3 and 3b |
| Wrong, old and reused codes fail; limits hold; the code goes only to the saved contact | 3b |
| A signed-in customer cannot open another customer's or shop's records by changing an ID | 3b |
| Paid between scheduling and sending: nothing is sent | 3 |
| Two workers, or a crash after sending: the customer gets at most one message | 3 |
| No permission, promise ahead, paused, outside hours, live sending off: not sent, reason shown | 3 |
| False webhook refused; shop A cannot see shop B's messages or links | 3 |
| Assistant cannot send without approval; changed balance cancels the approval | 3 |
| Coverage test fails when a feature has no tool or reason | 1 onward |

**It worked when** you can open one page, see who to collect from today, and reminders go to the right people with no duplicates and none to anyone who has paid.

## Sources

[App Store](https://apps.apple.com/in/app/id1488204139) · [Khatabook blog, 2020](https://khatabook.com/blog/khatabook-app-features) · [Cash register blog](https://khatabook.com/blog/cash-register-by-khatabook) · [Similarweb](https://www.similarweb.com/app/google/com.vaibhavkalpe.android.khatabook) · [SoftwareSuggest](https://www.softwaresuggest.com/khatabook) · [Hisabkitab, a competitor](https://hisabkitab.co/hisabkitab-vs-khatabook-comprehensive-comparison-for-indian-businesses) · [Pagarkhata](https://newsmonks.com/economy/khatabooks-pagarkhata-app-to/) · [Biz Analyst e-invoice](https://sites.google.com/khatabook.com/bizahelpportal/e-invoicee-way-bill-creation) · [NPCI UPI linking spec 1.6, 2017 copy](https://www.labnol.org/files/linking.pdf) · [UPI link limits, a vendor article](https://dev.to/ezyupi/the-upi-link-format-build-a-upi-payment-qr-without-a-gateway-1n26) · [Razorpay QR codes](https://razorpay.com/docs/payments/qr-codes/) · [WhatsApp rates](https://amomic.in/blog/whatsapp-business-api-pricing-india) · [DLT guide](https://quickauth.in/blog/dlt-registration-guide-india)
