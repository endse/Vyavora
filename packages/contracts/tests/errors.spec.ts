import { describe, expect, it } from 'vitest';
import {
  API_ERROR_CODES,
  ApiErrorCodeSchema,
  ApiErrorEnvelopeSchema,
} from '../src/index.js';

const EXPECTED_ERROR_CODES = [
  'UNBALANCED_JOURNAL',
  'CLOSED_PERIOD',
  'IDEMPOTENCY_CONFLICT',
  'TENANT_SCOPE_FORBIDDEN',
  'STEP_UP_REQUIRED',
  'IMMUTABLE_RECORD',
  'UNAUTHORIZED',
  'MFA_REQUIRED',
  'FORBIDDEN',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
] as const;

describe('error contracts', () => {
  it('exposes all required Phase 1 API error codes', () => {
    expect(API_ERROR_CODES).toEqual(expect.arrayContaining([...EXPECTED_ERROR_CODES]));
    for (const code of EXPECTED_ERROR_CODES) {
      expect(ApiErrorCodeSchema.parse(code)).toBe(code);
    }
  });

  it('rejects unknown error codes', () => {
    expect(ApiErrorCodeSchema.safeParse('UNKNOWN_CODE').success).toBe(false);
    expect(ApiErrorCodeSchema.safeParse('').success).toBe(false);
  });

  it('validates a standard API error envelope without details', () => {
    const parsed = ApiErrorEnvelopeSchema.parse({
      success: false,
      error: {
        code: 'UNBALANCED_JOURNAL',
        message: 'Debits must equal credits in INR paise.',
        correlationId: 'corr-12345',
        retryable: false,
      },
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error.code).toBe('UNBALANCED_JOURNAL');
    expect(parsed.error.retryable).toBe(false);
    expect(parsed.error.correlationId).toBe('corr-12345');
  });

  it('validates a standard API error envelope with details', () => {
    const parsed = ApiErrorEnvelopeSchema.parse({
      success: false,
      error: {
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Idempotency key reused with a different request payload.',
        correlationId: 'corr-67890',
        retryable: false,
        details: {
          idempotencyKey: 'idem-001',
          existingStatus: 201,
        },
      },
    });

    expect(parsed.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(parsed.error.details).toEqual({
      idempotencyKey: 'idem-001',
      existingStatus: 201,
    });
  });

  it('rejects malformed error envelopes', () => {
    expect(
      ApiErrorEnvelopeSchema.safeParse({
        error: {
          code: 'UNAUTHORIZED',
          message: '',
          correlationId: 'corr-1',
          retryable: false,
        },
      }).success,
    ).toBe(false);

    expect(
      ApiErrorEnvelopeSchema.safeParse({
        error: {
          code: 'FORBIDDEN',
          message: 'Forbidden',
          retryable: false,
        },
      }).success,
    ).toBe(false);

    expect(
      ApiErrorEnvelopeSchema.safeParse({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid',
          correlationId: 'corr-1',
        },
      }).success,
    ).toBe(false);
  });
});
