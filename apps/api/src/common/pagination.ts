import { HttpStatus } from '@nestjs/common';
import { ApiException } from './api.exception';
import { ErrorCodes } from './error-codes';

export interface CursorPayload {
  createdAt: string;
  id: string;
}

export interface CursorPageMeta {
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export function encodeCursor(createdAt: Date | string, id: string): string {
  const iso = createdAt instanceof Date ? createdAt.toISOString() : createdAt;
  return Buffer.from(JSON.stringify({ createdAt: iso, id }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string | undefined): CursorPayload | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<CursorPayload>;
    if (
      typeof parsed.createdAt !== 'string' ||
      Number.isNaN(Date.parse(parsed.createdAt)) ||
      typeof parsed.id !== 'string' ||
      parsed.id.length < 8
    ) {
      throw new Error('Invalid cursor structure');
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      'Invalid pagination cursor',
    );
  }
}

export function parsePageLimit(raw: string | number | undefined, defaultLimit = 25): number {
  if (raw === undefined || raw === '') return defaultLimit;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      'limit must be an integer between 1 and 100',
    );
  }
  return n;
}

export function buildCursorPage<T extends { createdAt: Date | string; id: string }>(
  rows: T[],
  limit: number,
): { pageRows: T[]; pagination: CursorPageMeta } {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(last.createdAt, last.id) : null;
  return {
    pageRows,
    pagination: {
      limit,
      nextCursor,
      hasMore,
    },
  };
}
