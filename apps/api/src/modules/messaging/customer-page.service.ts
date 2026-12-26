import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AskCodeSchema, CODES_PER_HOUR, CODE_MINUTES, CODE_TRIES, CODE_WAIT_SECONDS, EnterCodeSchema, OFFERED_CHANNELS, PAGE_IDLE_MINUTES, PAGE_MAX_HOURS,
  PageSettingsSchema, REMINDER_CHANNELS, hideContact, isOffered,
  type CodeSent, type MyHistory, type MyPage, type OfferedChannel, type PayPage,
} from '@vyavora/contracts';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { customerOtps, customerSessions, sales } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { BillService } from '../commerce/bill.service';
import { CollectionsService, type Customer } from '../commerce/collections.service';
import { conflict, invalid, notFound } from '../commerce/commerce-errors';
import { CustomerHistoryService } from '../commerce/customer-history.service';
import { StatementService } from '../commerce/statement.service';
import { UnpaidBillsService, unpaidBillsInTx } from '../commerce/unpaid-bills.service';
import { getJwtSecret } from '../identity/auth.types';
import { MessagesService, hashToken } from './messages.service';
import { PageLimits } from './page-limits';
import { reminderRulesInTx } from './reminders.service';
import { SENDERS, type SendResult, type Senders } from './senders';

/** Whose link it is, found from the link itself. */
export interface LinkOwner { businessId: string; customerId: string; linkId: string; correlationId: string }

const contactOf = (customer: Customer, channel: string): string | null => (channel === 'EMAIL' ? customer.email : customer.phone);
const codeHash = (id: string, code: string): Buffer => crypto.createHmac('sha256', getJwtSecret()).update(`page-code:${id}:${code}`).digest();
const tooMany = (message: string, waitSeconds: number) =>
  new ApiException(HttpStatus.TOO_MANY_REQUESTS, ErrorCodes.TOO_MANY_REQUESTS, message, { retryable: true, details: { waitSeconds } });
const closed = () => new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'This page has closed. Ask for a new code');

/**
 * A customer's own page. The link alone never opens it: a code goes to a contact the shop already holds,
 * and what comes back opens this one customer in this one shop, for as long as they use it.
 */
@Injectable()
export class CustomerPageService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(BillService) private readonly bills: BillService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(CustomerHistoryService) private readonly histories: CustomerHistoryService,
    @Inject(StatementService) private readonly statements: StatementService,
    @Inject(UnpaidBillsService) private readonly unpaid: UnpaidBillsService,
    @Inject(MessagesService) private readonly messages: MessagesService,
    @Inject(PageLimits) private readonly limits: PageLimits,
    @Inject(SENDERS) private readonly senders: Senders,
  ) {}

  /** Where a code can go now. While sending is not live, only to the test list, like everything else. */
  private async waysInTx(tx: DbTransaction, customer: Customer): Promise<Array<{ channel: OfferedChannel; contact: string }>> {
    const { live, testContacts } = await reminderRulesInTx(tx, customer.businessId);
    return OFFERED_CHANNELS.flatMap((channel) => {
      const contact = contactOf(customer, channel);
      return contact && this.senders[channel].state() !== 'OFF' && (live || testContacts.includes(contact)) ? [{ channel, contact }] : [];
    });
  }

  async signInWaysInTx(tx: DbTransaction, businessId: string, customerId: string): Promise<PayPage['signIn']> {
    const customer = await this.collections.customerInTx(tx, businessId, customerId);
    return (await this.waysInTx(tx, customer)).map(({ channel, contact }) => ({ channel, shown: hideContact(contact) }));
  }

  // --- The code ---

  /** They asked for it themselves just now, so it needs no permission for reminders. */
  async sendCode(at: LinkOwner, ip: string, rawBody: unknown): Promise<CodeSent> {
    const { channel } = parseWithZod(AskCodeSchema, rawBody);
    const { businessId, customerId, linkId, correlationId } = at;
    const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
    const next = await this.db.withTenant(businessId, async (tx) => {
      const customer = await this.collections.customerInTx(tx, businessId, customerId, true);
      const way = (await this.waysInTx(tx, customer)).find((w) => w.channel === channel);
      if (!way) throw conflict('A code cannot be sent there. Please speak to the shop');
      const past = await tx.execute(sql`
        SELECT COUNT(*)::int AS count,
          CEIL(EXTRACT(EPOCH FROM MAX(created_at) FILTER (WHERE status <> 'FAILED') + make_interval(secs => ${CODE_WAIT_SECONDS}) - NOW()))::int AS wait
        FROM customer_otps WHERE business_id = ${businessId} AND customer_id = ${customerId} AND created_at > NOW() - INTERVAL '1 hour'
      `);
      const { count, wait } = past.rows[0] as { count: number; wait: number | null };
      if (wait !== null && wait > 0) throw tooMany('Wait a little before asking for another code', wait);
      if (count >= CODES_PER_HOUR) throw tooMany('Too many codes. Try again in an hour', 3_600);
      await this.limits.allowCode(ip, way.contact);
      const id = crypto.randomUUID();
      await tx.insert(customerOtps).values({
        id, businessId, customerId, linkId, channel, contact: way.contact, codeHash: codeHash(id, code).toString('hex'),
        expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
      });
      await this.audit.record(tx, {
        businessId, actorType: 'SYSTEM', source: 'customer_page', action: 'CUSTOMER_PAGE_CODE_ASKED', entityType: 'business_customer', entityId: customerId,
        correlationId, metadata: { channel, linkId },
      });
      const { language } = await this.collections.contactInTx(tx, customer);
      return { id, to: way.contact, language, shop: await this.messages.shopNameInTx(tx, businessId) };
    });
    const { status } = await this.senders[channel].sendCode({ ...next, code }).catch((): SendResult => ({ status: 'UNKNOWN', why: '' }));
    await this.db.withTenant(businessId, (tx) =>
      tx.update(customerOtps).set({ status }).where(and(eq(customerOtps.businessId, businessId), eq(customerOtps.id, next.id))),
    );
    // When the answer was unclear the code may still come, so they can wait for it.
    return { sent: status !== 'FAILED', shown: hideContact(next.to), waitSeconds: status === 'FAILED' ? 0 : CODE_WAIT_SECONDS };
  }

  /** Only the newest code works, on the link it was asked from, once. */
  async enterCode(at: LinkOwner, rawBody: unknown): Promise<{ session: string }> {
    const { code } = parseWithZod(EnterCodeSchema, rawBody);
    const { businessId, customerId, linkId, correlationId } = at;
    const over = () => conflict('This code does not work any more. Ask for a new one');
    // A wrong try has to be counted, so it is thrown only after it was saved.
    const result = await this.db.withTenant(businessId, async (tx): Promise<'OVER' | 'WRONG' | { session: string }> => {
      const customer = await this.collections.customerInTx(tx, businessId, customerId, true);
      const [otp] = await tx
        .select()
        .from(customerOtps)
        .where(and(eq(customerOtps.businessId, businessId), eq(customerOtps.customerId, customerId)))
        .orderBy(desc(customerOtps.createdAt), desc(customerOtps.id))
        .limit(1);
      if (
        !otp || otp.usedAt || otp.linkId !== linkId || otp.tries >= CODE_TRIES || otp.expiresAt <= new Date() || otp.contact !== contactOf(customer, otp.channel)
      ) return 'OVER';
      const mine = and(eq(customerOtps.businessId, businessId), eq(customerOtps.id, otp.id));
      if (!crypto.timingSafeEqual(Buffer.from(otp.codeHash, 'hex'), codeHash(otp.id, code))) {
        await tx.update(customerOtps).set({ tries: otp.tries + 1 }).where(mine);
        return otp.tries + 1 >= CODE_TRIES ? 'OVER' : 'WRONG';
      }
      await tx.update(customerOtps).set({ usedAt: new Date() }).where(mine);
      const session = crypto.randomBytes(32).toString('base64url');
      await tx.insert(customerSessions).values({
        businessId, customerId, linkId, otpId: otp.id, tokenHash: hashToken(session), channel: otp.channel, contact: otp.contact,
      });
      await this.audit.record(tx, {
        businessId, actorType: 'SYSTEM', source: 'customer_page', action: 'CUSTOMER_PAGE_OPENED', entityType: 'business_customer', entityId: customerId,
        correlationId, metadata: { channel: otp.channel, linkId },
      });
      return { session };
    });
    if (result === 'OVER') throw over();
    if (result === 'WRONG') throw invalid('That code is not right');
    return result;
  }

  // --- Behind the code ---

  /** Ended, unused for too long, from another link, or sent to a contact the shop has changed since: all closed. */
  private async inside<T>(at: LinkOwner, session: string | undefined, work: (tx: DbTransaction, customer: Customer) => Promise<T>, lock = false): Promise<T> {
    if (!session || !/^[\w-]{43}$/.test(session)) throw closed();
    return this.db.withTenant(at.businessId, async (tx) => {
      const customer = await this.collections.customerInTx(tx, at.businessId, at.customerId, lock);
      const [open] = await tx
        .update(customerSessions)
        .set({ lastUsedAt: sql`NOW()` })
        .where(
          and(
            eq(customerSessions.businessId, at.businessId), eq(customerSessions.customerId, at.customerId), eq(customerSessions.linkId, at.linkId),
            eq(customerSessions.tokenHash, hashToken(session)), isNull(customerSessions.endedAt),
            sql`${customerSessions.lastUsedAt} > NOW() - make_interval(mins => ${PAGE_IDLE_MINUTES})`,
            sql`${customerSessions.createdAt} > NOW() - make_interval(hours => ${PAGE_MAX_HOURS})`,
          ),
        )
        .returning({ channel: customerSessions.channel, contact: customerSessions.contact });
      if (!open || open.contact !== contactOf(customer, open.channel)) throw closed();
      return work(tx, customer);
    });
  }

  private async pageInTx(tx: DbTransaction, customer: Customer): Promise<MyPage> {
    const { remindersOn, language, channels } = await this.collections.contactInTx(tx, customer);
    const allowed = (c: OfferedChannel) => channels.find((x) => x.channel === c)!.allowed;
    const hidden = (contact: string | null) => (contact ? hideContact(contact) : null);
    return {
      name: customer.displayName, customerNumber: customer.customerNumber, today: getCurrentIstDateString(),
      duePaise: (await unpaidBillsInTx(tx, customer.businessId, customer.id)).duePaise,
      settings: {
        remindersOn, language, allowed: { WHATSAPP: allowed('WHATSAPP'), EMAIL: allowed('EMAIL') },
        first: channels.find((c) => c.channel !== 'SMS')!.channel as OfferedChannel,
      },
      contacts: { WHATSAPP: hidden(customer.phone), EMAIL: hidden(customer.email) },
    };
  }

  page(at: LinkOwner, session: string | undefined): Promise<MyPage> {
    return this.inside(at, session, (tx, customer) => this.pageInTx(tx, customer));
  }

  async history(at: LinkOwner, session: string | undefined, cursor?: string): Promise<MyHistory> {
    await this.inside(at, session, async () => undefined);
    const { items, pagination } = await this.histories.getHistory(at.businessId, at.customerId, { limit: '20', ...(cursor ? { cursor } : {}) });
    return {
      // Named one by one, so nothing added for the shop later is shown to customers by accident.
      items: items.map(({ id, type, date, number, amountPaise, dueChangePaise, balancePaise, saleId }) => ({ id, type, date, number, amountPaise, dueChangePaise, balancePaise, saleId })),
      next: pagination.nextCursor,
    };
  }

  billPdf(at: LinkOwner, session: string | undefined, saleId: string) {
    return this.inside(at, session, async (tx, customer) => {
      const [sale] = await tx.select({ customerId: sales.customerId }).from(sales).where(and(eq(sales.businessId, at.businessId), eq(sales.id, saleId)));
      if (sale?.customerId !== customer.id) throw notFound('This bill was not found');
      return this.bills.renderInTx(tx, at.businessId, saleId);
    });
  }

  unpaidPdf(at: LinkOwner, session: string | undefined) {
    return this.inside(at, session, async (tx, customer) =>
      this.unpaid.renderInTx(tx, at.businessId, customer.id, await unpaidBillsInTx(tx, at.businessId, customer.id)),
    );
  }

  async statementPdf(at: LinkOwner, session: string | undefined, { from, to }: { from?: unknown; to?: unknown }) {
    await this.inside(at, session, async () => undefined);
    return this.statements.render(at.businessId, 'CUSTOMER', at.customerId, { from, to });
  }

  setSettings(at: LinkOwner, session: string | undefined, rawBody: unknown): Promise<MyPage> {
    const { first, allowed, ...dto } = parseWithZod(PageSettingsSchema, rawBody);
    return this.inside(at, session, async (tx, customer) => {
      const { channels } = await this.collections.contactInTx(tx, customer);
      await this.collections.saveContactInTx(
        tx, customer,
        { ...dto, channelOrder: [first, ...OFFERED_CHANNELS.filter((c) => c !== first), ...REMINDER_CHANNELS.filter((c) => !isOffered(c))], allowed: { ...allowed, SMS: channels.find((c) => c.channel === 'SMS')!.allowed } },
        { how: 'ON_PAGE', actorId: null, correlationId: at.correlationId },
      );
      return this.pageInTx(tx, customer);
    }, true);
  }

  async leave(at: LinkOwner, session: string | undefined): Promise<{ closed: true }> {
    await this.inside(at, session, (tx) =>
      tx.update(customerSessions).set({ endedAt: new Date() }).where(and(eq(customerSessions.businessId, at.businessId), eq(customerSessions.tokenHash, hashToken(session!)))),
    );
    return { closed: true };
  }
}
