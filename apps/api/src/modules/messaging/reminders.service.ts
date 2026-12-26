import crypto from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_REMINDER_RULES,
  LINK_DAYS,
  NOTED_SKIPS,
  PauseRemindersSchema,
  REMINDER_CHANNELS,
  REMINDERS_POLICY_KEY,
  ReminderRulesSchema,
  ReviewRemindersSchema,
  SKIP_REASONS,
  SKIP_WORDS,
  SendRemindersSchema,
  checkReminder,
  formatPaiseToInr,
  isPaused,
  isStopReply,
  messageSubject,
  messageText,
  payByDate,
  skipText,
  type CustomerMessage,
  type CustomerMessages,
  type MessageKind,
  type MessageLanguage,
  type MessageStatus,
  type ReminderChannel,
  type ReminderCheck,
  type ReminderFacts,
  type ReminderReview,
  type ReminderRules,
  type ReminderRulesView,
  type ReminderStatus,
  type SentReminder,
  type SkipReason,
} from '@vyavora/contracts';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businessPolicies, businesses, customerAnswers, customerConsents, customerMessages, customerNotificationPreferences, paymentLinks,
} from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { BusinessService } from '../business/business.service';
import { CollectionsService, dueDates, type Customer } from '../commerce/collections.service';
import { conflict, invalid, notFound } from '../commerce/commerce-errors';
import { owingSinceInTx, type ShopActor } from '../commerce/customer-answers';
import { ShopReportsService } from '../commerce/shop-reports.service';
import { UnpaidBillsService, unpaidBillsInTx, unpaidHash, type UnpaidBills } from '../commerce/unpaid-bills.service';
import { SENDERS, payPageUrl, type SendResult, type Senders } from './senders';

type Starter = { by: 'RULE' } | { by: 'PERSON'; actorId: string; correlationId: string };
type Answer = typeof customerAnswers.$inferSelect;
interface SendOptions {
  /** Sending again with the same id sends nothing more. */
  id?: string;
  withPdf?: boolean;
  /** The money they were told did not come. Without it, this is a reminder. */
  answer?: Answer;
  /** What the person who approved it saw. */
  expectPaise?: number;
}

const HIDDEN = '…';
const hiddenLink = () => `${payPageUrl()}/${HIDDEN}`;
export const hashToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');
const india = (now: Date) => ({ today: getCurrentIstDateString(now), hour: new Date(now.getTime() + 19_800_000).getUTCHours() });

export async function reminderRulesInTx(tx: DbTransaction, businessId: string): Promise<ReminderRules> {
  const [row] = await tx
    .select({ config: businessPolicies.configJson })
    .from(businessPolicies)
    .where(and(eq(businessPolicies.businessId, businessId), eq(businessPolicies.policyKey, REMINDERS_POLICY_KEY), eq(businessPolicies.isActive, true)));
  // Rules that cannot be read send nothing.
  const read = ReminderRulesSchema.safeParse(row?.config ?? {});
  return read.success ? read.data : DEFAULT_REMINDER_RULES;
}

/** Reminders about dues. The shop's rules or a person start one; the server checks everything again just before. */
@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(BusinessService) private readonly business: BusinessService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(ShopReportsService) private readonly reports: ShopReportsService,
    @Inject(UnpaidBillsService) private readonly unpaidBills: UnpaidBillsService,
    @Inject(SENDERS) private readonly senders: Senders,
  ) {}

  // --- The shop's rules ---

  async getRules(businessId: string): Promise<ReminderRulesView> {
    const rules = await this.db.withTenant(businessId, (tx) => reminderRulesInTx(tx, businessId));
    return { rules, senders: Object.fromEntries(REMINDER_CHANNELS.map((c) => [c, this.senders[c].state()])) as ReminderRulesView['senders'] };
  }

  async setRules(actor: ShopActor, rawBody: unknown): Promise<ReminderRulesView> {
    const value = parseWithZod(ReminderRulesSchema, rawBody);
    await this.business.upsertPolicyVersion(actor.businessId, actor.actorId, { policyKey: REMINDERS_POLICY_KEY, value }, actor.correlationId);
    return this.getRules(actor.businessId);
  }

  // --- What would happen now ---

  /** Everything one message depends on, read together. */
  private async lookInTx(tx: DbTransaction, customer: Customer, now: { today: string; hour: number }) {
    const { businessId, id: customerId } = customer;
    const { today } = now;
    const mine = and(eq(customerMessages.businessId, businessId), eq(customerMessages.customerId, customerId));
    const went = sql`${customerMessages.kind} = 'REMINDER' AND ${customerMessages.status} NOT IN ('FAILED', 'SKIPPED')`;
    const rules = await reminderRulesInTx(tx, businessId);
    const contact = await this.collections.contactInTx(tx, customer);
    const [party] = await this.reports.openDuesInTx(tx, businessId, 'CUSTOMERS', today, customerId);
    const unpaid = await unpaidBillsInTx(tx, businessId, customerId);
    const since = await owingSinceInTx(tx, businessId, customerId);
    const promise = (await this.collections.promisesInTx(tx, businessId, today, customerId)).get(customerId) ?? null;
    const [prefs] = await tx
      .select()
      .from(customerNotificationPreferences)
      .where(and(eq(customerNotificationPreferences.businessId, businessId), eq(customerNotificationPreferences.customerId, customerId)));
    const [past] = await tx
      .select({
        sentCount: sql<number>`(COUNT(*) FILTER (WHERE ${customerMessages.createdAt} > ${since}::timestamptz))::int`,
        lastSentOn: sql<string | null>`MAX(${customerMessages.day})::text`,
        lastHash: sql<string | null>`(ARRAY_AGG(${customerMessages.billsHash} ORDER BY ${customerMessages.createdAt} DESC)
          FILTER (WHERE ${customerMessages.billsHash} IS NOT NULL AND ${customerMessages.createdAt} > ${since}::timestamptz))[1]`,
      })
      .from(customerMessages)
      .where(and(mine, went));
    const failed = await tx
      .select({ channel: customerMessages.channel })
      .from(customerMessages)
      .where(and(mine, eq(customerMessages.day, today), eq(customerMessages.status, 'FAILED')));
    const answers = await tx.execute(sql`
      SELECT COALESCE(BOOL_OR(status = 'WAITING'), FALSE) AS waiting,
        MAX((settled_at AT TIME ZONE 'Asia/Kolkata')::date) FILTER (WHERE status = 'NOT_RECEIVED')::text AS not_received_on
      FROM customer_answers WHERE business_id = ${businessId} AND customer_id = ${customerId}
    `);
    const { waiting, not_received_on: notReceivedOn } = answers.rows[0] as { waiting: boolean; not_received_on: string | null };

    const allowed = contact.channels.filter((c) => c.allowed);
    const usable = allowed.filter((c) => rules.live || rules.testContacts.includes(c.contact!));
    const pause = prefs?.paused ? { until: prefs.pausedUntil, reason: prefs.pauseReason } : null;
    const facts: ReminderFacts = {
      ...dueDates(party ?? { dues: [] }, today), duePaise: unpaid.duePaise, promise, remindersOn: contact.remindersOn,
      anyAllowed: allowed.length > 0, anyLive: usable.length > 0, pause, answerWaiting: waiting,
      sentCount: past!.sentCount, lastSentOn: past!.lastSentOn, notReceivedOn,
    };
    const ready = usable.filter((c) => this.senders[c.channel].state() !== 'OFF');
    const failedToday = new Set(failed.map((f) => f.channel));

    /** Whether it may go, and by which way: the first the customer agreed to that has not failed. */
    const check = (by: 'RULE' | 'PERSON', tried: ReadonlySet<string> = new Set(), changed: Partial<ReminderFacts> = {}): { check: ReminderCheck; way: (typeof ready)[number] | null } => {
      const way = ready.find((c) => !tried.has(c.channel) && !(by === 'RULE' && failedToday.has(c.channel))) ?? null;
      const result = checkReminder({ ...facts, ...changed }, rules, now, by);
      if (!result.send || way) return { check: result, way };
      return {
        check: ready.length ? { send: false, reason: 'FAILED_TODAY', on: payByDate(today, 1) } : { send: false, reason: 'NO_SENDER', on: null },
        way: null,
      };
    };
    return { rules, contact, unpaid, facts, pause, check, lastHash: past!.lastHash };
  }

  /** The unpaid bills go with the first reminder, and again only when they changed. SMS cannot carry a file. */
  private attaches(unpaid: UnpaidBills, lastHash: string | null, channel: ReminderChannel, forced = false): boolean {
    return channel !== 'SMS' && unpaid.lines.some((l) => l.saleId) && (forced || lastHash !== unpaidHash(unpaid));
  }

  private async shopNameInTx(tx: DbTransaction, businessId: string): Promise<string> {
    const [shop] = await tx.select({ name: businesses.displayName }).from(businesses).where(eq(businesses.id, businessId));
    return shop!.name;
  }

  async messages(businessId: string, customerId: string, now = new Date()): Promise<CustomerMessages> {
    return this.db.withTenant(businessId, async (tx) => {
      const customer = await this.collections.customerInTx(tx, businessId, customerId);
      const day = india(now);
      const { rules, facts, pause, check } = await this.lookInTx(tx, customer, day);
      const auto = check('RULE');
      const byHand = check('PERSON');
      const [links] = await tx
        .select({ open: sql<number>`COUNT(*)::int` })
        .from(paymentLinks)
        .where(and(eq(paymentLinks.businessId, businessId), eq(paymentLinks.customerId, customerId), isNull(paymentLinks.switchedOffAt), sql`${paymentLinks.expiresAt} > NOW()`));
      const rows = await tx
        .select()
        .from(customerMessages)
        .where(and(eq(customerMessages.businessId, businessId), eq(customerMessages.customerId, customerId)))
        .orderBy(desc(customerMessages.createdAt), desc(customerMessages.id))
        .limit(50);
      const status: ReminderStatus = {
        duePaise: facts.duePaise, auto: auto.check, byHand: byHand.check, channel: (byHand.way ?? auto.way)?.channel ?? null,
        sentCount: facts.sentCount, maxCount: rules.maxCount, pause: isPaused(pause, day.today) ? pause : null, openLinks: links!.open,
      };
      return { status, messages: rows.map(serializeMessage) };
    });
  }

  /** What each would get, or why not, before anyone presses Send. */
  async review(businessId: string, rawBody: unknown, now = new Date()): Promise<{ reminders: ReminderReview[] }> {
    const { customerIds } = parseWithZod(ReviewRemindersSchema, rawBody);
    const reminders: ReminderReview[] = [];
    for (const customerId of new Set(customerIds)) {
      reminders.push(
        await this.db.withTenant(businessId, async (tx) => {
          const customer = await this.collections.customerInTx(tx, businessId, customerId);
          const { contact, facts, unpaid, lastHash, check } = await this.lookInTx(tx, customer, india(now));
          const { check: result, way } = check('PERSON');
          const channel = way?.channel ?? contact.channels[0]!.channel;
          return {
            customerId, customerNumber: customer.customerNumber, name: customer.displayName, duePaise: facts.duePaise, check: result,
            channel: way?.channel ?? null, contact: way?.contact ?? null,
            text: messageText('REMINDER', contact.language, channel, {
              customer: customer.displayName, shop: await this.shopNameInTx(tx, businessId), amountPaise: facts.duePaise, link: hiddenLink(),
              withPdf: this.attaches(unpaid, lastHash, channel),
            }),
          };
        }),
      );
    }
    return { reminders };
  }

  // --- Sending ---

  async send(actor: ShopActor, rawBody: unknown, now = new Date()): Promise<{ sent: SentReminder[] }> {
    const { customerIds, withPdf } = parseWithZod(SendRemindersSchema, rawBody);
    const ids = [...new Set(customerIds)];
    const sent: SentReminder[] = [];
    // A few at a time, so one slow answer does not hold up the rest.
    for (let i = 0; i < ids.length; i += 5) {
      sent.push(
        ...(await Promise.all(
          ids.slice(i, i + 5).map((id) =>
            this.sendOne(actor.businessId, id, { by: 'PERSON', actorId: actor.actorId, correlationId: actor.correlationId }, { ...(withPdf === undefined ? {} : { withPdf }) }, now),
          ),
        )),
      );
    }
    return { sent };
  }

  /** One, after a person approved what the assistant prepared. */
  async sendApproved(actor: ShopActor, customerId: string, expectPaise: number, id: string): Promise<{ id: string }> {
    const result = await this.sendOne(actor.businessId, customerId, { by: 'PERSON', ...actor }, { id, expectPaise });
    if (result.status === 'SKIPPED' || result.status === 'FAILED') throw conflict(result.why ?? 'The reminder was not sent');
    return { id };
  }

  /** Tells a customer their money has not come. Only a person starts this. */
  async tell(actor: ShopActor, answerId: string, now = new Date()): Promise<SentReminder> {
    const answer = await this.db.withTenant(actor.businessId, async (tx) => {
      const [row] = await tx.select().from(customerAnswers).where(and(eq(customerAnswers.businessId, actor.businessId), eq(customerAnswers.id, answerId)));
      return row;
    });
    if (!answer) throw notFound('This answer was not found');
    if (answer.status !== 'NOT_RECEIVED') throw conflict('First say that this money was not received');
    return this.sendOne(actor.businessId, answer.customerId, { by: 'PERSON', ...actor }, { answer }, now);
  }

  /**
   * The message is saved as being sent before it goes, under a lock on the customer. Whoever comes second,
   * or after a crash, finds it there and sends nothing. Only one that surely failed is tried another way.
   */
  async sendOne(businessId: string, customerId: string, starter: Starter, options: SendOptions = {}, now = new Date()): Promise<SentReminder> {
    const tried = new Set<string>();
    let last: SentReminder | null = null;
    for (;;) {
      const next = await this.db.withTenant(businessId, (tx) => this.startInTx(tx, businessId, customerId, starter, options, tried, last === null, now));
      if ('done' in next) return last ?? next.done;
      const { message, row, name } = next;
      const result = await this.senders[row.channel].send(message).catch((): SendResult => ({ status: 'UNKNOWN', why: 'The answer was not clear' }));
      const why = result.status === 'SENT' ? null : result.why;
      await this.db.withTenant(businessId, (tx) =>
        tx
          .update(customerMessages)
          .set({ status: result.status, reason: why, providerId: result.status === 'SENT' ? (result.providerId ?? null) : null, updatedAt: new Date() })
          .where(and(eq(customerMessages.businessId, businessId), eq(customerMessages.id, row.id), inArray(customerMessages.status, ['SENDING', 'UNKNOWN']))),
      );
      last = { customerId, name, status: result.status, channel: row.channel, why };
      if (result.status !== 'FAILED') return last;
      tried.add(row.channel);
    }
  }

  private async startInTx(tx: DbTransaction, businessId: string, customerId: string, starter: Starter, options: SendOptions, tried: ReadonlySet<string>, first: boolean, now: Date) {
    const { answer, withPdf, expectPaise } = options;
    const kind: MessageKind = answer ? 'NOT_RECEIVED' : 'REMINDER';
    const customer = await this.collections.customerInTx(tx, businessId, customerId, true);
    const name = customer.displayName;
    const mine = and(eq(customerMessages.businessId, businessId), eq(customerMessages.customerId, customerId));
    const saved = (row: typeof customerMessages.$inferSelect): { done: SentReminder } => ({
      done: { customerId, name, status: row.status as MessageStatus, channel: row.channel as ReminderChannel | null, why: serializeMessage(row).why },
    });
    if (first && options.id) {
      const [before] = await tx.select().from(customerMessages).where(and(mine, eq(customerMessages.id, options.id)));
      if (before) return saved(before);
    }
    if (answer) {
      const [before] = await tx
        .select()
        .from(customerMessages)
        .where(and(mine, eq(customerMessages.answerId, answer.id), sql`${customerMessages.status} NOT IN ('FAILED', 'SKIPPED')`));
      if (before) return saved(before);
    }
    const { today, hour } = india(now);
    const { contact, facts, unpaid, lastHash, check } = await this.lookInTx(tx, customer, { today, hour });
    if (expectPaise !== undefined && expectPaise !== facts.duePaise) throw conflict('What they owe has changed. Prepare the reminder again.');
    // The person has just looked at this answer, so what else is waiting does not hold back their own words.
    const about = answer ? { answerWaiting: false, promise: null, pause: null, lastSentOn: null } : {};
    const { check: result, way } = check(starter.by, tried, about);
    if (!result.send || !way) {
      const { reason, on } = result as Extract<ReminderCheck, { send: false }>;
      if (starter.by === 'RULE' && first && NOTED_SKIPS.includes(reason)) {
        const [latest] = await tx.select().from(customerMessages).where(mine).orderBy(desc(customerMessages.createdAt)).limit(1);
        // Written down once, not at every look.
        if (!(latest?.status === 'SKIPPED' && latest.reason === reason)) {
          await tx.insert(customerMessages).values({
            businessId, customerId, kind, startedBy: 'RULE', day: today, amountPaise: paiseToBigint(facts.duePaise), status: 'SKIPPED', reason,
          });
        }
      }
      const done: SentReminder = { customerId, name, status: 'SKIPPED', channel: null, why: skipText({ reason, on }) };
      return { done };
    }

    const { channel } = way;
    const to = way.contact!;
    const { language } = contact;
    const amountPaise = answer?.amountPaise ? bigintToPaise(answer.amountPaise) : facts.duePaise;
    const attach = !answer && this.attaches(unpaid, lastHash, channel, withPdf);
    const pdf = attach ? await this.unpaidBills.renderInTx(tx, businessId, customerId, unpaid) : null;
    const shop = await this.shopNameInTx(tx, businessId);
    const token = crypto.randomBytes(24).toString('base64url');
    const [link] = await tx
      .insert(paymentLinks)
      .values({ businessId, customerId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000) })
      .returning({ id: paymentLinks.id });
    const say = (address: string) => messageText(kind, language, channel, { customer: name, shop, amountPaise, link: address, withPdf: attach });
    const [row] = await tx
      .insert(customerMessages)
      .values({
        ...(first && options.id ? { id: options.id } : {}),
        businessId, customerId, kind, startedBy: starter.by, startedByActorId: starter.by === 'PERSON' ? starter.actorId : null, day: today,
        channel, contact: to, language, amountPaise: paiseToBigint(amountPaise), text: say(hiddenLink()), linkId: link!.id, answerId: answer?.id ?? null,
        billsHash: attach ? unpaidHash(unpaid) : null, status: 'SENDING',
      })
      .returning({ id: customerMessages.id });
    await this.audit.record(tx, {
      businessId, ...(starter.by === 'PERSON' ? { actorType: 'USER' as const, actorId: starter.actorId } : { actorType: 'SYSTEM' as const, source: 'reminder_rules' }),
      action: 'CUSTOMER_MESSAGE_STARTED', entityType: 'customer_message', entityId: row!.id,
      correlationId: starter.by === 'PERSON' ? starter.correlationId : row!.id, metadata: { customerId, kind, channel, amountPaise, withPdf: attach },
    });
    const address = `${payPageUrl()}/${token}`;
    return {
      name,
      row: { id: row!.id, channel },
      message: {
        id: row!.id, kind, to, language, customer: name, shop, amount: formatPaiseToInr(amountPaise), link: address, token,
        subject: messageSubject(kind, language, shop), text: say(address), pdf: pdf && { bytes: pdf.pdf, fileName: pdf.fileName },
      },
    };
  }

  /** Looks through every shop whose reminders are on. Running it twice, or on two servers, sends nothing twice. */
  async sweep(now = new Date()): Promise<{ sent: number }> {
    const shops = await this.db.withSystemTx(async (tx) => {
      await tx.execute(sql`SELECT give_up_on_stuck_messages()`);
      return (await tx.execute(sql`SELECT business_id FROM shops_with_reminders()`)).rows as Array<{ business_id: string }>;
    });
    const { today, hour } = india(now);
    let sent = 0;
    for (const { business_id: businessId } of shops) {
      try {
        const ids = await this.db.withTenant(businessId, async (tx) => {
          const rules = await reminderRulesInTx(tx, businessId);
          if (!rules.on || hour < rules.fromHour || hour >= rules.toHour) return [];
          const on = await tx
            .select({ id: customerNotificationPreferences.customerId })
            .from(customerNotificationPreferences)
            .where(and(eq(customerNotificationPreferences.businessId, businessId), eq(customerNotificationPreferences.remindersOn, true)));
          const owing = new Set((await this.reports.openDuesInTx(tx, businessId, 'CUSTOMERS', today)).filter((p) => p.dues.length).map((p) => p.partyId));
          return on.map((c) => c.id).filter((id) => owing.has(id));
        });
        for (const id of ids) {
          try {
            const { status } = await this.sendOne(businessId, id, { by: 'RULE' }, {}, now);
            if (status === 'SENT') sent += 1;
          } catch (error) {
            this.logger.error(`Reminder to customer ${id} stopped: ${error instanceof Error ? error.name : 'error'}`);
          }
        }
      } catch (error) {
        this.logger.error(`Reminders for shop ${businessId} stopped: ${error instanceof Error ? error.name : 'error'}`);
      }
    }
    return { sent };
  }

  // --- Pausing, and old links ---

  async pause(actor: ShopActor, customerId: string, rawBody: unknown): Promise<CustomerMessages> {
    const { paused, until, reason } = parseWithZod(PauseRemindersSchema, rawBody);
    const { businessId, actorId, correlationId } = actor;
    if (paused && until && until <= getCurrentIstDateString()) throw invalid('Choose a day after today');
    await this.db.withTenant(businessId, async (tx) => {
      await this.collections.customerInTx(tx, businessId, customerId, true);
      const values = {
        paused, pausedUntil: paused ? (until ?? null) : null, pauseReason: paused ? (reason ?? null) : null, updatedByActorId: actorId, updatedAt: new Date(),
      };
      await tx
        .insert(customerNotificationPreferences)
        .values({ businessId, customerId, remindersOn: false, channelOrder: [...REMINDER_CHANNELS], language: 'EN', ...values })
        .onConflictDoUpdate({ target: [customerNotificationPreferences.businessId, customerNotificationPreferences.customerId], set: values });
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: paused ? 'CUSTOMER_REMINDERS_PAUSED' : 'CUSTOMER_REMINDERS_RESUMED',
        entityType: 'business_customer', entityId: customerId, correlationId, metadata: { until: values.pausedUntil, reason: values.pauseReason },
      });
    });
    return this.messages(businessId, customerId);
  }

  async switchOffLinks(actor: ShopActor, customerId: string): Promise<CustomerMessages> {
    const { businessId, actorId, correlationId } = actor;
    await this.db.withTenant(businessId, async (tx) => {
      await this.collections.customerInTx(tx, businessId, customerId, true);
      const off = await tx
        .update(paymentLinks)
        .set({ switchedOffAt: new Date() })
        .where(and(eq(paymentLinks.businessId, businessId), eq(paymentLinks.customerId, customerId), isNull(paymentLinks.switchedOffAt)))
        .returning({ id: paymentLinks.id });
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'PAYMENT_LINKS_SWITCHED_OFF', entityType: 'business_customer', entityId: customerId,
        correlationId, metadata: { count: off.length },
      });
    });
    return this.messages(businessId, customerId);
  }

  // --- What the sending services tell back ---

  async delivered(channel: ReminderChannel, providerId: string, status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED', why: string | null): Promise<void> {
    const found = await this.db.withSystemTx((tx) => tx.execute(sql`SELECT business_id, message_id FROM find_customer_message(${channel}, ${providerId})`));
    const [at] = found.rows as Array<{ business_id: string; message_id: string }>;
    if (!at) return;
    // They can come late and out of order, so a message only ever moves forward.
    const from = { SENT: ['UNKNOWN'], DELIVERED: ['SENT', 'UNKNOWN'], READ: ['SENT', 'DELIVERED', 'UNKNOWN'], FAILED: ['SENT', 'UNKNOWN'] }[status];
    await this.db.withTenant(at.business_id, (tx) =>
      tx
        .update(customerMessages)
        .set({ status, reason: why, updatedAt: new Date() })
        .where(and(eq(customerMessages.businessId, at.business_id), eq(customerMessages.id, at.message_id), inArray(customerMessages.status, from))),
    );
  }

  /** A STOP reply takes back the permission for that way, in every shop that wrote to them there. */
  async replied(channel: ReminderChannel, contact: string, text: string, correlationId: string): Promise<void> {
    if (!isStopReply(text)) return;
    const found = await this.db.withSystemTx((tx) => tx.execute(sql`SELECT business_id, customer_id FROM find_messaged_customers(${channel}, ${contact})`));
    for (const { business_id: businessId, customer_id: customerId } of found.rows as Array<{ business_id: string; customer_id: string }>) {
      await this.db.withTenant(businessId, async (tx) => {
        const customer = await this.collections.customerInTx(tx, businessId, customerId, true);
        const now = (await this.collections.contactInTx(tx, customer)).channels.find((c) => c.channel === channel);
        if (!now?.allowed || now.contact !== contact) return;
        await tx.insert(customerConsents).values({ businessId, customerId, channel, given: false, contact, how: null, recordedByActorId: null });
        await this.audit.record(tx, {
          businessId, actorType: 'WEBHOOK', action: 'CUSTOMER_REPLIED_STOP', entityType: 'business_customer', entityId: customerId,
          source: channel.toLowerCase(), correlationId, metadata: { channel },
        });
      });
    }
  }
}

function serializeMessage(row: typeof customerMessages.$inferSelect): CustomerMessage {
  const skip = row.status === 'SKIPPED' && (SKIP_REASONS as readonly string[]).includes(row.reason ?? '');
  return {
    id: row.id, kind: row.kind as MessageKind, startedBy: row.startedBy as 'RULE' | 'PERSON', channel: row.channel as ReminderChannel | null,
    contact: row.contact, amountPaise: bigintToPaise(row.amountPaise), text: row.text, withPdf: row.billsHash !== null,
    status: row.status as MessageStatus, why: skip ? SKIP_WORDS[row.reason as SkipReason] : row.reason, createdAt: row.createdAt.toISOString(),
  };
}
