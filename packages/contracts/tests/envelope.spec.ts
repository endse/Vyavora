import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ApiErrorEnvelopeSchema,
  AssistantMessageRequestSchema,
  AttachmentEntityTypeSchema,
  CursorQuerySchema,
  ResolveApprovalSchema,
  UpdateSupplierBillReviewSchema,
  createSuccessEnvelopeSchema,
} from '../src/index.js';

describe('API Envelope, Pagination & Parity Feature Contracts', () => {
  it('wraps valid response payloads in { success: true, data, meta } with optional pagination', () => {
    const schema = createSuccessEnvelopeSchema(z.object({ id: z.string() }));
    const parsed = schema.parse({
      success: true,
      data: { id: 'abc-123' },
      meta: {
        correlationId: 'corr-1',
        timestamp: '2026-12-24T07:00:00.000Z',
        pagination: { limit: 25, nextCursor: 'cur-xyz', hasMore: true },
      },
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data.id).toBe('abc-123');
    expect(parsed.meta.pagination?.hasMore).toBe(true);
  });

  it('requires success: false on ApiErrorEnvelopeSchema', () => {
    const res = ApiErrorEnvelopeSchema.safeParse({
      error: {
        code: 'NOT_FOUND',
        message: 'Missing',
        correlationId: 'c-1',
        retryable: false,
      },
    });
    expect(res.success).toBe(false);

    const ok = ApiErrorEnvelopeSchema.parse({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Missing',
        correlationId: 'c-1',
        retryable: false,
      },
    });
    expect(ok.success).toBe(false);
  });

  it('validates cursor query bounds (limit 1..100 default 25)', () => {
    expect(CursorQuerySchema.parse({}).limit).toBe(25);
    expect(CursorQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(CursorQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(CursorQuerySchema.parse({ limit: '50', cursor: 'abc' }).limit).toBe(50);
  });

  it('validates attachments, supplier bill review, approval resolution, and assistant requests', () => {
    expect(AttachmentEntityTypeSchema.parse('SUPPLIER_BILL')).toBe('SUPPLIER_BILL');
    expect(UpdateSupplierBillReviewSchema.parse({ reviewStatus: 'CORRECTION' }).reviewStatus).toBe('CORRECTION');
    expect(ResolveApprovalSchema.parse({ decision: 'APPROVE', notes: 'Checked' }).decision).toBe('APPROVE');
    expect(
      AssistantMessageRequestSchema.parse({
        text: 'Show overdue customers',
        channel: 'VOICE',
      }).channel,
    ).toBe('VOICE');
  });
});
