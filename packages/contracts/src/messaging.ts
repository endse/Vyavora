import { z } from 'zod';
import { CHANNEL_LABELS, payByDate, type CustomerPromise, type MessageLanguage, type ReminderChannel } from './collections.js';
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
  on: r.on, live: r.live, daysBefore: r.daysBefore === null ? '' : String(r.daysBefore), daysAfter: String(r.daysAfter), gapDays: String(r.gapDays),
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
      on: form.on, live: form.live, daysBefore: form.daysBefore.trim() ? days(form.daysBefore, 'Days before', 0, 30) : null,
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
  NO_PERMISSION: 'They have not agreed to WhatsApp, SMS or email',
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

export const MESSAGE_KINDS = ['REMINDER', 'NOT_RECEIVED'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export const MESSAGE_KIND_LABELS: Record<MessageKind, string> = { REMINDER: 'Reminder', NOT_RECEIVED: 'Payment not received' };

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
}
export interface CustomerMessages { status: ReminderStatus; messages: CustomerMessage[] }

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
    /** Adds the PDF of unpaid bills even when they had it before. Not possible by SMS. */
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

export interface MessageFacts { customer: string; shop: string; amountPaise: number; link: string; withPdf: boolean }

/** The fixed wording. Meta and the SMS operators approve exactly this, so a change here needs their approval again. */
export function messageText(kind: MessageKind, language: MessageLanguage, channel: ReminderChannel, f: MessageFacts): string {
  const amount = formatPaiseToInr(f.amountPaise);
  const lines =
    language === 'HI'
      ? kind === 'REMINDER'
        ? [`नमस्ते ${f.customer}, ${f.shop} में आपके ${amount} बाकी हैं।`, f.withPdf && 'बाकी बिल साथ में हैं।', `भुगतान करने या जवाब देने के लिए: ${f.link}`]
        : [`नमस्ते ${f.customer}, ${f.shop} को ${amount} अभी तक नहीं मिले हैं। कृपया अपने बैंक से पता करें।`, `जवाब देने के लिए: ${f.link}`]
      : kind === 'REMINDER'
        ? [`Namaste ${f.customer}, ${amount} is due at ${f.shop}.`, f.withPdf && 'Your unpaid bills are attached.', `To pay or reply: ${f.link}`]
        : [`Namaste ${f.customer}, ${f.shop} has not received ${amount} yet. Please check with your bank.`, `To reply: ${f.link}`];
  const stop =
    channel === 'EMAIL'
      ? language === 'HI' ? 'ये ईमेल बंद करने के लिए दुकान को बताएँ।' : 'To stop these emails, tell the shop.'
      : language === 'HI' ? 'बंद करने के लिए STOP लिखकर भेजें।' : 'Reply STOP to stop.';
  return [...lines, stop].filter(Boolean).join('\n');
}

export const messageSubject = (kind: MessageKind, language: MessageLanguage, shop: string): string =>
  language === 'HI'
    ? kind === 'REMINDER' ? `${shop}: बाकी रकम` : `${shop}: भुगतान नहीं मिला`
    : kind === 'REMINDER' ? `${shop}: amount due` : `${shop}: payment not received`;

/** Whether a reply asks to stop, in either language. */
export const isStopReply = (text: string): boolean => /^\W*(stop|unsubscribe|band karo|बंद|बंद करो|रोको)\W*$/iu.test(text.trim());

export const REMINDER_WORDS = {
  hours: 'Reminders go only between these hours, Indian time.',
  live: 'Until this is on, only the people on the test list below get anything. Switch it on when these books are the ones you really use.',
  part: 'The least a customer may pay on the payment page when not paying everything.',
  one: 'A customer gets at most one reminder a day, however it is sent.',
  unknown: 'The answer from the sending service was not clear, so it is not sent again.',
  linksOff: 'Their old payment links stop working at once. The next reminder has a new one.',
} as const;
