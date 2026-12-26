import type { QuickPage } from './today.js';

/**
 * Help, the same on web and phone: how to do every job, in short steps, each with a small drawn
 * screen. All its words are in this file, so another language can be added in one place.
 */

export type HelpApp = 'web' | 'phone';
/** The same words on both, or different ones where the two apps differ. */
export type Words = string | Record<HelpApp, string>;
export const wordsFor = (words: Words, app: HelpApp): string => (typeof words === 'string' ? words : words[app]);

/** One part of a drawn screen. `lit` marks the part the step is about. */
export type PictureBlock = { lit?: true } & (
  | { kind: 'search' | 'button'; text: Words }
  | { kind: 'field' | 'row' | 'total'; text: Words; value?: Words }
  | { kind: 'choices' | 'tabs'; options: readonly string[]; on: number }
  | { kind: 'photo' }
);
export interface Picture {
  title: Words;
  blocks: readonly PictureBlock[];
}

export interface GuideStep {
  say: Words;
  more?: Words;
  picture: Picture;
  /** The real control a walkthrough lights up. A step without one is only in the guide. */
  spot?: string;
}
export const GUIDE_GROUPS = ['Start here', 'Sell', 'Stock', 'Books', 'Your shop'] as const;
export interface Guide {
  id: string;
  group: (typeof GUIDE_GROUPS)[number];
  title: string;
  /** Other words people type for it. */
  also: string;
  steps: readonly GuideStep[];
  /** Where its walkthrough runs. Only the major jobs have one. */
  walk?: WalkPlace;
}
/** A screen a walkthrough can run on. */
export type WalkPlace = 'today' | Extract<QuickPage, 'new-bill' | 'paper-bills' | 'receive' | 'new-item' | 'new-purchase' | 'new-expense' | 'day-end'>;

/** The words of the help screens themselves. */
export const HELP_WORDS = {
  title: 'Help',
  search: 'What do you want to do?',
  button: 'Help for this screen',
  forThis: 'On this screen',
  all: 'All help',
  open: 'Open help',
  about: 'How to do each job, step by step, with pictures.',
  none: 'No guide matches. Try another word, like bill, stock or payment.',
  missing: 'This guide is not here any more.',
  step: (n: number, of: number) => `Step ${n} of ${of}`,
  showMe: 'Show me',
  next: 'Next',
  back: 'Back',
  done: 'Done',
  stop: 'Stop showing me',
  offer: 'New here? Take a quick look around.',
  notNow: 'Not now',
} as const;

// --- Short ways to write a picture ---

const screen = (title: Words, ...blocks: PictureBlock[]): Picture => ({ title, blocks });
const lit = (block: PictureBlock): PictureBlock => ({ ...block, lit: true });
const search = (text: Words): PictureBlock => ({ kind: 'search', text });
const button = (text: Words): PictureBlock => ({ kind: 'button', text });
const field = (text: Words, value?: Words): PictureBlock => ({ kind: 'field', text, ...(value ? { value } : {}) });
const row = (text: Words, value?: Words): PictureBlock => ({ kind: 'row', text, ...(value ? { value } : {}) });
const total = (text: Words, value: Words): PictureBlock => ({ kind: 'total', text, value });
const choices = (options: readonly string[], on: number): PictureBlock => ({ kind: 'choices', options, on });
const tabs = (options: readonly string[], on: number): PictureBlock => ({ kind: 'tabs', options, on });
const photo: PictureBlock = { kind: 'photo' };

const SECTION_NAMES = ['Today', 'Sell', 'Stock', 'Books'];
const SELL = ['Bills', 'Paper bills', 'Customers', 'Collect dues'];
const STOCK = ['Products', 'Stock', 'Purchases', 'Suppliers'];
const BILL_PAY = ['Cash', 'UPI', 'Credit', 'Split'];
const PAY = ['Cash', 'UPI', 'Bank'];
const RAMESH = row('Ramesh Kumar', 'Owes ₹2,000');
const BULB = row('LED bulb 9W', '2 × ₹120');

const ALL = [
  // --- Start here ---
  {
    id: 'tour', group: 'Start here', title: 'Find your way around', also: 'tour start new begin menu where', walk: 'today',
    steps: [
      { say: 'Today shows how the shop is doing.', more: 'What you sold, the money that came in, and what still needs you.', spot: 'today', picture: screen('Today', lit(total('Sold today', '₹8,450')), total('Money in', '₹6,200'), row('Needs you')) },
      { say: 'The + button starts the jobs you do most.', more: 'New bill, paper bills, payment, purchase and expense.', spot: 'add', picture: screen('Today', total('Sold today', '₹8,450'), lit(button('+'))) },
      { say: 'Everything else is in four sections.', more: 'Sell has bills and customers. Stock has items and purchases. Books has expenses, cash and reports.', spot: 'sections', picture: screen('Today', total('Sold today', '₹8,450'), lit(tabs(SECTION_NAMES, 0))) },
      { say: 'Search finds a customer, item, bill or page.', spot: 'search', picture: screen('Today', lit(search('Search')), total('Sold today', '₹8,450')) },
      { say: 'Stuck? Press ? on any screen.', more: 'It opens the help for that screen. What you were typing stays.', spot: 'help', picture: screen('Today', lit(button('?')), total('Sold today', '₹8,450')) },
    ],
  },
  {
    id: 'today', group: 'Start here', title: 'What the Today screen shows', also: 'home dashboard figures needs you sold money in',
    steps: [
      { say: 'Sold today is the total of today’s bills.', more: 'It counts credit bills too, so it can be more than the money you got.', picture: screen('Today', lit(total('Sold today', '₹8,450')), total('Money in', '₹6,200')) },
      { say: 'Money in is what you really received today.', more: 'From today’s bills, and from customers paying old dues.', picture: screen('Today', total('Sold today', '₹8,450'), lit(total('Money in', '₹6,200'))) },
      { say: 'Needs you lists the work that is waiting.', more: 'Paper bills to type in, a day not closed, a stock count to finish, or items running low. Press one to open it.', picture: screen('Today', total('Money in', '₹6,200'), lit(row('Needs you', '2 paper bills'))) },
      { say: 'Below are the dues: what customers owe you, and what you owe suppliers.', picture: screen('Today', lit(row('Customers owe you', '₹12,300')), lit(row('You owe suppliers', '₹9,000'))) },
    ],
  },
  {
    id: 'search', group: 'Start here', title: 'Find anything quickly', also: 'quick search look for',
    steps: [
      { say: { web: 'Press Search in the side menu, or Ctrl and K together.', phone: 'Tap the search sign at the top.' }, picture: screen('Today', lit(search('Search')), total('Sold today', '₹8,450')) },
      { say: 'Type part of a name, phone number or bill number.', picture: screen('Search', lit(search('rames')), row('Ramesh Kumar', '98200 00000')) },
      { say: 'Press what you want to open.', more: 'It also finds pages and these help guides.', picture: screen('Search', search('rames'), lit(row('Ramesh Kumar', '98200 00000'))) },
    ],
  },
  {
    id: 'hide-amounts', group: 'Start here', title: 'Hide the amounts on Today', also: 'private eye customer looking money show',
    steps: [
      { say: 'Press the eye on Today.', picture: screen('Today', lit(button('Hide amounts')), total('Sold today', '₹8,450')) },
      { say: 'The amounts turn into dots, so a customer at the counter cannot read them.', more: 'Press the eye again to see them. This device remembers your choice.', picture: screen('Today', button('Show amounts'), lit(total('Sold today', '₹ ••••'))) },
    ],
  },

  // --- Sell ---
  {
    id: 'new-bill', group: 'Sell', title: 'Make a bill', also: 'sale sell invoice new customer print', walk: 'new-bill',
    steps: [
      { say: 'Search the item and press it to add it.', more: 'Part of the name is enough. Add as many items as you need.', spot: 'item-search', picture: screen('New bill', lit(search('Search item to add')), row('LED bulb 9W', '₹120')) },
      { say: 'Check the quantity and the price.', more: 'Change the price if you gave a different one.', spot: 'bill-lines', picture: screen('New bill', search('Search item to add'), lit(BULB)) },
      { say: 'Choose the customer, if you know them.', more: 'Leave it as Walk-in customer for a cash sale. A credit sale needs a name.', spot: 'customer', picture: screen('New bill', BULB, lit(row('Walk-in customer', 'Choose'))) },
      { say: 'Choose how they pay.', spot: 'pay', picture: screen('New bill', BULB, lit(choices(BILL_PAY, 0)), total('Total', '₹240')) },
      { say: 'Check the total and press Save bill.', more: 'Stock goes down and the money is entered by itself. You can then share or print the bill.', spot: 'save', picture: screen('New bill', BULB, total('Total', '₹240'), lit(button('Save bill'))) },
    ],
  },
  {
    id: 'item-while-billing', group: 'Sell', title: 'Add a new item while making a bill', also: 'product not found missing',
    steps: [
      { say: 'Type the item’s name in the search.', picture: screen('New bill', lit(search('Steel bolt'))) },
      { say: 'It is not in your list, so press “Add … as a new item”.', picture: screen('New bill', search('Steel bolt'), lit(row('+ Add “Steel bolt” as a new item'))) },
      { say: 'Fill in the price, unit and GST, then press Add item.', more: 'It goes on the bill and stays in Products for next time.', picture: screen('Add item', field('Item name', 'Steel bolt'), field('Selling price with GST (₹)', '15'), lit(button('Add item'))) },
    ],
  },
  {
    id: 'split-payment', group: 'Sell', title: 'Take part cash and part UPI', also: 'split two ways payment half',
    steps: [
      { say: 'On the bill, choose Split.', picture: screen('New bill', BULB, lit(choices(BILL_PAY, 3))) },
      { say: 'Type one amount, then press the next box. It fills in what is left.', more: 'What they will pay later goes in Credit. That needs a customer.', picture: screen('New bill', choices(BILL_PAY, 3), lit(field('Cash (₹)', '100')), field('UPI (₹)', '140')) },
      { say: 'Press Save bill.', picture: screen('New bill', field('Cash (₹)', '100'), field('UPI (₹)', '140'), lit(button('Save bill'))) },
    ],
  },
  {
    id: 'credit-sale', group: 'Sell', title: 'Sell on credit', also: 'udhaar udhar due pay later khata',
    steps: [
      { say: 'Choose the customer on the bill.', more: 'The app must know who owes the money.', picture: screen('New bill', BULB, lit(row('Ramesh Kumar', 'Change'))) },
      { say: 'Choose Credit.', more: 'You can also set the date to pay by. Reminders and Collect dues go by it.', picture: screen('New bill', row('Ramesh Kumar', 'Change'), lit(choices(BILL_PAY, 2))) },
      { say: 'Press Save bill.', more: 'The amount is added to what they owe. If they have a credit limit and this goes over it, the app asks for a reason.', picture: screen('New bill', choices(BILL_PAY, 2), total('Total', '₹240'), lit(button('Save bill'))) },
    ],
  },
  {
    id: 'paper-bills', group: 'Sell', title: 'Photograph paper bills and type them in later', also: 'photo camera snap handwritten rush', walk: 'paper-bills',
    steps: [
      { say: { web: 'Press Add photos of bills and choose the photos.', phone: 'Tap Take photos and photograph each bill.' }, more: { web: 'Photos taken on the phone show here too.', phone: 'Photos you already have are under Gallery.' }, spot: 'add-photos', picture: screen('Paper bills', lit(button({ web: 'Add photos of bills', phone: 'Take photos' })), photo) },
      { say: 'The bills wait in this list until you have time.', more: 'They are not counted as sales yet.', spot: 'paper-list', picture: screen('Paper bills', lit(row('Paper bill', 'Added today')), row('Paper bill', 'Added today')) },
      { say: 'Open one, and type in what the paper says.', more: 'Put the date from the paper. If you type its total, the app checks yours against it.', spot: 'paper-list', picture: screen('Paper bill', photo, lit(field('Bill date', 'Yesterday')), search('Search item to add')) },
      { say: 'Press Save bill.', more: 'The photo stays with the saved bill.', picture: screen('Paper bill', photo, BULB, lit(button('Save bill'))) },
    ],
  },
  {
    id: 'remove-paper-bill', group: 'Sell', title: 'Remove a paper bill, or put it back', also: 'photo delete wrong blurred undo',
    steps: [
      { say: { web: 'Open the paper bill and press Remove from list.', phone: 'Open the paper bill and tap Remove.' }, picture: screen('Paper bill', photo, lit(button({ web: 'Remove from list', phone: 'Remove' }))) },
      { say: 'To get it back, press Show removed bills.', picture: screen('Paper bills', row('Paper bill', 'Added today'), lit(button('Show removed bills'))) },
      { say: 'Press Put back next to it.', picture: screen('Paper bills', row('Paper bill', 'Removed'), lit(button('Put back'))) },
    ],
  },
  {
    id: 'share-bill', group: 'Sell', title: 'Share or print a bill', also: 'whatsapp pdf send printer a4 a5 download',
    steps: [
      { say: 'Open the bill from Bills.', picture: screen('Bills', tabs(SELL, 0), lit(row('Ramesh Kumar', '₹240'))) },
      { say: { web: 'Press Download PDF to keep or send the bill.', phone: 'Tap Share to send it on WhatsApp or another app.' }, more: { web: 'Where the browser allows it there is also a Share button.', phone: 'The customer gets a PDF.' }, picture: screen('Bill', BULB, lit(button({ web: 'Download PDF', phone: 'Share' })), button('Print')) },
      { say: 'Press Print for paper. Choose A4 or A5 first.', picture: screen('Bill', BULB, choices(['A4', 'A5'], 0), lit(button('Print'))) },
    ],
  },
  {
    id: 'bill-photos', group: 'Sell', title: 'Keep photos or PDFs with a bill', also: 'attach file picture document proof note',
    steps: [
      { say: 'Open the bill and find Photos and PDFs.', picture: screen('Bill', BULB, lit(row('Photos and PDFs'))) },
      { say: { web: 'Add the files you want to keep with it.', phone: 'Tap Take photo, Gallery or PDF.' }, more: 'They are for you. They are not printed on the customer’s bill.', picture: screen('Bill', row('Photos and PDFs'), lit(photo)) },
      { say: 'You can also write a note and press Save note.', picture: screen('Bill', field('Note for yourself', 'Deliver on Monday'), lit(button('Save note'))) },
    ],
  },
  {
    id: 'bill-customer', group: 'Sell', title: 'Add a customer to a saved bill', also: 'name change walk-in forgot',
    steps: [
      { say: 'Open the bill and press Add customer.', more: 'This works for a walk-in bill that is fully paid.', picture: screen('Bill', row('Walk-in customer'), lit(button('Add customer'))) },
      { say: 'Choose the customer, or add a new one.', more: 'The bill then shows in their history. The amount does not change.', picture: screen('Add customer', lit(row('Ramesh Kumar', '98200 00000'))) },
    ],
  },
  {
    id: 'take-back', group: 'Sell', title: 'Take back items from a customer', also: 'return refund exchange damaged wrong cancel bill',
    steps: [
      { say: 'Open the bill and press Take back items.', picture: screen('Bill', BULB, lit(button('Take back items'))) },
      { say: 'Type how many came back.', more: 'Mark them damaged if they cannot be sold again. The rest go back into stock.', picture: screen('Take back items', lit(row('LED bulb 9W', '1')), row('Damaged, cannot be sold')) },
      { say: 'Write the reason, and choose how the money goes back.', more: 'If they still owe you, that is made less first. A known customer can also keep it as an advance.', picture: screen('Take back items', field('Reason', 'Wrong size'), lit(choices(PAY, 0))) },
      { say: 'Check the amount and press Save return.', picture: screen('Take back items', total('Give back', '₹120'), lit(button('Save return'))) },
    ],
  },
  {
    id: 'receive-payment', group: 'Sell', title: 'Receive a payment', also: 'customer money dues udhaar collect paid', walk: 'receive',
    steps: [
      { say: 'Choose the customer who is paying.', spot: 'party', picture: screen('Receive payment', lit(search('Ramesh')), row('Ramesh Kumar', 'Owes ₹2,000')) },
      { say: 'Type the amount.', more: { web: 'The button beside it fills in all they owe.', phone: 'The button under it fills in all they owe.' }, spot: 'amount', picture: screen('Receive payment', row('Ramesh Kumar', 'Owes ₹2,000'), lit(field('Amount (₹)', '1500'))) },
      { say: 'Choose how you received it.', spot: 'mode', picture: screen('Receive payment', field('Amount (₹)', '1500'), lit(choices(PAY, 1))) },
      { say: 'Press Save payment.', more: 'What they owe goes down by this much.', spot: 'save', picture: screen('Receive payment', field('Amount (₹)', '1500'), lit(button('Save payment'))) },
    ],
  },
  {
    id: 'add-customer', group: 'Sell', title: 'Add a customer', also: 'new party phone gstin credit limit',
    steps: [
      { say: { web: 'Open Customers and press Add customer.', phone: 'Open Customers and tap Add.' }, picture: screen('Customers', tabs(SELL, 2), lit(button({ web: 'Add customer', phone: 'Add' }))) },
      { say: 'Type the name. A phone number helps you find them later.', more: 'Add the GSTIN only if they are registered for GST.', picture: screen('Add customer', lit(field('Name', 'Ramesh Kumar')), field('Phone', '98200 00000')) },
      { say: 'Set a credit limit if you want one.', more: 'The app warns you when a credit bill would go over it. Leave it empty for no limit.', picture: screen('Add customer', field('Name', 'Ramesh Kumar'), lit(field('Credit limit (₹)', '5000'))) },
      { say: 'Press Add customer.', picture: screen('Add customer', field('Name', 'Ramesh Kumar'), lit(button('Add customer'))) },
    ],
  },
  {
    id: 'customer-dues', group: 'Sell', title: 'See what a customer owes', also: 'history statement old bills udhaar khata balance',
    steps: [
      { say: 'Open Customers.', more: 'What each one owes is beside the name.', picture: screen('Customers', tabs(SELL, 2), lit(row('Ramesh Kumar', '₹2,000'))) },
      { say: 'Press a name to see their bills and payments.', picture: screen('Ramesh Kumar', total('Owes you', '₹2,000'), lit(row('Bill', '₹240')), row('Payment', '₹1,500')) },
      { say: 'Press Receive payment when they pay.', picture: screen('Ramesh Kumar', total('Owes you', '₹2,000'), lit(button('Receive payment'))) },
    ],
  },

  {
    id: 'collect-dues', group: 'Sell', title: 'See who to collect from today', also: 'dues late udhaar khata owe list call reminder',
    steps: [
      { say: 'Open Collect dues.', more: 'Those who are late come first. Then due today, promised, and later.', picture: screen('Collect dues', tabs(SELL, 3), lit(row('Ramesh Kumar', '₹2,000')), row('Sita Devi', '₹800')) },
      { say: { web: 'Call them, or press Receive payment when they pay.', phone: 'Tap Call to ring them, or Receive when they pay.' }, picture: screen('Collect dues', RAMESH, button('Statement'), lit(button({ web: 'Receive payment', phone: 'Receive' }))) },
      { say: 'If they say when they will pay, press Set a date.', more: 'They move to Promised, and get no reminders until that day.', picture: screen('Collect dues', RAMESH, lit(button('Set a date'))) },
      { say: 'Press Send reminders to remind everyone who is late or due today.', more: 'You see the list first, and choose who gets one.', picture: screen('Collect dues', lit(button('Send reminders')), row('Ramesh Kumar', '₹2,000')) },
    ],
  },
  {
    id: 'promised-date', group: 'Sell', title: 'Note the day a customer will pay', also: 'promise date later wait dues missed',
    steps: [
      { say: 'Open the customer, or find them in Collect dues. Press Set a date.', picture: screen('Ramesh Kumar', total('Owes you', '₹2,000'), lit(button('Set a date'))) },
      { say: 'Choose the date they promised.', more: 'Type an amount only if they will pay a part of it.', picture: screen('Promised to pay on', lit(field('Date they promised', '5 January')), field('Amount (₹)')) },
      { say: 'Press Save date.', more: 'No reminder goes before that day. If the day passes and they have not paid, you see Promise missed.', picture: screen('Promised to pay on', field('Date they promised', '5 January'), lit(button('Save date'))) },
    ],
  },
  {
    id: 'statement', group: 'Sell', title: 'Send a statement of bills and payments', also: 'account khata history pdf balance ledger customer supplier',
    steps: [
      { say: 'Open the customer or supplier and press Statement.', picture: screen('Ramesh Kumar', total('Owes you', '₹2,000'), lit(button('Statement'))) },
      { say: 'Choose the days.', more: 'It shows every bill and payment, and what was owed after each one.', picture: screen('Statement', lit(choices(['This month', 'Last month'], 0)), row('Bill', '₹2,000')) },
      { say: { web: 'Press Download PDF to send it, or Print.', phone: 'Tap Share to send it, or Print.' }, picture: screen('Statement', total('Owes you', '₹2,000'), lit(button({ web: 'Download PDF', phone: 'Share' })), button('Print')) },
    ],
  },
  {
    id: 'upi-payment', group: 'Sell', title: 'Take a payment by QR with the exact amount', also: 'upi qr scan fixed amount gpay phonepe paytm money arrived',
    steps: [
      { say: 'In Receive payment, choose the customer and type the amount.', more: 'Your shop’s QR must be added in Settings first.', picture: screen('Receive payment', RAMESH, lit(field('Amount (₹)', '1500'))) },
      { say: 'Choose UPI, then press Show QR.', more: 'The customer scans it with any UPI app. The amount is already in it.', picture: screen('Receive payment', choices(PAY, 1), lit(button('Show QR'))) },
      { say: 'Look for the money in your bank or UPI app.', more: 'Showing or scanning a QR does not record a payment.', picture: screen('QR payments', row('To check'), lit(row('Ramesh Kumar', '₹1,500'))) },
      { say: 'When you see the money, press Money arrived and save the payment.', more: 'If it did not come, open that QR and press Not received. What they owe stays the same.', picture: screen('QR payment', row('Ramesh Kumar', '₹1,500'), lit(button('Money arrived')), button('Not received')) },
    ],
  },
  {
    id: 'remind-customer', group: 'Sell', title: 'Remind a customer about dues', also: 'reminder message send whatsapp email agree permission dues',
    steps: [
      { say: 'Ask the customer first if they agree to get reminders.', more: 'Without their yes, nothing is sent.', picture: screen('Ramesh Kumar', total('Owes you', '₹2,000'), lit(row('Reminders', 'Not agreed yet'))) },
      { say: { web: 'On their page, under Reminders, tick the ways they agreed to and press Save.', phone: 'On their page, tap Change reminders. Turn on the ways they agreed to, and save.' }, more: 'Say how they agreed, and choose English or Hindi.', picture: screen('Reminders', row('WhatsApp', 'Yes'), choices(['English', 'Hindi'], 0), lit(button('Save reminder settings'))) },
      { say: 'Under Messages, press Send now.', more: 'You see the message before it goes. A customer gets at most one reminder a day.', picture: screen('Ramesh Kumar', row('Messages'), lit(button('Send now')), button('Pause')) },
      { say: 'The message has a link where they can pay or answer you.', more: 'Messages shows if it was sent and read. Press Pause to stop reminders for a while.', picture: screen('Ramesh Kumar', lit(row('Reminder', 'Delivered')), button('Pause')) },
    ],
  },
  {
    id: 'customer-answers', group: 'Sell', title: 'Check what a customer told you', also: 'answer paid already proof screenshot wrong amount upi number claim settle',
    steps: [
      { say: 'Open Collect dues and press Answers.', more: 'Today also tells you when an answer is waiting.', picture: screen('Collect dues', lit(button('Answers')), row('Ramesh Kumar', '₹2,000')) },
      { say: 'Open the answer to see what they said.', more: 'They may have added a screenshot or a UPI number. A screenshot can be changed, so it is not proof by itself.', picture: screen('Customer answers', lit(row('Ramesh Kumar', 'Says they paid ₹2,000'))) },
      { say: 'Look for the money in your bank. If it came, press Money arrived.', more: 'Then save the payment. If it did not come, press Not received.', picture: screen('Customer answer', photo, lit(button('Money arrived')), button('Not received')) },
      { say: 'If they say the amount is wrong, check their bills.', more: 'Correct the bill and say so, or keep the amount. Their reminders wait until you answer.', picture: screen('Customer answer', row('Amount is wrong'), lit(button('I corrected the bill')), lit(button('Keep the amount'))) },
    ],
  },

  // --- Stock ---
  {
    id: 'add-item', group: 'Stock', title: 'Add an item', also: 'new product price gst hsn unit', walk: 'new-item',
    steps: [
      { say: 'Type the name the way you say it in the shop.', spot: 'item-name', picture: screen('Add item', lit(field('Item name', 'LED bulb 9W'))) },
      { say: 'Type the selling price, with GST in it.', spot: 'item-price', picture: screen('Add item', field('Item name', 'LED bulb 9W'), lit(field('Selling price with GST (₹)', '120'))) },
      { say: 'Choose the unit and the GST rate.', more: 'Not sure of the GST rate or HSN code? Ask your CA.', spot: 'item-unit', picture: screen('Add item', lit(field('Unit', 'Pieces')), lit(field('GST rate', '18%'))) },
      { say: 'Press Add item.', more: 'Its stock starts when you add a purchase.', spot: 'save', picture: screen('Add item', field('Selling price with GST (₹)', '120'), lit(button('Add item'))) },
    ],
  },
  {
    id: 'change-price', group: 'Stock', title: 'Change a price or other details of an item', also: 'edit product rate name gst',
    steps: [
      { say: 'Open Products and press the item.', picture: screen('Products', search('Search items'), lit(row('LED bulb 9W', '₹120'))) },
      { say: 'Change the price or anything else.', more: 'Bills you already made do not change.', picture: screen('Item details', field('Item name', 'LED bulb 9W'), lit(field('Selling price with GST (₹)', '130'))) },
      { say: 'Press Save changes.', picture: screen('Item details', field('Selling price with GST (₹)', '130'), lit(button('Save changes'))) },
    ],
  },
  {
    id: 'running-low', group: 'Stock', title: 'Be told when an item runs low', also: 'low stock limit alert reorder minimum finish',
    steps: [
      { say: 'Open the item from Products.', picture: screen('Products', search('Search items'), lit(row('LED bulb 9W', '12 pcs'))) },
      { say: 'Type a number in “Tell me when stock falls to”.', picture: screen('Item details', field('Item name', 'LED bulb 9W'), lit(field('Tell me when stock falls to', '5'))) },
      { say: 'Press Save changes.', picture: screen('Item details', field('Tell me when stock falls to', '5'), lit(button('Save changes'))) },
      { say: 'Today then tells you when it is time to buy more.', more: 'Products also has a Running low filter.', picture: screen('Today', total('Sold today', '₹8,450'), lit(row('Needs you', '1 item is running low'))) },
    ],
  },
  {
    id: 'import-items', group: 'Stock', title: 'Add many items from an Excel file', also: 'import csv sheet list bulk load products',
    steps: [
      { say: { web: 'Open Products and press Import from Excel.', phone: 'This is done on the web app. Open Vyavora on a computer and sign in to the same shop.' }, more: { web: 'Your file needs one row for each item.', phone: 'There, open Products and press Import from Excel.' }, picture: screen('Products', lit(button('Import from Excel')), row('LED bulb 9W', '₹120')) },
      { say: 'Choose the Excel or CSV file.', picture: screen('Import from Excel', lit(button('Choose an Excel or CSV file'))) },
      { say: 'Say which column has the name, the price and the rest.', more: 'The app guesses first. Put right what it got wrong.', picture: screen('Import from Excel', lit(row('Which column is which?')), row('Item name', 'Column A'), row('Selling price', 'Column C')) },
      { say: 'Check the list, then load the items.', more: { web: 'They show in Products straight away.', phone: 'They show on the phone too.' }, picture: screen('Import from Excel', row('LED bulb 9W', '₹120'), row('Steel bolt', '₹15'), lit(button('Load'))) },
    ],
  },
  {
    id: 'count-stock', group: 'Stock', title: 'Count your stock', also: 'stocktake check missing physical shelf quantity correct',
    steps: [
      { say: { web: 'Open Stock and press Count stock. Then press Start a new count.', phone: 'Open Stock and tap Count. Then tap Start a new count.' }, more: 'You can keep selling, and finish on another day.', picture: screen('Count stock', lit(button('Start a new count'))) },
      { say: 'Type how many of each item are on the shelf.', more: 'Type 0 if there is none. An item you leave empty stays as it is.', picture: screen('Count stock', choices(['To count', 'Counted', 'Different'], 0), lit(row('LED bulb 9W', '11'))) },
      { say: 'Press Check differences.', picture: screen('Count stock', row('LED bulb 9W', '11'), lit(button('Check differences'))) },
      { say: 'Say why something is missing, if you know.', picture: screen('Count stock', row('LED bulb 9W', '1 missing'), lit(choices(['Not known', 'Damaged or stolen'], 0))) },
      { say: 'Press Update stock.', more: 'Only now does the stock change.', picture: screen('Count stock', row('LED bulb 9W', '1 missing'), lit(button('Update stock'))) },
    ],
  },
  {
    id: 'add-purchase', group: 'Stock', title: 'Add a purchase', also: 'buy supplier bill stock goods came', walk: 'new-purchase',
    steps: [
      { say: 'Choose the supplier.', spot: 'supplier', picture: screen('Add purchase', lit(row('Supplier', 'Choose'))) },
      { say: 'Type the number and the date on their bill.', spot: 'bill-details', picture: screen('Add purchase', row('Sharma Traders'), lit(field('Number on their bill', 'ST-204')), lit(field('Date on their bill', 'Today'))) },
      { say: 'Add each item, with its quantity and cost.', more: 'Say whether the prices on the bill are before GST or with GST.', spot: 'item-search', picture: screen('Add purchase', lit(search('Search item to add')), row('LED bulb 9W', '50 × ₹80')) },
      { say: 'Say if you paid now, or will pay later.', more: 'Later adds it to what you owe the supplier.', spot: 'pay', picture: screen('Add purchase', row('LED bulb 9W', '50 × ₹80'), lit(choices(['Later', 'Cash', 'UPI', 'Bank'], 0))) },
      { say: 'Type the total on their bill, to check your entry.', spot: 'bill-total', picture: screen('Add purchase', total('Total', '₹4,720'), lit(field('Total on their bill (₹)', '4720'))) },
      { say: 'Press Save purchase.', more: 'The items are added to your stock.', spot: 'save', picture: screen('Add purchase', total('Total', '₹4,720'), lit(button('Save purchase'))) },
    ],
  },
  {
    id: 'goods-no-bill', group: 'Stock', title: 'Goods came without a bill', also: 'challan delivery stock first later receive',
    steps: [
      { say: 'Open Purchases and press Goods came without a bill.', picture: screen('Purchases', button('Add purchase'), lit(button('Goods came without a bill'))) },
      { say: 'Choose the supplier and add the items that came.', picture: screen('Goods arrived', row('Sharma Traders'), lit(search('Search item to add'))) },
      { say: 'Press Add to stock.', more: 'You can sell them now. Add the bill when it comes.', picture: screen('Goods arrived', row('LED bulb 9W', '50 × ₹80'), lit(button('Add to stock'))) },
    ],
  },
  {
    id: 'their-bill-later', group: 'Stock', title: 'Add the bill for goods that came earlier', also: 'late bill supplier challan',
    steps: [
      { say: 'Open Purchases. Press Add their bill beside those goods.', picture: screen('Purchases', button('Add purchase'), lit(row('Sharma Traders', 'Add their bill'))) },
      { say: 'Type the number and date on the bill, and check the prices.', more: 'The items and quantities are already there.', picture: screen('Add their bill', lit(field('Number on their bill', 'ST-204')), row('LED bulb 9W', '50 × ₹80')) },
      { say: 'Press Save purchase.', more: 'The stock is not added a second time.', picture: screen('Add their bill', total('Total', '₹4,720'), lit(button('Save purchase'))) },
    ],
  },
  {
    id: 'order-goods', group: 'Stock', title: 'Order goods from a supplier', also: 'purchase order po buy',
    steps: [
      { say: 'Open Purchases and press Order goods.', picture: screen('Purchases', button('Add purchase'), lit(button('Order goods'))) },
      { say: 'Choose the supplier and add what you want.', picture: screen('Order goods', row('Sharma Traders'), lit(search('Search item to add'))) },
      { say: 'Press Save order.', more: 'This keeps a record of what you asked for. It does not send it to the supplier, and stock does not change yet.', picture: screen('Order goods', row('LED bulb 9W', '50'), lit(button('Save order'))) },
    ],
  },
  {
    id: 'goods-from-order', group: 'Stock', title: 'Goods came from an order', also: 'purchase order arrived receive cancel po part',
    steps: [
      { say: 'Open the order from Purchases.', picture: screen('Purchases', button('Order goods'), lit(row('Order, Sharma Traders'))) },
      { say: 'Press Goods came with a bill, or Goods came, bill later.', picture: screen('Order', row('LED bulb 9W', '50'), lit(button('Goods came with a bill')), button('Goods came, bill later')) },
      { say: 'Change the quantities if less came, then save.', more: 'The order stays open for the rest.', picture: screen('Add purchase', lit(row('LED bulb 9W', '30 × ₹80')), button('Save purchase')) },
      { say: 'If the rest will not come, press Nothing more will come.', more: 'For an order where nothing has come yet, the button says Cancel order.', picture: screen('Order', row('LED bulb 9W', '30 of 50 came'), lit(button('Nothing more will come'))) },
    ],
  },
  {
    id: 'send-back', group: 'Stock', title: 'Send items back to a supplier', also: 'return purchase damaged wrong debit note',
    steps: [
      { say: 'Open the purchase and press Send items back.', picture: screen('Purchase', row('LED bulb 9W', '50 × ₹80'), lit(button('Send items back'))) },
      { say: 'Type how many go back, and the reason.', picture: screen('Send items back', lit(row('LED bulb 9W', '5')), field('Reason', 'Broken')) },
      { say: 'Press Save return.', more: 'Stock goes down, and so does what you owe them.', picture: screen('Send items back', total('Credit from the supplier', '₹472'), lit(button('Save return'))) },
    ],
  },
  {
    id: 'add-supplier', group: 'Stock', title: 'Add a supplier', also: 'new vendor party wholesaler gstin',
    steps: [
      { say: { web: 'Open Suppliers and press Add supplier.', phone: 'Open Suppliers and tap Add.' }, picture: screen('Suppliers', tabs(STOCK, 3), lit(button({ web: 'Add supplier', phone: 'Add' }))) },
      { say: 'Type the name and phone number.', more: 'Add their GSTIN if they charge GST. It is printed on their bill.', picture: screen('Add supplier', lit(field('Name', 'Sharma Traders')), field('GSTIN (if registered)')) },
      { say: 'Press Add supplier.', picture: screen('Add supplier', field('Name', 'Sharma Traders'), lit(button('Add supplier'))) },
    ],
  },
  {
    id: 'pay-supplier', group: 'Stock', title: 'Pay a supplier', also: 'payment dues owe money give vendor',
    steps: [
      { say: 'Open Purchases and press Pay supplier.', picture: screen('Purchases', button('Add purchase'), lit(button('Pay supplier'))) },
      { say: 'Choose the supplier and type the amount.', more: 'The button beside it fills in all you owe.', picture: screen('Pay supplier', row('Sharma Traders', 'You owe ₹4,720'), lit(field('Amount (₹)', '4720'))) },
      { say: 'Choose how you paid.', picture: screen('Pay supplier', field('Amount (₹)', '4720'), lit(choices(PAY, 2))) },
      { say: { web: 'Press Save payment to supplier.', phone: 'Tap Save payment.' }, more: 'What you owe them goes down by this much.', picture: screen('Pay supplier', field('Amount (₹)', '4720'), lit(button({ web: 'Save payment to supplier', phone: 'Save payment' }))) },
    ],
  },

  // --- Books ---
  {
    id: 'add-expense', group: 'Books', title: 'Add an expense', also: 'spend rent salary tea electricity cost kharcha', walk: 'new-expense',
    steps: [
      { say: 'Choose what the money was for.', more: 'Not in the list? Press Another kind and type a name.', spot: 'kind', picture: screen('Add expense', lit(choices(['Rent', 'Salary', 'Electricity'], 0))) },
      { say: 'Type the amount.', spot: 'amount', picture: screen('Add expense', choices(['Rent', 'Salary', 'Electricity'], 0), lit(field('Amount (₹)', '8000'))) },
      { say: 'Choose how you paid.', more: 'Choose Later if it is still to be paid.', spot: 'mode', picture: screen('Add expense', field('Amount (₹)', '8000'), lit(choices([...PAY, 'Later'], 0))) },
      { say: 'Press Save expense.', more: 'If they gave a GST bill, say so before you save.', spot: 'save', picture: screen('Add expense', field('Amount (₹)', '8000'), lit(button('Save expense'))) },
    ],
  },
  {
    id: 'cancel-entry', group: 'Books', title: 'Cancel an expense or money entry', also: 'mistake wrong delete undo twice payment',
    steps: [
      { say: 'Find the entry in Expenses, or in Cash and bank.', picture: screen('Expenses', button('Add expense'), lit(row('Rent', '₹8,000'))) },
      { say: { web: 'Press Cancel beside it.', phone: 'Tap it, and find “Entered by mistake?”.' }, picture: screen({ web: 'Expenses', phone: 'Rent' }, row('Rent', '₹8,000'), lit(row({ web: 'Cancel', phone: 'Entered by mistake?' }))) },
      { say: { web: 'Write the reason and press Yes, cancel it.', phone: 'Write the reason and tap Cancel this entry.' }, more: 'The money goes back to what it was. The entry stays in the list, marked as cancelled. Then enter it again correctly.', picture: screen('Cancel this entry', field('Reason', 'Entered twice'), lit(button({ web: 'Yes, cancel it', phone: 'Cancel this entry' }))) },
    ],
  },
  {
    id: 'move-money', group: 'Books', title: 'Put cash in the bank, or take money for yourself', also: 'move deposit withdraw owner drawing add own money',
    steps: [
      { say: 'Open Cash and bank and press Move money.', picture: screen('Cash and bank', lit(button('Move money')), total('Cash drawer', '₹6,200')) },
      { say: 'Choose what happened.', more: 'Money you take home is not an expense. Choose Owner took money.', picture: screen('Move money', lit(choices(['Cash put in bank', 'Owner took money', 'Owner added money'], 0))) },
      { say: 'Type the amount and press Save.', picture: screen('Move money', field('Amount (₹)', '5000'), lit(button('Save'))) },
    ],
  },
  {
    id: 'cash-and-bank', group: 'Books', title: 'See the cash and bank money', also: 'balance drawer upi entries in out book',
    steps: [
      { say: 'Open Cash and bank.', more: 'It shows what you had at the start, what came in, what went out, and what is there now.', picture: screen('Cash and bank', lit(total('Cash drawer', '₹6,200')), lit(total('Bank and UPI', '₹41,000'))) },
      { say: 'Choose the days you want to see.', picture: screen('Cash and bank', lit(choices(['Today', 'This month'], 0)), total('Cash drawer', '₹6,200')) },
      { say: 'Below is every entry that moved the money.', picture: screen('Cash and bank', total('Cash drawer', '₹6,200'), lit(row('Bill, Ramesh Kumar', '+₹240'))) },
    ],
  },
  {
    id: 'day-end', group: 'Books', title: 'Close the day', also: 'day end cash count drawer tally night short extra', walk: 'day-end',
    steps: [
      { say: 'See what should be in the drawer.', more: 'The app works it out from the day’s bills, payments and expenses.', spot: 'drawer', picture: screen('Day end', lit(total('Should be in the drawer', '₹6,200'))) },
      { say: 'Count the cash and type what you have.', spot: 'count', picture: screen('Day end', total('Should be in the drawer', '₹6,200'), lit(field('Cash counted in the drawer (₹)', '6150'))) },
      { say: 'Press Close the day.', more: 'If it is short or extra, the app asks before it records the difference.', spot: 'save', picture: screen('Day end', field('Cash counted in the drawer (₹)', '6150'), lit(button('Close the day'))) },
    ],
  },
  {
    id: 'day-end-again', group: 'Books', title: 'Correct a day that is already closed', also: 'reopen changed count again yesterday',
    steps: [
      { say: 'Open Day end and choose the day.', more: 'A day shows Changed when something was entered or cancelled after it was closed.', picture: screen('Day end', lit(row('Yesterday', 'Changed'))) },
      { say: 'If it says closed, press Count again.', picture: screen('Day end', row('The day is closed'), lit(button('Count again'))) },
      { say: 'Type the count and press Close the day.', picture: screen('Day end', field('Cash counted in the drawer (₹)', '6200'), lit(button('Close the day'))) },
    ],
  },
  {
    id: 'starting-balances', group: 'Books', title: 'Enter what you had before using this app', also: 'opening balance old dues start udhaar begin',
    steps: [
      { say: 'Open Starting balances and choose the first day.', more: 'Use the morning of the day you began using this app.', picture: screen('Starting balances', lit(field('From the morning of', '1 Apr'))) },
      { say: 'Enter the cash in the drawer and the money in the bank.', picture: screen('Starting balances', lit(row('Cash drawer', 'Enter')), lit(row('Bank and UPI', 'Enter'))) },
      { say: 'Add each customer who owed you, and each supplier you owed.', more: 'Say if someone had paid ahead.', picture: screen('Starting balances', lit(button('Add customer')), lit(button('Add supplier'))) },
      { say: 'Something wrong? Press Change, or Take it away.', picture: screen('Starting balances', field('Amount (₹)', '2000'), button('Save'), lit(button('Take it away'))) },
    ],
  },
  {
    id: 'reports', group: 'Books', title: 'See profit, dues and GST', also: 'report earning loss tax stock value balance sheet',
    steps: [
      { say: 'Open Reports and choose one.', more: 'Profit, dues, stock value, balance sheet and GST.', picture: screen('Reports', lit(row('Profit')), row('Dues'), row('GST')) },
      { say: 'Choose the days, where the report has them.', picture: screen('Profit', lit(choices(['This month', 'Last month'], 0)), total('Profit', '₹14,300')) },
      { say: 'Read it from the top. The last line is the answer.', picture: screen('Profit', row('Sales', '₹92,000'), row('Expenses', '₹11,000'), lit(total('Profit', '₹14,300'))) },
    ],
  },
  {
    id: 'excel-for-ca', group: 'Books', title: 'Send an Excel file to your CA', also: 'accountant export download gst return books share',
    steps: [
      { say: 'Open Reports and find Excel file for your CA.', picture: screen('Reports', row('Profit'), lit(row('Excel file for your CA'))) },
      { say: 'Choose the days. Last month is already chosen.', picture: screen('Reports', lit(choices(['This month', 'Last month'], 1))) },
      { say: { web: 'Press Download Excel file and send it to your CA.', phone: 'Tap Share Excel file and choose how to send it.' }, more: 'It has sales, purchases, GST, expenses, cash, bank, dues, stock and accounts.', picture: screen('Reports', choices(['This month', 'Last month'], 1), lit(button({ web: 'Download Excel file', phone: 'Share Excel file' }))) },
    ],
  },
  {
    id: 'show-accounts', group: 'Books', title: 'See the accounts behind a bill or payment', also: 'debit credit journal entry proof ledger',
    steps: [
      { say: 'Open the bill and press Show accounts.', picture: screen('Bill', BULB, lit(button('Show accounts'))) },
      { say: 'It shows where the money was entered.', more: 'The debit and credit totals are always the same. You never have to type these.', picture: screen('Bill', lit(row('Cash', 'Debit ₹240')), lit(row('Sales and GST', 'Credit ₹240'))) },
    ],
  },
  {
    id: 'for-ca', group: 'Books', title: 'Open the accounts for your CA', also: 'trial balance entries journal ledger accountant',
    steps: [
      { say: { web: 'Open Books and press For your CA.', phone: 'Open Books and tap Accounts, under For your CA.' }, picture: screen('Books', row('Reports'), lit(row({ web: 'For your CA', phone: 'Accounts' }))) },
      { say: 'It shows the total of every account, and the entries.', more: 'This page is only for looking. Your daily work never needs it.', picture: screen({ web: 'For your CA', phone: 'Accounts' }, lit(row('Cash', 'Debit ₹6,200')), row('Sales', 'Credit ₹92,000')) },
    ],
  },

  // --- Your shop ---
  {
    id: 'shop-details', group: 'Your shop', title: 'Change your shop’s name, address or GSTIN', also: 'business details edit bill header phone',
    steps: [
      { say: 'Press the shop’s first letter to open Settings.', more: { web: 'It is at the bottom of the side menu, or at the top on a small screen.', phone: 'It is at the top left.' }, picture: screen('Today', lit(button('V')), total('Sold today', '₹8,450')) },
      { say: { web: 'Change what you need under Shop details.', phone: 'Tap Change shop details.' }, picture: screen('Settings', lit(row({ web: 'Shop details', phone: 'Change shop details' }))) },
      { say: 'Save it.', more: 'These details are printed on your bills.', picture: screen('Shop details', field('Shop name', 'Vyavora Store'), lit(row('Save'))) },
    ],
  },
  {
    id: 'shop-qr', group: 'Your shop', title: 'Add your shop’s UPI QR', also: 'upi id qr set up merchant payment scan bank test',
    steps: [
      { say: 'Open Settings and find UPI QR.', picture: screen('Settings', lit(row('UPI QR'))) },
      { say: { web: 'Press Add the shop’s QR and choose a clear photo of it.', phone: 'Tap Camera and photograph your shop’s QR, or choose a picture from Gallery.' }, more: 'Use the QR your customers scan now.', picture: screen('UPI QR', photo, lit(button({ web: 'Add the shop’s QR', phone: 'Camera' }))) },
      { say: 'Check the UPI ID and name. Press This is my shop’s QR.', picture: screen('UPI QR', row('UPI ID', 'shop@bank'), lit(button('This is my shop’s QR'))) },
      { say: 'Scan the test QR with another phone and pay ₹1. When it comes, press The ₹1 arrived.', more: 'This proves the money reaches your account. The ₹1 is not entered in your books.', picture: screen('UPI QR', total('Test', '₹1'), lit(button('The ₹1 arrived'))) },
    ],
  },
  {
    id: 'reminder-rules', group: 'Your shop', title: 'Send reminders by themselves', also: 'automatic reminder rules whatsapp email message bill hours days',
    steps: [
      { say: { web: 'Open Settings and find Messages to customers.', phone: 'Open Settings. Under Messages to customers, tap Change reminder rules.' }, picture: screen('Settings', lit(row('Messages to customers'))) },
      { say: 'Turn on Send reminders by themselves.', more: 'Only customers who agreed, and who still owe you, get one.', picture: screen('Reminder rules', lit(row('Send reminders by themselves', 'On')), field('Days between two reminders', '7')) },
      { say: 'Set the days and the hours.', more: 'You can also send each new bill, or a message when a payment is recorded.', picture: screen('Reminder rules', lit(field('Days between two reminders', '7')), lit(field('Send from', '10 am')), field('Send until', '7 pm')) },
      { say: 'Turn on Send to real customers when you are ready.', more: 'Until then only the people on the test list get anything.', picture: screen('Reminder rules', lit(row('Send to real customers', 'On')), field('Test list')) },
      { say: 'Press Save reminder rules.', picture: screen('Reminder rules', row('Send reminders by themselves', 'On'), lit(button('Save reminder rules'))) },
    ],
  },
  {
    id: 'phone-notifications', group: 'Your shop', title: 'Get a morning summary on your phone', also: 'notification alert bell push quiet night summary',
    steps: [
      { say: { web: 'Open Settings and find Notifications on your phone.', phone: 'Open Settings and find Notifications.' }, more: 'The bell has what already came.', picture: screen('Settings', lit(row({ web: 'Notifications on your phone', phone: 'Notifications' }))) },
      { say: 'Turn on Notify me on my phone.', more: 'It tells you when a customer says they paid, or that an amount is wrong.', picture: screen('Settings', lit(row('Notify me on my phone', 'On')), row('Morning summary', 'On')) },
      { say: 'Turn on the morning summary.', more: 'It says who to collect from and what is waiting, and comes only when something is new.', picture: screen('Settings', row('Notify me on my phone', 'On'), lit(row('Morning summary', 'On'))) },
      { say: 'Choose your quiet hours and press Save notification settings.', more: 'What comes at night waits until morning.', picture: screen('Settings', field('Quiet from', '10 pm'), field('Quiet until', '8 am'), lit(button('Save notification settings'))) },
    ],
  },
  {
    id: 'app-lock', group: 'Your shop', title: 'Lock the app with your fingerprint', also: 'app lock pin face security private phone unlock',
    steps: [
      { say: { web: 'This is done in the phone app. Open Vyavora on your phone and go to Settings.', phone: 'Open Settings and find App lock.' }, picture: screen('Settings', lit(row('App lock'))) },
      { say: 'Choose On, and show your fingerprint, face or phone PIN.', more: 'The phone needs a screen lock of its own first.', picture: screen('Settings', row('App lock'), lit(choices(['Off', 'On'], 1))) },
      { say: 'The app now asks when it opens, and after a minute away.', picture: screen('Vyavora is locked', lit(row('Unlock'))) },
    ],
  },
  {
    id: 'business-card', group: 'Your shop', title: 'Send your business card', also: 'visiting card picture share shop address phone qr whatsapp',
    steps: [
      { say: 'Open Settings. Under Business card, press See and share.', picture: screen('Settings', row('Business card'), lit(button('See and share'))) },
      { say: 'Check the card.', more: 'It has your shop’s name, phone, address and UPI QR. Something missing? Add it in Settings.', picture: screen('Business card', lit(photo)) },
      { say: { web: 'Press Download picture, then send it.', phone: 'Tap Share and choose how to send it.' }, more: { web: 'Where the browser allows it there is also a Share button.', phone: 'If your details change later, send the new card.' }, picture: screen('Business card', photo, lit(button({ web: 'Download picture', phone: 'Share' }))) },
    ],
  },
  {
    id: 'switch-shop', group: 'Your shop', title: 'Open another of your shops', also: 'switch change second branch business',
    steps: [
      { say: 'Open Settings and find Your other shops.', more: 'It shows only if you have more than one.', picture: screen('Settings', lit(row('Your other shops'))) },
      { say: 'Press Open beside the shop.', more: 'Its bills, stock and money are kept apart.', picture: screen('Settings', lit(row('Second shop', 'Open'))) },
    ],
  },
  {
    id: 'light-dark', group: 'Your shop', title: 'Make the screen light or dark', also: 'look theme colour night bright',
    steps: [
      { say: 'Open Settings and choose Light or Dark.', more: 'Only this device changes.', picture: screen('Settings', row('Look'), lit(choices(['Light', 'Dark'], 0))) },
    ],
  },
  {
    id: 'sign-out', group: 'Your shop', title: 'Sign out', also: 'log out logout leave account',
    steps: [
      { say: 'Open Settings and press Sign out.', more: 'What you saved is safe. Sign in again to see it.', picture: screen('Settings', row('Signed in'), lit(button('Sign out'))) },
    ],
  },
] as const satisfies readonly Guide[];

export type GuideId = (typeof ALL)[number]['id'];
export const GUIDES: ReadonlyArray<Guide & { id: GuideId }> = ALL;
export const guideOf = (id: string | undefined): (Guide & { id: GuideId }) | undefined => GUIDES.find((g) => g.id === id);

/** What people may type to find a guide. */
export const guideText = (g: Guide): string => `${g.title} ${g.also}`;

/** The guides that belong to each screen, the most useful first. Each app says which of its screens is which. */
export const GUIDES_FOR = {
  today: ['tour', 'today', 'hide-amounts', 'search', 'phone-notifications'],
  'new-bill': ['new-bill', 'item-while-billing', 'split-payment', 'credit-sale'],
  bills: ['new-bill', 'share-bill', 'take-back', 'bill-customer'],
  bill: ['share-bill', 'take-back', 'bill-photos', 'bill-customer', 'show-accounts'],
  'sale-return': ['take-back'],
  'paper-bills': ['paper-bills', 'remove-paper-bill'],
  'paper-bill': ['paper-bills', 'item-while-billing', 'remove-paper-bill'],
  customers: ['customer-dues', 'collect-dues', 'add-customer', 'receive-payment', 'credit-sale'],
  customer: ['customer-dues', 'receive-payment', 'promised-date', 'remind-customer', 'statement', 'credit-sale'],
  'new-customer': ['add-customer'],
  receive: ['receive-payment', 'upi-payment', 'customer-dues'],
  collect: ['collect-dues', 'promised-date', 'remind-customer', 'customer-answers', 'upi-payment', 'statement'],
  statement: ['statement'],
  'qr-payments': ['upi-payment', 'shop-qr'],
  answers: ['customer-answers'],
  notifications: ['phone-notifications', 'customer-answers'],
  products: ['add-item', 'change-price', 'running-low', 'import-items'],
  item: ['change-price', 'running-low'],
  'new-item': ['add-item', 'running-low', 'import-items'],
  'running-low': ['running-low', 'order-goods', 'add-purchase'],
  import: ['import-items'],
  stock: ['count-stock', 'running-low'],
  count: ['count-stock'],
  purchases: ['add-purchase', 'goods-no-bill', 'their-bill-later', 'order-goods', 'goods-from-order', 'send-back', 'pay-supplier'],
  'new-purchase': ['add-purchase', 'their-bill-later'],
  'new-goods': ['goods-no-bill', 'their-bill-later'],
  'new-order': ['order-goods', 'goods-from-order'],
  purchase: ['send-back', 'pay-supplier', 'show-accounts'],
  'purchase-return': ['send-back'],
  order: ['goods-from-order'],
  suppliers: ['add-supplier', 'pay-supplier', 'add-purchase'],
  supplier: ['pay-supplier', 'add-purchase', 'send-back', 'statement'],
  'new-supplier': ['add-supplier'],
  pay: ['pay-supplier'],
  books: ['add-expense', 'day-end', 'cash-and-bank', 'move-money', 'reports', 'starting-balances', 'excel-for-ca', 'for-ca'],
  expenses: ['add-expense', 'cancel-entry'],
  'new-expense': ['add-expense', 'cancel-entry'],
  money: ['cash-and-bank', 'move-money', 'cancel-entry'],
  'move-money': ['move-money', 'cancel-entry'],
  'day-end': ['day-end', 'day-end-again'],
  opening: ['starting-balances'],
  reports: ['reports', 'excel-for-ca'],
  accounts: ['for-ca', 'show-accounts', 'excel-for-ca'],
  search: ['search'],
  'business-card': ['business-card', 'shop-qr', 'shop-details'],
  settings: ['shop-details', 'shop-qr', 'business-card', 'reminder-rules', 'phone-notifications', 'app-lock', 'light-dark', 'switch-shop', 'sign-out'],
} as const satisfies Record<string, readonly GuideId[]>;
export type HelpPlace = keyof typeof GUIDES_FOR;

/** The words in a guide's pictures that name a real button, box or search in that app. */
export const namedControls = (app: HelpApp): Array<{ guide: GuideId; text: string }> =>
  GUIDES.flatMap((g) =>
    g.steps.flatMap(({ picture }) =>
      picture.blocks.flatMap((b) => (b.kind === 'button' || b.kind === 'field' ? [{ guide: g.id, text: wordsFor(b.text, app) }] : [])),
    ),
  );
