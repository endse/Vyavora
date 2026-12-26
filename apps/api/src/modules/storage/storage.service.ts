import crypto from 'node:crypto';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AttachmentEntityTypeSchema,
  CreateAttachmentBase64Schema,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_DOCUMENT,
  MAX_PROOFS,
  PROOF_MIME_TYPES,
  UploadAttachmentSchema,
  type AttachmentEntityType,
} from '@vyavora/contracts';
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { documentAttachments } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { sniffFileType } from './file-type';

type Attachment = typeof documentAttachments.$inferSelect;

/** Files are as private as the document they belong to. */
const DOCUMENTS: Record<AttachmentEntityType, { table: string; read: string; write: string }> = {
  SALE: { table: 'sales', read: 'commerce.sales.read', write: 'commerce.sales.write' },
  PHOTO_BILL: { table: 'photo_bills', read: 'commerce.sales.read', write: 'commerce.sales.write' },
  SUPPLIER_BILL: { table: 'supplier_bills', read: 'commerce.procurement.read', write: 'commerce.procurement.write' },
  GRN: { table: 'goods_receipts', read: 'commerce.procurement.read', write: 'commerce.procurement.write' },
  EXPENSE: { table: 'expenses', read: 'commerce.expenses.read', write: 'commerce.expenses.write' },
  PAYMENT_CLAIM: { table: 'customer_answers', read: 'accounting.reports.read', write: 'accounting.subledger.write' },
};

export interface FileCaller {
  businessId: string;
  actorId: string;
  permissions: readonly string[];
  correlationId: string;
}

const notFound = (message: string) => new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, message);
const badFile = (message: string) => new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message);

function requireAccess(caller: FileCaller, entityType: string, how: 'read' | 'write') {
  const needed = DOCUMENTS[entityType as AttachmentEntityType][how];
  if (!caller.permissions.includes(needed)) {
    throw new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, `Missing required permissions: ${needed}`, {
      details: { missing: [needed] },
    });
  }
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
}

@Injectable()
export class StorageService {
  private readonly bucket: string;
  private readonly client: S3Client;
  private bucketEnsured = false;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {
    const endpoint = process.env['S3_ENDPOINT'] ?? 'http://127.0.0.1:9000';
    const region = process.env['S3_REGION'] ?? 'us-east-1';
    const accessKeyId =
      process.env['S3_ACCESS_KEY'] ?? process.env['RUSTFS_ACCESS_KEY'] ?? 'vyavora_rustfs_key';
    const secretAccessKey =
      process.env['S3_SECRET_KEY'] ??
      process.env['RUSTFS_SECRET_KEY'] ??
      'vyavora_rustfs_secret_dev';
    this.bucket = process.env['S3_BUCKET'] ?? 'vyavora-attachments';

    this.client = new S3Client({
      endpoint,
      region,
      forcePathStyle: (process.env['S3_FORCE_PATH_STYLE'] ?? 'true') !== 'false',
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  private async ensureBucket(): Promise<void> {
    if (this.bucketEnsured) return;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      this.bucketEnsured = true;
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.bucketEnsured = true;
    }
  }

  async uploadBase64(caller: FileCaller, rawBody: unknown) {
    const dto = parseWithZod(CreateAttachmentBase64Schema, rawBody);
    return this.store(caller, { ...dto, bytes: Buffer.from(dto.contentBase64, 'base64') });
  }

  async uploadFile(caller: FileCaller, rawFields: unknown, file: { fileName: string; bytes: Buffer }) {
    const fields = parseWithZod(UploadAttachmentSchema, rawFields);
    return this.store(caller, { ...fields, ...file });
  }

  /**
   * Checks that the document is this shop's and can take one more file, and holds it until the
   * transaction ends. Gives back the file already there when the same one is sent twice.
   */
  private async openDocumentInTx(
    tx: DbTransaction,
    businessId: string,
    entityType: AttachmentEntityType,
    entityId: string,
    sha256Hex: string,
    most = MAX_ATTACHMENTS_PER_DOCUMENT,
  ): Promise<Attachment | null> {
    const status = entityType === 'PHOTO_BILL' ? sql`status` : sql`NULL`;
    const found = await tx.execute(sql`
      SELECT ${status} AS status FROM ${sql.identifier(DOCUMENTS[entityType].table)}
      WHERE business_id = ${businessId} AND id = ${entityId} FOR NO KEY UPDATE
    `);
    const document = found.rows[0] as { status: string | null } | undefined;
    if (!document) throw notFound('The bill or document for this file was not found');
    if (document.status && document.status !== 'PENDING') {
      throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'This photo bill is already finished. Add the file to the saved bill instead');
    }
    const files = await tx
      .select()
      .from(documentAttachments)
      .where(
        and(
          eq(documentAttachments.businessId, businessId),
          eq(documentAttachments.entityType, entityType),
          eq(documentAttachments.entityId, entityId),
          isNull(documentAttachments.removedAt),
        ),
      );
    const same = files.find((f) => f.sha256Hex === sha256Hex);
    if (same) return same;
    if (files.length >= most) {
      throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, entityType === 'PAYMENT_CLAIM' ? `Up to ${most} photos can be added` : `A bill can have up to ${most} files`);
    }
    return null;
  }

  private async store(
    caller: FileCaller,
    input: { entityType: AttachmentEntityType; entityId: string; fileName: string; bytes: Buffer },
  ) {
    requireAccess(caller, input.entityType, 'write');
    return this.serialize(await this.keep(caller, input));
  }

  /** A photo a customer adds on the payment page as proof. The page can add one but never show it back. */
  async addProof(by: { businessId: string; linkId: string; correlationId: string }, answerId: string, file: { fileName: string; bytes: Buffer }): Promise<void> {
    await this.keep(by, { entityType: 'PAYMENT_CLAIM', entityId: answerId, ...file });
  }

  private async keep(
    by: { businessId: string; correlationId: string } & ({ actorId: string } | { linkId: string }),
    input: { entityType: AttachmentEntityType; entityId: string; fileName: string; bytes: Buffer },
  ): Promise<Attachment> {
    const { businessId, correlationId } = by;
    const [actorId, linkId] = 'linkId' in by ? [null, by.linkId] : [by.actorId, null];
    const most = linkId ? MAX_PROOFS : MAX_ATTACHMENTS_PER_DOCUMENT;
    const { entityType, entityId, bytes } = input;
    if (bytes.length === 0) throw badFile('The file is empty');
    if (bytes.length > MAX_ATTACHMENT_BYTES) throw badFile('The file is larger than 10 MB');
    const mimeType = sniffFileType(bytes);
    if (linkId && !(PROOF_MIME_TYPES as readonly unknown[]).includes(mimeType)) throw badFile('Only JPEG, PNG and WebP photos can be added');
    if (!mimeType) throw badFile('Only JPEG, PNG and WebP photos and PDF files can be added');
    const fileName = input.fileName.trim().slice(0, 240) || 'file';
    const sha256Hex = crypto.createHash('sha256').update(bytes).digest('hex');

    // Asked before storing, so a refused file is never written, and again below under the lock.
    const present = await this.db.withTenant(businessId, (tx) =>
      this.openDocumentInTx(tx, businessId, entityType, entityId, sha256Hex, most),
    );
    if (present) return present;

    await this.ensureBucket();
    const id = crypto.randomUUID();
    const storageKey = `${businessId}/${entityType.toLowerCase()}/${entityId}/${id}-${sanitizeFileName(fileName)}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: bytes,
        ContentType: mimeType,
        Metadata: { sha256: sha256Hex, businessId },
      }),
    );

    try {
      const row = await this.db.withTenant(businessId, async (tx) => {
        const twin = await this.openDocumentInTx(tx, businessId, entityType, entityId, sha256Hex, most);
        if (twin) return twin;
        const [inserted] = await tx
          .insert(documentAttachments)
          .values({
            id,
            businessId,
            entityType,
            entityId,
            fileName,
            mimeType,
            kind: mimeType === 'application/pdf' ? 'pdf' : 'image',
            sizeBytes: bytes.length,
            storageBucket: this.bucket,
            storageKey,
            sha256Hex,
            uploadedByActorId: actorId,
            uploadedByLinkId: linkId,
          })
          .returning();
        await this.audit.record(tx, {
          businessId,
          actorType: linkId ? 'SYSTEM' : 'USER',
          actorId,
          ...(linkId ? { source: 'payment_page' } : {}),
          action: 'ATTACHMENT_UPLOADED',
          entityType: 'document_attachment',
          entityId: id,
          correlationId,
          metadata: { parentEntityType: entityType, parentEntityId: entityId, mimeType, sizeBytes: bytes.length, sha256Hex },
        });
        return inserted!;
      });
      if (row.id !== id) await this.dropUnused(storageKey);
      return row;
    } catch (error) {
      // A 4xx means nothing was recorded. After any other failure it may have been, so the file stays.
      if (error instanceof ApiException) await this.dropUnused(storageKey);
      throw error;
    }
  }

  /** Clears a stored file that no record points to. Leaving one behind does no harm. */
  private async dropUnused(storageKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey })).catch(() => {});
  }

  async listByEntity(caller: FileCaller, rawType?: string, entityId?: string) {
    const readable = AttachmentEntityTypeSchema.options.filter((t) => caller.permissions.includes(DOCUMENTS[t].read));
    const entityType = rawType ? parseWithZod(AttachmentEntityTypeSchema, rawType) : undefined;
    if (entityType) requireAccess(caller, entityType, 'read');
    if (readable.length === 0) return { attachments: [] };
    const rows = await this.db.withTenant(caller.businessId, (tx) =>
      tx
        .select()
        .from(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, caller.businessId),
            isNull(documentAttachments.removedAt),
            entityType ? eq(documentAttachments.entityType, entityType) : inArray(documentAttachments.entityType, readable),
            entityId ? eq(documentAttachments.entityId, entityId) : undefined,
          ),
        )
        .orderBy(desc(documentAttachments.createdAt))
        .limit(100),
    );
    return { attachments: await Promise.all(rows.map((r) => this.serialize(r))) };
  }

  async getContent(caller: FileCaller, attachmentId: string) {
    const [row] = await this.db.withTenant(caller.businessId, (tx) =>
      tx
        .select()
        .from(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, caller.businessId),
            eq(documentAttachments.id, attachmentId),
            isNull(documentAttachments.removedAt),
          ),
        ),
    );
    if (!row) throw notFound('File not found');
    requireAccess(caller, row.entityType, 'read');
    const obj = await this.client.send(new GetObjectCommand({ Bucket: row.storageBucket, Key: row.storageKey }));
    return { fileName: row.fileName, mimeType: row.mimeType, buffer: Buffer.from(await obj.Body!.transformToByteArray()) };
  }

  /** Hides the file. It stays in storage, with who removed it and when, because bills are evidence. */
  async remove(caller: FileCaller, attachmentId: string) {
    await this.setRemoved(caller, attachmentId, true);
    return { id: attachmentId, removed: true };
  }

  /** Brings a removed file back. */
  async restore(caller: FileCaller, attachmentId: string) {
    return this.serialize(await this.setRemoved(caller, attachmentId, false));
  }

  private async setRemoved(caller: FileCaller, attachmentId: string, removed: boolean): Promise<Attachment> {
    const { businessId, actorId, correlationId } = caller;
    return this.db.withTenant(businessId, async (tx) => {
      const mine = and(
        eq(documentAttachments.businessId, businessId),
        eq(documentAttachments.id, attachmentId),
        removed ? isNull(documentAttachments.removedAt) : isNotNull(documentAttachments.removedAt),
      );
      const [row] = await tx.select().from(documentAttachments).where(mine);
      if (!row) throw notFound('File not found');
      requireAccess(caller, row.entityType, 'write');
      if (!removed) {
        const twin = await this.openDocumentInTx(
          tx, businessId, row.entityType as AttachmentEntityType, row.entityId, row.sha256Hex,
        );
        if (twin) return twin;
      }
      const [changed] = await tx
        .update(documentAttachments)
        .set({ removedAt: removed ? new Date() : null, removedByActorId: removed ? actorId : null })
        .where(mine)
        .returning();
      if (!changed) throw notFound('File not found');
      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: removed ? 'ATTACHMENT_REMOVED' : 'ATTACHMENT_RESTORED',
        entityType: 'document_attachment',
        entityId: attachmentId,
        correlationId,
        metadata: { parentEntityType: row.entityType, parentEntityId: row.entityId, sha256Hex: row.sha256Hex },
      });
      return changed;
    });
  }

  private async serialize(row: Attachment) {
    return {
      id: row.id,
      entityType: row.entityType,
      entityId: row.entityId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      kind: row.kind,
      sizeBytes: row.sizeBytes,
      sha256Hex: row.sha256Hex,
      downloadUrl: await this.presignDownload(row.storageBucket, row.storageKey),
      createdAt: row.createdAt,
    };
  }

  private async presignDownload(bucket: string, key: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: 900 },
    );
  }
}
