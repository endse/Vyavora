import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { CustomerHistoryEntry } from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise } from '../../common/money';
import { parsePageLimit } from '../../common/pagination';
import { DatabaseService } from '../../database/database.service';
import { businessCustomers } from '../../database/schema';
import { STARTER_COA_CODES as C } from '../accounting/coa-template';

/** Entries sort by business date first, so the cursor carries it as well as the time of entry. */
const CursorSchema = z.object({
  date: z.string().date(),
  createdAt: z.string().datetime({ precision: 6 }),
  id: z.string().uuid(),
});
type Cursor = z.infer<typeof CursorSchema>;

function readCursor(raw?: string): Cursor | null {
  if (!raw) return null;
  try {
    return CursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch {
    throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid pagination cursor');
  }
}

type Row = Omit<CustomerHistoryEntry, 'amountPaise' | 'dueChangePaise' | 'balancePaise' | 'paidPaise'> & {
  amountPaise: string;
  dueChangePaise: string;
  balancePaise: string;
  paidPaise: string | null;
  createdAt: string;
};

@Injectable()
export class CustomerHistoryService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  /** Everything between the shop and one customer, newest first. */
  async getHistory(businessId: string, customerId: string, query: { limit?: string; cursor?: string }) {
    const limit = parsePageLimit(query.limit);
    const after = readCursor(query.cursor);
    const rows = await this.db.withTenant(businessId, async (tx) => {
      const [customer] = await tx
        .select({ id: businessCustomers.id })
        .from(businessCustomers)
        .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)));
      if (!customer) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');

      // Left out, because another entry already tells it: the money-owed part of a bill, the credit
      // note of a return, and an advance, which is what remains of a payment.
      // `due` is what each entry does to the amount owed, so the newest balance is the amount owed now.
      const res = await tx.execute(sql`
        WITH entries AS (
          SELECT s.id, 'BILL' AS type, s.sale_date AS date, s.created_at, s.invoice_number AS number,
            s.total_paise AS amount, s.credit_paise AS due, s.paid_paise AS paid, s.id AS sale_id, NULL::uuid AS journal_id
          FROM sales s
          WHERE s.business_id = ${businessId} AND s.customer_id = ${customerId}
          UNION ALL
          SELECT r.id, 'RETURN', r.return_date, r.created_at, r.credit_note_number, r.total_paise,
            -(r.ar_applied_paise + CASE WHEN r.refund_mode = 'STORE_CREDIT' THEN r.refund_paise ELSE 0 END), NULL, r.sale_id, NULL
          FROM sales_returns r
          JOIN sales s ON s.business_id = r.business_id AND s.id = r.sale_id
          WHERE r.business_id = ${businessId} AND s.customer_id = ${customerId}
          UNION ALL
          SELECT d.id,
            CASE WHEN first.source_type = 'OPENING_BALANCE'
              THEN CASE WHEN first.id = j.id THEN 'OPENING' ELSE 'OPENING_CANCELLED' END
            ELSE CASE d.doc_type WHEN 'RECEIPT' THEN 'PAYMENT' WHEN 'CANCELLATION' THEN 'PAYMENT_CANCELLED' WHEN 'CREDIT_NOTE' THEN 'INVOICE_CANCELLED' ELSE d.doc_type END END,
            d.doc_date,
            -- A corrected opening balance is cancelled and entered again at the same moment, in that order.
            d.created_at + CASE WHEN first.source_type = 'OPENING_BALANCE' AND first.id = j.id
              THEN interval '1 microsecond' ELSE interval '0' END,
            d.doc_number, d.total_paise,
            CASE WHEN d.doc_type IN ('INVOICE', 'REFUND', 'CANCELLATION') THEN d.total_paise ELSE -d.total_paise END, NULL, NULL,
            CASE WHEN d.doc_type IN ('RECEIPT', 'REFUND', 'CANCELLATION') AND first.source_type <> 'OPENING_BALANCE' THEN d.journal_entry_id END
          FROM subledger_documents d
          JOIN journal_entries j ON j.business_id = d.business_id AND j.id = d.journal_entry_id
          JOIN journal_entries first ON first.business_id = j.business_id AND first.id = COALESCE(j.reversal_of_entry_id, j.id)
          WHERE d.business_id = ${businessId} AND d.ledger_type = 'AR' AND d.party_id = ${customerId}
            AND (d.doc_type IN ('RECEIPT', 'REFUND', 'INVOICE', 'CREDIT_NOTE', 'CANCELLATION')
              OR (d.doc_type = 'ADVANCE' AND first.source_type = 'OPENING_BALANCE'))
            AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.business_id = d.business_id AND s.ar_document_id = d.id)
            AND NOT EXISTS (
              SELECT 1 FROM sales_returns r WHERE r.business_id = d.business_id AND r.journal_entry_id = d.journal_entry_id)
        ), khata AS (
          SELECT *, SUM(due) OVER (ORDER BY date, created_at, id ROWS UNBOUNDED PRECEDING) AS balance FROM entries
        ), page AS (
          SELECT * FROM khata
          ${after ? sql`WHERE (date, created_at, id) < (${after.date}::date, ${after.createdAt}::timestamptz, ${after.id}::uuid)` : sql``}
          ORDER BY date DESC, created_at DESC, id DESC
          LIMIT ${limit + 1}
        )
        SELECT p.id, p.type, p.date::text AS date, p.number, p.amount::text AS "amountPaise",
          p.due::text AS "dueChangePaise", p.balance::text AS "balancePaise", p.paid::text AS "paidPaise",
          p.sale_id AS "saleId",
          (SELECT a.name FROM journal_lines l
            JOIN chart_of_accounts a ON a.business_id = l.business_id AND a.id = l.account_id
            WHERE l.business_id = ${businessId} AND l.journal_entry_id = p.journal_id
              AND (a.code IN (${C.CASH}, ${C.BANK}, ${C.PAYMENT_CLEARING}) OR EXISTS (
                SELECT 1 FROM cash_bank_accounts cb WHERE cb.business_id = l.business_id AND cb.account_id = l.account_id))
            ORDER BY l.line_number LIMIT 1) AS account,
          (SELECT COUNT(*)::int FROM document_attachments f
            WHERE f.business_id = ${businessId} AND f.entity_type = 'SALE' AND f.removed_at IS NULL
              AND p.type = 'BILL' AND f.entity_id = p.id) AS "fileCount",
          to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
        FROM page p
        ORDER BY p.date DESC, p.created_at DESC, p.id DESC
      `);
      return res.rows as unknown as Row[];
    });

    const hasMore = rows.length > limit;
    const pageRows = rows.slice(0, limit);
    const last = pageRows[pageRows.length - 1];
    const next: Cursor | null = hasMore && last ? { date: last.date, createdAt: last.createdAt, id: last.id } : null;
    const items: CustomerHistoryEntry[] = pageRows.map(({ createdAt: _createdAt, ...row }) => ({
      ...row,
      amountPaise: bigintToPaise(BigInt(row.amountPaise)),
      dueChangePaise: bigintToPaise(BigInt(row.dueChangePaise)),
      balancePaise: bigintToPaise(BigInt(row.balancePaise)),
      paidPaise: row.paidPaise === null ? null : bigintToPaise(BigInt(row.paidPaise)),
    }));
    return {
      items,
      pagination: { limit, nextCursor: next ? Buffer.from(JSON.stringify(next)).toString('base64url') : null, hasMore },
    };
  }
}
