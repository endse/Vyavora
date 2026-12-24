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
import { CreateAttachmentBase64Schema } from '@vyavora/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { documentAttachments } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_PREFIXES = ['image/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
]);

function classifyKind(mimeType: string, fileName: string): 'image' | 'pdf' | 'document' {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) return 'pdf';
  return 'document';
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

  private validateMimeAndSize(mimeType: string, sizeBytes: number): void {
    const normalized = mimeType.toLowerCase().trim();
    const okMime =
      ALLOWED_MIME_PREFIXES.some((p) => normalized.startsWith(p)) ||
      ALLOWED_EXACT_MIMES.has(normalized);
    if (!okMime) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        `Unsupported file type: ${mimeType}`,
      );
    }
    if (sizeBytes <= 0 || sizeBytes > MAX_ATTACHMENT_BYTES) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        `Attachment size must be between 1 byte and ${MAX_ATTACHMENT_BYTES} bytes`,
      );
    }
  }

  async uploadBase64(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(CreateAttachmentBase64Schema, rawBody);
    const buffer = Buffer.from(dto.contentBase64, 'base64');
    return this.storeBuffer(businessId, actorId, correlationId, {
      entityType: dto.entityType,
      entityId: dto.entityId,
      fileName: dto.fileName,
      mimeType: dto.mimeType,
      buffer,
    });
  }

  async storeBuffer(
    businessId: string,
    actorId: string,
    correlationId: string,
    input: {
      entityType: 'SALE' | 'SUPPLIER_BILL' | 'EXPENSE' | 'GRN';
      entityId: string;
      fileName: string;
      mimeType: string;
      buffer: Buffer;
    },
  ) {
    this.validateMimeAndSize(input.mimeType, input.buffer.length);
    await this.ensureBucket();

    const attachmentId = crypto.randomUUID();
    const safeName = sanitizeFileName(input.fileName);
    const storageKey = `${businessId}/${input.entityType.toLowerCase()}/${input.entityId}/${attachmentId}-${safeName}`;
    const sha256Hex = crypto.createHash('sha256').update(input.buffer).digest('hex');
    const kind = classifyKind(input.mimeType, input.fileName);

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: input.buffer,
        ContentType: input.mimeType,
        Metadata: { sha256: sha256Hex, businessId },
      }),
    );

    const row = await this.db.withTenant(businessId, async (tx) => {
      const [inserted] = await tx
        .insert(documentAttachments)
        .values({
          id: attachmentId,
          businessId,
          entityType: input.entityType,
          entityId: input.entityId,
          fileName: input.fileName,
          mimeType: input.mimeType,
          kind,
          sizeBytes: input.buffer.length,
          storageBucket: this.bucket,
          storageKey,
          sha256Hex,
          uploadedByActorId: actorId,
        })
        .returning();

      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'ATTACHMENT_UPLOADED',
        entityType: 'document_attachment',
        entityId: attachmentId,
        correlationId,
        metadata: {
          parentEntityType: input.entityType,
          parentEntityId: input.entityId,
          mimeType: input.mimeType,
          sizeBytes: input.buffer.length,
          sha256Hex,
        },
      });
      return inserted!;
    });

    const downloadUrl = await this.presignDownload(row.storageBucket, row.storageKey);
    return {
      id: row.id,
      entityType: row.entityType,
      entityId: row.entityId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      kind: row.kind,
      sizeBytes: row.sizeBytes,
      sha256Hex: row.sha256Hex,
      downloadUrl,
      createdAt: row.createdAt,
    };
  }

  async listByEntity(businessId: string, entityType?: string, entityId?: string) {
    const rows = await this.db.withTenant(businessId, async (tx) => {
      const conditions = [eq(documentAttachments.businessId, businessId)];
      if (entityType) conditions.push(eq(documentAttachments.entityType, entityType));
      if (entityId) conditions.push(eq(documentAttachments.entityId, entityId));
      return tx
        .select()
        .from(documentAttachments)
        .where(and(...conditions))
        .orderBy(desc(documentAttachments.createdAt))
        .limit(100);
    });

    const attachments = await Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        entityType: r.entityType,
        entityId: r.entityId,
        fileName: r.fileName,
        mimeType: r.mimeType,
        kind: r.kind,
        sizeBytes: r.sizeBytes,
        sha256Hex: r.sha256Hex,
        downloadUrl: await this.presignDownload(r.storageBucket, r.storageKey),
        createdAt: r.createdAt,
      })),
    );
    return { attachments };
  }

  async getContent(businessId: string, attachmentId: string) {
    const row = await this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, businessId),
            eq(documentAttachments.id, attachmentId),
          ),
        )
        .limit(1);
      return found[0];
    });
    if (!row) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Attachment not found');
    }
    const obj = await this.client.send(
      new GetObjectCommand({ Bucket: row.storageBucket, Key: row.storageKey }),
    );
    const bytes = await obj.Body!.transformToByteArray();
    return {
      fileName: row.fileName,
      mimeType: row.mimeType,
      buffer: Buffer.from(bytes),
    };
  }

  async deleteAttachment(
    businessId: string,
    attachmentId: string,
    actorId: string,
    correlationId: string,
  ) {
    const deleted = await this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, businessId),
            eq(documentAttachments.id, attachmentId),
          ),
        )
        .limit(1);
      const row = found[0];
      if (!row) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Attachment not found');
      }
      await tx
        .delete(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, businessId),
            eq(documentAttachments.id, attachmentId),
          ),
        );
      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'ATTACHMENT_DELETED',
        entityType: 'document_attachment',
        entityId: attachmentId,
        correlationId,
        metadata: { storageKey: row.storageKey },
      });
      return row;
    });

    await this.client.send(
      new DeleteObjectCommand({ Bucket: deleted.storageBucket, Key: deleted.storageKey }),
    );
    return { id: attachmentId, deleted: true };
  }

  private async presignDownload(bucket: string, key: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: 900 },
    );
  }
}
