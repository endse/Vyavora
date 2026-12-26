import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AddNumberSchema,
  PROMISE_DAYS_AHEAD,
  PayQrSchema,
  SayLaterSchema,
  SayPaidEarlierSchema,
  SayPaidSchema,
  SayWrongSchema,
  answerNotice,
  partProblem,
  payByDate,
  willPayNotice,
  type AnswerKind,
  type MessageLanguage,
  type PayPage,
  type PayQr,
} from '@vyavora/contracts';
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businesses, customerAnswers, customerNotificationPreferences, customerPromises, documentAttachments, paymentRequests,
} from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CollectionsService, type Customer } from '../commerce/collections.service';
import { conflict, invalid, notFound } from '../commerce/commerce-errors';
import { claimedPaiseInTx, owingSinceInTx } from '../commerce/customer-answers';
import { PaymentRequestsService, type PageCaller } from '../commerce/payment-requests.service';
import { unpaidBillsInTx } from '../commerce/unpaid-bills.service';
import { StorageService } from '../storage/storage.service';
import { NotificationsService } from './notifications.service';
import { CustomerPageService, type LinkOwner } from './customer-page.service';
import { hashToken } from './messages.service';
import { reminderRulesInTx } from './reminders.service';

type Answer = typeof customerAnswers.$inferSelect;
type Opened = PageCaller & LinkOwner;
/** Every action gives back the page as it is after it, and the answer that proof can be added to. */
export interface PayReply { page: PayPage; answerId: string | null }

/**
 * The page behind a private link. Whoever holds the link can ask for a QR or tell the shop something. It
 * shows the amount and nothing else about the customer, and never changes the books.
 */
@Injectable()
export class PayPageService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(PaymentRequestsService) private readonly requests: PaymentRequestsService,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(CustomerPageService) private readonly customerPage: CustomerPageService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /** Wrong, expired and switched-off links all get the same answer. */
  async open(token: string, correlationId: string): Promise<Opened> {
    const gone = () => new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'This link does not work any more');
    if (!/^[\w-]{20,64}$/.test(token)) throw gone();
    const res = await this.db.withSystemTx((tx) => tx.execute(sql`SELECT * FROM find_payment_link(${hashToken(token)})`));
    const [link] = res.rows as Array<{ business_id: string; link_id: string; customer_id: string }>;
    if (!link) throw gone();
    return { businessId: link.business_id, linkId: link.link_id, customerId: link.customer_id, correlationId };
  }

  private async pageInTx(tx: DbTransaction, { businessId, customerId }: Opened): Promise<PayPage> {
    const today = getCurrentIstDateString();
    const [shop] = await tx.select().from(businesses).where(eq(businesses.id, businessId));
    const [prefs] = await tx
      .select({ language: customerNotificationPreferences.language })
      .from(customerNotificationPreferences)
      .where(and(eq(customerNotificationPreferences.businessId, businessId), eq(customerNotificationPreferences.customerId, customerId)));
    const duePaise = Math.max(0, (await unpaidBillsInTx(tx, businessId, customerId)).duePaise);
    const checkingPaise = await claimedPaiseInTx(tx, businessId, customerId);
    const payablePaise = Math.max(0, duePaise - checkingPaise);
    const { minPartPaise } = await reminderRulesInTx(tx, businessId);
    const since = await owingSinceInTx(tx, businessId, customerId);
    const used = await tx
      .select({ id: customerPromises.id })
      .from(customerPromises)
      .where(
        and(
          eq(customerPromises.businessId, businessId), eq(customerPromises.customerId, customerId), eq(customerPromises.setBy, 'CUSTOMER'),
          sql`${customerPromises.createdAt} > ${since}::timestamptz`,
        ),
      )
      .limit(1);
    const promise = (await this.collections.promisesInTx(tx, businessId, today, customerId)).get(customerId);
    const waiting = await tx
      .select()
      .from(customerAnswers)
      .where(and(eq(customerAnswers.businessId, businessId), eq(customerAnswers.customerId, customerId), eq(customerAnswers.status, 'WAITING')))
      .orderBy(asc(customerAnswers.createdAt));
    const proofs = waiting.length
      ? await tx
          .select({ id: documentAttachments.entityId, count: sql<number>`COUNT(*)::int` })
          .from(documentAttachments)
          .where(
            and(
              eq(documentAttachments.businessId, businessId), eq(documentAttachments.entityType, 'PAYMENT_CLAIM'),
              inArray(documentAttachments.entityId, waiting.map((a) => a.id)), sql`${documentAttachments.removedAt} IS NULL`,
            ),
          )
          .groupBy(documentAttachments.entityId)
      : [];
    return {
      shopName: shop!.displayName, language: (prefs?.language ?? 'EN') as MessageLanguage, today, duePaise, checkingPaise, payablePaise,
      minPartPaise: payablePaise > minPartPaise ? minPartPaise : null,
      canPay: Boolean(shop!.upiId && shop!.upiCheckedAt),
      canSetDate: payablePaise > 0 && used.length === 0,
      promisedOn: promise?.state === 'WAITING' ? promise.promisedOn : null,
      latestDate: payByDate(today, PROMISE_DAYS_AHEAD),
      signIn: await this.customerPage.signInWaysInTx(tx, businessId, customerId),
      waiting: waiting.map((a) => ({
        id: a.id, kind: a.kind as AnswerKind, amountPaise: a.amountPaise === null ? null : bigintToPaise(a.amountPaise),
        proofCount: proofs.find((p) => p.id === a.id)?.count ?? 0, hasNumber: a.upiReference !== null,
      })),
    };
  }

  async page(token: string, correlationId: string): Promise<PayPage> {
    const at = await this.open(token, correlationId);
    return this.db.withTenant(at.businessId, (tx) => this.pageInTx(tx, at));
  }

  /** Runs one action with the customer held, so what the page allows is still true when it is saved. */
  private async act(token: string, correlationId: string, work: (tx: DbTransaction, at: Opened, page: PayPage, customer: Customer) => Promise<string | null>): Promise<PayReply> {
    const at = await this.open(token, correlationId);
    return this.db.withTenant(at.businessId, async (tx) => {
      const customer = await this.collections.customerInTx(tx, at.businessId, at.customerId, true);
      const answerId = await work(tx, at, await this.pageInTx(tx, at), customer);
      return { page: await this.pageInTx(tx, at), answerId };
    });
  }

  /** A QR for everything, or for a part from the shop's minimum up. */
  async qr(token: string, correlationId: string, rawBody: unknown): Promise<PayQr> {
    const dto = parseWithZod(PayQrSchema, rawBody);
    const at = await this.open(token, correlationId);
    return this.db.withTenant(at.businessId, async (tx) => {
      await this.collections.customerInTx(tx, at.businessId, at.customerId, true);
      const page = await this.pageInTx(tx, at);
      if (page.payablePaise <= 0) throw conflict('Nothing to pay now');
      if (!page.canPay) throw conflict('The shop does not take UPI on this page yet');
      const amountPaise = dto.amountPaise ?? page.payablePaise;
      const problem = partProblem(page, amountPaise);
      if (problem) throw invalid(problem === 'BIG' ? 'That is more than is due' : 'That is less than can be paid here');
      const made = await this.requests.createInTx(tx, at, { customerId: at.customerId, amountPaise });
      const [row] = await tx
        .select({ payText: paymentRequests.payText })
        .from(paymentRequests)
        .where(and(eq(paymentRequests.businessId, at.businessId), eq(paymentRequests.id, made.id)));
      return { paymentRequestId: made.id, amountPaise: made.amountPaise, qr: made.qr!, payText: row!.payText };
    });
  }

  // --- What they tell the shop ---

  private async saveInTx(tx: DbTransaction, at: Opened, customer: Customer, values: Partial<typeof customerAnswers.$inferInsert> & { kind: AnswerKind }): Promise<Answer> {
    const { businessId, customerId, linkId, correlationId } = at;
    const [answer] = await tx.insert(customerAnswers).values({ businessId, customerId, linkId, ...values }).returning();
    const amountPaise = answer!.amountPaise === null ? null : bigintToPaise(answer!.amountPaise);
    await this.audit.record(tx, {
      businessId, actorType: 'SYSTEM', source: 'payment_page', action: `CUSTOMER_SAID_${values.kind}`, entityType: 'customer_answer', entityId: answer!.id,
      correlationId, metadata: { customerId, linkId, amountPaise },
    });
    const notice = answerNotice({ customerName: customer.displayName, kind: values.kind, amountPaise }, answer!.upiReference !== null);
    await this.notifications.tellOwnersInTx(tx, businessId, { kind: 'ANSWER', customerId, answerId: answer!.id, ...notice, push: true });
    return answer!;
  }

  private async waitingInTx(tx: DbTransaction, at: Opened, kind: AnswerKind): Promise<Answer | undefined> {
    const [answer] = await tx
      .select()
      .from(customerAnswers)
      .where(
        and(
          eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.customerId, at.customerId),
          eq(customerAnswers.kind, kind), eq(customerAnswers.status, 'WAITING'),
        ),
      );
    return answer;
  }

  async sayPaid(token: string, correlationId: string, rawBody: unknown): Promise<PayReply> {
    const { paymentRequestId, upiReference } = parseWithZod(SayPaidSchema, rawBody);
    return this.act(token, correlationId, async (tx, at, _page, customer) => {
      const [before] = await tx
        .select()
        .from(customerAnswers)
        .where(
          and(eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.customerId, at.customerId), eq(customerAnswers.paymentRequestId, paymentRequestId)),
        );
      if (before && before.status !== 'WAITING') throw conflict('The shop has already looked at this payment. Please speak to the shop');
      if (before) return before.id;
      const request = await this.requests.saidPaidInTx(tx, at, paymentRequestId, at.customerId);
      const saved = await this.saveInTx(tx, at, customer, { kind: 'PAID', paymentRequestId, amountPaise: request.amountPaise, upiReference: upiReference ?? null });
      return saved.id;
    });
  }

  async sayPaidEarlier(token: string, correlationId: string, rawBody: unknown): Promise<PayReply> {
    const dto = parseWithZod(SayPaidEarlierSchema, rawBody);
    return this.act(token, correlationId, async (tx, at, page, customer) => {
      const before = await this.waitingInTx(tx, at, 'PAID_EARLIER');
      if (before) return before.id;
      if (page.duePaise <= 0) throw conflict('Nothing to pay now');
      if (dto.paidOn && dto.paidOn > page.today) throw invalid('The day you paid cannot be in the future');
      const saved = await this.saveInTx(tx, at, customer, {
        kind: 'PAID_EARLIER', amountPaise: dto.amountPaise ? paiseToBigint(dto.amountPaise) : null, paidOn: dto.paidOn ?? null, paidHow: dto.paidHow ?? null,
        upiReference: dto.upiReference ?? null, note: dto.note ?? null,
      });
      return saved.id;
    });
  }

  async sayWrong(token: string, correlationId: string, rawBody: unknown): Promise<PayReply> {
    const { note } = parseWithZod(SayWrongSchema, rawBody);
    return this.act(token, correlationId, async (tx, at, page, customer) => {
      const before = await this.waitingInTx(tx, at, 'AMOUNT_WRONG');
      if (before) return before.id;
      if (page.duePaise <= 0) throw conflict('Nothing to pay now');
      return (await this.saveInTx(tx, at, customer, { kind: 'AMOUNT_WRONG', amountPaise: paiseToBigint(page.duePaise), note: note ?? null })).id;
    });
  }

  /** Once for each due. It starts again when they have owed nothing. */
  async sayLater(token: string, correlationId: string, rawBody: unknown): Promise<PayReply> {
    const { promisedOn } = parseWithZod(SayLaterSchema, rawBody);
    return this.act(token, correlationId, async (tx, at, page, customer) => {
      if (page.payablePaise <= 0) throw conflict('Nothing to pay now');
      if (!page.canSetDate) throw conflict('You have already chosen a date once. Please speak to the shop');
      if (promisedOn <= page.today || promisedOn > page.latestDate) throw invalid(`Choose a day in the next ${PROMISE_DAYS_AHEAD} days`);
      const promiseId = await this.collections.promiseByCustomerInTx(tx, at, at.customerId, promisedOn, page.payablePaise);
      // A date given with a payment goes if that payment never came.
      const [claim] = await tx
        .select({ id: customerAnswers.id })
        .from(customerAnswers)
        .where(
          and(
            eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.customerId, at.customerId),
            eq(customerAnswers.status, 'WAITING'), gt(customerAnswers.amountPaise, 0n), inArray(customerAnswers.kind, ['PAID', 'PAID_EARLIER']),
          ),
        )
        .orderBy(desc(customerAnswers.createdAt))
        .limit(1);
      if (claim) {
        await tx.update(customerAnswers).set({ promiseId }).where(and(eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.id, claim.id)));
      }
      await this.notifications.tellOwnersInTx(tx, at.businessId, {
        kind: 'WILL_PAY', customerId: at.customerId, promiseId, ...willPayNotice(customer.displayName, promisedOn), push: false,
      });
      return null;
    });
  }

  // --- Proof ---

  private async claimInTx(tx: DbTransaction, at: Opened, answerId: string): Promise<Answer> {
    const [answer] = await tx
      .select()
      .from(customerAnswers)
      .where(and(eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.customerId, at.customerId), eq(customerAnswers.id, answerId)));
    if (!answer || answer.kind === 'AMOUNT_WRONG') throw notFound('This payment was not found');
    if (answer.status !== 'WAITING') throw conflict('The shop has already looked at this payment. Please speak to the shop');
    return answer;
  }

  private async proofNoticeInTx(tx: DbTransaction, at: Opened, customer: Customer, answer: Answer) {
    const amountPaise = answer.amountPaise === null ? null : bigintToPaise(answer.amountPaise);
    await this.notifications.updateAnswerInTx(
      tx, at.businessId, answer.id, answerNotice({ customerName: customer.displayName, kind: answer.kind as AnswerKind, amountPaise }, true),
    );
  }

  async addNumber(token: string, correlationId: string, answerId: string, rawBody: unknown): Promise<PayReply> {
    const { upiReference } = parseWithZod(AddNumberSchema, rawBody);
    return this.act(token, correlationId, async (tx, at, _page, customer) => {
      const answer = await this.claimInTx(tx, at, answerId);
      if (answer.upiReference === upiReference) return answer.id;
      if (answer.upiReference) throw conflict('A UPI number was already added');
      await tx.update(customerAnswers).set({ upiReference }).where(and(eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.id, answer.id)));
      await this.proofNoticeInTx(tx, at, customer, answer);
      return answer.id;
    });
  }

  async addPhoto(token: string, correlationId: string, answerId: string, file: { fileName: string; bytes: Buffer } | null): Promise<PayReply> {
    if (!file) throw invalid('Choose a photo');
    const at = await this.open(token, correlationId);
    await this.db.withTenant(at.businessId, (tx) => this.claimInTx(tx, at, answerId));
    await this.storage.addProof(at, answerId, file);
    return this.act(token, correlationId, async (tx, _at, _page, customer) => {
      const [answer] = await tx.select().from(customerAnswers).where(and(eq(customerAnswers.businessId, at.businessId), eq(customerAnswers.id, answerId)));
      // Settled while the photo was on its way: it is kept with the answer, and nobody is told again.
      if (answer!.status === 'WAITING') await this.proofNoticeInTx(tx, at, customer, answer!);
      return answerId;
    });
  }
}
