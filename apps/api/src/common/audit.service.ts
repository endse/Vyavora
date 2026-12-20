import { Injectable } from '@nestjs/common';
import type { DbTransaction } from '../database/database.service';
import { auditEvents } from '../database/schema';

export interface AuditEventInput {
  businessId: string;
  actorType: 'USER' | 'AGENT' | 'SYSTEM' | 'WEBHOOK';
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  source?: string;
  correlationId: string;
  causationId?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  /**
   * Appends an immutable audit record within the caller's tenant-scoped transaction.
   */
  async record(tx: DbTransaction, event: AuditEventInput): Promise<void> {
    await tx.insert(auditEvents).values({
      businessId: event.businessId,
      actorType: event.actorType,
      actorId: event.actorId ?? null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      source: event.source ?? 'api',
      correlationId: event.correlationId,
      causationId: event.causationId ?? null,
      metadataJson: event.metadata ?? {},
    });
  }
}
