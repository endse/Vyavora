import type { DbTransaction } from '../../database/database.service';

export const ACCOUNTING_BOOTSTRAP_HOOK = Symbol('ACCOUNTING_BOOTSTRAP_HOOK');

export interface AccountingBootstrapHook {
  seedForNewBusiness(
    tx: DbTransaction,
    businessId: string,
    fiscalYearStartMonth: number,
    actorId: string,
  ): Promise<void>;
}

export const OWNER_SUMMARY_PROVIDER = Symbol('OWNER_SUMMARY_PROVIDER');

export interface OwnerSummaryProvider {
  getBusinessSummary(
    businessId: string,
    correlationId: string,
  ): Promise<Record<string, unknown>>;
}
