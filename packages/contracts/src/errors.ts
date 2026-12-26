import { z } from 'zod';

/**
 * Canonical machine-readable API error codes for Vyavora Phase 1.
 */
export const API_ERROR_CODES = [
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
  'TOO_MANY_REQUESTS',
] as const;

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

/**
 * Standard API error envelope carrying machine code, safe message, correlation ID, and retryability.
 */
export const ApiErrorBodySchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string().min(1),
  correlationId: z.string().min(1),
  retryable: z.boolean(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export const ApiErrorEnvelopeSchema = z.object({
  success: z.literal(false),
  error: ApiErrorBodySchema,
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;
