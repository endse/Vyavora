import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  COLLECT_GROUPS,
  CHANNEL_LABELS,
  REMINDER_CHANNELS,
  SetContactSettingsSchema,
  SetPromiseSchema,
  collectGroup,
  isSimilarName,
  promiseState,
  type CollectList,
  type CollectRow,
  type ConsentWay,
  type ContactSettings,
  type CustomerPromise,
  type MessageLanguage,
  type ReminderChannel,
  type SetContactSettingsDto,
  type SetPromiseDto,
  type SimilarCustomer,
} from '@vyavora/contracts';
import { and, asc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businessCustomers, customerConsents, customerNotificationPreferences, customerPromises } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { outstandingByPartyInTx } from './counterparties.service';
import { ShopReportsService, type OpenParty } from './shop-reports.service';

export type Customer = typeof businessCustomers.$inferSelect;
interface Actor {
  businessId: string;
  actorId: string;
  correlationId: string;
}

const invalid = (message: string) => new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message);
const contactFor = (customer: Customer, channel: ReminderChannel) => (channel === 'EMAIL' ? customer.email : customer.phone);

/** How much is owed, how much of it is late, and the next date. */
export function dueDates({ dues }: Pick<OpenParty, 'dues'>, today: string) {
  const late = dues.filter((d) => d.dueDate < today);
  return {
    duePaise: dues.reduce((sum, d) => sum + d.paise, 0),
    latePaise: late.reduce((sum, d) => sum + d.paise, 0),
    daysLate: Math.max(0, ...late.map((d) => d.days)),
    nextDate: dues.find((d) => d.dueDate >= today)?.dueDate ?? null,
  };
}

/** Who to collect from, when they said they would pay, and how the shop may reach them. */
@Injectable()
export class CollectionsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ShopReportsService) private readonly reports: ShopReportsService,
  ) {}

  async customerInTx(tx: DbTransaction, businessId: string, customerId: string, lock = false): Promise<Customer> {
    const query = tx
      .select()
      .from(businessCustomers)
      .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)));
    const [customer] = lock ? await query.for('update') : await query;
    if (!customer) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');
    return customer;
  }

  /** Customers who may already be the person being added. */
  async similar(businessId: string, name: string): Promise<{ customers: SimilarCustomer[] }> {
    const rows = await this.db.withTenant(businessId, (tx) =>
      tx
        .select({
          id: businessCustomers.id, customerNumber: businessCustomers.customerNumber,
          displayName: businessCustomers.displayName, phone: businessCustomers.phone,
        })
        .from(businessCustomers)
        .where(eq(businessCustomers.businessId, businessId))
        .orderBy(asc(businessCustomers.customerNumber)),
    );
    return { customers: rows.filter((r) => isSimilarName(r.displayName, name)).slice(0, 5) };
  }

  // --- How the shop may reach them ---

  async contactSettings(businessId: string, customerId: string): Promise<ContactSettings> {
    return this.db.withTenant(businessId, async (tx) =>
      this.contactInTx(tx, await this.customerInTx(tx, businessId, customerId)),
    );
  }

  async contactInTx(tx: DbTransaction, customer: Customer): Promise<ContactSettings> {
    const { businessId, id: customerId } = customer;
    const [saved] = await tx
      .select()
      .from(customerNotificationPreferences)
      .where(and(eq(customerNotificationPreferences.businessId, businessId), eq(customerNotificationPreferences.customerId, customerId)));
    const latest = await tx.execute(sql`
      SELECT DISTINCT ON (channel) channel, given, contact, how, created_at
      FROM customer_consents WHERE business_id = ${businessId} AND customer_id = ${customerId}
      ORDER BY channel, seq DESC
    `);
    const answers = new Map(
      (latest.rows as Array<{ channel: ReminderChannel; given: boolean; contact: string | null; how: ConsentWay | null; created_at: string | Date }>).map(
        (r) => [r.channel, r],
      ),
    );
    const channels = ((saved?.channelOrder ?? REMINDER_CHANNELS) as ReminderChannel[]).map((channel) => {
      const contact = contactFor(customer, channel);
      const answer = answers.get(channel);
      const same = answer?.contact === contact;
      return {
        channel,
        contact,
        allowed: Boolean(answer?.given && contact && same),
        changedAt: answer ? new Date(answer.created_at).toISOString() : null,
        how: answer?.how ?? null,
        askAgain: Boolean(answer?.given && !same),
      };
    });
    return {
      customerId,
      // Never on without someone's yes, even when their number was changed after it was switched on.
      remindersOn: Boolean(saved?.remindersOn) && channels.some((c) => c.allowed),
      language: (saved?.language ?? 'EN') as MessageLanguage,
      channels,
    };
  }

  async setContactSettings(actor: Actor, customerId: string, rawBody: unknown): Promise<ContactSettings> {
    const dto = parseWithZod(SetContactSettingsSchema, rawBody);
    return this.db.withTenant(actor.businessId, async (tx) => {
      const customer = await this.customerInTx(tx, actor.businessId, customerId, true);
      return this.saveContactInTx(tx, customer, dto, { ...actor, ...(dto.how ? { how: dto.how } : {}) });
    });
  }

  /** `actorId` is null when the customer did it on their own page. */
  async saveContactInTx(
    tx: DbTransaction, customer: Customer, dto: Omit<SetContactSettingsDto, 'how'>, by: { actorId: string | null; correlationId: string; how?: ConsentWay },
  ): Promise<ContactSettings> {
      const { businessId, id: customerId } = customer;
      const { actorId, correlationId, how } = by;
      const before = await this.contactInTx(tx, customer);
      const changed = before.channels.filter((c) => c.allowed !== dto.allowed[c.channel] || (c.askAgain && !dto.allowed[c.channel]));
      for (const { channel, contact } of changed) {
        const given = dto.allowed[channel];
        if (given && !contact) {
          throw invalid(`Add ${channel === 'EMAIL' ? 'an email address' : 'a phone number'} before allowing ${CHANNEL_LABELS[channel]}`);
        }
        if (given && !how) throw invalid('Say how the customer agreed');
        await tx.insert(customerConsents).values({
          businessId, customerId, channel, given, contact, how: given ? how! : null, recordedByActorId: actorId,
        });
      }
      if (dto.remindersOn && !REMINDER_CHANNELS.some((c) => dto.allowed[c])) {
        throw invalid('Reminders need the customer’s permission for at least one of WhatsApp and email');
      }
      const values = {
        remindersOn: dto.remindersOn, channelOrder: dto.channelOrder, language: dto.language, updatedByActorId: actorId, updatedAt: new Date(),
      };
      await tx
        .insert(customerNotificationPreferences)
        .values({ businessId, customerId, ...values })
        .onConflictDoUpdate({
          target: [customerNotificationPreferences.businessId, customerNotificationPreferences.customerId],
          set: values,
        });
      await this.audit.record(tx, {
        businessId, ...(actorId ? { actorType: 'USER' as const, actorId } : { actorType: 'SYSTEM' as const, source: 'customer_page' }), action: 'CUSTOMER_CONTACT_SETTINGS_CHANGED', entityType: 'business_customer',
        entityId: customerId, correlationId,
        metadata: { remindersOn: dto.remindersOn, language: dto.language, allowed: dto.allowed },
      });
      return this.contactInTx(tx, customer);
  }

  // --- Promises ---

  /** Each customer's latest promise, and whether they kept it. */
  async promisesInTx(tx: DbTransaction, businessId: string, today: string, customerId?: string): Promise<Map<string, CustomerPromise>> {
    const res = await tx.execute(sql`
      WITH latest AS (
        SELECT DISTINCT ON (customer_id) id, customer_id, promised_on, amount_paise, note, created_at
        FROM customer_promises
        WHERE business_id = ${businessId} ${customerId ? sql`AND customer_id = ${customerId}` : sql``}
        ORDER BY customer_id, seq DESC
      )
      SELECT p.id, p.customer_id, p.promised_on::text AS promised_on, p.amount_paise, p.note, COALESCE((
        -- What has come in or been returned since, less what was taken back.
        SELECT SUM(CASE WHEN d.doc_type IN ('RECEIPT', 'CREDIT_NOTE') THEN d.total_paise ELSE -d.total_paise END)
        FROM subledger_documents d
        WHERE d.business_id = ${businessId} AND d.ledger_type = 'AR' AND d.party_id = p.customer_id
          AND d.doc_type IN ('RECEIPT', 'CREDIT_NOTE', 'CANCELLATION', 'REFUND') AND d.created_at > p.created_at
          -- Money they had already told us about is not part of what they promised after it.
          AND NOT EXISTS (SELECT 1 FROM customer_answers a WHERE a.business_id = d.business_id
            AND a.receipt_document_id = d.id AND a.created_at < p.created_at)
      ), 0) AS settled
      FROM latest p WHERE p.promised_on IS NOT NULL
    `);
    return new Map(
      (res.rows as Array<{ id: string; customer_id: string; promised_on: string; amount_paise: string; note: string | null; settled: string }>).map((r) => {
        const promise = { promisedOn: r.promised_on, amountPaise: Number(r.amount_paise), settledPaise: Number(r.settled) };
        return [r.customer_id, {
          id: r.id, promisedOn: promise.promisedOn, amountPaise: promise.amountPaise, note: r.note, state: promiseState(promise, today),
        }];
      }),
    );
  }

  async promise(businessId: string, customerId: string): Promise<{ promise: CustomerPromise | null }> {
    return this.db.withTenant(businessId, async (tx) => {
      await this.customerInTx(tx, businessId, customerId);
      const promises = await this.promisesInTx(tx, businessId, getCurrentIstDateString(), customerId);
      return { promise: promises.get(customerId) ?? null };
    });
  }

  /** What a promise would say, or why it cannot be made. */
  private async checkPromiseInTx(tx: DbTransaction, businessId: string, customerId: string, dto: SetPromiseDto) {
    if (!dto.promisedOn) return null;
    if (dto.promisedOn < getCurrentIstDateString()) throw invalid('The date they promised cannot be in the past');
    const duePaise = (await outstandingByPartyInTx(tx, businessId, 'AR')).get(customerId) ?? 0;
    if (duePaise <= 0) throw invalid('This customer owes nothing');
    if (dto.amountPaise && dto.amountPaise > duePaise) throw invalid('That is more than they owe');
    return { duePaise, amountPaise: dto.amountPaise ?? duePaise };
  }

  async checkPromise(businessId: string, customerId: string, rawBody: unknown) {
    const dto = parseWithZod(SetPromiseSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const { displayName, customerNumber } = await this.customerInTx(tx, businessId, customerId);
      const promise = await this.checkPromiseInTx(tx, businessId, customerId, dto);
      if (!promise) throw invalid('Say which day they promised');
      return { displayName, customerNumber, ...promise };
    });
  }

  /**
   * Records when a customer said they will pay, or takes that away. It never changes what they owe.
   * With an `id`, sending the same promise again adds nothing.
   */
  async setPromise(actor: Actor, customerId: string, rawBody: unknown, id?: string): Promise<{ promise: CustomerPromise | null }> {
    const dto = parseWithZod(SetPromiseSchema, rawBody);
    const { businessId, actorId, correlationId } = actor;
    const today = getCurrentIstDateString();
    return this.db.withTenant(businessId, async (tx) => {
      await this.customerInTx(tx, businessId, customerId, true);
      const current = async () => ({ promise: (await this.promisesInTx(tx, businessId, today, customerId)).get(customerId) ?? null });
      if (id) {
        const [saved] = await tx
          .select({ id: customerPromises.id })
          .from(customerPromises)
          .where(and(eq(customerPromises.businessId, businessId), eq(customerPromises.id, id)));
        if (saved) return current();
      }
      const amountPaise = (await this.checkPromiseInTx(tx, businessId, customerId, dto))?.amountPaise ?? null;
      const [row] = await tx
        .insert(customerPromises)
        .values({
          ...(id ? { id } : {}),
          businessId, customerId, promisedOn: dto.promisedOn, amountPaise: amountPaise === null ? null : paiseToBigint(amountPaise),
          note: dto.promisedOn ? (dto.note ?? null) : null, createdByActorId: actorId,
        })
        .returning();
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: dto.promisedOn ? 'CUSTOMER_PROMISE_RECORDED' : 'CUSTOMER_PROMISE_REMOVED',
        entityType: 'customer_promise', entityId: row!.id, correlationId, metadata: { customerId, promisedOn: dto.promisedOn, amountPaise },
      });
      return current();
    });
  }

  /** The date a customer chose on the payment page, for everything they have not already said they paid. */
  async promiseByCustomerInTx(tx: DbTransaction, by: { businessId: string; linkId: string; correlationId: string }, customerId: string, promisedOn: string, amountPaise: number): Promise<string> {
    const { businessId, linkId, correlationId } = by;
    const [row] = await tx
      .insert(customerPromises)
      .values({ businessId, customerId, promisedOn, amountPaise: paiseToBigint(amountPaise), setBy: 'CUSTOMER' })
      .returning();
    await this.audit.record(tx, {
      businessId, actorType: 'SYSTEM', action: 'CUSTOMER_PROMISE_RECORDED', entityType: 'customer_promise', entityId: row!.id,
      source: 'payment_page', correlationId, metadata: { customerId, promisedOn, amountPaise, linkId },
    });
    return row!.id;
  }

  // --- Who to collect from ---

  async collect(businessId: string, today = getCurrentIstDateString()): Promise<CollectList> {
    const [parties, extra] = await Promise.all([
      this.reports.openDues(businessId, 'CUSTOMERS', today),
      this.db.withTenant(businessId, async (tx) => ({
        promises: await this.promisesInTx(tx, businessId, today),
        failed: new Set(
          ((await tx.execute(sql`
            SELECT customer_id FROM (
              SELECT DISTINCT ON (customer_id) customer_id, status, day FROM customer_messages
              WHERE business_id = ${businessId} AND kind = 'REMINDER' AND status <> 'SKIPPED'
              ORDER BY customer_id, created_at DESC
            ) latest WHERE status = 'FAILED' AND day > ${today}::date - 7
          `)).rows as Array<{ customer_id: string }>).map((r) => r.customer_id),
        ),
        numbers: new Map(
          (await tx
            .select({ id: businessCustomers.id, number: businessCustomers.customerNumber })
            .from(businessCustomers)
            .where(eq(businessCustomers.businessId, businessId))
          ).map((c) => [c.id, c.number]),
        ),
      })),
    ]);
    const rows: CollectRow[] = [];
    for (const party of parties) {
      if (party.dues.length === 0) continue;
      const row = {
        customerId: party.partyId,
        customerNumber: extra.numbers.get(party.partyId)!,
        name: party.name,
        phone: party.phone,
        ...dueDates(party, today),
        promise: extra.promises.get(party.partyId) ?? null,
        reminderFailed: extra.failed.has(party.partyId),
      };
      rows.push({ ...row, group: collectGroup(row, today) });
    }
    rows.sort(
      (a, b) =>
        COLLECT_GROUPS.indexOf(a.group) - COLLECT_GROUPS.indexOf(b.group) || b.daysLate - a.daysLate ||
        (a.group === 'PROMISED' ? a.promise!.promisedOn.localeCompare(b.promise!.promisedOn) : 0) ||
        (a.nextDate ?? '').localeCompare(b.nextDate ?? '') || b.duePaise - a.duePaise || a.customerNumber - b.customerNumber,
    );
    return {
      asOf: today,
      totalPaise: rows.reduce((sum, r) => sum + r.duePaise, 0),
      toCollectCount: rows.filter((r) => r.group === 'LATE' || r.group === 'TODAY').length,
      missedPromisesCount: rows.filter((r) => r.promise?.state === 'MISSED').length,
      failedRemindersCount: rows.filter((r) => r.reminderFailed).length,
      rows,
    };
  }
}
