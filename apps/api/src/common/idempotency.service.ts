import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DatabaseService, type DbTransaction } from '../database/database.service';
import { idempotencyKeys } from '../database/schema';
import { ApiException } from './api.exception';
import { ErrorCodes } from './error-codes';

export interface IdempotencyExecuteInput<TResponse> {
  businessId: string;
  actorId: string;
  idempotencyKey: string;
  payload: unknown;
  responseStatus?: number;
  handler: (tx: DbTransaction) => Promise<TResponse>;
}

export interface IdempotencyExecuteResult<TResponse> {
  replayed: boolean;
  response: TResponse;
}

function canonicalize(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalize(record[key]);
    }
    return sorted;
  }
  return value;
}

export function hashRequestPayload(payload: unknown): string {
  const serialized = JSON.stringify(canonicalize(payload));
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

@Injectable()
export class IdempotencyService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async execute<TResponse>(
    input: IdempotencyExecuteInput<TResponse>,
  ): Promise<IdempotencyExecuteResult<TResponse>> {
    const { businessId, actorId, idempotencyKey, payload, handler } = input;
    const responseStatus = input.responseStatus ?? HttpStatus.OK;
    const requestHash = hashRequestPayload(payload);

    return this.db.withTenant(businessId, async (tx) => {
      // Serialise requests sharing a key: a concurrent retry waits here, then replays the
      // committed response instead of failing on the unique constraint.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${businessId}:${actorId}:${idempotencyKey}`}, 0))`,
      );

      const existingRows = await tx
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.businessId, businessId),
            eq(idempotencyKeys.actorId, actorId),
            eq(idempotencyKeys.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);

      const existing = existingRows[0];
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ErrorCodes.IDEMPOTENCY_CONFLICT,
            'Idempotency key has already been used with a different request payload',
            { retryable: false },
          );
        }
        return {
          replayed: true,
          response: existing.responseJson as TResponse,
        };
      }

      const response = await handler(tx);

      await tx.insert(idempotencyKeys).values({
        businessId,
        actorId,
        idempotencyKey,
        requestHash,
        responseStatus,
        responseJson: response as Record<string, unknown>,
      });

      return {
        replayed: false,
        response,
      };
    });
  }

  /** Runs the same work and undoes it, to show what saving would do. */
  async dryRun<TResponse>(
    input: IdempotencyExecuteInput<TResponse>,
  ): Promise<IdempotencyExecuteResult<TResponse>> {
    const undo = new Error('dry run');
    let result: IdempotencyExecuteResult<TResponse> | undefined;
    try {
      await this.db.withTenant(input.businessId, async (tx) => {
        result = { replayed: false, response: await input.handler(tx) };
        throw undo;
      });
    } catch (error) {
      if (error !== undo) throw error;
    }
    return result!;
  }
}
