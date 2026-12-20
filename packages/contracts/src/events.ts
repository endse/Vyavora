import { z } from 'zod';
import { CurrencyCodeSchema, NonNegativePaiseSchema, PositivePaiseSchema } from './money.js';

export const EventActorSchema = z.object({
  type: z.enum(['user', 'agent', 'system']),
  id: z.string().uuid(),
});
export type EventActor = z.infer<typeof EventActorSchema>;

export const EventAggregateSchema = z.object({
  type: z.string().min(1),
  id: z.string().uuid(),
  version: z.number().int().positive(),
});
export type EventAggregate = z.infer<typeof EventAggregateSchema>;

const BaseEventEnvelopeFields = {
  eventId: z.string().uuid(),
  occurredAt: z.string().datetime({ offset: true }),
  businessId: z.string().uuid(),
  actor: EventActorSchema,
  aggregate: EventAggregateSchema,
  correlationId: z.string().min(1),
  causationId: z.string().min(1),
};

/**
 * Generic committed domain event envelope published via transactional outbox.
 */
export const DomainEventEnvelopeSchema = z.object({
  ...BaseEventEnvelopeFields,
  eventType: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
});
export type DomainEventEnvelope = z.infer<typeof DomainEventEnvelopeSchema>;

/**
 * accounting.journal.posted.v1
 */
export const JournalPostedEventDataSchema = z
  .object({
    journalId: z.string().uuid(),
    entryNumber: z.string().min(1),
    totalDebitPaise: NonNegativePaiseSchema,
    totalCreditPaise: NonNegativePaiseSchema,
    currency: CurrencyCodeSchema,
    periodId: z.string().uuid(),
  })
  .refine((data) => data.totalDebitPaise === data.totalCreditPaise, {
    message: 'Journal posted event must have equal totalDebitPaise and totalCreditPaise',
  });

export const JournalPostedEventSchema = z.object({
  ...BaseEventEnvelopeFields,
  eventType: z.literal('accounting.journal.posted.v1'),
  data: JournalPostedEventDataSchema,
});
export type JournalPostedEvent = z.infer<typeof JournalPostedEventSchema>;

/**
 * accounting.journal.reversed.v1
 */
export const JournalReversedEventDataSchema = z.object({
  originalJournalId: z.string().uuid(),
  reversalJournalId: z.string().uuid(),
  reason: z.string().min(1),
  totalPaise: PositivePaiseSchema,
  currency: CurrencyCodeSchema,
});

export const JournalReversedEventSchema = z.object({
  ...BaseEventEnvelopeFields,
  eventType: z.literal('accounting.journal.reversed.v1'),
  data: JournalReversedEventDataSchema,
});
export type JournalReversedEvent = z.infer<typeof JournalReversedEventSchema>;

/**
 * accounting.period.closed.v1
 */
export const PeriodClosedEventDataSchema = z.object({
  periodId: z.string().uuid(),
  periodCode: z.string().min(1),
  closedAt: z.string().datetime({ offset: true }),
  closedByUserId: z.string().uuid(),
});

export const PeriodClosedEventSchema = z.object({
  ...BaseEventEnvelopeFields,
  eventType: z.literal('accounting.period.closed.v1'),
  data: PeriodClosedEventDataSchema,
});
export type PeriodClosedEvent = z.infer<typeof PeriodClosedEventSchema>;

/**
 * accounting.period.reopened.v1
 */
export const PeriodReopenedEventDataSchema = z.object({
  periodId: z.string().uuid(),
  periodCode: z.string().min(1),
  reopenedAt: z.string().datetime({ offset: true }),
  reopenedByUserId: z.string().uuid(),
  reason: z.string().min(1),
});

export const PeriodReopenedEventSchema = z.object({
  ...BaseEventEnvelopeFields,
  eventType: z.literal('accounting.period.reopened.v1'),
  data: PeriodReopenedEventDataSchema,
});
export type PeriodReopenedEvent = z.infer<typeof PeriodReopenedEventSchema>;

/**
 * accounting.subledger.allocated.v1
 */
export const SubledgerAllocatedEventDataSchema = z.object({
  allocationId: z.string().uuid(),
  subledgerType: z.enum(['AR', 'AP']),
  invoiceId: z.string().uuid(),
  paymentOrAdvanceId: z.string().uuid(),
  allocatedPaise: PositivePaiseSchema,
  currency: CurrencyCodeSchema,
});

export const SubledgerAllocatedEventSchema = z.object({
  ...BaseEventEnvelopeFields,
  eventType: z.literal('accounting.subledger.allocated.v1'),
  data: SubledgerAllocatedEventDataSchema,
});
export type SubledgerAllocatedEvent = z.infer<typeof SubledgerAllocatedEventSchema>;

/**
 * Discriminated union of all typed Phase 1 domain events.
 */
export const Phase1DomainEventSchema = z.discriminatedUnion('eventType', [
  JournalPostedEventSchema,
  JournalReversedEventSchema,
  PeriodClosedEventSchema,
  PeriodReopenedEventSchema,
  SubledgerAllocatedEventSchema,
]);
export type Phase1DomainEvent = z.infer<typeof Phase1DomainEventSchema>;
