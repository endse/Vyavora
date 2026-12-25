import { Injectable } from '@nestjs/common';
import type { DbTransaction } from '../../database/database.service';
import { accountingPeriods, chartOfAccounts, documentSequences, expenseCategories } from '../../database/schema';
import { DEFAULT_DOCUMENT_TYPES, INDIAN_RETAIL_WHOLESALE_COA, STARTER_EXPENSE_TYPES } from './coa-template';
import {
  getCurrentIstDateString,
  getFiscalYearStartYear,
  getIndianFiscalYear,
} from './sequence.service';

export interface BootstrapAccountingResult {
  fiscalYear: string;
  seededAccounts: number;
  seededPeriods: number;
  seededSequences: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function lastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

@Injectable()
export class AccountingBootstrapService {
  /**
   * Idempotently seeds starter Indian Retail/Wholesale CoA, 12 monthly accounting
   * periods for the active Indian FY (default Apr-Mar in Asia/Kolkata), and
   * monotonic document sequences inside the caller's tenant-scoped transaction.
   */
  async seedForNewBusiness(
    tx: DbTransaction,
    businessId: string,
    fiscalYearStartMonth = 4,
    _actorId?: string,
    referenceDate?: string,
  ): Promise<BootstrapAccountingResult> {
    const refDate = referenceDate ?? getCurrentIstDateString();
    const fiscalYear = getIndianFiscalYear(refDate, fiscalYearStartMonth);

    // 1. Seed starter Chart of Accounts
    const coaValues = INDIAN_RETAIL_WHOLESALE_COA.map((acc) => ({
      businessId,
      code: acc.code,
      name: acc.name,
      accountType: acc.accountType,
      normalBalance: acc.normalBalance,
      isSystem: acc.isSystem,
      isActive: true,
    }));

    const insertedCoa = await tx
      .insert(chartOfAccounts)
      .values(coaValues)
      .onConflictDoNothing()
      .returning({ id: chartOfAccounts.id, code: chartOfAccounts.code });

    const accountIds = new Map(insertedCoa.map((a) => [a.code, a.id]));
    const expenseTypes = STARTER_EXPENSE_TYPES.flatMap(({ code, name }) => {
      const expenseAccountId = accountIds.get(code);
      return expenseAccountId ? [{ businessId, code, name, expenseAccountId }] : [];
    });
    if (expenseTypes.length > 0) await tx.insert(expenseCategories).values(expenseTypes).onConflictDoNothing();

    // 2. Seed 12 monthly accounting periods for the FY
    const insertedPeriods = await this.seedFiscalYearPeriodsInTx(
      tx,
      businessId,
      fiscalYearStartMonth,
      refDate,
    );

    // 3. Seed document_sequences for the active FY
    const sequenceValues = DEFAULT_DOCUMENT_TYPES.map((dt) => ({
      businessId,
      docType: dt.docType,
      fiscalYear,
      prefix: dt.prefix,
      nextValue: 1n,
    }));

    const insertedSeqs = await tx
      .insert(documentSequences)
      .values(sequenceValues)
      .onConflictDoNothing()
      .returning({ id: documentSequences.id });

    return {
      fiscalYear,
      seededAccounts: insertedCoa.length,
      seededPeriods: insertedPeriods.length,
      seededSequences: insertedSeqs.length,
    };
  }

  /** Idempotently creates the 12 monthly periods of the fiscal year containing refDate. */
  async seedFiscalYearPeriodsInTx(
    tx: DbTransaction,
    businessId: string,
    fiscalYearStartMonth: number,
    refDate: string,
  ): Promise<Array<{ id: string; code: string }>> {
    const fiscalYear = getIndianFiscalYear(refDate, fiscalYearStartMonth);
    const startYear = getFiscalYearStartYear(refDate, fiscalYearStartMonth);
    const periodValues: Array<{
      businessId: string;
      code: string;
      startDate: string;
      endDate: string;
      status: string;
    }> = [];

    for (let i = 0; i < 12; i++) {
      const zeroMonth = fiscalYearStartMonth - 1 + i;
      const year = startYear + Math.floor(zeroMonth / 12);
      const month = (zeroMonth % 12) + 1;
      const startDate = `${year}-${pad2(month)}-01`;
      const endDate = `${year}-${pad2(month)}-${pad2(lastDayOfMonth(year, month))}`;
      periodValues.push({
        businessId,
        code: `FY${fiscalYear}-P${pad2(i + 1)}`,
        startDate,
        endDate,
        status: 'OPEN',
      });
    }

    return tx
      .insert(accountingPeriods)
      .values(periodValues)
      .onConflictDoNothing()
      .returning({ id: accountingPeriods.id, code: accountingPeriods.code });
  }
}
