import { describe, expect, it } from 'vitest';
import {
  DomainEventEnvelopeSchema,
  JournalPostedEventSchema,
  JournalReversedEventSchema,
  PeriodClosedEventSchema,
  PeriodReopenedEventSchema,
  Phase1DomainEventSchema,
  SubledgerAllocatedEventSchema,
} from '../src/index.js';

const IDS = {
  eventId: '11111111-1111-4111-8111-111111111111',
  businessId: '22222222-2222-4222-8222-222222222222',
  actorId: '33333333-3333-4333-8333-333333333333',
  aggregateId: '44444444-4444-4444-8444-444444444444',
  reversedJournalId: '55555555-5555-4555-8555-555555555555',
  invoiceId: '66666666-6666-4666-8666-666666666666',
  paymentId: '77777777-7777-4777-8777-777777777777',
  correlationId: '88888888-8888-4888-8888-888888888888',
  causationId: '99999999-9999-4999-8999-999999999999',
};

const BASE_ENVELOPE = {
  eventId: IDS.eventId,
  occurredAt: '2026-12-20T04:30:00Z',
  businessId: IDS.businessId,
  actor: { type: 'user' as const, id: IDS.actorId },
  aggregate: { type: 'journal_entry', id: IDS.aggregateId, version: 1 },
  correlationId: IDS.correlationId,
  causationId: IDS.causationId,
};

describe('domain event contracts', () => {
  it('validates generic DomainEventEnvelopeSchema', () => {
    const parsed = DomainEventEnvelopeSchema.parse({
      ...BASE_ENVELOPE,
      eventType: 'accounting.journal.posted.v1',
      data: { journalId: IDS.aggregateId, totalDebitPaise: 118000 },
    });

    expect(parsed.eventId).toBe(IDS.eventId);
    expect(parsed.aggregate.version).toBe(1);
  });

  it('rejects missing envelope metadata or invalid timestamp/version', () => {
    expect(
      DomainEventEnvelopeSchema.safeParse({
        ...BASE_ENVELOPE,
        occurredAt: 'not-a-timestamp',
        eventType: 'accounting.journal.posted.v1',
        data: {},
      }).success,
    ).toBe(false);

    expect(
      DomainEventEnvelopeSchema.safeParse({
        ...BASE_ENVELOPE,
        aggregate: { type: 'journal_entry', id: IDS.aggregateId, version: 0 },
        eventType: 'accounting.journal.posted.v1',
        data: {},
      }).success,
    ).toBe(false);

    expect(
      DomainEventEnvelopeSchema.safeParse({
        ...BASE_ENVELOPE,
        businessId: 'not-a-uuid',
        eventType: 'accounting.journal.posted.v1',
        data: {},
      }).success,
    ).toBe(false);
  });

  it('validates accounting.journal.posted.v1 and rejects float paise', () => {
    const valid = {
      ...BASE_ENVELOPE,
      eventType: 'accounting.journal.posted.v1' as const,
      data: {
        journalId: IDS.aggregateId,
        entryNumber: 'JRN-2026-0001',
        totalDebitPaise: 118000,
        totalCreditPaise: 118000,
        currency: 'INR' as const,
        periodId: IDS.reversedJournalId,
      },
    };
    expect(JournalPostedEventSchema.parse(valid).eventType).toBe('accounting.journal.posted.v1');
    expect(Phase1DomainEventSchema.parse(valid).eventType).toBe('accounting.journal.posted.v1');

    expect(
      JournalPostedEventSchema.safeParse({
        ...valid,
        data: { ...valid.data, totalDebitPaise: 1180.5 },
      }).success,
    ).toBe(false);
  });

  it('validates accounting.journal.reversed.v1', () => {
    const event = {
      ...BASE_ENVELOPE,
      eventType: 'accounting.journal.reversed.v1' as const,
      data: {
        originalJournalId: IDS.aggregateId,
        reversalJournalId: IDS.reversedJournalId,
        reason: 'Wrong GST slab applied',
        totalPaise: 118000,
        currency: 'INR' as const,
      },
    };
    expect(JournalReversedEventSchema.parse(event).data.reason).toBe('Wrong GST slab applied');
    expect(Phase1DomainEventSchema.parse(event).eventType).toBe('accounting.journal.reversed.v1');
  });

  it('validates accounting.period.closed.v1', () => {
    const event = {
      ...BASE_ENVELOPE,
      aggregate: { type: 'accounting_period', id: IDS.aggregateId, version: 2 },
      eventType: 'accounting.period.closed.v1' as const,
      data: {
        periodId: IDS.aggregateId,
        periodCode: '2026-11',
        closedAt: '2026-12-05T10:00:00Z',
        closedByUserId: IDS.actorId,
      },
    };
    expect(PeriodClosedEventSchema.parse(event).data.periodCode).toBe('2026-11');
    expect(Phase1DomainEventSchema.parse(event).eventType).toBe('accounting.period.closed.v1');
  });

  it('validates accounting.period.reopened.v1', () => {
    const event = {
      ...BASE_ENVELOPE,
      aggregate: { type: 'accounting_period', id: IDS.aggregateId, version: 3 },
      eventType: 'accounting.period.reopened.v1' as const,
      data: {
        periodId: IDS.aggregateId,
        periodCode: '2026-11',
        reopenedAt: '2026-12-06T12:00:00Z',
        reopenedByUserId: IDS.actorId,
        reason: 'Late supplier credit note received',
      },
    };
    expect(PeriodReopenedEventSchema.parse(event).data.reason).toContain('credit note');
    expect(Phase1DomainEventSchema.parse(event).eventType).toBe('accounting.period.reopened.v1');
  });

  it('validates accounting.subledger.allocated.v1', () => {
    const event = {
      ...BASE_ENVELOPE,
      aggregate: { type: 'subledger_allocation', id: IDS.aggregateId, version: 1 },
      eventType: 'accounting.subledger.allocated.v1' as const,
      data: {
        allocationId: IDS.aggregateId,
        subledgerType: 'AR' as const,
        invoiceId: IDS.invoiceId,
        paymentOrAdvanceId: IDS.paymentId,
        allocatedPaise: 50000,
        currency: 'INR' as const,
      },
    };
    expect(SubledgerAllocatedEventSchema.parse(event).data.allocatedPaise).toBe(50000);
    expect(Phase1DomainEventSchema.parse(event).eventType).toBe('accounting.subledger.allocated.v1');

    expect(
      SubledgerAllocatedEventSchema.safeParse({
        ...event,
        data: { ...event.data, allocatedPaise: 0 },
      }).success,
    ).toBe(false);
  });
});
