import { Injectable } from '@nestjs/common';
import type { DbTransaction } from '../database/database.service';
import { outboxEvents } from '../database/schema';

export interface OutboxDomainEventInput {
  eventId: string;
  eventType: string;
  occurredAt: string;
  businessId: string;
  actor: {
    type: string;
    id: string;
  };
  aggregate: {
    type: string;
    id: string;
    version: number;
  };
  correlationId: string;
  causationId?: string;
  data: Record<string, unknown>;
}

@Injectable()
export class OutboxService {
  /**
   * Enqueues a domain event inside the caller's PostgreSQL transaction.
   * Guarantees zero orphan events on rollback (transactional outbox pattern).
   */
  async enqueue(tx: DbTransaction, event: OutboxDomainEventInput): Promise<void> {
    await tx.insert(outboxEvents).values({
      id: event.eventId,
      businessId: event.businessId,
      eventType: event.eventType,
      aggregateType: event.aggregate.type,
      aggregateId: event.aggregate.id,
      aggregateVersion: event.aggregate.version,
      actorType: event.actor.type,
      actorId: event.actor.id,
      correlationId: event.correlationId,
      causationId: event.causationId ?? null,
      payloadJson: event,
      occurredAt: new Date(event.occurredAt),
    });
  }
}
