import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CancelEntrySchema,
  MOVE_LABELS,
  MoneyMoveSchema,
  type MoneyBook,
  type MoneyEntry,
  type MoneyEntryType,
  type MoneyMoveDto,
  type MoneyMoveKind,
  type MoneySide,
} from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { IdempotencyService } from '../../common/idempotency.service';
import { paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { expenses, journalEntries, moneyMoves } from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES as C } from '../accounting/coa-template';
import { JournalService } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { SubledgerService } from '../accounting/subledger.service';
import { conflict, notFound, notInFuture } from './commerce-errors';
import type { PostingActor } from './procurement.service';

const ENTRY_TYPES: Record<string, MoneyEntryType> = {
  SALE: 'SALE',
  SALES_RETURN: 'SALE_RETURN',
  AR_RECEIPT: 'PAYMENT_IN',
  AP_PAYMENT: 'PAYMENT_OUT',
  EXPENSE: 'EXPENSE',
  MONEY_MOVE: 'MONEY_MOVE',
  OPENING_BALANCE: 'OPENING',
  DAY_END: 'DAY_END',
};
/** A wrong bill is corrected with a return instead, because its goods and GST have to come back too. */
const CANCELLABLE = new Set(['AR_RECEIPT', 'AP_PAYMENT', 'EXPENSE', 'MONEY_MOVE']);

const joined = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' · ');

interface BookRow {
  id: string;
  date: string;
  source_type: string;
  description: string;
  entry_number: string;
  is_cancellation: boolean;
  cancelled: string | null;
  cash: string;
  bank: string;
  sale_id: string | null;
  invoice_number: string | null;
  credit_note_number: string | null;
  doc_number: string | null;
  party_name: string | null;
  expense_number: string | null;
  expense_type: string | null;
  expense_note: string | null;
  move_number: string | null;
  move_kind: MoneyMoveKind | null;
  move_note: string | null;
}

/** The shop's cash drawer and bank: money moved without a bill, the book of both, and cancelling. */
@Injectable()
export class MoneyService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(SubledgerService) private readonly subledger: SubledgerService,
  ) {}

  async move(actor: PostingActor, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(MoneyMoveSchema, rawBody);
    notInFuture(dto.date);
    const { businessId } = actor;
    const res = await this.idempotency.execute({
      businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'money.move', body: dto },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const id = crypto.randomUUID();
        const { formatted: number } = await this.sequences.nextNumber(tx, businessId, 'MOV', dto.date);
        const [into, outOf] = this.moveAccounts(dto);
        const journal = await this.journals.postJournalInTx(tx, {
          ...actor,
          entryDate: dto.date,
          description: joined(`${MOVE_LABELS[dto.kind]} ${number}`, dto.note),
          sourceType: 'MONEY_MOVE',
          sourceId: id,
          lines: [
            { accountId: await this.accountId(tx, businessId, into), debitPaise: dto.amountPaise, creditPaise: 0 },
            { accountId: await this.accountId(tx, businessId, outOf), debitPaise: 0, creditPaise: dto.amountPaise },
          ],
        });
        await tx.insert(moneyMoves).values({
          id,
          businessId,
          moveNumber: number,
          kind: dto.kind,
          place: dto.place ?? null,
          moveDate: dto.date,
          amountPaise: paiseToBigint(dto.amountPaise),
          note: dto.note || null,
          journalEntryId: journal.id,
          createdByActorId: actor.actorId,
        });
        return { id, number, entryId: journal.id };
      },
    });
    return res.response;
  }

  /** Undoes a payment, an expense or a money move. The wrong entry and its opposite both stay. */
  async cancel(actor: PostingActor, entryId: string, rawBody: unknown, idempotencyKey?: string) {
    const { reason } = parseWithZod(CancelEntrySchema, rawBody);
    const { businessId } = actor;
    const res = await this.idempotency.execute({
      businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'entry.cancel', entryId, reason },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const [entry] = await tx
          .select()
          .from(journalEntries)
          .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.id, entryId)))
          .for('update');
        if (!entry) throw notFound('Entry not found');
        if (entry.status === 'REVERSED') throw conflict('This was already cancelled');
        if (!CANCELLABLE.has(entry.sourceType)) throw conflict('This entry cannot be cancelled here');
        const { reversalJournal } = await this.cancelInTx(tx, actor, entry, reason);
        return { entryId, cancelledByEntryId: reversalJournal.id };
      },
    });
    return res.response;
  }

  private async cancelInTx(
    tx: DbTransaction,
    actor: PostingActor,
    entry: typeof journalEntries.$inferSelect,
    reason: string,
  ) {
    if (entry.sourceType === 'AR_RECEIPT' || entry.sourceType === 'AP_PAYMENT') {
      return this.subledger.cancelSettlementInTx(tx, actor, entry.id, reason);
    }
    if (entry.sourceType === 'EXPENSE') {
      const [expense] = await tx
        .select({ dueId: expenses.apDocumentId, number: expenses.expenseNumber })
        .from(expenses)
        .where(and(eq(expenses.businessId, actor.businessId), eq(expenses.journalEntryId, entry.id)));
      if (expense?.dueId) {
        if (await this.subledger.isSettledInTx(tx, actor.businessId, expense.dueId)) {
          throw conflict(`${expense.number} has been paid. Cancel the payment first`);
        }
        return this.subledger.reverseDueInTx(tx, actor, expense.dueId, { reason }, ['EXPENSE'], 'CAN');
      }
    }
    return this.journals.reverseJournalInTx(tx, {
      ...actor,
      journalId: entry.id,
      reason,
      allowedSourceTypes: [entry.sourceType],
    });
  }

  /** What went into and out of the drawer and the bank between two dates. */
  async book(businessId: string, from: string, to: string): Promise<MoneyBook> {
    return this.db.withTenant(businessId, async (tx) => {
      const { entries, beforeCashPaise, beforeBankPaise } = await this.entriesInTx(tx, businessId, from, to);
      const side = (beforePaise: number, key: 'cashPaise' | 'bankPaise'): MoneySide => {
        // The shop starts with its opening balance; it did not come in that day.
        const startPaise = beforePaise + entries.filter((e) => e.type === 'OPENING').reduce((sum, e) => sum + e[key], 0);
        const moved = entries.filter((e) => e.type !== 'OPENING');
        // An entry and its cancellation leave both totals as if neither had happened.
        const live = moved.filter((e) => e.cancelled === null).map((e) => e[key]);
        const cancelledNet = moved.filter((e) => e.cancelled !== null).reduce((sum, e) => sum + e[key], 0);
        const inPaise = live.reduce((sum, paise) => sum + Math.max(0, paise), 0) + Math.max(0, cancelledNet);
        const outPaise = live.reduce((sum, paise) => sum + Math.max(0, -paise), 0) + Math.max(0, -cancelledNet);
        return { startPaise, inPaise, outPaise, endPaise: startPaise + inPaise - outPaise };
      };
      return { from, to, cash: side(beforeCashPaise, 'cashPaise'), bank: side(beforeBankPaise, 'bankPaise'), entries };
    });
  }

  /** Every entry that touched the drawer or the bank, newest first, and what both held before them. */
  async entriesInTx(tx: DbTransaction, businessId: string, from: string, to: string) {
    const res = await tx.execute(sql`
      WITH moved AS (
        SELECT l.journal_entry_id AS id,
          SUM(l.debit_paise - l.credit_paise) FILTER (WHERE a.code = ${C.CASH}) AS cash,
          SUM(l.debit_paise - l.credit_paise) FILTER (WHERE a.code = ${C.BANK}) AS bank
        FROM journal_lines l
        JOIN chart_of_accounts a ON a.business_id = l.business_id AND a.id = l.account_id
        JOIN journal_entries j ON j.business_id = l.business_id AND j.id = l.journal_entry_id
        WHERE l.business_id = ${businessId} AND a.code IN (${C.CASH}, ${C.BANK})
          AND j.status IN ('POSTED', 'REVERSED') AND j.entry_date BETWEEN ${from} AND ${to}
        GROUP BY l.journal_entry_id
      )
      SELECT j.id, j.entry_date::text AS date, first.source_type, first.description, j.entry_number,
        j.reversal_of_entry_id IS NOT NULL AS is_cancellation,
        regexp_replace(undo.description, '^Reversal of [^:]*: ', '') AS cancelled,
        COALESCE(m.cash, 0) AS cash, COALESCE(m.bank, 0) AS bank,
        COALESCE(s.id, ret.sale_id) AS sale_id, s.invoice_number, ret.credit_note_number,
        d.doc_number, COALESCE(c.display_name, v.display_name) AS party_name,
        e.expense_number, t.name AS expense_type, NULLIF(e.description, t.name) AS expense_note,
        mv.move_number, mv.kind AS move_kind, mv.note AS move_note
      FROM moved m
      JOIN journal_entries j ON j.business_id = ${businessId} AND j.id = m.id
      -- A cancellation is described by the entry it undoes.
      JOIN journal_entries first ON first.business_id = j.business_id AND first.id = COALESCE(j.reversal_of_entry_id, j.id)
      LEFT JOIN journal_entries undo ON undo.business_id = j.business_id AND undo.id = first.reversed_by_entry_id
      LEFT JOIN sales s ON first.source_type = 'SALE' AND s.business_id = j.business_id AND s.id::text = first.source_id
      LEFT JOIN sales_returns ret ON first.source_type = 'SALES_RETURN'
        AND ret.business_id = j.business_id AND ret.id::text = first.source_id
      LEFT JOIN sales rs ON rs.business_id = j.business_id AND rs.id = ret.sale_id
      LEFT JOIN subledger_documents d ON first.source_type IN ('AR_RECEIPT', 'AP_PAYMENT')
        AND d.business_id = j.business_id AND d.journal_entry_id = first.id AND d.doc_type IN ('RECEIPT', 'PAYMENT')
      LEFT JOIN expenses e ON first.source_type = 'EXPENSE' AND e.business_id = j.business_id AND e.journal_entry_id = first.id
      LEFT JOIN expense_categories t ON t.business_id = e.business_id AND t.id = e.category_id
      LEFT JOIN money_moves mv ON first.source_type = 'MONEY_MOVE'
        AND mv.business_id = j.business_id AND mv.journal_entry_id = first.id
      LEFT JOIN business_customers c ON c.business_id = j.business_id AND c.id = COALESCE(s.customer_id, rs.customer_id, d.party_id)
      LEFT JOIN business_suppliers v ON v.business_id = j.business_id AND v.id = COALESCE(e.supplier_id, d.party_id)
      ORDER BY j.entry_date DESC, j.created_at DESC, j.entry_number DESC
    `);
    const entries = (res.rows as unknown as BookRow[]).map((r) => this.entry(r));
    const before = await tx.execute(sql`
      SELECT COALESCE(SUM(l.debit_paise - l.credit_paise) FILTER (WHERE a.code = ${C.CASH}), 0) AS cash,
        COALESCE(SUM(l.debit_paise - l.credit_paise) FILTER (WHERE a.code = ${C.BANK}), 0) AS bank
      FROM journal_lines l
      JOIN chart_of_accounts a ON a.business_id = l.business_id AND a.id = l.account_id
      JOIN journal_entries j ON j.business_id = l.business_id AND j.id = l.journal_entry_id
      WHERE l.business_id = ${businessId} AND a.code IN (${C.CASH}, ${C.BANK})
        AND j.status IN ('POSTED', 'REVERSED') AND j.entry_date < ${from}
    `);
    const start = before.rows[0] as { cash: string; bank: string };
    return { entries, beforeCashPaise: Number(start.cash), beforeBankPaise: Number(start.bank) };
  }

  private entry(r: BookRow): MoneyEntry {
    const type = ENTRY_TYPES[r.source_type] ?? 'OTHER';
    const [title, number, note] = ((): [string, string, string | null] => {
      switch (type) {
        case 'SALE':
          return [joined('Bill', r.party_name), r.invoice_number!, null];
        case 'SALE_RETURN':
          return [joined('Goods returned', r.party_name), r.credit_note_number!, null];
        case 'PAYMENT_IN':
          return [`Received from ${r.party_name}`, r.doc_number!, null];
        case 'PAYMENT_OUT':
          return [`Paid to ${r.party_name}`, r.doc_number!, null];
        case 'EXPENSE':
          return [joined(r.expense_type, r.party_name), r.expense_number!, r.expense_note];
        case 'MONEY_MOVE':
          return [MOVE_LABELS[r.move_kind!], r.move_number!, r.move_note];
        case 'OPENING':
          return ['Opening balance', r.entry_number, null];
        default:
          return [r.description, r.entry_number, null];
      }
    })();
    return {
      id: r.id,
      date: r.date,
      type,
      title,
      number,
      note,
      cashPaise: Number(r.cash),
      bankPaise: Number(r.bank),
      cancelled: r.cancelled,
      isCancellation: r.is_cancellation,
      canCancel: r.cancelled === null && CANCELLABLE.has(r.source_type),
      moveKind: r.move_kind,
      saleId: r.sale_id,
    };
  }

  /** The account money goes into, then the one it comes out of. */
  private moveAccounts(dto: MoneyMoveDto): [string, string] {
    if (dto.kind === 'CASH_TO_BANK') return [C.BANK, C.CASH];
    if (dto.kind === 'BANK_TO_CASH') return [C.CASH, C.BANK];
    const place = dto.place === 'BANK' ? C.BANK : C.CASH;
    return dto.kind === 'OWNER_ADDED' ? [place, C.OWNERS_CAPITAL] : [C.OWNERS_DRAWINGS, place];
  }

  private async accountId(tx: DbTransaction, businessId: string, code: string): Promise<string> {
    return (await this.accounts.getByCodeInTx(tx, businessId, code)).id;
  }
}
