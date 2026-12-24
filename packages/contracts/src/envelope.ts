import { z } from 'zod';

/**
 * Cursor-based pagination metadata included under meta.pagination on list endpoints.
 */
export const PaginationMetaSchema = z.object({
  limit: z.number().int().min(1).max(100),
  nextCursor: z.string().min(1).nullable(),
  hasMore: z.boolean(),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

/**
 * Request/response metadata returned on every Vyavora API success response.
 */
export const ResponseMetaSchema = z.object({
  correlationId: z.string().min(1),
  timestamp: z.string().min(1),
  pagination: PaginationMetaSchema.optional(),
});
export type ResponseMeta = z.infer<typeof ResponseMetaSchema>;

/**
 * Standard query schema for cursor-paginated list endpoints (?limit=&cursor=&q=).
 */
export const CursorQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(512).optional(),
  q: z.string().trim().max(120).optional(),
});
export type CursorQuery = z.infer<typeof CursorQuerySchema>;

/**
 * Global success envelope wrapping all Vyavora REST API responses.
 */
export function createSuccessEnvelopeSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    success: z.literal(true),
    data: dataSchema,
    meta: ResponseMetaSchema,
  });
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ResponseMeta;
}
