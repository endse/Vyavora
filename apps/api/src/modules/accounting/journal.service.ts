import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACCOUNTED,
  type AccountEntry,
  IsoDateSchema,
  JournalLineInputSchema,
  ReverseJournalSchema,
} from '@vyavora/contracts';
import { and, asc, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { chartOfAccounts, journalEntries, journalLines } from '../../database/schema';
import { isUuid, parseWithZod } from './accounting.types';
import { PeriodsService } from './periods.service';
import { SequenceService } from './sequence.service';

/**
 * Sources a user may post directly. Every other source type belongs to a module that keeps
 * its own records (subledger, stock), so those journals are corrected through that module.
 */
export const MANUAL_SOURCE_TYPES = ['MANUAL', 'OPENING_BALANCE', 'ADJUSTMENT'] as const;

const BaseJournalInputSchema = z.object({
  entryDate: IsoDateSchema,
  description: z.string().trim().min(1).max(500),
  currency: z.literal('INR').default('INR'),
  sourceType: z.enum(MANUAL_SOURCE_TYPES).optional(),
  sourceId: z.string().uuid().optional(),
  memo: z.string().trim().max(500).optional(),
  lines: z.array(JournalLineInputSchema).min(2),
});

export interface JournalLineInput {
  accountId: string;
  debitPaise: number;
  creditPaise: number;
  memo?: string | null;
  partyType?: string | null;
  partyId?: string | null;
  quantity?: string | null;
  unitCostPaise?: string | null;
  taxRatePercent?: string | null;
}

export interface SerializedJournalLine {
  id: string;
  journalEntryId: string;
  lineNumber: number;
  accountId: string;
  debitPaise: number;
  creditPaise: number;
  memo: string | null;
  partyType: string | null;
  partyId: string | null;
  createdAt: string;
}

export interface SerializedJournalEntry {
  id: string;
  businessId: string;
  periodId: string;
  entryNumber: string;
  entryDate: string;
  status: string;
  currency: string;
  description: string;
  sourceType: string;
  sourceId: string | null;
  reversalOfEntryId: string | null;
  reversedByEntryId: string | null;
  createdByActorId: string;
  postedAt: string | null;
  createdAt: string;
  lines: SerializedJournalLine[];
}

function serializeLine(row: typeof journalLines.$inferSelect): SerializedJournalLine {
  return {
    id: row.id,
    journalEntryId: row.journalEntryId,
    lineNumber: row.lineNumber,
    accountId: row.accountId,
    debitPaise: bigintToPaise(row.debitPaise),
    creditPaise: bigintToPaise(row.creditPaise),
    memo: row.memo,
    partyType: row.partyType,
    partyId: row.partyId,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeEntry(
  entry: typeof journalEntries.$inferSelect,
  lines: Array<typeof journalLines.$inferSelect>,
): SerializedJournalEntry {
  return {
    id: entry.id,
    businessId: entry.businessId,
    periodId: entry.periodId,
    entryNumber: entry.entryNumber,
    entryDate: entry.entryDate,
    status: entry.status,
    currency: entry.currency,
    description: entry.description,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    reversalOfEntryId: entry.reversalOfEntryId,
    reversedByEntryId: entry.reversedByEntryId,
    createdByActorId: entry.createdByActorId,
    postedAt: entry.postedAt ? entry.postedAt.toISOString() : null,
    createdAt: entry.createdAt.toISOString(),
    lines: lines.map(serializeLine),
  };
}

@Injectable()
export class JournalService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(PeriodsService) private readonly periods: PeriodsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async postJournal(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<SerializedJournalEntry> {
    // 1. Structural & integer paise validation first (float paise -> VALIDATION_ERROR)
    const dto = parseWithZod(BaseJournalInputSchema, rawBody);

    // 2. Double-entry balance validation (unbalanced -> UNBALANCED_JOURNAL)
    let totalDebit = 0n;
    let totalCredit = 0n;
    for (const line of dto.lines) {
      totalDebit += paiseToBigint(line.debitPaise);
      totalCredit += paiseToBigint(line.creditPaise);
    }
    if (totalDebit <= 0n || totalDebit !== totalCredit) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.UNBALANCED_JOURNAL,
        `Journal entry is unbalanced (totalDebitPaise=${totalDebit.toString()}, totalCreditPaise=${totalCredit.toString()})`,
        {
          details: {
            totalDebitPaise: bigintToPaise(totalDebit),
            totalCreditPaise: bigintToPaise(totalCredit),
          },
        },
      );
    }

    const execute = (tx: DbTransaction) =>
      this.postJournalInTx(tx, {
        businessId,
        actorId,
        correlationId,
        entryDate: dto.entryDate,
        description: dto.description,
        sourceType: dto.sourceType ?? 'MANUAL',
        sourceId: dto.sourceId ?? null,
        lines: dto.lines,
      });

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'journal.post', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  /**
   * Atomically validates period & accounts, assigns monotonic JRN sequence number,
   * inserts POSTED journal header + lines in the SAME transaction (satisfying
   * immutability and deferred balance triggers), and writes audit + outbox records.
   */
  async postJournalInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      actorId: string;
      correlationId: string;
      entryDate: string;
      description: string;
      sourceType: string;
      sourceId?: string | null;
      reversalOfEntryId?: string | null;
      lines: JournalLineInput[];
      eventTypeOverride?: string;
    },
  ): Promise<SerializedJournalEntry> {
    if (input.lines.length < 2) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.UNBALANCED_JOURNAL,
        'Journal entry must have at least 2 lines',
      );
    }

    let totalDebit = 0n;
    let totalCredit = 0n;
    for (const line of input.lines) {
      const dr = paiseToBigint(line.debitPaise);
      const cr = paiseToBigint(line.creditPaise);
      if (!((dr > 0n && cr === 0n) || (cr > 0n && dr === 0n))) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.VALIDATION_ERROR,
          'Each journal line must have either a positive debitPaise OR a positive creditPaise',
        );
      }
      totalDebit += dr;
      totalCredit += cr;
    }

    if (totalDebit <= 0n || totalDebit !== totalCredit) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.UNBALANCED_JOURNAL,
        `Journal entry is unbalanced (totalDebitPaise=${totalDebit.toString()}, totalCreditPaise=${totalCredit.toString()})`,
      );
    }

    // Verify open period for entryDate
    const period = await this.periods.resolveOpenPeriodForDateInTx(
      tx,
      input.businessId,
      input.entryDate,
    );

    // Verify all referenced accounts belong to this business and are active
    const uniqueAccountIds = [...new Set(input.lines.map((l) => l.accountId))];
    const existingAccounts = await tx
      .select({ id: chartOfAccounts.id, isActive: chartOfAccounts.isActive })
      .from(chartOfAccounts)
      .where(
        and(
          eq(chartOfAccounts.businessId, input.businessId),
          inArray(chartOfAccounts.id, uniqueAccountIds),
        ),
      );

    if (existingAccounts.length !== uniqueAccountIds.length) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        'One or more accountId values do not exist in this business',
      );
    }
    if (existingAccounts.some((a) => !a.isActive)) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'Cannot post journal lines to an inactive account',
      );
    }

    // Allocate monotonic sequence number
    const seq = await this.sequences.nextNumber(tx, input.businessId, 'JRN', input.entryDate, 'JRN');
    const now = new Date();

    const [entry] = await tx
      .insert(journalEntries)
      .values({
        businessId: input.businessId,
        periodId: period.id,
        entryNumber: seq.formatted,
        entryDate: input.entryDate,
        status: 'POSTED',
        currency: 'INR',
        description: input.description,
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        reversalOfEntryId: input.reversalOfEntryId ?? null,
        createdByActorId: input.actorId,
        postedAt: now,
      })
      .returning();

    const insertedLines = await tx
      .insert(journalLines)
      .values(
        input.lines.map((line, idx) => ({
          businessId: input.businessId,
          journalEntryId: entry!.id,
          lineNumber: idx + 1,
          accountId: line.accountId,
          debitPaise: paiseToBigint(line.debitPaise),
          creditPaise: paiseToBigint(line.creditPaise),
          memo: line.memo ?? null,
          partyType: line.partyType ?? null,
          partyId: line.partyId ?? null,
          quantity: line.quantity ?? null,
          unitCostPaise: line.unitCostPaise ?? null,
          taxRatePercent: line.taxRatePercent ?? null,
        })),
      )
      .returning();

    const eventType = input.eventTypeOverride ?? 'accounting.journal.posted.v1';

    await this.audit.record(tx, {
      businessId: input.businessId,
      actorType: 'USER',
      actorId: input.actorId,
      action: input.reversalOfEntryId ? 'journal.reversed' : 'journal.posted',
      entityType: 'journal_entry',
      entityId: entry!.id,
      correlationId: input.correlationId,
      metadata: {
        entryNumber: entry!.entryNumber,
        entryDate: entry!.entryDate,
        sourceType: entry!.sourceType,
        sourceId: entry!.sourceId,
        reversalOfEntryId: entry!.reversalOfEntryId,
        totalPaise: bigintToPaise(totalDebit),
      },
    });

    await this.outbox.enqueue(tx, {
      eventId: crypto.randomUUID(),
      eventType,
      occurredAt: now.toISOString(),
      businessId: input.businessId,
      actor: { type: 'USER', id: input.actorId },
      aggregate: { type: 'journal_entry', id: entry!.id, version: 1 },
      correlationId: input.correlationId,
      data: {
        journalEntryId: entry!.id,
        entryNumber: entry!.entryNumber,
        entryDate: entry!.entryDate,
        periodId: period.id,
        sourceType: entry!.sourceType,
        sourceId: entry!.sourceId,
        reversalOfEntryId: entry!.reversalOfEntryId,
        totalDebitPaise: bigintToPaise(totalDebit),
        totalCreditPaise: bigintToPaise(totalCredit),
        currency: 'INR',
      },
    });

    return serializeEntry(entry!, insertedLines);
  }

  async reverseJournal(
    businessId: string,
    journalId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{ originalJournal: SerializedJournalEntry; reversalJournal: SerializedJournalEntry }> {
    if (!isUuid(journalId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid journalId');
    }
    const dto = parseWithZod(ReverseJournalSchema, rawBody);

    const execute = (tx: DbTransaction) =>
      this.reverseJournalInTx(tx, {
        businessId,
        journalId,
        actorId,
        correlationId,
        reason: dto.reason,
        reversalDate: dto.reversalDate,
        allowedSourceTypes: MANUAL_SOURCE_TYPES,
      });

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'journal.reverse', journalId, body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  /**
   * Posts the compensating entry and links it to the original. Callers name the source types
   * they own, so a ledger reversal can never leave a subledger or stock record behind.
   */
  async reverseJournalInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      journalId: string;
      actorId: string;
      correlationId: string;
      reason: string;
      reversalDate?: string;
      allowedSourceTypes: readonly string[];
    },
  ): Promise<{ originalJournal: SerializedJournalEntry; reversalJournal: SerializedJournalEntry }> {
    const { businessId, journalId, actorId, correlationId } = input;
    const origRows = await tx
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.id, journalId)))
      .limit(1)
      .for('update');

    const original = origRows[0];
    if (!original) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Journal entry not found');
    }
    if (original.status === 'REVERSED' || original.reversedByEntryId) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Journal entry ${original.entryNumber} has already been reversed`,
      );
    }
    if (original.status !== 'POSTED') {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Only POSTED journal entries can be reversed (current status: ${original.status})`,
      );
    }
    if (!input.allowedSourceTypes.includes(original.sourceType)) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Journal ${original.entryNumber} was posted by ${original.sourceType}; correct it from the originating document`,
        { details: { sourceType: original.sourceType } },
      );
    }

    const origLines = await tx
      .select()
      .from(journalLines)
      .where(
        and(
          eq(journalLines.businessId, businessId),
          eq(journalLines.journalEntryId, journalId),
        ),
      )
      .orderBy(asc(journalLines.lineNumber));

    const reversalDate = input.reversalDate ?? original.entryDate;

    const reversalJournal = await this.postJournalInTx(tx, {
      businessId,
      actorId,
      correlationId,
      entryDate: reversalDate,
      description: `Reversal of ${original.entryNumber}: ${input.reason}`,
      sourceType: 'REVERSAL',
      sourceId: original.id,
      reversalOfEntryId: original.id,
      eventTypeOverride: 'accounting.journal.reversed.v1',
      lines: origLines.map((line) => ({
        accountId: line.accountId,
        // Swap debit <-> credit to create compensating entry
        debitPaise: bigintToPaise(line.creditPaise),
        creditPaise: bigintToPaise(line.debitPaise),
        memo: line.memo ? `Reversal: ${line.memo}` : `Reversal of ${original.entryNumber}`,
        partyType: line.partyType,
        partyId: line.partyId,
      })),
    });

    const [updatedOriginal] = await tx
      .update(journalEntries)
      .set({
        status: 'REVERSED',
        reversedByEntryId: reversalJournal.id,
      })
      .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.id, original.id)))
      .returning();

    return {
      originalJournal: serializeEntry(updatedOriginal!, origLines),
      reversalJournal,
    };
  }

  async list(
    businessId: string,
    filters?: { periodId?: string; from?: string; to?: string; sourceType?: string },
  ): Promise<SerializedJournalEntry[]> {
    return this.db.withTenant(businessId, async (tx) => {
      const conditions = [eq(journalEntries.businessId, businessId)];
      if (filters?.periodId && isUuid(filters.periodId)) {
        conditions.push(eq(journalEntries.periodId, filters.periodId));
      }
      if (filters?.from) {
        conditions.push(gte(journalEntries.entryDate, filters.from));
      }
      if (filters?.to) {
        conditions.push(lte(journalEntries.entryDate, filters.to));
      }
      if (filters?.sourceType) {
        conditions.push(eq(journalEntries.sourceType, filters.sourceType));
      }

      const entries = await tx
        .select()
        .from(journalEntries)
        .where(and(...conditions))
        .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt));

      if (entries.length === 0) {
        return [];
      }

      const entryIds = entries.map((e) => e.id);
      const lines = await tx
        .select()
        .from(journalLines)
        .where(
          and(
            eq(journalLines.businessId, businessId),
            inArray(journalLines.journalEntryId, entryIds),
          ),
        )
        .orderBy(asc(journalLines.lineNumber));

      const linesByEntry = new Map<string, Array<typeof journalLines.$inferSelect>>();
      for (const line of lines) {
        const list = linesByEntry.get(line.journalEntryId) ?? [];
        list.push(line);
        linesByEntry.set(line.journalEntryId, list);
      }

      return entries.map((entry) => serializeEntry(entry, linesByEntry.get(entry.id) ?? []));
    });
  }

  async getById(businessId: string, journalId: string): Promise<SerializedJournalEntry> {
    if (!isUuid(journalId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid journalId');
    }

    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(journalEntries)
        .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.id, journalId)))
        .limit(1);

      const entry = rows[0];
      if (!entry) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Journal entry not found');
      }

      const lines = await tx
        .select()
        .from(journalLines)
        .where(
          and(
            eq(journalLines.businessId, businessId),
            eq(journalLines.journalEntryId, entry.id),
          ),
        )
        .orderBy(asc(journalLines.lineNumber));

      return serializeEntry(entry, lines);
    });
  }

  /** The entries behind one bill, purchase or payment, with its returns and cancellations, oldest first. */
  async forDocument(businessId: string, rawKind: string, id: string): Promise<AccountEntry[]> {
    const kind = ACCOUNTED.find((k) => k === rawKind);
    if (!kind || !isUuid(id)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid document');
    }
    // A journal names its record in source_id. Payments have none; their document names the journal.
    const bySource = (sources: SQL) => sql`
      SELECT j.id FROM journal_entries j
      WHERE j.business_id = ${businessId} AND j.source_type NOT IN ('MANUAL', 'ADJUSTMENT', 'REVERSAL')
        AND j.source_id IN (${sources})`;
    const [exists, own] = {
      sale: [
        sql`SELECT 1 FROM sales WHERE business_id = ${businessId} AND id = ${id}`,
        bySource(sql`SELECT ${id}::text
          UNION SELECT r.id::text FROM sales_returns r WHERE r.business_id = ${businessId} AND r.sale_id = ${id}`),
      ],
      purchase: [
        sql`SELECT 1 FROM supplier_bills WHERE business_id = ${businessId} AND id = ${id}`,
        bySource(sql`SELECT ${id}::text
          UNION SELECT b.grn_id::text FROM supplier_bills b WHERE b.business_id = ${businessId} AND b.id = ${id} AND b.grn_id IS NOT NULL
          UNION SELECT r.id::text FROM purchase_returns r WHERE r.business_id = ${businessId} AND (r.bill_id = ${id}
            OR r.grn_id = (SELECT b.grn_id FROM supplier_bills b WHERE b.business_id = ${businessId} AND b.id = ${id}))`),
      ],
      payment: [
        sql`SELECT 1 FROM subledger_documents WHERE business_id = ${businessId} AND id = ${id}`,
        sql`SELECT d.journal_entry_id AS id FROM subledger_documents d WHERE d.business_id = ${businessId} AND d.id = ${id}`,
      ],
    }[kind] as [SQL, SQL];

    return this.db.withTenant(businessId, async (tx) => {
      if ((await tx.execute(exists)).rows.length === 0) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Document not found');
      }
      const found = await tx.execute(sql`
        WITH own AS (${own})
        SELECT id FROM own
        UNION
        SELECT r.id FROM journal_entries r JOIN own ON own.id = r.reversal_of_entry_id WHERE r.business_id = ${businessId}`);
      const ids = found.rows.map((r) => String(r.id));
      if (ids.length === 0) return [];
      const rows = await tx
        .select({ entry: journalEntries, line: journalLines, account: chartOfAccounts.name })
        .from(journalEntries)
        .innerJoin(journalLines, and(eq(journalLines.businessId, journalEntries.businessId), eq(journalLines.journalEntryId, journalEntries.id)))
        .innerJoin(chartOfAccounts, and(eq(chartOfAccounts.businessId, journalLines.businessId), eq(chartOfAccounts.id, journalLines.accountId)))
        .where(and(eq(journalEntries.businessId, businessId), inArray(journalEntries.id, ids)))
        // Entries saved together share a time, so their numbers decide.
        .orderBy(asc(journalEntries.createdAt), asc(journalEntries.entryNumber), asc(journalLines.lineNumber));

      const entries = new Map<string, AccountEntry>();
      for (const { entry, line, account } of rows) {
        const { entryNumber, entryDate, description, sourceType } = entry;
        const seen = entries.get(entry.id) ?? { id: entry.id, entryNumber, entryDate, description, sourceType, lines: [] };
        seen.lines.push({ id: line.id, account, debitPaise: bigintToPaise(line.debitPaise), creditPaise: bigintToPaise(line.creditPaise) });
        entries.set(entry.id, seen);
      }
      return [...entries.values()];
    });
  }
}
