import { z } from 'zod';
import { CHANNEL_LABELS, MESSAGE_LANGUAGES, payByDate, type CustomerPromise, type MessageLanguage, type ReminderChannel } from './collections.js';
import { normalizePhone } from './commerce.js';
import { IsoDateSchema } from './dates.js';
import { formatPaiseToInr, PositivePaiseSchema } from './money.js';
import { parseRupees, rupeesText } from './shop-billing.js';

/** Reminders about dues: the shop's rules, when one may go, what it says, and what became of it. */

// --- The shop's rules ---

export const REMINDERS_POLICY_KEY = 'customer.reminders';

const testContact = z
  .string()
  .trim()
  .max(160)
  .transform((text) => (text.includes('@') ? text.toLowerCase() : normalizePhone(text)))
  .refine((c) => (c.includes('@') ? z.string().email().safeParse(c).success : /^\+[1-9]\d{9,14}$/.test(c)), 'Enter a phone number or an email address');

export const ReminderRulesSchema = z
  .object({
    /** Whether reminders go by themselves. A person can send one either way. */
    on: z.boolean().default(false),
    /** Remind this many days before the pay-by date; null for no reminder before it. */
    daysBefore: z.number().int().min(0).max(30).nullable().default(null),
    /** Days late before the first late reminder. */
    daysAfter: z.number().int().min(1).max(90).default(1),
    /** Days between two reminders. */
    gapDays: z.number().int().min(1).max(60).default(7),
    /** At most this many until the customer has paid everything. */
    maxCount: z.number().int().min(1).max(20).default(5),
    /** Smaller dues are left alone. */
    minDuePaise: PositivePaiseSchema.default(10_000),
    /** Sent from this hour up to that one, in India. */
    fromHour: z.number().int().min(0).max(23).default(10),
    toHour: z.number().int().min(1).max(24).default(19),
    /** The least a customer may pay on the payment page when not paying everything. */
    minPartPaise: PositivePaiseSchema.default(10_000),
    /** Send each new bill to the customer, and tell them when a payment is recorded. */
    sendBills: z.boolean().default(false),
    sendPayments: z.boolean().default(false),
    /** Until this is on, only the contacts on the test list receive anything. */
    live: z.boolean().default(false),
    testContacts: z.array(testContact).max(20).default([]),
  })
  .strict()
  .refine((r) => r.fromHour < r.toHour, { message: 'The first hour must be before the last', path: ['toHour'] });
export type ReminderRules = z.infer<typeof ReminderRulesSchema>;
export const DEFAULT_REMINDER_RULES: ReminderRules = ReminderRulesSchema.parse({});

/** The rules as typed on the settings screen. */
export interface RulesForm {
  on: boolean;
  live: boolean;
  sendBills: boolean;
  sendPayments: boolean;
  /** Empty for no reminder before the date. */
  daysBefore: string;
  daysAfter: string;
  gapDays: string;
  maxCount: string;
  minDue: string;
  minPart: string;
  fromHour: number;
  toHour: number;
  /** One on each line. */
  testContacts: string;
}
export const rulesForm = (r: ReminderRules): RulesForm => ({
  on: r.on, live: r.live, sendBills: r.sendBills, sendPayments: r.sendPayments, daysBefore: r.daysBefore === null ? '' : String(r.daysBefore), daysAfter: String(r.daysAfter), gapDays: String(r.gapDays),
  maxCount: String(r.maxCount), minDue: rupeesText(r.minDuePaise), minPart: rupeesText(r.minPartPaise), fromHour: r.fromHour, toHour: r.toHour,
  testContacts: r.testContacts.join('\n'),
});

export function readRules(form: RulesForm): { ok: true; rules: ReminderRules } | { ok: false; text: string } {
  const days = (text: string, name: string, least: number, most: number): number => {
    const n = /^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN;
    if (!(n >= least && n <= most)) throw new Error(`${name}: enter a number from ${least} to ${most}.`);
    return n;
  };
  const rupees = (text: string, name: string): number => {
    const paise = parseRupees(text);
    if (!paise) throw new Error(`${name}: enter the amount in rupees, like 100.`);
    return paise;
  };
  try {
    const read = ReminderRulesSchema.safeParse({
      on: form.on, live: form.live, sendBills: form.sendBills, sendPayments: form.sendPayments, daysBefore: form.daysBefore.trim() ? days(form.daysBefore, 'Days before', 0, 30) : null,
      daysAfter: days(form.daysAfter, 'Days late', 1, 90), gapDays: days(form.gapDays, 'Days between', 1, 60), maxCount: days(form.maxCount, 'Most reminders', 1, 20),
      minDuePaise: rupees(form.minDue, 'Smallest due'), minPartPaise: rupees(form.minPart, 'Smallest part payment'), fromHour: form.fromHour, toHour: form.toHour,
      testContacts: form.testContacts.split(/[\n,]/).map((c) => c.trim()).filter(Boolean),
    });
    if (read.success) return { ok: true, rules: read.data };
    const { path, message } = read.error.issues[0]!;
    return { ok: false, text: path[0] === 'testContacts' ? `Test list: ${message.toLowerCase()}, one on each line.` : `${message}.` };
  } catch (e) {
    return { ok: false, text: (e as Error).message };
  }
}

/** 10 → "10 am", 24 → "12 midnight". */
export const hourText = (hour: number): string =>
  hour % 24 === 0 ? '12 midnight' : hour === 12 ? '12 noon' : `${hour % 12} ${hour < 12 ? 'am' : 'pm'}`;

/** What became of sending to several, in one line. */
export function sentSummary(sent: ReadonlyArray<Pick<SentReminder, 'status'>>): string {
  const went = sent.filter((s) => s.status === 'SENT' || s.status === 'DELIVERED' || s.status === 'READ').length;
  return went === sent.length ? `${went} ${went === 1 ? 'reminder' : 'reminders'} sent` : `${went} of ${sent.length} reminders sent`;
}

// --- When one may go ---

export const SKIP_REASONS = [
  'NOTHING_DUE', 'RULES_OFF', 'NO_PERMISSION', 'REMINDERS_OFF', 'PAUSED', 'ANSWER_WAITING', 'PROMISED', 'NOT_LIVE',
  'TOO_SMALL', 'ENOUGH', 'NOT_YET', 'GAP', 'ALREADY_TODAY', 'OUTSIDE_HOURS', 'NO_SENDER', 'FAILED_TODAY',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const SKIP_WORDS: Record<SkipReason, string> = {
  NOTHING_DUE: 'They owe nothing now',
  RULES_OFF: 'Automatic reminders are off for the shop',
  NO_PERMISSION: 'They have not agreed to WhatsApp or email',
  REMINDERS_OFF: 'Reminders are off for this customer',
  PAUSED: 'You paused their reminders',
  ANSWER_WAITING: 'They answered, and you have not settled it yet',
  PROMISED: 'They said when they will pay',
  NOT_LIVE: 'Sending to customers is not switched on yet, and they are not on the test list',
  TOO_SMALL: 'The amount is smaller than your limit for reminders',
  ENOUGH: 'They have had the most reminders you allow',
  NOT_YET: 'It is not time to remind them yet',
  GAP: 'Their last reminder was too recent',
  ALREADY_TODAY: 'They were already reminded today',
  OUTSIDE_HOURS: 'It is outside your sending hours',
  NO_SENDER: 'None of the ways they agreed to is set up on the server',
  FAILED_TODAY: 'It could not be sent today by any way they agreed to',
};

/** Worth keeping in a customer's history. The rest is ordinary waiting, or a setting that shows by itself. */
export const NOTED_SKIPS: readonly SkipReason[] = ['PAUSED', 'ANSWER_WAITING', 'PROMISED', 'NOT_LIVE', 'ENOUGH', 'NO_SENDER', 'FAILED_TODAY'];

export interface ReminderFacts {
  duePaise: number;
  /** Days since the oldest unpaid date; 0 when nothing is late. */
  daysLate: number;
  /** The next date money is due; null when all of it is late. */
  nextDate: string | null;
  promise: Pick<CustomerPromise, 'promisedOn' | 'state'> | null;
  remindersOn: boolean;
  /** They agreed to at least one way. */
  anyAllowed: boolean;
  /** One of those may be used now: sending is live, or it is on the test list. */
  anyLive: boolean;
  /** Until a day, or until someone ends it. */
  pause: { until: string | null } | null;
  answerWaiting: boolean;
  /** Reminders since they last owed nothing. */
  sentCount: number;
  lastSentOn: string | null;
  /** The last day the owner said a claimed payment had not come. */
  notReceivedOn: string | null;
}

export type ReminderCheck = { send: true } | { send: false; reason: SkipReason; /** The first day it could change by itself. */ on: string | null };

const no = (reason: SkipReason, on: string | null = null): ReminderCheck => ({ send: false, reason, on });

/** A pause ends by itself on its day. */
export const isPaused = (pause: ReminderFacts['pause'], today: string): boolean => pause !== null && (pause.until === null || pause.until > today);

/**
 * Whether a reminder may go to a customer now. The server asks this again just before each one.
 * A person sending one by hand is not held to the timing rules, but to everything else.
 */
export function checkReminder(facts: ReminderFacts, rules: ReminderRules, now: { today: string; hour: number }, by: 'RULE' | 'PERSON'): ReminderCheck {
  const { today, hour } = now;
  const { promise, pause, nextDate, lastSentOn } = facts;
  const auto = by === 'RULE';
  if (facts.duePaise <= 0) return no('NOTHING_DUE');
  if (auto && !rules.on) return no('RULES_OFF');
  if (!facts.anyAllowed) return no('NO_PERMISSION');
  if (!facts.remindersOn) return no('REMINDERS_OFF');
  if (isPaused(pause, today)) return no('PAUSED', pause!.until);
  if (facts.answerWaiting) return no('ANSWER_WAITING');
  if (promise?.state === 'WAITING') return no('PROMISED', payByDate(promise.promisedOn, 1));
  if (!facts.anyLive) return no('NOT_LIVE');
  if (auto) {
    if (facts.duePaise < rules.minDuePaise) return no('TOO_SMALL');
    if (facts.sentCount >= rules.maxCount) return no('ENOUGH');
    const late = promise?.state === 'MISSED' || facts.daysLate >= rules.daysAfter;
    const before = rules.daysBefore !== null && nextDate ? payByDate(nextDate, -rules.daysBefore) : null;
    // One reminder before each date, not one every few days.
    const beforeLeft = before !== null && (lastSentOn === null || lastSentOn < before) ? before : null;
    if (!late && !(beforeLeft && beforeLeft <= today)) {
      const days = [beforeLeft, facts.daysLate > 0 ? payByDate(today, rules.daysAfter - facts.daysLate) : nextDate && payByDate(nextDate, rules.daysAfter)];
      return no('NOT_YET', days.filter((d): d is string => Boolean(d)).sort()[0] ?? null);
    }
    const again = [lastSentOn, facts.notReceivedOn].filter((d): d is string => d !== null).map((d) => payByDate(d, rules.gapDays)).sort().at(-1);
    if (again && again > today) return no('GAP', again);
  }
  if (lastSentOn === today) return no('ALREADY_TODAY', payByDate(today, 1));
  if (hour < rules.fromHour || hour >= rules.toHour) return no('OUTSIDE_HOURS');
  return { send: true };
}

/** The reason with the day it could change, for people. */
export function skipText(check: { reason: SkipReason; on: string | null }): string {
  const day = check.on?.split('-').reverse().join('/');
  if (!day) return `${SKIP_WORDS[check.reason]}.`;
  if (check.reason === 'PROMISED') return `They said they will pay by ${payByDate(check.on!, -1).split('-').reverse().join('/')}.`;
  return `${SKIP_WORDS[check.reason]}. ${check.reason === 'PAUSED' ? 'Until' : 'From'} ${day}.`;
}

// --- Messages ---

export const MESSAGE_KINDS = ['REMINDER', 'NOT_RECEIVED', 'BILL', 'PAYMENT'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export const MESSAGE_KIND_LABELS: Record<MessageKind, string> = { REMINDER: 'Reminder', NOT_RECEIVED: 'Payment not received', BILL: 'Bill', PAYMENT: 'Payment recorded' };

export const MESSAGE_STATUSES = ['SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'UNKNOWN', 'SKIPPED'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export const MESSAGE_STATUS_LABELS: Record<MessageStatus, string> = {
  SENDING: 'Sending', SENT: 'Sent', DELIVERED: 'Delivered', READ: 'Read', FAILED: 'Not sent', UNKNOWN: 'Not sure it was sent', SKIPPED: 'Skipped',
};

/** How a way of sending is set up on the server. LOG only writes the message down there, so nobody gets it. */
export type SenderState = 'READY' | 'LOG' | 'OFF';
export const SENDER_LABELS: Record<SenderState, string> = { READY: 'Ready', LOG: 'Practice only: nothing really goes out', OFF: 'Not set up yet' };
export interface ReminderRulesView { rules: ReminderRules; senders: Record<ReminderChannel, SenderState> }

export interface CustomerMessage {
  id: string;
  kind: MessageKind;
  startedBy: 'RULE' | 'PERSON';
  channel: ReminderChannel | null;
  contact: string | null;
  amountPaise: number;
  /** What it said, with its private link left out. */
  text: string | null;
  withPdf: boolean;
  status: MessageStatus;
  /** Why it was skipped or failed. */
  why: string | null;
  createdAt: string;
}

export interface ReminderStatus {
  duePaise: number;
  /** What happens by itself. */
  auto: ReminderCheck;
  /** What happens when a person presses Send now. */
  byHand: ReminderCheck;
  /** The way it would go now. */
  channel: ReminderChannel | null;
  sentCount: number;
  maxCount: number;
  pause: { until: string | null; reason: string | null } | null;
  /** Payment links that still open. */
  openLinks: number;
  /** When they last opened their own page with a code, and whether they are on it now. */
  lastSignIn: { at: string; channel: ReminderChannel; now: boolean } | null;
}
export interface CustomerMessages { status: ReminderStatus; messages: CustomerMessage[] }

export const signInText = (last: ReminderStatus['lastSignIn'], when: (at: string) => string): string =>
  !last ? 'They have not opened their own page yet.' : last.now ? 'They are on their own page now.' : `They last opened their own page ${when(last.at)}, with a code by ${CHANNEL_LABELS[last.channel]}.`;

/** One plain line on what happens next. */
export function reminderStatusText({ auto, byHand }: Pick<ReminderStatus, 'auto' | 'byHand'>): string {
  if (auto.send) return 'The next automatic reminder goes soon.';
  if (auto.reason === 'RULES_OFF' && byHand.send) return 'Automatic reminders are off for the shop. You can still send one now.';
  return skipText(auto);
}

export const messageLine = ({ status, channel, startedBy }: Pick<CustomerMessage, 'status' | 'channel' | 'startedBy'>): string =>
  [MESSAGE_STATUS_LABELS[status], channel && CHANNEL_LABELS[channel], startedBy === 'RULE' ? 'Automatic' : 'Sent by hand'].filter(Boolean).join(' · ');

export const ReviewRemindersSchema = z.object({ customerIds: z.array(z.string().uuid()).min(1).max(100) }).strict();
export const SendRemindersSchema = z
  .object({
    customerIds: z.array(z.string().uuid()).min(1).max(100),
    /** Adds the PDF of unpaid bills even when they had it before. */
    withPdf: z.boolean().optional(),
  })
  .strict();
export interface ReminderReview {
  customerId: string;
  customerNumber: number;
  name: string;
  duePaise: number;
  check: ReminderCheck;
  channel: ReminderChannel | null;
  contact: string | null;
  /** What it will say. */
  text: string;
}
export interface SentReminder { customerId: string; name: string; status: MessageStatus; channel: ReminderChannel | null; why: string | null }

export const PauseRemindersSchema = z
  .object({
    paused: z.boolean(),
    /** The day they start again. Leave out to pause until someone ends it. */
    until: IsoDateSchema.optional(),
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export interface MessageFacts {
  customer: string;
  shop: string;
  /** What is due, was billed or was paid, by the kind of message. */
  amountPaise: number;
  link: string;
  withPdf: boolean;
  /** Everything they owe now. Only a bill or a payment says it. */
  duePaise?: number;
}
type Words = Record<'customer' | 'shop' | 'amount' | 'link' | 'due', string>;

/** The fixed wording. Meta approves exactly this, so a change here needs its approval again. */
function messageLines(kind: MessageKind, language: MessageLanguage, channel: ReminderChannel, w: Words, withPdf: boolean): string {
  const lines: Record<MessageKind, Record<MessageLanguage, Array<string | false>>> = {
    REMINDER: {
      EN: [`Namaste ${w.customer}, ${w.amount} is due at ${w.shop}.`, withPdf && 'Your unpaid bills are attached.', `To pay or reply: ${w.link}`],
      HI: [`नमस्ते ${w.customer}, ${w.shop} में आपके ${w.amount} बाकी हैं।`, withPdf && 'बाकी बिल साथ में हैं।', `भुगतान करने या जवाब देने के लिए: ${w.link}`],
    },
    NOT_RECEIVED: {
      EN: [`Namaste ${w.customer}, ${w.shop} has not received ${w.amount} yet. Please check with your bank.`, `To reply: ${w.link}`],
      HI: [`नमस्ते ${w.customer}, ${w.shop} को ${w.amount} अभी तक नहीं मिले हैं। कृपया अपने बैंक से पता करें।`, `जवाब देने के लिए: ${w.link}`],
    },
    BILL: {
      EN: [`Namaste ${w.customer}, your bill of ${w.amount} from ${w.shop} is attached.`, `Total due now: ${w.due}.`, `To see your bills or pay: ${w.link}`],
      HI: [`नमस्ते ${w.customer}, ${w.shop} से आपका ${w.amount} का बिल साथ में है।`, `अभी कुल बाकी: ${w.due}।`, `बिल देखने या भुगतान करने के लिए: ${w.link}`],
    },
    PAYMENT: {
      EN: [`Namaste ${w.customer}, ${w.shop} has recorded your payment of ${w.amount}. Thank you.`, `Total due now: ${w.due}.`, `To see your bills: ${w.link}`],
      HI: [`नमस्ते ${w.customer}, ${w.shop} ने आपका ${w.amount} का भुगतान दर्ज कर लिया है। धन्यवाद।`, `अभी कुल बाकी: ${w.due}।`, `बिल देखने के लिए: ${w.link}`],
    },
  };
  const stop =
    channel === 'EMAIL'
      ? language === 'HI' ? 'ये ईमेल बंद करने के लिए दुकान को बताएँ।' : 'To stop these emails, tell the shop.'
      : language === 'HI' ? 'बंद करने के लिए STOP लिखकर भेजें।' : 'Reply STOP to stop.';
  return [...lines[kind][language], stop].filter(Boolean).join('\n');
}

export const messageText = (kind: MessageKind, language: MessageLanguage, channel: ReminderChannel, { customer, shop, amountPaise, link, withPdf, duePaise = 0 }: MessageFacts): string =>
  messageLines(kind, language, channel, { customer, shop, link, amount: formatPaiseToInr(amountPaise), due: formatPaiseToInr(Math.max(0, duePaise)) }, withPdf);

const SUBJECTS: Record<MessageKind, Record<MessageLanguage, string>> = {
  REMINDER: { EN: 'amount due', HI: 'बाकी रकम' },
  NOT_RECEIVED: { EN: 'payment not received', HI: 'भुगतान नहीं मिला' },
  BILL: { EN: 'your bill', HI: 'आपका बिल' },
  PAYMENT: { EN: 'payment recorded', HI: 'भुगतान दर्ज हुआ' },
};
export const messageSubject = (kind: MessageKind, language: MessageLanguage, shop: string): string => `${shop}: ${SUBJECTS[kind][language]}`;

// --- WhatsApp templates ---

/** Meta approves each name once per language. The server sends by these names, with the values in this order. */
export const whatsAppTemplateName = (kind: MessageKind, withPdf: boolean): string =>
  ({ REMINDER: withPdf ? 'payment_reminder_bills' : 'payment_reminder', NOT_RECEIVED: 'payment_not_received', BILL: 'new_bill', PAYMENT: 'payment_recorded' })[kind];
export const WHATSAPP_CODE_TEMPLATE = 'page_code';
export const whatsAppLanguage = (language: MessageLanguage): string => (language === 'HI' ? 'hi' : 'en');
const saysDue = (kind: MessageKind): boolean => kind === 'BILL' || kind === 'PAYMENT';
export const whatsAppValues = (kind: MessageKind, w: Words): string[] => [w.customer, w.amount, w.shop, w.link, ...(saysDue(kind) ? [w.due] : [])];

export interface WhatsAppTemplate { name: string; language: string; withPdf: boolean; body: string; example: string[] }
/** Every template to submit, made from the same words as the messages, so the two cannot differ. */
export function whatsAppTemplates(): WhatsAppTemplate[] {
  const place: Words = { customer: '{{1}}', amount: '{{2}}', shop: '{{3}}', link: '{{4}}', due: '{{5}}' };
  const example: Words = { customer: 'Ramesh Kumar', amount: '₹500.00', shop: 'Test Kirana', link: 'https://example.com/pay/abc123', due: '₹1,200.00' };
  const kinds: Array<[MessageKind, boolean]> = [['REMINDER', false], ['REMINDER', true], ['NOT_RECEIVED', false], ['BILL', true], ['PAYMENT', false]];
  return kinds.flatMap(([kind, withPdf]) =>
    MESSAGE_LANGUAGES.map((language) => ({
      name: whatsAppTemplateName(kind, withPdf), language: whatsAppLanguage(language), withPdf,
      body: messageLines(kind, language, 'WHATSAPP', place, withPdf), example: whatsAppValues(kind, example),
    })),
  );
}

/** Whether a reply asks to stop, in either language. */
export const isStopReply = (text: string): boolean => /^\W*(stop|unsubscribe|band karo|बंद|बंद करो|रोको)\W*$/iu.test(text.trim());

export const REMINDER_WORDS = {
  hours: 'Reminders go only between these hours, Indian time.',
  live: 'Until this is on, only the people on the test list below get anything. Switch it on when these books are the ones you really use.',
  part: 'The least a customer may pay on the payment page when not paying everything.',
  bills: 'Goes with the PDF, only to customers who agreed to WhatsApp or email. Bills made at night go at 8 am.',
  payments: 'Says how much was recorded and what is still due.',
  one: 'A customer gets at most one reminder a day, however it is sent.',
  unknown: 'The answer from the sending service was not clear, so it is not sent again.',
  linksOff: 'Their old payment links stop working at once, and their own page closes. The next message has a new link.',
} as const;
