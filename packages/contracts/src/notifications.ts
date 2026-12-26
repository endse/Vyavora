import { z } from 'zod';
import { answerTitle, type CustomerAnswer } from './answers.js';
import { needsYou, type TodayFigures } from './today.js';

/** What the owner is told, in the app and on the phone. Reading one settles nothing. */

export const NOTIFICATION_KINDS = ['ANSWER', 'WILL_PAY'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** The answer it opens. */
  answerId: string | null;
  customerId: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}
/** Differs once something new was told, or an earlier one changed. */
export const latestNews = (list: NotificationList): string => JSON.stringify(list.notifications.slice(0, 1).map((n) => [n.id, n.title, n.body]));

export interface NotificationList { unread: number; notifications: AppNotification[] }

export const NotificationSettingsSchema = z
  .object({
    pushOn: z.boolean(),
    /** One push in the morning with everything that waits. It needs `pushOn` too. */
    summaryOn: z.boolean(),
    /** Nothing is pushed from this hour to that one, in India. The same hour twice means push at any time. */
    quietFrom: z.number().int().min(0).max(23),
    quietTo: z.number().int().min(0).max(23),
  })
  .strict();
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = { pushOn: true, summaryOn: true, quietFrom: 22, quietTo: 8 };

/** `answerId` marks what was said about that answer. Neither marks all of them. */
export const MarkReadSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200).optional(), answerId: z.string().uuid().optional() }).strict();
export const RegisterDeviceSchema = z.object({ token: z.string().trim().min(20).max(4096), platform: z.enum(['ANDROID']) }).strict();

/** Never a phone number, UPI number or the customer's own words: this can show on a locked phone. */
export function answerNotice(a: Pick<CustomerAnswer, 'customerName' | 'kind' | 'amountPaise'>, withProof: boolean): { title: string; body: string } {
  return {
    title: answerTitle(a),
    body: a.kind === 'AMOUNT_WRONG' ? 'Open it to settle. Their reminders wait.' : `${withProof ? 'Proof added. ' : ''}Check your bank.`,
  };
}

export const willPayNotice = (name: string, promisedOn: string): { title: string; body: string } => ({
  title: `${name} will pay by ${promisedOn.split('-').reverse().join('/')}`, body: 'They chose this date on the payment page.',
});

/** The hour the morning summary comes, in India. `owners_due_a_summary` in the database follows the same rule. */
export const summaryHour = ({ quietFrom, quietTo }: Pick<NotificationSettings, 'quietFrom' | 'quietTo'>): number => (quietFrom === quietTo ? 8 : quietTo);

/** Counts only, no names and no totals: this can show on a locked phone. */
export const morningNotice = (shop: string, figures: TodayFigures): { title: string; body: string } => ({
  title: `This morning at ${shop}`, body: needsYou({ ...figures, firstAnswer: null }, 0).map((n) => n.text).join('\n'),
});

/** When a push may go: at once, or when the quiet hours end. */
export function pushTime(now: Date, { quietFrom, quietTo }: Pick<NotificationSettings, 'quietFrom' | 'quietTo'>): Date {
  const india = new Date(now.getTime() + 19_800_000);
  const hour = india.getUTCHours();
  const quiet = quietFrom < quietTo ? hour >= quietFrom && hour < quietTo : quietFrom > quietTo && (hour >= quietFrom || hour < quietTo);
  if (!quiet) return now;
  const end = new Date(india);
  end.setUTCHours(quietTo, 0, 0, 0);
  if (end <= india) end.setUTCDate(end.getUTCDate() + 1);
  return new Date(end.getTime() - 19_800_000);
}

export const NOTIFICATION_WORDS = {
  none: 'Nothing new. Customer answers from the payment page show here.',
  push: 'Get a notification on this phone when a customer says they paid or that an amount is wrong.',
  summary: 'Customers to collect from, missed dates, reminders that did not arrive, a day not closed and items running low. Only when something is new.',
  quiet: 'At night they wait, and come together in the morning.',
} as const;
