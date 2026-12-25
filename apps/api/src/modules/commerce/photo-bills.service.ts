import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreatePhotoBillSchema,
  PhotoBillStatusSchema,
  UpdatePhotoBillSchema,
  type PhotoBill,
  type PhotoBillStatus,
} from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { buildCursorPage, decodeCursor, parsePageLimit } from '../../common/pagination';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businessCustomers, photoBills } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';

const notFound = (message: string) => new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, message);

/** Paper bills photographed now and typed in later. Until then they change no stock, tax or money owed. */
@Injectable()
export class PhotoBillsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async create(businessId: string, actorId: string, correlationId: string, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(CreatePhotoBillSchema, rawBody);
    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'photo-bill.create', body: dto },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        if (dto.customerId) await this.requireCustomerInTx(tx, businessId, dto.customerId);
        const [row] = await tx
          .insert(photoBills)
          .values({ ...dto, businessId, createdByActorId: actorId })
          .returning({ id: photoBills.id });
        await this.record(tx, businessId, actorId, correlationId, row!.id, 'PHOTO_BILL_ADDED');
        return this.getInTx(tx, businessId, row!.id);
      },
    });
    return res.response;
  }

  async list(businessId: string, query: { status?: string; limit?: string; cursor?: string }) {
    const status = parseWithZod(PhotoBillStatusSchema, query.status || 'PENDING');
    const limit = parsePageLimit(query.limit);
    const after = decodeCursor(query.cursor);
    const rows = await this.db.withTenant(businessId, (tx) =>
      this.selectInTx(
        tx,
        sql`p.business_id = ${businessId} AND p.status = ${status}
          ${after ? sql`AND (p.created_at, p.id) < (${after.createdAt}::timestamptz, ${after.id}::uuid)` : sql``}`,
        limit + 1,
      ),
    );
    const { pageRows, pagination } = buildCursorPage(rows, limit);
    return { items: pageRows, pagination };
  }

  async get(businessId: string, photoBillId: string) {
    return this.db.withTenant(businessId, (tx) => this.getInTx(tx, businessId, photoBillId));
  }

  async update(businessId: string, actorId: string, correlationId: string, photoBillId: string, rawBody: unknown) {
    const dto = parseWithZod(UpdatePhotoBillSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      await this.requireStatusInTx(tx, businessId, photoBillId, 'PENDING');
      if (dto.customerId) await this.requireCustomerInTx(tx, businessId, dto.customerId);
      await tx
        .update(photoBills)
        .set({ ...dto, updatedAt: new Date() })
        .where(and(eq(photoBills.businessId, businessId), eq(photoBills.id, photoBillId)));
      await this.record(tx, businessId, actorId, correlationId, photoBillId, 'PHOTO_BILL_UPDATED', { changed: Object.keys(dto) });
      return this.getInTx(tx, businessId, photoBillId);
    });
  }

  /** Takes a bill off the list, or puts it back. Its photos are kept either way. */
  async setDiscarded(businessId: string, actorId: string, correlationId: string, photoBillId: string, discarded: boolean) {
    return this.db.withTenant(businessId, async (tx) => {
      await this.requireStatusInTx(tx, businessId, photoBillId, discarded ? 'PENDING' : 'DISCARDED');
      await tx
        .update(photoBills)
        .set({ status: discarded ? 'DISCARDED' : 'PENDING', updatedAt: new Date() })
        .where(and(eq(photoBills.businessId, businessId), eq(photoBills.id, photoBillId)));
      await this.record(tx, businessId, actorId, correlationId, photoBillId, discarded ? 'PHOTO_BILL_DISCARDED' : 'PHOTO_BILL_RESTORED');
      return this.getInTx(tx, businessId, photoBillId);
    });
  }

  private async requireStatusInTx(tx: DbTransaction, businessId: string, photoBillId: string, needed: PhotoBillStatus) {
    const [row] = await tx
      .select()
      .from(photoBills)
      .where(and(eq(photoBills.businessId, businessId), eq(photoBills.id, photoBillId)))
      .for('update');
    if (!row) throw notFound('Photo bill not found');
    if (row.status !== needed) {
      throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, `This photo bill is ${row.status.toLowerCase()}`, {
        details: { status: row.status, saleId: row.saleId },
      });
    }
  }

  private async requireCustomerInTx(tx: DbTransaction, businessId: string, customerId: string) {
    const [found] = await tx
      .select({ id: businessCustomers.id })
      .from(businessCustomers)
      .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)));
    if (!found) throw notFound('Customer not found');
  }

  private record(
    tx: DbTransaction, businessId: string, actorId: string, correlationId: string, photoBillId: string,
    action: string, metadata: Record<string, unknown> = {},
  ) {
    return this.audit.record(tx, {
      businessId, actorType: 'USER', actorId, action, entityType: 'photo_bill', entityId: photoBillId, correlationId, metadata,
    });
  }

  private async getInTx(tx: DbTransaction, businessId: string, photoBillId: string): Promise<PhotoBill> {
    const [bill] = await this.selectInTx(tx, sql`p.business_id = ${businessId} AND p.id = ${photoBillId}`, 1);
    if (!bill) throw notFound('Photo bill not found');
    return bill;
  }

  private async selectInTx(tx: DbTransaction, where: ReturnType<typeof sql>, limit: number): Promise<PhotoBill[]> {
    const res = await tx.execute(sql`
      SELECT p.id, p.status, p.customer_id AS "customerId", c.display_name AS "customerName",
        p.bill_date::text AS "billDate", p.paper_bill_number AS "paperBillNumber", p.note, p.sale_id AS "saleId",
        (SELECT COUNT(*)::int FROM document_attachments a
          WHERE a.business_id = p.business_id AND a.removed_at IS NULL
            AND ((a.entity_type = 'PHOTO_BILL' AND a.entity_id = p.id) OR (a.entity_type = 'SALE' AND a.entity_id = p.sale_id))
        ) AS "fileCount",
        to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
      FROM photo_bills p
      LEFT JOIN business_customers c ON c.business_id = p.business_id AND c.id = p.customer_id
      WHERE ${where}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ${limit}
    `);
    return res.rows as unknown as PhotoBill[];
  }
}
