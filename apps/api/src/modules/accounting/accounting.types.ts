import { HttpStatus } from '@nestjs/common';
import type { z, ZodTypeAny } from 'zod';
import { ApiException } from '../../common/api.exception';
import type { CorrelatedRequest } from '../../common/correlation.middleware';
import { ErrorCodes } from '../../common/error-codes';

export interface RequestAuthContext {
  userId: string;
  businessId: string;
  stepUpVerifiedScopes?: string[];
  correlationId?: string;
}

export interface AuthenticatedRequest extends CorrelatedRequest {
  auth?: RequestAuthContext;
}

export function requireAuth(req: AuthenticatedRequest): {
  userId: string;
  businessId: string;
  stepUpVerifiedScopes: string[];
  correlationId: string;
} {
  const auth = req.auth;
  if (!auth?.userId || !auth?.businessId) {
    throw new ApiException(
      HttpStatus.UNAUTHORIZED,
      ErrorCodes.UNAUTHORIZED,
      'Authentication and business scope context are required',
    );
  }
  return {
    userId: auth.userId,
    businessId: auth.businessId,
    stepUpVerifiedScopes: auth.stepUpVerifiedScopes ?? [],
    correlationId: auth.correlationId ?? req.correlationId ?? 'unknown',
  };
}

/** Typed by the schema's output, so fields with defaults are required in the result. */
export function parseWithZod<S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      {
        details: {
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
      },
    );
  }
  return parsed.data;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function mapDtoAccountTypeToDb(
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'INCOME' | 'EXPENSE',
): 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE' {
  return type === 'REVENUE' ? 'INCOME' : type;
}

export function defaultNormalBalance(
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE',
): 'DEBIT' | 'CREDIT' {
  return accountType === 'ASSET' || accountType === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
}

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code === '23505' || e.cause?.code === '23505';
}
