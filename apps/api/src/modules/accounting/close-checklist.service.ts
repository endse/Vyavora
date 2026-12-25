import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { bigintToPaise } from '../../common/money';
import type { DbTransaction } from '../../database/database.service';
import { STARTER_COA_CODES } from './coa-template';

export interface CloseCheck {
  code: string;
  /** BLOCK stops the close; WARN is recorded with the close run for the reviewer. */
  status: 'PASS' | 'WARN' | 'BLOCK';
  message: string;
  details?: Record<string, unknown>;
}

export interface CloseFacts {
  unbalancedEntries: number;
  draftEntries: number;
  earlierOpenPeriods: string[];
  negativeCashAccounts: Array<{ code: string; name: string; balancePaise: number }>;
  receivables: { ledgerPaise: number; subledgerPaise: number };
  payables: { ledgerPaise: number; subledgerPaise: number };
  openStockShortages: number;
  stockLossItcPaise: number;
  suspensePaise: number;
  gst: { outputPaise: number; inputPaise: number };
}

export function buildCloseChecks(facts: CloseFacts): CloseCheck[] {
  const count = (
    code: string,
    failStatus: 'WARN' | 'BLOCK',
    n: number,
    ok: string,
    bad: string,
  ): CloseCheck =>
    n === 0
      ? { code, status: 'PASS', message: ok }
      : { code, status: failStatus, message: `${n} ${bad}`, details: { count: n } };

  const control = (
    code: string,
    label: string,
    totals: { ledgerPaise: number; subledgerPaise: number },
  ): CloseCheck => {
    const differencePaise = totals.ledgerPaise - totals.subledgerPaise;
    return {
      code,
      status: differencePaise === 0 ? 'PASS' : 'WARN',
      message:
        differencePaise === 0
          ? `${label} ledger matches open documents`
          : `${label} ledger differs from open documents`,
      details: { ...totals, differencePaise },
    };
  };

  return [
    count(
      'JOURNALS_BALANCED',
      'BLOCK',
      facts.unbalancedEntries,
      'All posted journals balance',
      'posted journal(s) do not balance',
    ),
    count(
      'NO_DRAFT_JOURNALS',
      'BLOCK',
      facts.draftEntries,
      'No draft journals in this period',
      'draft journal(s) remain in this period',
    ),
    {
      code: 'EARLIER_PERIODS_CLOSED',
      status: facts.earlierOpenPeriods.length === 0 ? 'PASS' : 'WARN',
      message:
        facts.earlierOpenPeriods.length === 0
          ? 'All earlier periods are closed'
          : `Earlier periods are still open: ${facts.earlierOpenPeriods.join(', ')}`,
    },
    {
      code: 'CASH_BANK_NOT_NEGATIVE',
      status: facts.negativeCashAccounts.length === 0 ? 'PASS' : 'WARN',
      message:
        facts.negativeCashAccounts.length === 0
          ? 'No cash or bank account is negative'
          : `Negative balance in ${facts.negativeCashAccounts.map((a) => a.name).join(', ')}`,
      details: { accounts: facts.negativeCashAccounts },
    },
    control('RECEIVABLES_RECONCILED', 'Receivables', facts.receivables),
    control('PAYABLES_RECONCILED', 'Payables', facts.payables),
    count(
      'INVENTORY_SHORTAGES_RESOLVED',
      'WARN',
      facts.openStockShortages,
      'No unresolved stock shortages',
      'stock shortage(s) are unresolved',
    ),
    {
      code: 'STOCK_LOSS_GST_CREDIT',
      status: facts.stockLossItcPaise === 0 ? 'PASS' : 'WARN',
      message:
        facts.stockLossItcPaise === 0
          ? 'No GST credit to review for written-off stock'
          : 'Written-off stock may need GST credit reversed; review before filing',
      details: { estimatedItcPaise: facts.stockLossItcPaise },
    },
    {
      code: 'PAYMENT_CLEARING_EMPTY',
      status: facts.suspensePaise === 0 ? 'PASS' : 'WARN',
      message:
        facts.suspensePaise === 0
          ? 'Payment clearing is fully settled'
          : 'Payment clearing still holds unsettled amounts',
      details: { balancePaise: facts.suspensePaise },
    },
    {
      code: 'GST_POSITION',
      status: 'PASS',
      message: 'GST position at period end, for review',
      details: { ...facts.gst, netPayablePaise: facts.gst.outputPaise - facts.gst.inputPaise },
    },
  ];
}

@Injectable()
export class CloseChecklistService {
  async evaluateInTx(
    tx: DbTransaction,
    businessId: string,
    period: { id: string; startDate: string; endDate: string },
  ): Promise<CloseCheck[]> {
    const one = async <T>(query: ReturnType<typeof sql>): Promise<T> =>
      (await tx.execute(query)).rows[0] as T;

    const { n: unbalancedEntries } = await one<{ n: string }>(sql`
      SELECT COUNT(*) AS n FROM (
        SELECT je.id
        FROM journal_entries je
        LEFT JOIN journal_lines jl
          ON jl.business_id = je.business_id AND jl.journal_entry_id = je.id
        WHERE je.business_id = ${businessId} AND je.period_id = ${period.id}
          AND je.status IN ('POSTED', 'REVERSED')
        GROUP BY je.id
        HAVING COALESCE(SUM(jl.debit_paise), 0) <> COALESCE(SUM(jl.credit_paise), 0)
      ) unbalanced
    `);
    const { n: draftEntries } = await one<{ n: string }>(sql`
      SELECT COUNT(*) AS n FROM journal_entries
      WHERE business_id = ${businessId} AND period_id = ${period.id} AND status = 'DRAFT'
    `);
    const earlier = await tx.execute(sql`
      SELECT code FROM accounting_periods
      WHERE business_id = ${businessId} AND status = 'OPEN' AND end_date < ${period.startDate}
      ORDER BY start_date
    `);

    // Closing balances (debit positive) per account. REVERSED originals stay in, because their
    // compensating entry is a separate POSTED journal.
    const balances = await tx.execute(sql`
      SELECT coa.code, coa.name,
        (coa.code IN (${STARTER_COA_CODES.CASH}, ${STARTER_COA_CODES.BANK})
          OR EXISTS (
            SELECT 1 FROM cash_bank_accounts cba
            WHERE cba.business_id = coa.business_id AND cba.account_id = coa.id
              AND cba.account_kind IN ('CASH', 'BANK')
          )) AS is_cash,
        COALESCE(SUM(jl.debit_paise - jl.credit_paise), 0) AS balance
      FROM chart_of_accounts coa
      JOIN journal_lines jl ON jl.business_id = coa.business_id AND jl.account_id = coa.id
      JOIN journal_entries je ON je.business_id = jl.business_id AND je.id = jl.journal_entry_id
      WHERE coa.business_id = ${businessId}
        AND je.status IN ('POSTED', 'REVERSED')
        AND je.entry_date <= ${period.endDate}
      GROUP BY coa.id, coa.business_id, coa.code, coa.name
    `);
    const rows = (
      balances.rows as Array<{ code: string; name: string; is_cash: boolean; balance: string }>
    ).map((r) => ({
      code: r.code,
      name: r.name,
      isCash: r.is_cash,
      balancePaise: bigintToPaise(BigInt(r.balance)),
    }));
    const balanceOf = (...codes: string[]) =>
      rows.filter((r) => codes.includes(r.code)).reduce((sum, r) => sum + r.balancePaise, 0);

    const openDocuments = async (docType: 'INVOICE' | 'BILL'): Promise<number> => {
      const { total } = await one<{ total: string }>(sql`
        SELECT COALESCE(SUM(d.total_paise - COALESCE((
          SELECT SUM(a.amount_paise)
          FROM subledger_allocations a
          LEFT JOIN journal_entries je
            ON je.business_id = a.business_id AND je.id = a.journal_entry_id
          WHERE a.business_id = d.business_id AND a.target_doc_id = d.id
            AND (a.journal_entry_id IS NULL OR je.entry_date <= ${period.endDate})
        ), 0)), 0) AS total
        FROM subledger_documents d
        WHERE d.business_id = ${businessId} AND d.doc_type = ${docType}
          AND d.doc_date <= ${period.endDate}
      `);
      return bigintToPaise(BigInt(total));
    };

    // Supplier credit and money paid ahead already reduce the ledger balance. Until the bill they
    // settle is itself dated, they still count as unused.
    const { total: unusedSupplierCredit } = await one<{ total: string }>(sql`
      SELECT COALESCE(SUM(d.total_paise - COALESCE((
        SELECT SUM(a.amount_paise)
        FROM subledger_allocations a
        LEFT JOIN journal_entries je
          ON je.business_id = a.business_id AND je.id = a.journal_entry_id
        JOIN subledger_documents bill
          ON bill.business_id = a.business_id AND bill.id = a.target_doc_id
        WHERE a.business_id = d.business_id AND a.source_doc_id = d.id
          AND bill.doc_date <= ${period.endDate}
          AND (a.journal_entry_id IS NULL OR je.entry_date <= ${period.endDate})
      ), 0)), 0) AS total
      FROM subledger_documents d
      WHERE d.business_id = ${businessId} AND d.doc_type IN ('DEBIT_NOTE', 'PAYMENT')
        AND d.doc_date <= ${period.endDate}
    `);

    const { n: openStockShortages } = await one<{ n: string }>(sql`
      SELECT COUNT(*) AS n FROM inventory_shortages
      WHERE business_id = ${businessId} AND status = 'OPEN'
        AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${period.endDate}::date
    `);

    const { total: stockLossItc } = await one<{ total: string }>(sql`
      SELECT COALESCE(SUM(estimated_itc_paise), 0) AS total FROM stock_losses
      WHERE business_id = ${businessId}
        AND loss_date BETWEEN ${period.startDate} AND ${period.endDate}
    `);

    const C = STARTER_COA_CODES;
    return buildCloseChecks({
      unbalancedEntries: Number(unbalancedEntries),
      draftEntries: Number(draftEntries),
      earlierOpenPeriods: (earlier.rows as Array<{ code: string }>).map((r) => r.code),
      negativeCashAccounts: rows
        .filter((r) => r.isCash && r.balancePaise < 0)
        .map(({ code, name, balancePaise }) => ({ code, name, balancePaise })),
      receivables: {
        ledgerPaise: balanceOf(C.ACCOUNTS_RECEIVABLE),
        subledgerPaise: await openDocuments('INVOICE'),
      },
      payables: {
        ledgerPaise: 0 - balanceOf(C.ACCOUNTS_PAYABLE),
        subledgerPaise: (await openDocuments('BILL')) - bigintToPaise(BigInt(unusedSupplierCredit)),
      },
      openStockShortages: Number(openStockShortages),
      stockLossItcPaise: bigintToPaise(BigInt(stockLossItc)),
      suspensePaise: balanceOf(C.PAYMENT_CLEARING),
      gst: {
        outputPaise: 0 - balanceOf(C.OUTPUT_CGST, C.OUTPUT_SGST, C.OUTPUT_IGST),
        inputPaise: balanceOf(C.INPUT_CGST, C.INPUT_SGST, C.INPUT_IGST),
      },
    });
  }
}
