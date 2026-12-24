import { describe, expect, it } from 'vitest';
import { ApiErrorEnvelopeSchema } from '@vyavora/contracts';
import {
  VyavoraMobileApiClient,
  VyavoraApiError,
  buildOfflineJournalCommand,
} from '../src/api/client';
import { InMemoryOfflineStore } from '../src/native/offline-store';

describe('Mobile app shell E2E command and error envelope flow', () => {
  it('parses standard ApiErrorEnvelope responses into typed VyavoraApiError', async () => {
    const errorPayload = {
      success: false,
      error: {
        code: 'STEP_UP_REQUIRED',
        message: 'Biometric step-up required for period reopen',
        correlationId: 'corr-12345',
        retryable: false,
        details: { action: 'accounting.period.reopen' },
      },
    };
    expect(ApiErrorEnvelopeSchema.safeParse(errorPayload).success).toBe(true);

    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify(errorPayload), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      });

    const client = new VyavoraMobileApiClient({
      baseUrl: 'http://localhost:3000',
      fetchImpl: mockFetch,
    });

    await expect(
      client.request('/api/v1/accounting/periods/2026-03/reopen', {
        method: 'POST',
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof VyavoraApiError &&
        err.status === 403 &&
        err.envelope.error.code === 'STEP_UP_REQUIRED' &&
        err.envelope.error.correlationId === 'corr-12345' &&
        err.envelope.error.retryable === false
      );
    });
  });

  it('queues an offline journal command with integer paise strings and idempotency envelope', () => {
    const store = new InMemoryOfflineStore();

    const command = buildOfflineJournalCommand({
      businessId: '11111111-1111-4111-8111-111111111111',
      commandId: 'cmd-jrn-001',
      idempotencyKey: 'idem-jrn-001',
      deviceSequence: 1,
      entryDate: '2026-04-01',
      narration: 'Cash sales receipt',
      lines: [
        {
          accountId: '22222222-2222-4222-8222-222222222222',
          debitPaise: '100000',
          creditPaise: '0',
        },
        {
          accountId: '33333333-3333-4333-8333-333333333333',
          debitPaise: '0',
          creditPaise: '100000',
        },
      ],
    });

    const queued = store.enqueue(command);
    expect(queued.status).toBe('PENDING');
    expect(queued.commandId).toBe('cmd-jrn-001');
    expect(queued.idempotencyKey).toBe('idem-jrn-001');
    expect(queued.deviceSequence).toBe(1);
    expect(queued.businessId).toBe('11111111-1111-4111-8111-111111111111');
  });
});
