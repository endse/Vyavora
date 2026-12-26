import { Inject, Injectable } from '@nestjs/common';
import {
  ListAnswersSchema,
  SettleAnswerSchema,
  settleWaysFor,
  type AnswerKind,
  type AnswerStatus,
  type AnswerToCheck,
  type CustomerAnswer,
  type PaidWay,
  type SettleWay,
} from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { customerAnswers } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CollectionsService } from '../commerce/collections.service';
import { conflict, invalid, notFound } from '../commerce/commerce-errors';
import { settleAnswerInTx, type ShopActor } from '../commerce/customer-answers';
import { PaymentRequestsService } from '../commerce/payment-requests.service';
import { unpaidBillsInTx } from '../commerce/unpaid-bills.service';
import { StorageService, type FileCaller } from '../storage/storage.service';

interface AnswerRecord {
  id: string;
  customerId: string;
  customerNumber: number;
  customerName: string;
  kind: AnswerKind;
  status: AnswerStatus;
  amount: string | null;
  paymentRequestId: string | null;
  paidOn: string | null;
  paidHow: PaidWay | null;
  upiReference: string | null;
  note: string | null;
  proofCount: number;
  numberUsedBefore: boolean;
  fileUsedBefore: boolean;
  createdAt: string | Date;
  settledAt: string | Date | null;
  receiptNumber: string | null;
}

/** What customers said on the payment page, for the owner to settle. Settling never records money. */
@Injectable()
export class AnswersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(PaymentRequestsService) private readonly requests: PaymentRequestsService,
    @Inject(StorageService) private readonly storage: StorageService,
  ) {}

  async rowsInTx(tx: DbTransaction, businessId: string, where: { id?: string; status?: AnswerStatus | undefined; customerId?: string | undefined }): Promise<CustomerAnswer[]> {
    const res = await tx.execute(sql`
      SELECT a.id, a.customer_id AS "customerId", c.customer_number AS "customerNumber", c.display_name AS "customerName", a.kind, a.status,
        a.amount_paise::text AS amount, a.payment_request_id AS "paymentRequestId", a.paid_on::text AS "paidOn", a.paid_how AS "paidHow",
        a.upi_reference AS "upiReference", a.note, a.created_at AS "createdAt", a.settled_at AS "settledAt", r.doc_number AS "receiptNumber",
        (SELECT COUNT(*)::int FROM document_attachments f WHERE f.business_id = a.business_id AND f.entity_type = 'PAYMENT_CLAIM'
          AND f.entity_id = a.id AND f.removed_at IS NULL) AS "proofCount",
        EXISTS (SELECT 1 FROM customer_answers o WHERE o.business_id = a.business_id AND o.upi_reference = a.upi_reference
          AND o.id <> a.id AND o.created_at < a.created_at) AS "numberUsedBefore",
        EXISTS (SELECT 1 FROM document_attachments f JOIN document_attachments o ON o.business_id = f.business_id
          AND o.entity_type = 'PAYMENT_CLAIM' AND o.sha256_hex = f.sha256_hex AND o.entity_id <> f.entity_id AND o.created_at < f.created_at
          WHERE f.business_id = a.business_id AND f.entity_type = 'PAYMENT_CLAIM' AND f.entity_id = a.id AND f.removed_at IS NULL) AS "fileUsedBefore"
      FROM customer_answers a
      JOIN business_customers c ON c.business_id = a.business_id AND c.id = a.customer_id
      LEFT JOIN subledger_documents r ON r.business_id = a.business_id AND r.id = a.receipt_document_id
      WHERE a.business_id = ${businessId}
        ${where.id ? sql`AND a.id = ${where.id}` : sql``}
        ${where.status ? sql`AND a.status = ${where.status}` : sql``}
        ${where.customerId ? sql`AND a.customer_id = ${where.customerId}` : sql``}
      ORDER BY (a.status = 'WAITING') DESC, CASE WHEN a.status = 'WAITING' THEN a.created_at END, a.created_at DESC, a.id
      LIMIT 200
    `);
    return (res.rows as unknown as AnswerRecord[]).map(({ amount, createdAt, settledAt, ...r }) => ({
      ...r, amountPaise: amount === null ? null : Number(amount), createdAt: new Date(createdAt).toISOString(),
      settledAt: settledAt && new Date(settledAt).toISOString(),
    }));
  }

  async list(businessId: string, rawQuery: unknown): Promise<{ answers: CustomerAnswer[] }> {
    const where = parseWithZod(ListAnswersSchema, rawQuery);
    return { answers: await this.db.withTenant(businessId, (tx) => this.rowsInTx(tx, businessId, where)) };
  }

  async get(caller: FileCaller, id: string): Promise<AnswerToCheck> {
    const { businessId } = caller;
    const found = await this.db.withTenant(businessId, async (tx) => {
      const [answer] = await this.rowsInTx(tx, businessId, { id });
      if (!answer) throw notFound('This answer was not found');
      const { customerId } = answer;
      const unpaid = await unpaidBillsInTx(tx, businessId, customerId);
      const promise = (await this.collections.promisesInTx(tx, businessId, getCurrentIstDateString(), customerId)).get(customerId);
      const told = await tx.execute(sql`
        SELECT 1 FROM customer_messages WHERE business_id = ${businessId} AND answer_id = ${id} AND status NOT IN ('FAILED', 'SKIPPED') LIMIT 1
      `);
      return {
        ...answer, duePaise: unpaid.duePaise, promisedOn: promise?.promisedOn ?? null, told: told.rows.length > 0,
        unpaidBills: unpaid.lines.map(({ saleId, title, date, duePaise }) => ({ saleId, title, date, duePaise })),
      };
    });
    const { attachments } = await this.storage.listByEntity(caller, 'PAYMENT_CLAIM', id);
    return { ...found, proofs: attachments.map(({ id: fileId, fileName, mimeType, downloadUrl }) => ({ id: fileId, fileName, mimeType, downloadUrl })) };
  }

  /** What settling one would close, or why it cannot be. */
  async check(caller: FileCaller, id: string, as: SettleWay): Promise<AnswerToCheck> {
    const answer = await this.get(caller, id);
    refuse(answer, as);
    return answer;
  }

  /** The money did not come, or is already in the books, or the amount was put right or kept. */
  async settle(actor: ShopActor, caller: FileCaller, id: string, rawBody: unknown): Promise<AnswerToCheck> {
    const { as } = parseWithZod(SettleAnswerSchema, rawBody);
    const { businessId } = actor;
    await this.db.withTenant(businessId, async (tx) => {
      const of = and(eq(customerAnswers.businessId, businessId), eq(customerAnswers.id, id));
      const [found] = await tx.select({ customerId: customerAnswers.customerId }).from(customerAnswers).where(of);
      if (!found) throw notFound('This answer was not found');
      // The customer first, always, as everywhere else that settles an answer.
      await this.collections.customerInTx(tx, businessId, found.customerId, true);
      const [answer] = await tx.select().from(customerAnswers).where(of).for('update');
      if (answer!.status === as) return;
      refuse({ kind: answer!.kind as AnswerKind, status: answer!.status as AnswerStatus }, as);
      if (answer!.paymentRequestId) {
        // Its QR is closed with it, and closing the QR settles the answer.
        const request = await this.requests.lockInTx(tx, businessId, answer!.paymentRequestId);
        await this.requests.closeInTx(tx, actor, request, as === 'NOT_RECEIVED' ? 'NOT_RECEIVED' : 'CANCELLED');
      } else {
        await settleAnswerInTx(tx, this.audit, actor, answer!, as);
      }
    });
    return this.get(caller, id);
  }
}

function refuse({ kind, status }: Pick<CustomerAnswer, 'kind' | 'status'>, as: SettleWay) {
  if (!settleWaysFor(kind).includes(as)) throw invalid('This answer cannot be settled that way');
  if (status !== 'WAITING') throw conflict('This answer is already settled');
}
