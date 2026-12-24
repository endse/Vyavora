import { describe, expect, it } from 'vitest';
import {
  ApiErrorEnvelopeSchema,
  CreateBusinessSchema,
  CreateJournalSchema,
  JournalPostedEventSchema,
  Phase1DomainEventSchema,
  RegisterSchema,
  formatPaiseToInr,
} from '../src/index.js';

function roundTripJson<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value));
}

describe('contracts end-to-end round-trip pipeline', () => {
  it('round-trips auth -> business -> journal -> domain event payloads without precision loss', () => {
    const ids = {
      userId: '11111111-1111-4111-8111-111111111111',
      businessId: '22222222-2222-4222-8222-222222222222',
      cashAccountId: '33333333-3333-4333-8333-333333333333',
      revenueAccountId: '44444444-4444-4444-8444-444444444444',
      gstAccountId: '55555555-5555-4555-8555-555555555555',
      journalId: '66666666-6666-4666-8666-666666666666',
      periodId: '77777777-7777-4777-8777-777777777777',
      eventId: '88888888-8888-4888-8888-888888888888',
      correlationId: '99999999-9999-4999-8999-999999999999',
      causationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    };

    // 1. Auth registration DTO
    const registerPayload = RegisterSchema.parse(
      roundTripJson({
        email: 'owner@ganeshtraders.in',
        password: 'VyavoraOwner#2026',
        fullName: 'Ramesh Sharma',
      }),
    );
    expect(registerPayload.email).toBe('owner@ganeshtraders.in');

    // 2. Business creation DTO (INR-only)
    const businessPayload = CreateBusinessSchema.parse(
      roundTripJson({
        legalName: 'Ganesh Traders LLP',
        displayName: 'Ganesh Traders',
        timezone: 'Asia/Kolkata',
        baseCurrency: 'INR',
      }),
    );
    expect(businessPayload.baseCurrency).toBe('INR');

    // 3. Balanced double-entry journal in integer paise
    const journalPayload = CreateJournalSchema.parse(
      roundTripJson({
        entryDate: '2026-12-20',
        description: 'Credit invoice INV-001',
        currency: 'INR',
        lines: [
          { accountId: ids.cashAccountId, debitPaise: 118000, creditPaise: 0 },
          { accountId: ids.revenueAccountId, debitPaise: 0, creditPaise: 100000 },
          { accountId: ids.gstAccountId, debitPaise: 0, creditPaise: 18000 },
        ],
      }),
    );

    const totalDebitPaise = journalPayload.lines.reduce((sum, l) => sum + l.debitPaise, 0);
    const totalCreditPaise = journalPayload.lines.reduce((sum, l) => sum + l.creditPaise, 0);
    expect(totalDebitPaise).toBe(118000);
    expect(totalCreditPaise).toBe(118000);
    expect(formatPaiseToInr(totalDebitPaise)).toBe('₹1,180.00');

    // 4. Outbox domain event envelope round-trip
    const eventWire = roundTripJson({
      eventId: ids.eventId,
      eventType: 'accounting.journal.posted.v1',
      occurredAt: '2026-12-20T06:00:00Z',
      businessId: ids.businessId,
      actor: { type: 'user', id: ids.userId },
      aggregate: { type: 'journal_entry', id: ids.journalId, version: 1 },
      correlationId: ids.correlationId,
      causationId: ids.causationId,
      data: {
        journalId: ids.journalId,
        entryNumber: 'JRN-2026-0001',
        totalDebitPaise,
        totalCreditPaise,
        currency: 'INR',
        periodId: ids.periodId,
      },
    });

    const parsedEvent = JournalPostedEventSchema.parse(eventWire);
    const unionEvent = Phase1DomainEventSchema.parse(eventWire);
    expect(parsedEvent.eventId).toBe(ids.eventId);
    expect(unionEvent.eventType).toBe('accounting.journal.posted.v1');
  });

  it('rejects JSON floats across serialized journal and event wire payloads', () => {
    const floatJournal = roundTripJson({
      entryDate: '2026-12-20',
      description: 'Bad float journal',
      currency: 'INR',
      lines: [
        {
          accountId: '33333333-3333-4333-8333-333333333333',
          debitPaise: 1180.25,
          creditPaise: 0,
        },
        {
          accountId: '44444444-4444-4444-8444-444444444444',
          debitPaise: 0,
          creditPaise: 1180.25,
        },
      ],
    });
    expect(CreateJournalSchema.safeParse(floatJournal).success).toBe(false);

    const floatEvent = roundTripJson({
      eventId: '88888888-8888-4888-8888-888888888888',
      eventType: 'accounting.journal.posted.v1',
      occurredAt: '2026-12-20T06:00:00Z',
      businessId: '22222222-2222-4222-8222-222222222222',
      actor: { type: 'user', id: '11111111-1111-4111-8111-111111111111' },
      aggregate: {
        type: 'journal_entry',
        id: '66666666-6666-4666-8666-666666666666',
        version: 1,
      },
      correlationId: '99999999-9999-4999-8999-999999999999',
      causationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      data: {
        journalId: '66666666-6666-4666-8666-666666666666',
        entryNumber: 'JRN-2026-0002',
        totalDebitPaise: 500.5,
        totalCreditPaise: 500.5,
        currency: 'INR',
        periodId: '77777777-7777-4777-8777-777777777777',
      },
    });
    expect(Phase1DomainEventSchema.safeParse(floatEvent).success).toBe(false);

    const errorWire = roundTripJson({
      success: false,
      error: {
        code: 'UNBALANCED_JOURNAL',
        message: 'Journal rejected because debits do not equal credits.',
        correlationId: '99999999-9999-4999-8999-999999999999',
        retryable: false,
      },
    });
    expect(ApiErrorEnvelopeSchema.parse(errorWire).error.code).toBe('UNBALANCED_JOURNAL');
  });
});
