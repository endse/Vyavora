import { z } from 'zod';
import { showPhone } from './commerce.js';
import { IsoDateSchema } from './dates.js';
import { PositivePaiseSchema } from './money.js';
import { showWhen } from './shop-billing.js';

/** Collecting dues: who owes, by when, and how the shop may reach them. The same on web, phone and for the assistant. */

// --- Who is who ---

/** What people read instead of the UUID. It is unique within one shop and never changes. */
export const customerNumberText = (n: number): string => `C-${String(n).padStart(4, '0')}`;

interface Known { displayName: string; phone: string | null; gstin?: string | null | undefined; customerNumber?: number | null | undefined }

/** What a search looks through: the name, C-0042 however it is typed, and the phone with or without +91. */
export function partyText({ displayName, phone, gstin, customerNumber: n }: Known): string {
  const digits = phone?.replace(/^\+91(?=\d{10}$)/, '') ?? '';
  return [displayName, n && `${customerNumberText(n)} C-${n} C${n}`, phone && `${digits} ${phone} ${showPhone(phone)}`, gstin].filter(Boolean).join(' ');
}

/** The line under a name, so two people with one name can be told apart. */
export const partyLine = ({ phone, customerNumber: n }: Pick<Known, 'phone' | 'customerNumber'>): string =>
  [n && customerNumberText(n), phone ? showPhone(phone) : 'No phone number'].filter(Boolean).join(' · ');

const nameWords = (name: string): string[] =>
  name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).sort();

function typosBetween(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!;
}

/** Whether two names may be the same person: the same words in any order, one name inside the other, or a small typing slip. */
export function isSimilarName(one: string, other: string): boolean {
  const [a, b] = [nameWords(one), nameWords(other)];
  if (a.length === 0 || b.length === 0) return false;
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  if (few.every((w) => many.includes(w))) return true;
  const [x, y] = [a.join(' '), b.join(' ')];
  const shorter = Math.min(x.length, y.length);
  if (shorter < 5 || Math.abs(x.length - y.length) > 2) return false;
  return typosBetween(x, y) <= (shorter >= 9 ? 2 : 1);
}

export interface SimilarCustomer {
  id: string;
  customerNumber: number;
  displayName: string;
  phone: string | null;
}

// --- How the shop may reach a customer ---

export const REMINDER_CHANNELS = ['WHATSAPP', 'SMS', 'EMAIL'] as const;
export const ReminderChannelSchema = z.enum(REMINDER_CHANNELS);
export type ReminderChannel = z.infer<typeof ReminderChannelSchema>;
/** What the apps offer now. SMS waits until the shop registers for it, so nothing shows it. */
export const OFFERED_CHANNELS = ['WHATSAPP', 'EMAIL'] as const;
export type OfferedChannel = (typeof OFFERED_CHANNELS)[number];
export const isOffered = (channel: ReminderChannel): channel is OfferedChannel => (OFFERED_CHANNELS as readonly string[]).includes(channel);
export const CHANNEL_LABELS: Record<ReminderChannel, string> = { WHATSAPP: 'WhatsApp', SMS: 'SMS', EMAIL: 'Email' };

export const MESSAGE_LANGUAGES = ['EN', 'HI'] as const;
export type MessageLanguage = (typeof MESSAGE_LANGUAGES)[number];
export const LANGUAGE_LABELS: Record<MessageLanguage, string> = { EN: 'English', HI: 'Hindi' };

export const CONSENT_WAYS = ['IN_PERSON', 'ON_PHONE', 'IN_WRITING'] as const;
/** ON_PAGE: the customer switched it on themselves, after signing in to their page. The shop cannot choose it. */
export type ConsentWay = (typeof CONSENT_WAYS)[number] | 'ON_PAGE';
export const CONSENT_WAY_LABELS: Record<ConsentWay, string> = {
  IN_PERSON: 'Told me in the shop', ON_PHONE: 'Told me on the phone', IN_WRITING: 'Wrote it in a message', ON_PAGE: 'Chose it on their page',
};

export const SetContactSettingsSchema = z
  .object({
    remindersOn: z.boolean(),
    /** Every channel once, the first to try first. */
    channelOrder: z
      .array(ReminderChannelSchema)
      .length(REMINDER_CHANNELS.length)
      .refine((v) => new Set(v).size === v.length, 'Each channel can be listed only once'),
    language: z.enum(MESSAGE_LANGUAGES),
    /** Which channels the customer agreed to. */
    allowed: z.object({ WHATSAPP: z.boolean(), SMS: z.boolean(), EMAIL: z.boolean() }).strict(),
    /** How they agreed. Needed when a channel is newly allowed. */
    how: z.enum(CONSENT_WAYS).optional(),
  })
  .strict();
export type SetContactSettingsDto = z.infer<typeof SetContactSettingsSchema>;

export interface ContactChannel {
  channel: ReminderChannel;
  /** The number or address it would go to. */
  contact: string | null;
  allowed: boolean;
  /** When the customer agreed or said no, and how. Null when never asked. */
  changedAt: string | null;
  how: ConsentWay | null;
  /** They agreed for a number or address that has been changed since, so they must be asked again. */
  askAgain: boolean;
}

export interface ContactSettings {
  customerId: string;
  remindersOn: boolean;
  language: MessageLanguage;
  /** In the order they are tried. */
  channels: ContactChannel[];
}

/** What the customer said about one channel, and when. */
export function channelNote({ channel, contact, allowed, askAgain, changedAt, how }: ContactChannel): string {
  if (!contact) return channel === 'EMAIL' ? 'Add an email address first' : 'Add a phone number first';
  const to = channel === 'EMAIL' ? contact : showPhone(contact);
  if (askAgain) return `${to} is new, so ask them again`;
  if (!changedAt) return `${to} · not asked yet`;
  if (!allowed) return `${to} · said no ${showWhen(changedAt)}`;
  return [to, `agreed ${showWhen(changedAt)}`, how && CONSENT_WAY_LABELS[how].toLowerCase()].filter(Boolean).join(' · ');
}

// --- Promises ---

export const SetPromiseSchema = z
  .object({
    /** Null takes the promise away. */
    promisedOn: IsoDateSchema.nullable(),
    /** Leave out when they promised everything they owe. */
    amountPaise: PositivePaiseSchema.optional(),
    note: z.string().trim().min(1).max(300).optional(),
  })
  .strict();
export type SetPromiseDto = z.infer<typeof SetPromiseSchema>;

export type PromiseState = 'WAITING' | 'MISSED' | 'KEPT';
export interface CustomerPromise {
  id: string;
  promisedOn: string;
  /** What they promised to pay: the amount named, or all they owed then. */
  amountPaise: number;
  note: string | null;
  state: PromiseState;
}

/** Kept once that much has come in since; missed when the day has passed without it. */
export function promiseState(p: { promisedOn: string; amountPaise: number; settledPaise: number }, today: string): PromiseState {
  if (p.settledPaise >= p.amountPaise) return 'KEPT';
  return p.promisedOn < today ? 'MISSED' : 'WAITING';
}

// --- Collect dues ---

export const COLLECT_GROUPS = ['LATE', 'TODAY', 'PROMISED', 'LATER'] as const;
export type CollectGroup = (typeof COLLECT_GROUPS)[number];
export const COLLECT_GROUP_LABELS: Record<CollectGroup, string> = {
  LATE: 'Late', TODAY: 'Due today', PROMISED: 'Promised', LATER: 'Later',
};

export interface CollectRow {
  customerId: string;
  customerNumber: number;
  name: string;
  phone: string | null;
  duePaise: number;
  /** The part whose date has passed. */
  latePaise: number;
  /** Days since the oldest unpaid date; 0 when nothing is late. */
  daysLate: number;
  /** The next date money is due; null when all of it is late. */
  nextDate: string | null;
  group: CollectGroup;
  promise: CustomerPromise | null;
  /** The last reminder, in the past week, surely did not reach them. */
  reminderFailed: boolean;
}
export const REMINDER_FAILED = 'The last reminder did not reach them';

export interface CollectList {
  asOf: string;
  totalPaise: number;
  /** Customers to ask today: late or due today. */
  toCollectCount: number;
  /** Those who let a promised date pass. They are among the late ones too. */
  missedPromisesCount: number;
  failedRemindersCount: number;
  rows: CollectRow[];
}

/** Which list a customer belongs in. A promise still ahead comes first: they are not chased before that day. */
export function collectGroup(
  row: { latePaise: number; nextDate: string | null; promise: Pick<CustomerPromise, 'promisedOn' | 'state'> | null },
  today: string,
): CollectGroup {
  if (row.promise?.state === 'WAITING') return row.promise.promisedOn === today ? 'TODAY' : 'PROMISED';
  if (row.promise?.state === 'MISSED' || row.latePaise > 0) return 'LATE';
  return row.nextDate !== null && row.nextDate <= today ? 'TODAY' : 'LATER';
}

const day = (iso: string) => iso.split('-').reverse().join('/');

/** One plain line on why the customer is in the list. */
export function collectNote(row: CollectRow): string {
  if (row.promise?.state === 'WAITING') return `Promised for ${day(row.promise.promisedOn)}`;
  if (row.promise?.state === 'MISSED') return `Promise missed on ${day(row.promise.promisedOn)}`;
  if (row.daysLate > 0) return `${row.daysLate} ${row.daysLate === 1 ? 'day' : 'days'} late`;
  return row.nextDate ? `Pay by ${day(row.nextDate)}` : '';
}

/** The date a credit bill falls due when the customer has a usual number of days. */
export function payByDate(billDate: string, days: number): string {
  const d = new Date(`${billDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// --- Statement ---

export const StatementQuerySchema = z
  .object({ from: IsoDateSchema, to: IsoDateSchema })
  .strict()
  .refine((r) => r.from <= r.to, { message: 'The first date must not be after the last', path: ['to'] });

export interface StatementLine {
  date: string;
  title: string;
  note: string;
  /** Adds to what is owed. */
  addedPaise: number;
  /** Takes off what is owed. */
  takenPaise: number;
  balancePaise: number;
}

export interface Statement {
  who: 'CUSTOMER' | 'SUPPLIER';
  partyId: string;
  name: string;
  /** Customers only. */
  customerNumber: number | null;
  phone: string | null;
  from: string;
  to: string;
  openingPaise: number;
  lines: StatementLine[];
  closingPaise: number;
}
