import crypto from 'node:crypto';
import {
  Injectable,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { map, type Observable } from 'rxjs';
import type { CorrelatedRequest } from './correlation.middleware';

interface PaginatedPayload {
  items: unknown;
  pagination: {
    limit: number;
    nextCursor: string | null;
    hasMore: boolean;
  };
}

function isPaginatedPayload(val: unknown): val is PaginatedPayload {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  if (!('items' in obj) || !('pagination' in obj)) return false;
  const p = obj['pagination'];
  return (
    !!p &&
    typeof p === 'object' &&
    typeof (p as Record<string, unknown>)['limit'] === 'number' &&
    typeof (p as Record<string, unknown>)['hasMore'] === 'boolean'
  );
}

/**
 * Global NestJS interceptor enforcing the canonical Vyavora response envelope:
 *   { success: true, data, meta: { correlationId, timestamp, pagination? } }
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<CorrelatedRequest>();
    const res = http.getResponse<Response>();

    return next.handle().pipe(
      map((payload: unknown) => {
        if (payload instanceof StreamableFile || res.headersSent) {
          return payload;
        }
        // Avoid double-wrapping if already enveloped
        if (
          payload &&
          typeof payload === 'object' &&
          'success' in payload &&
          'meta' in payload &&
          ('data' in payload || 'error' in payload)
        ) {
          return payload;
        }

        const correlationId = req.correlationId ?? crypto.randomUUID();
        const timestamp = new Date().toISOString();

        if (isPaginatedPayload(payload)) {
          return {
            success: true as const,
            data: payload.items,
            meta: {
              correlationId,
              timestamp,
              pagination: payload.pagination,
            },
          };
        }

        return {
          success: true as const,
          data: payload === undefined ? null : payload,
          meta: {
            correlationId,
            timestamp,
          },
        };
      }),
    );
  }
}
