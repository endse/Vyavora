import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  ClosePaymentRequestSchema,
  CounterQrSchema,
  CreatePaymentRequestSchema,
  ListPaymentRequestsSchema,
  ShopUpiSchema,
  UPI_CHECK_PAISE,
  canStillArrive,
  customerNumberText,
  isToCheck,
  readUpiText,
  type CreatePaymentRequestDto,
  type PaymentQr,
  type PaymentRequest,
  type PaymentRequestStatus,
  type PaymentRequestWithQr,
  type ShopCard,
  type ShopUpi,
  type ShopUpiDto,
} from '@vyavora/contracts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../../common/audit.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businessCustomers, businesses, customerAnswers, paymentRequests, sales, subledgerDocuments } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { conflict, invalid, notFound } from './commerce-errors';
import { settleAnswerInTx, type ShopActor } from './customer-answers';
import { documentDueInTx, outstandingByPartyInTx } from './counterparties.service';
import { ownUpi, printedId, qrFile, qrPicture } from './payment-provider';
import { readQrs } from './qr-reader';
import { canWrite, cardPicture } from './shop-card';

type Row = typeof paymentRequests.$inferSelect;
type Actor = ShopActor;
/** A customer on the payment page. */
export interface PageCaller {
  businessId: string;
  linkId: string;
  correlationId: string;
}

const whoDid = (by: Actor | PageCaller) =>
  'linkId' in by ? ({ actorType: 'SYSTEM', source: 'payment_page' } as const) : ({ actorType: 'USER', actorId: by.actorId } as const);

const CheckedSchema = z.object({ upiId: z.string().min(1) }).strict();
const NOT_READY = 'Set up the shop’s UPI QR in Settings first';

const upiOf = (b: Pick<typeof businesses.$inferSelect, 'upiId' | 'upiName' | 'upiMerchantCode' | 'upiCheckedAt'>): ShopUpi | null =>
  b.upiId && b.upiName
    ? { upiId: b.upiId, name: b.upiName, merchantCode: b.upiMerchantCode, checkedAt: b.upiCheckedAt?.toISOString() ?? null }
    : null;

/** The shop's UPI QR, and every payment asked for with it. Showing one never counts as being paid. */
@Injectable()
export class PaymentRequestsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // --- The shop's UPI ID ---

  private async upiInTx(tx: DbTransaction, businessId: string): Promise<ShopUpi | null> {
    const [shop] = await tx.select().from(businesses).where(eq(businesses.id, businessId));
    return shop ? upiOf(shop) : null;
  }

  private async readyUpiInTx(tx: DbTransaction, businessId: string): Promise<ShopUpi> {
    const upi = await this.upiInTx(tx, businessId);
    if (!upi?.checkedAt) throw invalid(NOT_READY);
    return upi;
  }

  async getUpi(businessId: string): Promise<{ upi: ShopUpi | null }> {
    return this.db.withTenant(businessId, async (tx) => ({ upi: await this.upiInTx(tx, businessId) }));
  }

  /** What the business card shows. The QR is on it only once a payment to it has arrived. */
  async shopCard(businessId: string): Promise<{ card: ShopCard; upi: ShopUpi | null }> {
    return this.db.withTenant(businessId, async (tx) => {
      const [shop] = await tx.select().from(businesses).where(eq(businesses.id, businessId));
      if (!shop) throw notFound('Shop not found');
      const upi = upiOf(shop);
      for (const [what, text] of [['shop name', shop.displayName], ['address', shop.address], ['name on the UPI QR', upi?.checkedAt ? upi.name : null]] as const) {
        if (text && !canWrite(text)) throw invalid(`The card can be written in English and Hindi letters only. The ${what} has other letters`);
      }
      return {
        card: { name: shop.displayName, phone: shop.phone, address: shop.address, qr: upi?.checkedAt ? 'ON' : upi ? 'NOT_TESTED' : 'NOT_ADDED' },
        upi: upi?.checkedAt ? upi : null,
      };
    });
  }

  async shopCardPicture(businessId: string): Promise<Buffer> {
    const { card, upi } = await this.shopCard(businessId);
    return cardPicture(card, upi);
  }

  /** What the shop's own QR says. Nothing is saved until the owner has looked at it. */
  async readQr(photo: Buffer | undefined): Promise<ShopUpiDto> {
    if (!photo) throw invalid('Choose a photo of the QR');
    const texts = await readQrs(photo);
    if (texts.length === 0) throw invalid('No QR could be read in this photo. Take it from closer, straight and in good light');
    const found = texts.map(readUpiText).filter((u) => u !== null);
    if (found.length === 0) throw invalid('This QR is not a UPI one. Use the QR customers scan to pay the shop');
    if (new Set(found.map((u) => u.upiId.toLowerCase())).size > 1) throw invalid('There are two different UPI QRs in this photo. Take one of just the shop’s');
    return found[0]!;
  }

  /** Saving another ID switches the QR off until a payment to it has arrived. Null takes the QR away. */
  async setUpi(actor: Actor, rawBody: unknown): Promise<{ upi: ShopUpi | null }> {
    const { upi } = parseWithZod(z.object({ upi: ShopUpiSchema.nullable() }).strict(), rawBody);
    const { businessId, actorId, correlationId } = actor;
    return this.db.withTenant(businessId, async (tx) => {
      const [shop] = await tx.select().from(businesses).where(eq(businesses.id, businessId)).for('update');
      const before = upiOf(shop!);
      const same = before && upi && before.upiId === upi.upiId && before.name === upi.name && before.merchantCode === upi.merchantCode;
      if (same || (!before && !upi)) return { upi: before };
      const [after] = await tx
        .update(businesses)
        .set({ upiId: upi?.upiId ?? null, upiName: upi?.name ?? null, upiMerchantCode: upi?.merchantCode ?? null, upiCheckedAt: null, updatedAt: new Date() })
        .where(eq(businesses.id, businessId))
        .returning();
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'SHOP_UPI_CHANGED', entityType: 'business', entityId: businessId, correlationId,
        metadata: { from: before?.upiId ?? null, to: upi?.upiId ?? null },
      });
      return { upi: upiOf(after!) };
    });
  }

  /** A real ₹1 payment, to prove the money reaches the shop. */
  async testQr(businessId: string): Promise<PaymentQr> {
    const { upi } = await this.getUpi(businessId);
    if (!upi) throw invalid('Add the shop’s UPI QR first');
    return this.picture(upi, UPI_CHECK_PAISE, 'Test');
  }

  /** The owner saw the ₹1 arrive. They name the ID they paid, in case it was changed meanwhile. */
  async markChecked(actor: Actor, rawBody: unknown): Promise<{ upi: ShopUpi }> {
    const { upiId } = parseWithZod(CheckedSchema, rawBody);
    const { businessId, actorId, correlationId } = actor;
    return this.db.withTenant(businessId, async (tx) => {
      const [shop] = await tx.select().from(businesses).where(eq(businesses.id, businessId)).for('update');
      if (shop!.upiId !== upiId) throw conflict('The shop’s UPI ID was changed. Test the new one');
      if (shop!.upiCheckedAt) return { upi: upiOf(shop!)! };
      const [after] = await tx.update(businesses).set({ upiCheckedAt: new Date() }).where(eq(businesses.id, businessId)).returning();
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'SHOP_UPI_CHECKED', entityType: 'business', entityId: businessId, correlationId,
        metadata: { upiId },
      });
      return { upi: upiOf(after!)! };
    });
  }

  // --- QRs without a request ---

  private async picture(upi: ShopUpi, amountPaise: number, note: string): Promise<PaymentQr> {
    return { qr: await qrPicture(ownUpi.payText(upi, { id: crypto.randomUUID(), amountPaise, note })), amountPaise };
  }

  /** For a bill being made at the counter. Saving the bill says that the money came. */
  async counterQr(businessId: string, rawBody: unknown): Promise<PaymentQr> {
    const { amountPaise } = parseWithZod(CounterQrSchema, rawBody);
    const upi = await this.db.withTenant(businessId, (tx) => this.readyUpiInTx(tx, businessId));
    return this.picture(upi, amountPaise, 'Bill');
  }

  /** For a bill or statement on paper. Null when the shop has no QR switched on, or nothing is owed. */
  async printedQrInTx(tx: DbTransaction, businessId: string, ask: { of: string; reference: string; amountPaise: number }) {
    if (ask.amountPaise <= 0) return null;
    const upi = await this.upiInTx(tx, businessId);
    if (!upi?.checkedAt) return null;
    const text = ownUpi.payText(upi, { id: printedId(ask.of, ask.amountPaise), amountPaise: ask.amountPaise, note: ask.reference });
    return { image: await qrFile(text), amountPaise: ask.amountPaise };
  }

  // --- Requests ---

  private async customerInTx(tx: DbTransaction, businessId: string, customerId: string) {
    const [customer] = await tx
      .select()
      .from(businessCustomers)
      .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)))
      .for('update');
    if (!customer) throw notFound('Customer not found');
    return customer;
  }

  /** What one would ask for, or why it cannot be made. */
  private async askInTx(tx: DbTransaction, businessId: string, dto: CreatePaymentRequestDto) {
    const customer = await this.customerInTx(tx, businessId, dto.customerId);
    const upi = await this.readyUpiInTx(tx, businessId);
    const owedPaise = (await outstandingByPartyInTx(tx, businessId, 'AR')).get(customer.id) ?? 0;
    if (owedPaise <= 0) throw invalid('This customer owes nothing');
    let duePaise = owedPaise;
    let invoiceNumber: string | null = null;
    if (dto.saleId) {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.businessId, businessId), eq(sales.id, dto.saleId), eq(sales.customerId, customer.id)));
      if (!sale) throw notFound('Bill not found for this customer');
      invoiceNumber = sale.invoiceNumber;
      duePaise = Math.min(owedPaise, sale.arDocumentId ? await documentDueInTx(tx, businessId, sale.arDocumentId) : 0);
      if (duePaise <= 0) throw invalid('Nothing is due on this bill');
    }
    const amountPaise = dto.amountPaise ?? duePaise;
    if (amountPaise > owedPaise) throw invalid('That is more than they owe');
    const number = customerNumberText(customer.customerNumber);
    return { customer, upi, owedPaise, amountPaise, reference: invoiceNumber ? `${number} ${invoiceNumber}` : number };
  }

  /** What `create` would do, without doing it. */
  async check(businessId: string, rawBody: unknown) {
    const dto = parseWithZod(CreatePaymentRequestSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const { customer, owedPaise, amountPaise, reference } = await this.askInTx(tx, businessId, dto);
      const waiting = await this.waitingInTx(tx, businessId, customer.id);
      return {
        displayName: customer.displayName, customerNumber: customer.customerNumber, owedPaise, amountPaise, reference,
        waitingPaise: waiting ? bigintToPaise(waiting.amountPaise) : null,
      };
    });
  }

  private async waitingInTx(tx: DbTransaction, businessId: string, customerId: string): Promise<Row | undefined> {
    const [row] = await tx
      .select()
      .from(paymentRequests)
      .where(and(eq(paymentRequests.businessId, businessId), eq(paymentRequests.customerId, customerId), eq(paymentRequests.status, 'WAITING')));
    return row;
  }

  /**
   * Makes a QR for one payment. Asking for the same again shows the same QR; another amount or bill
   * replaces it. With an `id`, sending it again adds nothing.
   */
  async create(actor: Actor, rawBody: unknown, id: string = crypto.randomUUID()): Promise<PaymentRequestWithQr> {
    const dto = parseWithZod(CreatePaymentRequestSchema, rawBody);
    return this.db.withTenant(actor.businessId, (tx) => this.createInTx(tx, actor, dto, id));
  }

  async createInTx(tx: DbTransaction, by: Actor | PageCaller, dto: CreatePaymentRequestDto, id: string = crypto.randomUUID()): Promise<PaymentRequestWithQr> {
    const { businessId, correlationId } = by;
    const [actorId, linkId] = 'linkId' in by ? [null, by.linkId] : [by.actorId, null];
    // Two screens asking at once take turns here.
    await this.customerInTx(tx, businessId, dto.customerId);
    const [made] = await tx.select().from(paymentRequests).where(and(eq(paymentRequests.businessId, businessId), eq(paymentRequests.id, id)));
    if (made) return this.withQrInTx(tx, businessId, id);

    const { customer, upi, amountPaise, reference } = await this.askInTx(tx, businessId, dto);
    const payText = ownUpi.payText(upi, { id, amountPaise, note: reference });
    const waiting = await this.waitingInTx(tx, businessId, customer.id);
    if (waiting) {
      // All but its own reference is the same.
      const same = ownUpi.payText(upi, { id: waiting.id, amountPaise, note: reference }) === waiting.payText && waiting.saleId === (dto.saleId ?? null);
      if (same) return this.withQrInTx(tx, businessId, waiting.id);
      await this.closeInTx(tx, by, waiting, 'REPLACED');
    }
    await tx.insert(paymentRequests).values({
      id, businessId, customerId: customer.id, saleId: dto.saleId ?? null, amountPaise: paiseToBigint(amountPaise), reference,
      provider: ownUpi.id, payText, createdByActorId: actorId, linkId,
    });
    await this.audit.record(tx, {
      businessId, ...whoDid(by), action: 'PAYMENT_REQUEST_CREATED', entityType: 'payment_request', entityId: id, correlationId,
      metadata: { customerId: customer.id, saleId: dto.saleId ?? null, amountPaise, replaces: waiting?.id ?? null, linkId },
    });
    return this.withQrInTx(tx, businessId, id);
  }

  private async rowsInTx(tx: DbTransaction, businessId: string, where: { id?: string; status?: PaymentRequestStatus | undefined }): Promise<Array<PaymentRequest & { payText: string }>> {
    const rows = await tx
      .select({
        r: paymentRequests, customerNumber: businessCustomers.customerNumber, customerName: businessCustomers.displayName,
        invoiceNumber: sales.invoiceNumber, receiptNumber: subledgerDocuments.docNumber, answerId: customerAnswers.id,
      })
      .from(paymentRequests)
      .innerJoin(businessCustomers, and(eq(businessCustomers.businessId, paymentRequests.businessId), eq(businessCustomers.id, paymentRequests.customerId)))
      .leftJoin(sales, and(eq(sales.businessId, paymentRequests.businessId), eq(sales.id, paymentRequests.saleId)))
      .leftJoin(subledgerDocuments, and(eq(subledgerDocuments.businessId, paymentRequests.businessId), eq(subledgerDocuments.id, paymentRequests.receiptDocumentId)))
      .leftJoin(customerAnswers, and(eq(customerAnswers.businessId, paymentRequests.businessId), eq(customerAnswers.paymentRequestId, paymentRequests.id)))
      .where(
        and(
          eq(paymentRequests.businessId, businessId),
          where.id ? eq(paymentRequests.id, where.id) : undefined,
          where.status ? eq(paymentRequests.status, where.status) : undefined,
          // One a customer only looked at on the payment page tells the shop nothing.
          where.id ? undefined : sql`(${paymentRequests.linkId} IS NULL OR ${paymentRequests.status} IN ('SAID_PAID', 'ARRIVED', 'NOT_RECEIVED'))`,
        ),
      )
      // Those still waiting always come, however many were closed since.
      .orderBy(sql`(${paymentRequests.status} IN ('WAITING', 'SAID_PAID')) DESC`, desc(paymentRequests.createdAt), desc(paymentRequests.id))
      .limit(200);
    return rows.map(({ r, ...names }) => ({
      id: r.id, customerId: r.customerId, ...names, saleId: r.saleId, amountPaise: bigintToPaise(r.amountPaise), reference: r.reference,
      status: r.status as PaymentRequestStatus, createdAt: r.createdAt.toISOString(), closedAt: r.closedAt?.toISOString() ?? null, payText: r.payText,
    }));
  }

  async list(businessId: string, rawQuery: unknown): Promise<{ requests: PaymentRequest[] }> {
    const { status } = parseWithZod(ListPaymentRequestsSchema, rawQuery);
    const rows = await this.db.withTenant(businessId, (tx) => this.rowsInTx(tx, businessId, { status }));
    return { requests: rows.map(({ payText: _, ...request }) => request) };
  }

  private async withQrInTx(tx: DbTransaction, businessId: string, id: string): Promise<PaymentRequestWithQr> {
    const [row] = await this.rowsInTx(tx, businessId, { id });
    if (!row) throw notFound('This QR payment was not found');
    const { payText, ...request } = row;
    const upi = await this.upiInTx(tx, businessId);
    const usable = request.status === 'WAITING' && upi?.checkedAt && readUpiText(payText)?.upiId === upi.upiId;
    return { ...request, qr: usable ? await qrPicture(payText) : null };
  }

  async get(businessId: string, id: string): Promise<PaymentRequestWithQr> {
    return this.db.withTenant(businessId, (tx) => this.withQrInTx(tx, businessId, id));
  }

  /** Closes one, and with it what the customer said about it. The customer must be locked. */
  async closeInTx(tx: DbTransaction, by: Actor | PageCaller, row: Row, status: Exclude<PaymentRequestStatus, 'WAITING' | 'SAID_PAID'>, receiptDocumentId: string | null = null) {
    await tx
      .update(paymentRequests)
      .set({ status, receiptDocumentId, closedAt: new Date() })
      .where(and(eq(paymentRequests.businessId, row.businessId), eq(paymentRequests.id, row.id)));
    await this.audit.record(tx, {
      businessId: row.businessId, ...whoDid(by), action: `PAYMENT_REQUEST_${status}`, entityType: 'payment_request',
      entityId: row.id, correlationId: by.correlationId, metadata: { customerId: row.customerId, from: row.status, receiptDocumentId },
    });
    if ('linkId' in by || status === 'REPLACED') return;
    const [answer] = await tx
      .select()
      .from(customerAnswers)
      .where(
        and(
          eq(customerAnswers.businessId, row.businessId), eq(customerAnswers.paymentRequestId, row.id),
          // Money called not received may come after all.
          inArray(customerAnswers.status, status === 'ARRIVED' ? ['WAITING', 'NOT_RECEIVED'] : ['WAITING']),
        ),
      );
    if (answer) await settleAnswerInTx(tx, this.audit, by, answer, status === 'CANCELLED' ? 'ALREADY_RECORDED' : status, receiptDocumentId);
  }

  /** The customer says they paid by this QR. Nobody has looked yet, so nothing is recorded. */
  async saidPaidInTx(tx: DbTransaction, by: PageCaller, id: string, customerId: string): Promise<Row> {
    const row = await this.lockInTx(tx, by.businessId, id);
    if (row.customerId !== customerId) throw notFound('This QR payment was not found');
    if (row.status === 'SAID_PAID') return row;
    if (row.status === 'ARRIVED') throw conflict('The shop has already recorded this payment');
    if (row.status === 'NOT_RECEIVED') throw conflict('The shop has checked this payment and did not find it. Please speak to the shop');
    await tx
      .update(paymentRequests)
      .set({ status: 'SAID_PAID', closedAt: null })
      .where(and(eq(paymentRequests.businessId, by.businessId), eq(paymentRequests.id, id)));
    await this.audit.record(tx, {
      businessId: by.businessId, ...whoDid(by), action: 'PAYMENT_REQUEST_SAID_PAID', entityType: 'payment_request', entityId: id,
      correlationId: by.correlationId, metadata: { customerId, from: row.status, linkId: by.linkId },
    });
    return row;
  }

  async lockInTx(tx: DbTransaction, businessId: string, id: string): Promise<Row> {
    const [found] = await tx
      .select({ customerId: paymentRequests.customerId })
      .from(paymentRequests)
      .where(and(eq(paymentRequests.businessId, businessId), eq(paymentRequests.id, id)));
    if (!found) throw notFound('This QR payment was not found');
    // The customer first, always, so making one and closing one never wait for each other.
    await this.customerInTx(tx, businessId, found.customerId);
    const [row] = await tx
      .select()
      .from(paymentRequests)
      .where(and(eq(paymentRequests.businessId, businessId), eq(paymentRequests.id, id)))
      .for('update');
    return row!;
  }

  /** The money did not come, or it is no longer wanted. What they owe stays the same. */
  async close(actor: Actor, id: string, rawBody: unknown): Promise<PaymentRequestWithQr> {
    const { as } = parseWithZod(ClosePaymentRequestSchema, rawBody);
    return this.db.withTenant(actor.businessId, async (tx) => {
      const row = await this.lockInTx(tx, actor.businessId, id);
      if (row.status !== as) {
        if (row.status === 'ARRIVED') throw conflict('The money for this QR is already recorded');
        if (row.status === 'SAID_PAID' && as === 'CANCELLED') throw conflict('The customer says they paid this. Say whether the money came');
        if (!isToCheck(row.status as PaymentRequestStatus)) throw conflict('This QR payment is already closed');
        await this.closeInTx(tx, actor, row, as);
      }
      return this.withQrInTx(tx, actor.businessId, id);
    });
  }

  /** Holds a request while its money is recorded. It may have been replaced or cancelled: the money came all the same. */
  async lockForMoneyInTx(tx: DbTransaction, businessId: string, id: string, customerId: string): Promise<Row> {
    const row = await this.lockInTx(tx, businessId, id);
    if (row.customerId !== customerId) throw invalid('This QR was made for another customer');
    if (!canStillArrive(row.status as PaymentRequestStatus)) throw conflict('The money for this QR is already recorded');
    return row;
  }

  arrivedInTx(tx: DbTransaction, actor: Actor, row: Row, receiptDocumentId: string): Promise<void> {
    return this.closeInTx(tx, actor, row, 'ARRIVED', receiptDocumentId);
  }
}
