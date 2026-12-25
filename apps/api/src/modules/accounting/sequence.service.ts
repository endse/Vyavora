import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DbTransaction } from '../../database/database.service';
import { documentSequences } from '../../database/schema';

export function getCurrentIstDateString(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Returns Indian-style fiscal year label (e.g. '2026-27' for Apr 2026 - Mar 2027).
 */
export function getIndianFiscalYear(dateStr: string, fiscalYearStartMonth = 4): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid ISO date string for fiscal year calculation: ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);

  if (fiscalYearStartMonth === 1) {
    return String(year);
  }

  const startYear = month >= fiscalYearStartMonth ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function getFiscalYearStartYear(dateStr: string, fiscalYearStartMonth = 4): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid ISO date string: ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= fiscalYearStartMonth ? year : year - 1;
}

/** Documents issued to customers or suppliers under GST, whose numbers may not exceed 16 characters. */
const GST_NUMBERED_TYPES = new Set(['INV', 'CN', 'DN']);

/** CGST Rule 46(b): at most 16 characters, so tax documents carry a short year ('26-27'). */
export function formatDocumentNumber(
  prefix: string,
  docType: string,
  fiscalYear: string,
  sequence: bigint,
): string {
  const year = GST_NUMBERED_TYPES.has(docType) ? fiscalYear.slice(2) : fiscalYear;
  return `${prefix}/${year}/${sequence.toString().padStart(6, '0')}`;
}

export interface NextSequenceResult {
  fiscalYear: string;
  sequence: bigint;
  formatted: string;
}

@Injectable()
export class SequenceService {
  /**
   * Allocates the next monotonic document sequence number within the caller's
   * tenant-scoped transaction using SELECT ... FOR UPDATE row locking.
   */
  async nextNumber(
    tx: DbTransaction,
    businessId: string,
    docType: string,
    dateStr: string,
    prefixOverride?: string,
  ): Promise<NextSequenceResult> {
    const bizRes = await tx.execute(sql`
      SELECT fiscal_year_start_month
      FROM businesses
      WHERE id = ${businessId}
      LIMIT 1
    `);
    const fyStartMonth = Number(
      (bizRes.rows[0] as { fiscal_year_start_month?: number } | undefined)?.fiscal_year_start_month ?? 4,
    );

    const fiscalYear = getIndianFiscalYear(dateStr, fyStartMonth);
    const prefix = prefixOverride ?? docType;

    // Ensure sequence row exists idempotently
    await tx
      .insert(documentSequences)
      .values({
        businessId,
        docType,
        fiscalYear,
        prefix,
        nextValue: 1n,
      })
      .onConflictDoNothing();

    // Row-level lock to guarantee strict monotonicity under concurrency
    const lockedRes = await tx.execute(sql`
      SELECT id, prefix, next_value
      FROM document_sequences
      WHERE business_id = ${businessId}
        AND doc_type = ${docType}
        AND fiscal_year = ${fiscalYear}
      FOR UPDATE
    `);

    const row = lockedRes.rows[0] as { id: string; prefix: string; next_value: string | bigint };
    const current = BigInt(row.next_value);
    const next = current + 1n;

    await tx.execute(sql`
      UPDATE document_sequences
      SET next_value = ${next.toString()}::bigint,
          updated_at = NOW()
      WHERE id = ${row.id}
        AND business_id = ${businessId}
    `);

    const formatted = formatDocumentNumber(row.prefix, docType, fiscalYear, current);
    return {
      fiscalYear,
      sequence: current,
      formatted,
    };
  }
}
