import { z } from 'zod';
import type { MessageLanguage, OfferedChannel } from './collections.js';
import { IsoDateSchema } from './dates.js';
import { formatPaiseToInr, PositivePaiseSchema } from './money.js';
import { PAGE_EN, PAGE_HI } from './customer-page.js';
import { rupeesText } from './shop-billing.js';
import type { PaymentForm } from './shop-purchasing.js';

/** The payment page a reminder opens, and what a customer can say on it. Nothing here changes the books. */

export const ANSWER_KINDS = ['PAID', 'PAID_EARLIER', 'AMOUNT_WRONG'] as const;
export type AnswerKind = (typeof ANSWER_KINDS)[number];
export const ANSWER_STATUSES = ['WAITING', 'ARRIVED', 'NOT_RECEIVED', 'ALREADY_RECORDED', 'CORRECTED', 'KEPT'] as const;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];
export const ANSWER_STATUS_LABELS: Record<AnswerStatus, string> = {
  WAITING: 'To settle', ARRIVED: 'Money arrived', NOT_RECEIVED: 'Not received', ALREADY_RECORDED: 'Already in the books',
  CORRECTED: 'Bill corrected', KEPT: 'Amount kept',
};

/** How the owner may close each kind. Money that arrived is recorded as an ordinary payment instead. */
export const SETTLE_WAYS = ['NOT_RECEIVED', 'ALREADY_RECORDED', 'CORRECTED', 'KEPT'] as const;
export type SettleWay = (typeof SETTLE_WAYS)[number];
export const settleWaysFor = (kind: AnswerKind): readonly SettleWay[] => (kind === 'AMOUNT_WRONG' ? ['CORRECTED', 'KEPT'] : ['NOT_RECEIVED', 'ALREADY_RECORDED']);
export const SettleAnswerSchema = z.object({ as: z.enum(SETTLE_WAYS) }).strict();
export const ListAnswersSchema = z.object({ status: z.enum(ANSWER_STATUSES).optional(), customerId: z.string().uuid().optional() }).strict();

export const PAID_WAYS = ['UPI', 'CASH', 'BANK', 'OTHER'] as const;
export type PaidWay = (typeof PAID_WAYS)[number];

export interface CustomerAnswer {
  id: string;
  customerId: string;
  customerNumber: number;
  customerName: string;
  kind: AnswerKind;
  status: AnswerStatus;
  amountPaise: number | null;
  /** The QR it was paid by. */
  paymentRequestId: string | null;
  paidOn: string | null;
  paidHow: PaidWay | null;
  upiReference: string | null;
  note: string | null;
  proofCount: number;
  /** The number or an identical file was sent for another payment before. */
  numberUsedBefore: boolean;
  fileUsedBefore: boolean;
  createdAt: string;
  settledAt: string | null;
  receiptNumber: string | null;
}

/** What the check screen shows: the answer, what they owe, and the bills it may be about. */
export interface AnswerToCheck extends CustomerAnswer {
  duePaise: number;
  promisedOn: string | null;
  proofs: Array<{ id: string; fileName: string; mimeType: string; downloadUrl: string }>;
  unpaidBills: Array<{ saleId: string | null; title: string; date: string; duePaise: number }>;
  /** The ready message for money that did not come was already sent. */
  told: boolean;
}

/** What someone reads first about an answer. Never that money was received: only the customer says so. */
export function answerTitle(a: Pick<CustomerAnswer, 'customerName' | 'kind' | 'amountPaise'>): string {
  const amount = a.amountPaise === null ? '' : ` ${formatPaiseToInr(a.amountPaise)}`;
  if (a.kind === 'AMOUNT_WRONG') return `${a.customerName} says the amount${amount} is wrong`;
  return `${a.customerName} says they ${a.kind === 'PAID' ? 'paid' : 'already paid'}${amount}`;
}

/** The row on Today. */
export const answerNeed = (count: number, first: Pick<CustomerAnswer, 'customerName' | 'kind' | 'amountPaise'> | null): string =>
  count !== 1 || !first
    ? `${count} customer ${count === 1 ? 'answer' : 'answers'} to settle`
    : first.kind === 'AMOUNT_WRONG' || first.amountPaise === null ? answerTitle(first) : `Check ${formatPaiseToInr(first.amountPaise)} from ${first.customerName}`;

export const PAID_WAY_LABELS: Record<PaidWay, string> = { UPI: 'UPI', CASH: 'Cash', BANK: 'Bank transfer', OTHER: 'Another way' };
export const SETTLE_LABELS: Record<SettleWay, string> = {
  NOT_RECEIVED: 'Not received', ALREADY_RECORDED: 'Already in the books', CORRECTED: 'I corrected the bill', KEPT: 'Keep the amount',
};
export const SETTLE_NOTES: Record<SettleWay, string> = {
  NOT_RECEIVED: 'What they owe stays the same, and reminders start again after the usual gap.',
  ALREADY_RECORDED: 'Use this when you have already entered this payment.',
  CORRECTED: 'Use this after you have put the bill right.',
  KEPT: 'What they owe stays the same, and reminders start again.',
};
/** Money can still come after it was marked not received. */
export const canArrive = ({ kind, status }: Pick<CustomerAnswer, 'kind' | 'status'>): boolean =>
  kind !== 'AMOUNT_WRONG' && (status === 'WAITING' || status === 'NOT_RECEIVED');

/** What the customer told, for the check screen. */
export function answerFacts(a: CustomerAnswer): Array<{ label: string; value: string }> {
  const day = a.paidOn?.split('-').reverse().join('/');
  return [
    { label: a.kind === 'AMOUNT_WRONG' ? 'Amount shown to them' : 'Amount', value: a.amountPaise === null ? 'They did not say' : formatPaiseToInr(a.amountPaise) },
    ...(day ? [{ label: 'Paid on', value: day }] : []),
    ...(a.kind === 'PAID' ? [{ label: 'Paid by', value: 'The QR on the payment page' }] : a.paidHow ? [{ label: 'Paid by', value: PAID_WAY_LABELS[a.paidHow] }] : []),
    ...(a.upiReference ? [{ label: 'UPI number', value: a.upiReference }] : []),
    ...(a.note ? [{ label: 'Their note', value: a.note }] : []),
  ];
}

/** The usual receipt form, filled in from what they said. What is saved is what really came. */
export const paymentFrom = (a: Pick<CustomerAnswer, 'kind' | 'amountPaise' | 'paidHow' | 'paidOn' | 'upiReference'>): PaymentForm => ({
  amount: a.amountPaise === null ? '' : rupeesText(a.amountPaise),
  mode: a.kind === 'PAID' || !a.paidHow || a.paidHow === 'OTHER' ? 'UPI' : a.paidHow,
  date: a.paidOn ?? '',
  reference: a.upiReference ?? '',
});

export const ANSWER_WORDS = {
  check: 'Look for this money in your bank or UPI app. A screenshot can be changed, so it is not proof by itself.',
  number: 'This UPI number was used for another payment before.',
  file: 'The same picture was sent for another payment before.',
  waits: 'Their reminders wait until you settle this.',
  tell: 'Sends them: “We have not received this yet. Please check with your bank.”',
} as const;

// --- The payment page ---

export const PROOF_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_PROOFS = 3;
export const LINK_DAYS = 30;
export const PROMISE_DAYS_AHEAD = 30;

const upiReference = z.string().trim().regex(/^\d{12}$/, 'The UPI number has 12 digits');
const note = z.string().trim().min(1).max(300);
export const PayQrSchema = z.object({ amountPaise: PositivePaiseSchema.optional() }).strict();
export const SayPaidSchema = z.object({ paymentRequestId: z.string().uuid(), upiReference: upiReference.optional() }).strict();
export const SayPaidEarlierSchema = z
  .object({ amountPaise: PositivePaiseSchema.optional(), paidOn: IsoDateSchema.optional(), paidHow: z.enum(PAID_WAYS).optional(), upiReference: upiReference.optional(), note: note.optional() })
  .strict();
export const SayWrongSchema = z.object({ note: note.optional() }).strict();
export const SayLaterSchema = z.object({ promisedOn: IsoDateSchema }).strict();
export const AddNumberSchema = z.object({ upiReference }).strict();

export interface PayPage {
  shopName: string;
  language: MessageLanguage;
  today: string;
  duePaise: number;
  /** What they said they paid and the shop has not checked yet. */
  checkingPaise: number;
  /** What the page may still ask for. */
  payablePaise: number;
  /** The least for a part payment; null when only everything can be paid. */
  minPartPaise: number | null;
  /** The shop's QR is on. */
  canPay: boolean;
  /** They have not used their one date for this due. */
  canSetDate: boolean;
  promisedOn: string | null;
  /** The last day they may choose. */
  latestDate: string;
  /** Where a code for their own page can go: contacts the shop already holds, mostly hidden. */
  signIn: Array<{ channel: OfferedChannel; shown: string }>;
  waiting: Array<{ id: string; kind: AnswerKind; amountPaise: number | null; proofCount: number; hasNumber: boolean }>;
}
export interface PayQr { paymentRequestId: string; amountPaise: number; qr: string; payText: string }

/** Why an amount typed on the page cannot be paid, or null. The server checks the same. */
export function partProblem(page: Pick<PayPage, 'payablePaise' | 'minPartPaise'>, amountPaise: number | null): 'TYPE' | 'SMALL' | 'BIG' | null {
  if (!amountPaise || amountPaise <= 0) return 'TYPE';
  if (amountPaise > page.payablePaise) return 'BIG';
  return amountPaise !== page.payablePaise && (page.minPartPaise === null || amountPaise < page.minPartPaise) ? 'SMALL' : null;
}

const EN = {
  title: 'Payment', loading: 'Opening…', gone: 'This link does not work any more. Ask the shop for a new one.', again: 'Try again', changed: 'Something has changed. Please look again.',
  offline: 'The page could not be opened. Check the internet and try again.', slow: 'Too many tries. Wait a little and try again.',
  due: 'Amount due', nothing: 'Nothing to pay. Thank you.', checking: 'The shop is checking your payment of {amount}.', checkingAny: 'The shop is checking what you told them.',
  promised: 'You said you will pay by {date}.', noQr: 'The shop does not take UPI on this page yet. Please pay the shop directly.',
  pay: 'Pay {amount}', other: 'Pay another amount', amount: 'Amount (₹)', from: 'From {min} up to {max}.', type: 'Enter the amount in rupees, like 500.',
  small: 'The least you can pay here is {min}.', big: 'You owe only {max}.', next: 'Show QR', scan: 'Scan with any UPI app, or press the button on this phone.',
  open: 'Open UPI app', change: 'Choose another amount', havePaid: 'I have paid', wrong: 'The amount is wrong', earlier: 'I already paid', later: 'I will pay later',
  proof: 'Add proof, if you have it. It helps the shop check faster.', number: 'UPI number (12 digits)', numberBad: 'The UPI number has 12 digits.', photo: 'Add a screenshot',
  photoAdded: 'Screenshot added', addProof: 'Add proof', photoBad: 'Choose a photo (JPEG, PNG or WebP) under 10 MB.', send: 'Send', sending: 'Sending…', skip: 'Skip', back: 'Back', done: 'Done',
  toldPaid: 'Thank you. The shop will check that the money has come.', toldWrong: 'The shop has been told. You will get no reminders until they answer.', toldLater: 'Noted. No reminders until then.',
  note: 'What is wrong? (if you like)', paidWhen: 'When did you pay? (if you know)', paidHow: 'How did you pay?', UPI: 'UPI', CASH: 'Cash', BANK: 'Bank transfer', OTHER: 'Another way',
  rest: 'When will you pay the remaining {amount}?', when: 'When will you pay?', date: 'Date', dateOnce: 'You can choose a date once. After that, speak to the shop.', save: 'Save date',
  dateUsed: 'You have already chosen a date once. Please speak to the shop.', notes: 'The shop sees what you send here. It does not change your bill by itself.',
  ...PAGE_EN,
};
export type PayWord = keyof typeof EN;
const HI: Record<PayWord, string> = {
  title: 'भुगतान', loading: 'खुल रहा है…', gone: 'यह लिंक अब काम नहीं करता। दुकान से नया लिंक माँगें।', again: 'फिर कोशिश करें', changed: 'कुछ बदल गया है। कृपया फिर से देखें।',
  offline: 'पेज नहीं खुला। इंटरनेट देखकर फिर कोशिश करें।', slow: 'बहुत बार कोशिश हुई। थोड़ी देर बाद फिर करें।',
  due: 'बाकी रकम', nothing: 'कुछ बाकी नहीं है। धन्यवाद।', checking: 'दुकान आपके {amount} के भुगतान की जाँच कर रही है।', checkingAny: 'दुकान आपकी बात की जाँच कर रही है।',
  promised: 'आपने {date} तक देने को कहा है।', noQr: 'इस पेज पर अभी UPI से भुगतान नहीं हो सकता। कृपया सीधे दुकान को दें।',
  pay: '{amount} दें', other: 'दूसरी रकम दें', amount: 'रकम (₹)', from: '{min} से {max} तक।', type: 'रकम रुपये में लिखें, जैसे 500।',
  small: 'यहाँ कम से कम {min} दे सकते हैं।', big: 'आपके केवल {max} बाकी हैं।', next: 'QR दिखाएँ', scan: 'किसी भी UPI ऐप से स्कैन करें, या इसी फ़ोन पर बटन दबाएँ।',
  open: 'UPI ऐप खोलें', change: 'दूसरी रकम चुनें', havePaid: 'मैंने भुगतान कर दिया', wrong: 'रकम गलत है', earlier: 'मैं पहले ही दे चुका/चुकी हूँ', later: 'मैं बाद में दूँगा/दूँगी',
  proof: 'सबूत हो तो जोड़ें। इससे दुकान जल्दी जाँच कर सकेगी।', number: 'UPI नंबर (12 अंक)', numberBad: 'UPI नंबर में 12 अंक होते हैं।', photo: 'स्क्रीनशॉट जोड़ें',
  photoAdded: 'स्क्रीनशॉट जुड़ गया', addProof: 'सबूत जोड़ें', photoBad: '10 MB से छोटी फ़ोटो चुनें (JPEG, PNG या WebP)।', send: 'भेजें', sending: 'भेज रहे हैं…', skip: 'छोड़ें', back: 'वापस', done: 'हो गया',
  toldPaid: 'धन्यवाद। दुकान देखेगी कि पैसे आ गए हैं।', toldWrong: 'दुकान को बता दिया है। उनके जवाब तक कोई याद नहीं दिलाई जाएगी।', toldLater: 'नोट कर लिया। तब तक कोई याद नहीं दिलाई जाएगी।',
  note: 'क्या गलत है? (चाहें तो लिखें)', paidWhen: 'कब दिए थे? (याद हो तो)', paidHow: 'कैसे दिए थे?', UPI: 'UPI', CASH: 'नकद', BANK: 'बैंक ट्रांसफ़र', OTHER: 'किसी और तरह',
  rest: 'बाकी {amount} कब देंगे?', when: 'कब देंगे?', date: 'तारीख', dateOnce: 'तारीख एक ही बार चुन सकते हैं। उसके बाद दुकान से बात करें।', save: 'तारीख सेव करें',
  dateUsed: 'आप एक बार तारीख चुन चुके हैं। कृपया दुकान से बात करें।', notes: 'आप जो भेजते हैं वह दुकान देखती है। इससे बिल अपने आप नहीं बदलता।',
  ...PAGE_HI,
};

export function payWord(language: MessageLanguage, word: PayWord, values: Record<string, string> = {}): string {
  return (language === 'HI' ? HI : EN)[word].replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);
}
