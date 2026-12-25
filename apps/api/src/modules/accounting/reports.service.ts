import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { isUuid } from './accounting.types';
import { STARTER_COA_CODES } from './coa-template';
import { getCurrentIstDateString } from './sequence.service';

export interface ReportMetadata {
  businessId: string;
  currency: 'INR';
  asOf: string;
  generatedAt: string;
  ledgerSequenceWatermark: number;
}

const CASH_FLOW_CODES = new Set<string>([
  STARTER_COA_CODES.CASH,
  STARTER_COA_CODES.BANK,
  STARTER_COA_CODES.PAYMENT_CLEARING,
]);

function daysBetween(earlierIso: string, laterIso: string): number {
  const d1 = Date.parse(`${earlierIso}T00:00:00Z`);
  const d2 = Date.parse(`${laterIso}T00:00:00Z`);
  return Math.floor((d2 - d1) / 86_400_000);
}

function toPaise<K extends string>(amounts: Record<K, bigint>): Record<K, number> {
  return Object.fromEntries(
    Object.entries<bigint>(amounts).map(([key, value]) => [key, bigintToPaise(value)]),
  ) as Record<K, number>;
}

@Injectable()
export class ReportsService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  private async getMetadataInTx(
    tx: DbTransaction,
    businessId: string,
    asOf: string,
  ): Promise<ReportMetadata> {
    const res = await tx.execute(sql`
      SELECT COUNT(*) AS watermark
      FROM journal_entries
      WHERE business_id = ${businessId}
        AND status IN ('POSTED', 'REVERSED')
    `);
    const watermark = Number((res.rows[0] as { watermark?: string | number } | undefined)?.watermark ?? 0);
    return {
      businessId,
      currency: 'INR',
      asOf,
      generatedAt: new Date().toISOString(),
      ledgerSequenceWatermark: watermark,
    };
  }

  private async getCashAccountIdsInTx(tx: DbTransaction, businessId: string): Promise<Set<string>> {
    const res = await tx.execute(sql`
      SELECT id, code
      FROM chart_of_accounts
      WHERE business_id = ${businessId}
        AND (
          code IN (${STARTER_COA_CODES.CASH}, ${STARTER_COA_CODES.BANK}, ${STARTER_COA_CODES.PAYMENT_CLEARING})
          OR id IN (
            SELECT account_id FROM cash_bank_accounts WHERE business_id = ${businessId}
          )
        )
    `);
    const ids = new Set<string>();
    for (const row of res.rows as Array<{ id: string; code: string }>) {
      if (row.id) ids.add(row.id);
      if (CASH_FLOW_CODES.has(row.code)) ids.add(row.id);
    }
    return ids;
  }

  /**
   * Accurate account balances up to asOf (inclusive), properly excluding lines
   * belonging to DRAFT or future-dated journal entries.
   */
  private async getAccountTotalsUpToInTx(
    tx: DbTransaction,
    businessId: string,
    asOf: string,
    from?: string,
  ): Promise<
    Array<{
      accountId: string;
      code: string;
      name: string;
      accountType: string;
      normalBalance: string;
      totalDebit: bigint;
      totalCredit: bigint;
    }>
  > {
    const dateClause = from
      ? sql`AND je.entry_date >= ${from} AND je.entry_date <= ${asOf}`
      : sql`AND je.entry_date <= ${asOf}`;

    const res = await tx.execute(sql`
      SELECT
        coa.id AS account_id,
        coa.code,
        coa.name,
        coa.account_type,
        coa.normal_balance,
        COALESCE(agg.total_debit, 0) AS total_debit,
        COALESCE(agg.total_credit, 0) AS total_credit
      FROM chart_of_accounts coa
      LEFT JOIN (
        SELECT
          jl.account_id,
          SUM(jl.debit_paise) AS total_debit,
          SUM(jl.credit_paise) AS total_credit
        FROM journal_lines jl
        INNER JOIN journal_entries je
          ON je.business_id = jl.business_id
          AND je.id = jl.journal_entry_id
        WHERE jl.business_id = ${businessId}
          AND je.status IN ('POSTED', 'REVERSED')
          ${dateClause}
        GROUP BY jl.account_id
      ) agg ON agg.account_id = coa.id
      WHERE coa.business_id = ${businessId}
      ORDER BY coa.code ASC
    `);

    return (
      res.rows as Array<{
        account_id: string;
        code: string;
        name: string;
        account_type: string;
        normal_balance: string;
        total_debit: string | bigint;
        total_credit: string | bigint;
      }>
    ).map((r) => ({
      accountId: r.account_id,
      code: r.code,
      name: r.name,
      accountType: r.account_type,
      normalBalance: r.normal_balance,
      totalDebit: BigInt(r.total_debit),
      totalCredit: BigInt(r.total_credit),
    }));
  }

  async getTrialBalanceExact(businessId: string, asOf?: string) {
    const targetAsOf = asOf ?? getCurrentIstDateString();
    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, targetAsOf);
      const rows = await this.getAccountTotalsUpToInTx(tx, businessId, targetAsOf);

      let totalDebits = 0n;
      let totalCredits = 0n;

      const accounts = rows.map((row) => {
        const netRaw = row.totalDebit - row.totalCredit;
        const debitBalance = netRaw > 0n ? netRaw : 0n;
        const creditBalance = netRaw < 0n ? -netRaw : 0n;
        totalDebits += debitBalance;
        totalCredits += creditBalance;
        return {
          accountId: row.accountId,
          code: row.code,
          name: row.name,
          accountType: row.accountType,
          normalBalance: row.normalBalance,
          totalDebitPaise: bigintToPaise(row.totalDebit),
          totalCreditPaise: bigintToPaise(row.totalCredit),
          debitBalancePaise: bigintToPaise(debitBalance),
          creditBalancePaise: bigintToPaise(creditBalance),
          netBalancePaise: bigintToPaise(
            row.normalBalance === 'DEBIT'
              ? row.totalDebit - row.totalCredit
              : row.totalCredit - row.totalDebit,
          ),
        };
      });

      return {
        ...meta,
        accounts,
        totalDebitsPaise: bigintToPaise(totalDebits),
        totalCreditsPaise: bigintToPaise(totalCredits),
        isBalanced: totalDebits === totalCredits,
      };
    });
  }

  async getGeneralLedger(businessId: string, accountId: string, from: string, to: string) {
    if (!isUuid(accountId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid accountId');
    }

    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, to);

      const acctRes = await tx.execute(sql`
        SELECT id, code, name, account_type, normal_balance
        FROM chart_of_accounts
        WHERE business_id = ${businessId}
          AND id = ${accountId}
        LIMIT 1
      `);
      const acct = acctRes.rows[0] as
        | { id: string; code: string; name: string; account_type: string; normal_balance: string }
        | undefined;
      if (!acct) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Account not found in this business');
      }

      const openRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(jl.debit_paise), 0) AS dr,
          COALESCE(SUM(jl.credit_paise), 0) AS cr
        FROM journal_lines jl
        INNER JOIN journal_entries je
          ON je.business_id = jl.business_id
          AND je.id = jl.journal_entry_id
        WHERE jl.business_id = ${businessId}
          AND jl.account_id = ${accountId}
          AND je.status IN ('POSTED', 'REVERSED')
          AND je.entry_date < ${from}
      `);
      const openRow = openRes.rows[0] as { dr?: string | bigint; cr?: string | bigint } | undefined;
      const openDr = BigInt(openRow?.dr ?? 0);
      const openCr = BigInt(openRow?.cr ?? 0);
      const openingBalance = acct.normal_balance === 'DEBIT' ? openDr - openCr : openCr - openDr;

      const linesRes = await tx.execute(sql`
        SELECT
          je.id AS journal_entry_id,
          je.entry_number,
          je.entry_date,
          je.description,
          je.status,
          jl.line_number,
          jl.debit_paise,
          jl.credit_paise,
          jl.memo
        FROM journal_lines jl
        INNER JOIN journal_entries je
          ON je.business_id = jl.business_id
          AND je.id = jl.journal_entry_id
        WHERE jl.business_id = ${businessId}
          AND jl.account_id = ${accountId}
          AND je.status IN ('POSTED', 'REVERSED')
          AND je.entry_date >= ${from}
          AND je.entry_date <= ${to}
        ORDER BY je.entry_date ASC, je.created_at ASC, je.entry_number ASC, jl.line_number ASC
      `);

      let running = openingBalance;
      const entries = (
        linesRes.rows as Array<{
          journal_entry_id: string;
          entry_number: string;
          entry_date: string;
          description: string;
          status: string;
          line_number: number;
          debit_paise: string | bigint;
          credit_paise: string | bigint;
          memo: string | null;
        }>
      ).map((r) => {
        const dr = BigInt(r.debit_paise);
        const cr = BigInt(r.credit_paise);
        running += acct.normal_balance === 'DEBIT' ? dr - cr : cr - dr;
        return {
          journalEntryId: r.journal_entry_id,
          entryNumber: r.entry_number,
          entryDate: r.entry_date,
          description: r.description,
          status: r.status,
          lineNumber: r.line_number,
          memo: r.memo,
          debitPaise: bigintToPaise(dr),
          creditPaise: bigintToPaise(cr),
          runningBalancePaise: bigintToPaise(running),
        };
      });

      return {
        ...meta,
        from,
        to,
        account: {
          id: acct.id,
          code: acct.code,
          name: acct.name,
          accountType: acct.account_type,
          normalBalance: acct.normal_balance,
        },
        openingBalancePaise: bigintToPaise(openingBalance),
        closingBalancePaise: bigintToPaise(running),
        entries,
      };
    });
  }

  async getProfitLoss(
    businessId: string,
    from: string,
    to: string,
    basis: 'ACCRUAL' | 'CASH' = 'ACCRUAL',
  ) {
    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, to);

      if (basis === 'ACCRUAL') {
        const rows = await this.getAccountTotalsUpToInTx(tx, businessId, to, from);
        let totalIncome = 0n;
        let totalExpense = 0n;
        const income: Array<{ accountId: string; code: string; name: string; amountPaise: number }> = [];
        const expenses: Array<{ accountId: string; code: string; name: string; amountPaise: number }> = [];

        for (const r of rows) {
          if (r.accountType === 'INCOME') {
            const amt = r.totalCredit - r.totalDebit;
            totalIncome += amt;
            if (amt !== 0n) {
              income.push({ accountId: r.accountId, code: r.code, name: r.name, amountPaise: bigintToPaise(amt) });
            }
          } else if (r.accountType === 'EXPENSE') {
            const amt = r.totalDebit - r.totalCredit;
            totalExpense += amt;
            if (amt !== 0n) {
              expenses.push({ accountId: r.accountId, code: r.code, name: r.name, amountPaise: bigintToPaise(amt) });
            }
          }
        }

        const netProfit = totalIncome - totalExpense;
        return {
          ...meta,
          from,
          to,
          basis: 'ACCRUAL' as const,
          income,
          expenses,
          totalIncomePaise: bigintToPaise(totalIncome),
          totalExpensePaise: bigintToPaise(totalExpense),
          netProfitPaise: bigintToPaise(netProfit),
        };
      }

      // CASH BASIS: derived strictly from posted/reversed journal entries touching cash/bank/clearing accounts
      const cashAccountIds = await this.getCashAccountIdsInTx(tx, businessId);
      const lineRows = await tx.execute(sql`
        SELECT
          je.id AS journal_entry_id,
          coa.id AS account_id,
          coa.code,
          coa.name,
          coa.account_type,
          jl.debit_paise,
          jl.credit_paise
        FROM journal_lines jl
        INNER JOIN journal_entries je
          ON je.business_id = jl.business_id
          AND je.id = jl.journal_entry_id
        INNER JOIN chart_of_accounts coa
          ON coa.business_id = jl.business_id
          AND coa.id = jl.account_id
        WHERE jl.business_id = ${businessId}
          AND je.status IN ('POSTED', 'REVERSED')
          AND je.entry_date >= ${from}
          AND je.entry_date <= ${to}
      `);

      type RawLine = {
        journal_entry_id: string;
        account_id: string;
        code: string;
        name: string;
        account_type: string;
        debit_paise: string | bigint;
        credit_paise: string | bigint;
      };

      const byEntry = new Map<string, RawLine[]>();
      for (const r of lineRows.rows as RawLine[]) {
        const list = byEntry.get(r.journal_entry_id) ?? [];
        list.push(r);
        byEntry.set(r.journal_entry_id, list);
      }

      let totalIncome = 0n;
      let totalExpense = 0n;
      let nonOperatingCash = 0n;
      let totalCashMovement = 0n;
      const incomeBuckets = new Map<string, { code: string; name: string; amount: bigint }>();
      const expenseBuckets = new Map<string, { code: string; name: string; amount: bigint }>();

      for (const entryLines of byEntry.values()) {
        const touchesCash = entryLines.some((l) => cashAccountIds.has(l.account_id));
        if (!touchesCash) continue;

        for (const l of entryLines) {
          const dr = BigInt(l.debit_paise);
          const cr = BigInt(l.credit_paise);
          if (cashAccountIds.has(l.account_id)) {
            totalCashMovement += dr - cr;
            continue;
          }

          if (
            l.account_type === 'INCOME' ||
            l.code === STARTER_COA_CODES.ACCOUNTS_RECEIVABLE ||
            l.code === STARTER_COA_CODES.CUSTOMER_ADVANCES
          ) {
            const amt = cr - dr;
            totalIncome += amt;
            const prev = incomeBuckets.get(l.code) ?? { code: l.code, name: l.name, amount: 0n };
            prev.amount += amt;
            incomeBuckets.set(l.code, prev);
          } else if (
            l.account_type === 'EXPENSE' ||
            l.code === STARTER_COA_CODES.ACCOUNTS_PAYABLE
          ) {
            const amt = dr - cr;
            totalExpense += amt;
            const prev = expenseBuckets.get(l.code) ?? { code: l.code, name: l.name, amount: 0n };
            prev.amount += amt;
            expenseBuckets.set(l.code, prev);
          } else {
            // Equity/capital/tax/non-operating cash line — tracked in reconciliation
            nonOperatingCash += cr - dr;
          }
        }
      }

      const netProfit = totalIncome - totalExpense;
      return {
        ...meta,
        from,
        to,
        basis: 'CASH' as const,
        income: [...incomeBuckets.values()]
          .filter((i) => i.amount !== 0n)
          .map((i) => ({ code: i.code, name: i.name, amountPaise: bigintToPaise(i.amount) })),
        expenses: [...expenseBuckets.values()]
          .filter((e) => e.amount !== 0n)
          .map((e) => ({ code: e.code, name: e.name, amountPaise: bigintToPaise(e.amount) })),
        totalIncomePaise: bigintToPaise(totalIncome),
        totalExpensePaise: bigintToPaise(totalExpense),
        netProfitPaise: bigintToPaise(netProfit),
        reconciliation: {
          nonOperatingCashPaise: bigintToPaise(nonOperatingCash),
          netCashMovementPaise: bigintToPaise(totalCashMovement),
          reconciles: netProfit + nonOperatingCash === totalCashMovement,
        },
      };
    });
  }

  async getBalanceSheet(businessId: string, asOf?: string) {
    const targetAsOf = asOf ?? getCurrentIstDateString();
    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, targetAsOf);
      const rows = await this.getAccountTotalsUpToInTx(tx, businessId, targetAsOf);

      let totalAssets = 0n;
      let totalLiabilities = 0n;
      let totalEquity = 0n;
      let totalIncome = 0n;
      let totalExpense = 0n;

      const assets: Array<{ accountId: string; code: string; name: string; balancePaise: number }> = [];
      const liabilities: Array<{ accountId: string; code: string; name: string; balancePaise: number }> = [];
      const equity: Array<{ accountId: string; code: string; name: string; balancePaise: number }> = [];

      for (const r of rows) {
        if (r.accountType === 'ASSET') {
          const bal = r.totalDebit - r.totalCredit;
          totalAssets += bal;
          if (bal !== 0n) {
            assets.push({ accountId: r.accountId, code: r.code, name: r.name, balancePaise: bigintToPaise(bal) });
          }
        } else if (r.accountType === 'LIABILITY') {
          const bal = r.totalCredit - r.totalDebit;
          totalLiabilities += bal;
          if (bal !== 0n) {
            liabilities.push({ accountId: r.accountId, code: r.code, name: r.name, balancePaise: bigintToPaise(bal) });
          }
        } else if (r.accountType === 'EQUITY') {
          const bal = r.totalCredit - r.totalDebit;
          totalEquity += bal;
          if (bal !== 0n) {
            equity.push({ accountId: r.accountId, code: r.code, name: r.name, balancePaise: bigintToPaise(bal) });
          }
        } else if (r.accountType === 'INCOME') {
          totalIncome += r.totalCredit - r.totalDebit;
        } else if (r.accountType === 'EXPENSE') {
          totalExpense += r.totalDebit - r.totalCredit;
        }
      }

      const currentPeriodNetProfit = totalIncome - totalExpense;
      const totalEquityWithNetProfit = totalEquity + currentPeriodNetProfit;

      return {
        ...meta,
        assets,
        liabilities,
        equity,
        totalAssetsPaise: bigintToPaise(totalAssets),
        totalLiabilitiesPaise: bigintToPaise(totalLiabilities),
        totalEquityPaise: bigintToPaise(totalEquity),
        currentPeriodNetProfitPaise: bigintToPaise(currentPeriodNetProfit),
        totalEquityWithNetProfitPaise: bigintToPaise(totalEquityWithNetProfit),
        isBalanced: totalAssets === totalLiabilities + totalEquityWithNetProfit,
      };
    });
  }

  async getCashFlow(businessId: string, from: string, to: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, to);
      const cashAccountIds = await this.getCashAccountIdsInTx(tx, businessId);
      const cashIdArray = [...cashAccountIds];

      let openingCash = 0n;
      let closingCash = 0n;
      let operatingCash = 0n;
      let investingCash = 0n;
      let financingCash = 0n;

      if (cashIdArray.length > 0) {
        const lineRows = await tx.execute(sql`
          SELECT
            je.id AS journal_entry_id,
            je.entry_date,
            coa.id AS account_id,
            coa.account_type,
            coa.code,
            jl.debit_paise,
            jl.credit_paise
          FROM journal_lines jl
          INNER JOIN journal_entries je
            ON je.business_id = jl.business_id
            AND je.id = jl.journal_entry_id
          INNER JOIN chart_of_accounts coa
            ON coa.business_id = jl.business_id
            AND coa.id = jl.account_id
          WHERE jl.business_id = ${businessId}
            AND je.status IN ('POSTED', 'REVERSED')
            AND je.entry_date <= ${to}
        `);

        type CfLine = {
          journal_entry_id: string;
          entry_date: string;
          account_id: string;
          account_type: string;
          code: string;
          debit_paise: string | bigint;
          credit_paise: string | bigint;
        };

        const byEntry = new Map<string, CfLine[]>();
        for (const r of lineRows.rows as CfLine[]) {
          const dr = BigInt(r.debit_paise);
          const cr = BigInt(r.credit_paise);
          if (cashAccountIds.has(r.account_id)) {
            if (r.entry_date < from) {
              openingCash += dr - cr;
            }
            closingCash += dr - cr;
          }
          if (r.entry_date >= from && r.entry_date <= to) {
            const list = byEntry.get(r.journal_entry_id) ?? [];
            list.push(r);
            byEntry.set(r.journal_entry_id, list);
          }
        }

        for (const entryLines of byEntry.values()) {
          const touchesCash = entryLines.some((l) => cashAccountIds.has(l.account_id));
          if (!touchesCash) continue;

          for (const l of entryLines) {
            if (cashAccountIds.has(l.account_id)) continue;
            // Counter-line cash effect: credit to counter-account = cash inflow (+), debit = cash outflow (-)
            const cashEffect = BigInt(l.credit_paise) - BigInt(l.debit_paise);
            if (l.account_type === 'EQUITY') {
              financingCash += cashEffect;
            } else {
              operatingCash += cashEffect;
            }
          }
        }
      }

      const netChangeInCash = closingCash - openingCash;
      return {
        ...meta,
        from,
        to,
        openingCashPaise: bigintToPaise(openingCash),
        operatingCashPaise: bigintToPaise(operatingCash),
        investingCashPaise: bigintToPaise(investingCash),
        financingCashPaise: bigintToPaise(financingCash),
        netChangeInCashPaise: bigintToPaise(netChangeInCash),
        closingCashPaise: bigintToPaise(closingCash),
      };
    });
  }

  async getAgeing(businessId: string, type: 'AR' | 'AP', asOf?: string) {
    const targetAsOf = asOf ?? getCurrentIstDateString();
    const docType = type === 'AR' ? 'INVOICE' : 'BILL';

    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, targetAsOf);

      const docsRes = await tx.execute(sql`
        SELECT
          d.id,
          d.doc_number,
          d.party_id,
          d.doc_date,
          d.due_date,
          d.total_paise,
          COALESCE(
            (
              SELECT SUM(a.amount_paise)
              FROM subledger_allocations a
              LEFT JOIN journal_entries je
                ON je.business_id = a.business_id
                AND je.id = a.journal_entry_id
              WHERE a.business_id = d.business_id
                AND a.target_doc_id = d.id
                AND (a.journal_entry_id IS NULL OR je.entry_date <= ${targetAsOf})
            ),
            0
          ) AS allocated_paise
        FROM subledger_documents d
        WHERE d.business_id = ${businessId}
          AND d.ledger_type = ${type}
          AND d.doc_type = ${docType}
          AND d.doc_date <= ${targetAsOf}
        ORDER BY d.doc_date ASC
      `);

      const buckets = {
        '0-30': 0n,
        '31-60': 0n,
        '61-90': 0n,
        '90+': 0n,
      };
      let totalOutstanding = 0n;
      const items: Array<{
        documentId: string;
        docNumber: string;
        partyId: string;
        docDate: string;
        dueDate: string;
        daysOverdue: number;
        bucket: '0-30' | '31-60' | '61-90' | '90+';
        totalPaise: number;
        allocatedPaise: number;
        outstandingPaise: number;
      }> = [];

      for (const row of docsRes.rows as Array<{
        id: string;
        doc_number: string;
        party_id: string;
        doc_date: string;
        due_date: string | null;
        total_paise: string | bigint;
        allocated_paise: string | bigint;
      }>) {
        const total = BigInt(row.total_paise);
        const allocated = BigInt(row.allocated_paise);
        const outstanding = total - allocated;
        if (outstanding <= 0n) continue;

        const due = row.due_date ?? row.doc_date;
        const days = Math.max(0, daysBetween(due, targetAsOf));
        const bucket: '0-30' | '31-60' | '61-90' | '90+' =
          days <= 30 ? '0-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+';

        buckets[bucket] += outstanding;
        totalOutstanding += outstanding;

        items.push({
          documentId: row.id,
          docNumber: row.doc_number,
          partyId: row.party_id,
          docDate: row.doc_date,
          dueDate: due,
          daysOverdue: days,
          bucket,
          totalPaise: bigintToPaise(total),
          allocatedPaise: bigintToPaise(allocated),
          outstandingPaise: bigintToPaise(outstanding),
        });
      }

      return {
        ...meta,
        type,
        buckets: {
          '0-30': bigintToPaise(buckets['0-30']),
          '31-60': bigintToPaise(buckets['31-60']),
          '61-90': bigintToPaise(buckets['61-90']),
          '90+': bigintToPaise(buckets['90+']),
        },
        totalOutstandingPaise: bigintToPaise(totalOutstanding),
        items,
      };
    });
  }

  /**
   * One line per document that carries GST, read from the ledger so it cannot disagree with it.
   * Corrections are separate negative lines. Tax posted by hand has no document: it is reported
   * as `unlistedTaxPaise` rather than hidden. This is a working register, not a filed return.
   */
  async getGstRegister(businessId: string, type: 'SALES' | 'PURCHASE', from: string, to: string) {
    const C = STARTER_COA_CODES;
    const sales = type === 'SALES';
    const [cgst, sgst, igst] = sales
      ? [C.OUTPUT_CGST, C.OUTPUT_SGST, C.OUTPUT_IGST]
      : [C.INPUT_CGST, C.INPUT_SGST, C.INPUT_IGST];
    // Tax collected is a credit, tax claimed a debit.
    const signed = sales
      ? sql`(jl.credit_paise - jl.debit_paise)`
      : sql`(jl.debit_paise - jl.credit_paise)`;
    const sources = sales
      ? sql`('AR_INVOICE', 'SALE', 'SALES_RETURN')`
      : sql`('AP_BILL', 'SUPPLIER_BILL', 'EXPENSE', 'PURCHASE_RETURN')`;

    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, to);
      const res = await tx.execute(sql`
        WITH docs AS (
          SELECT je.id, je.entry_number, je.entry_date::text AS entry_date,
            COALESCE(orig.source_type, je.source_type) AS source_type,
            COALESCE(orig.source_id, je.source_id) AS source_id,
            orig.id IS NOT NULL AS is_reversal
          FROM journal_entries je
          LEFT JOIN journal_entries orig
            ON orig.business_id = je.business_id AND orig.id = je.reversal_of_entry_id
          WHERE je.business_id = ${businessId} AND je.status IN ('POSTED', 'REVERSED')
            AND je.entry_date BETWEEN ${from} AND ${to}
            AND COALESCE(orig.source_type, je.source_type) IN ${sources}
        ), amounts AS (
          SELECT jl.journal_entry_id,
            COALESCE(SUM(${signed}) FILTER (WHERE coa.code = ${cgst}), 0) AS cgst,
            COALESCE(SUM(${signed}) FILTER (WHERE coa.code = ${sgst}), 0) AS sgst,
            COALESCE(SUM(${signed}) FILTER (WHERE coa.code = ${igst}), 0) AS igst,
            COALESCE(SUM(jl.credit_paise - jl.debit_paise)
              FILTER (WHERE coa.code = ${C.ACCOUNTS_PAYABLE}), 0) AS payable,
            SUM(jl.debit_paise) AS debits
          FROM journal_lines jl
          JOIN docs ON docs.id = jl.journal_entry_id
          JOIN chart_of_accounts coa ON coa.business_id = jl.business_id AND coa.id = jl.account_id
          WHERE jl.business_id = ${businessId}
          GROUP BY jl.journal_entry_id
        )
        SELECT d.id, d.entry_number, d.entry_date, d.source_type, d.is_reversal,
          a.cgst, a.sgst, a.igst,
          -- Bills and purchase returns also move stock value, so only what the supplier is owed counts.
          CASE WHEN d.source_type IN ('AP_BILL', 'SUPPLIER_BILL', 'PURCHASE_RETURN') THEN a.payable
            WHEN (d.source_type = 'SALES_RETURN') <> d.is_reversal THEN -a.debits
            ELSE a.debits END AS total,
          COALESCE(s.invoice_number, sr.credit_note_number, sb.bill_number, ex.expense_number,
            pr.debit_note_number, sd.doc_number, d.entry_number) AS doc_number,
          sb.supplier_invoice_number,
          -- A bill keeps the buyer as printed on it.
          COALESCE(s.buyer_name, returned.buyer_name, bc.display_name, bs.display_name) AS party_name,
          CASE WHEN COALESCE(s.id, returned.id) IS NOT NULL THEN COALESCE(s.buyer_gstin, returned.buyer_gstin)
            ELSE COALESCE(bc.gstin, bs.gstin) END AS party_gstin
        FROM docs d
        JOIN amounts a ON a.journal_entry_id = d.id
        LEFT JOIN LATERAL (
          SELECT doc_number, party_id FROM subledger_documents
          WHERE business_id = ${businessId} AND journal_entry_id = d.id
            AND doc_type IN ('INVOICE', 'BILL', 'CREDIT_NOTE', 'DEBIT_NOTE')
          LIMIT 1
        ) sd ON TRUE
        LEFT JOIN sales_returns sr ON d.source_type = 'SALES_RETURN'
          AND sr.business_id = ${businessId} AND sr.id::text = d.source_id
        LEFT JOIN sales s ON s.business_id = ${businessId}
          AND d.source_type = 'SALE' AND s.id::text = d.source_id
        LEFT JOIN sales returned ON returned.business_id = ${businessId} AND returned.id = sr.sale_id
        LEFT JOIN supplier_bills sb ON d.source_type = 'SUPPLIER_BILL'
          AND sb.business_id = ${businessId} AND sb.id::text = d.source_id
        LEFT JOIN purchase_returns pr ON d.source_type = 'PURCHASE_RETURN'
          AND pr.business_id = ${businessId} AND pr.id::text = d.source_id
        LEFT JOIN expenses ex ON d.source_type = 'EXPENSE'
          AND ex.business_id = ${businessId} AND ex.id::text = d.source_id
        LEFT JOIN business_customers bc ON bc.business_id = ${businessId}
          AND bc.id = COALESCE(s.customer_id, returned.customer_id, sd.party_id)
        LEFT JOIN business_suppliers bs ON bs.business_id = ${businessId}
          AND bs.id = COALESCE(sb.supplier_id, pr.supplier_id, ex.supplier_id, sd.party_id)
        -- A return after the GST deadline repays the customer but does not reduce the tax.
        WHERE sr.gst_adjusted IS DISTINCT FROM FALSE
        ORDER BY d.entry_date, d.entry_number
      `);

      const totals = { taxablePaise: 0n, cgstPaise: 0n, sgstPaise: 0n, igstPaise: 0n, totalPaise: 0n };
      const entries = [];
      for (const r of res.rows as Array<Record<string, string | boolean | null>>) {
        const amounts = {
          cgstPaise: BigInt(String(r.cgst)),
          sgstPaise: BigInt(String(r.sgst)),
          igstPaise: BigInt(String(r.igst)),
          totalPaise: BigInt(String(r.total)),
          taxablePaise: 0n,
        };
        amounts.taxablePaise =
          amounts.totalPaise - amounts.cgstPaise - amounts.sgstPaise - amounts.igstPaise;
        // Goods sent back before they were billed never entered the register.
        if (amounts.totalPaise === 0n) continue;
        for (const key of Object.keys(totals) as Array<keyof typeof totals>) totals[key] += amounts[key];
        entries.push({
          journalEntryId: String(r.id),
          entryDate: String(r.entry_date),
          docNumber: String(r.doc_number),
          supplierInvoiceNumber: r.supplier_invoice_number ? String(r.supplier_invoice_number) : null,
          sourceType: String(r.source_type),
          isReversal: r.is_reversal === true,
          partyName: r.party_name ? String(r.party_name) : null,
          partyGstin: r.party_gstin ? String(r.party_gstin) : null,
          ...toPaise(amounts),
        });
      }

      const ledger = await tx.execute(sql`
        SELECT COALESCE(SUM(${signed}) FILTER (WHERE coa.code = ${cgst}), 0) AS cgst,
          COALESCE(SUM(${signed}) FILTER (WHERE coa.code = ${sgst}), 0) AS sgst,
          COALESCE(SUM(${signed}) FILTER (WHERE coa.code = ${igst}), 0) AS igst
        FROM journal_lines jl
        JOIN journal_entries je ON je.business_id = jl.business_id AND je.id = jl.journal_entry_id
        JOIN chart_of_accounts coa ON coa.business_id = jl.business_id AND coa.id = jl.account_id
        WHERE jl.business_id = ${businessId} AND je.status IN ('POSTED', 'REVERSED')
          AND je.entry_date BETWEEN ${from} AND ${to}
          AND coa.code IN (${cgst}, ${sgst}, ${igst})
      `);
      const inLedger = ledger.rows[0] as { cgst: string; sgst: string; igst: string };
      const ledgerTax = BigInt(inLedger.cgst) + BigInt(inLedger.sgst) + BigInt(inLedger.igst);
      return {
        ...meta,
        type,
        from,
        to,
        entries,
        totals: toPaise(totals),
        ledger: { cgstPaise: Number(inLedger.cgst), sgstPaise: Number(inLedger.sgst), igstPaise: Number(inLedger.igst) },
        ledgerTaxPaise: bigintToPaise(ledgerTax),
        unlistedTaxPaise: bigintToPaise(
          ledgerTax - totals.cgstPaise - totals.sgstPaise - totals.igstPaise,
        ),
      };
    });
  }

  /**
   * Exported summary helper for owner multi-business consolidated dashboard.
   */
  async getBusinessSummary(businessId: string, asOf?: string) {
    const targetAsOf = asOf ?? getCurrentIstDateString();
    return this.db.withTenant(businessId, async (tx) => {
      const meta = await this.getMetadataInTx(tx, businessId, targetAsOf);
      const rows = await this.getAccountTotalsUpToInTx(tx, businessId, targetAsOf);

      let cash = 0n;
      let receivables = 0n;
      let payables = 0n;
      let revenue = 0n;
      let expenses = 0n;

      for (const r of rows) {
        if (CASH_FLOW_CODES.has(r.code)) {
          cash += r.totalDebit - r.totalCredit;
        } else if (r.code === STARTER_COA_CODES.ACCOUNTS_RECEIVABLE) {
          receivables += r.totalDebit - r.totalCredit;
        } else if (r.code === STARTER_COA_CODES.ACCOUNTS_PAYABLE) {
          payables += r.totalCredit - r.totalDebit;
        } else if (r.accountType === 'INCOME') {
          revenue += r.totalCredit - r.totalDebit;
        } else if (r.accountType === 'EXPENSE') {
          expenses += r.totalDebit - r.totalCredit;
        }
      }

      return {
        ...meta,
        cashPaise: bigintToPaise(cash),
        receivablesPaise: bigintToPaise(receivables),
        payablesPaise: bigintToPaise(payables),
        revenuePaise: bigintToPaise(revenue),
        expensesPaise: bigintToPaise(expenses),
        netProfitPaise: bigintToPaise(revenue - expenses),
      };
    });
  }
}
