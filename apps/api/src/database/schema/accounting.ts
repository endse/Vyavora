import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { businesses } from './identity';

export const accountingPeriods = pgTable(
  'accounting_periods',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: text('status').notNull().default('OPEN'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedByActorId: uuid('closed_by_actor_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_accounting_periods_biz_code').on(t.businessId, t.code),
    unique('uq_accounting_periods_biz_id').on(t.businessId, t.id),
    check('chk_accounting_periods_status', sql`${t.status} IN ('OPEN', 'CLOSED')`),
    check('chk_accounting_periods_dates', sql`${t.endDate} >= ${t.startDate}`),
  ],
);

export const chartOfAccounts = pgTable(
  'chart_of_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    accountType: text('account_type').notNull(),
    normalBalance: text('normal_balance').notNull(),
    parentAccountId: uuid('parent_account_id'),
    isSystem: boolean('is_system').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_chart_of_accounts_biz_code').on(t.businessId, t.code),
    unique('uq_chart_of_accounts_biz_id').on(t.businessId, t.id),
    foreignKey({
      columns: [t.businessId, t.parentAccountId],
      foreignColumns: [t.businessId, t.id],
      name: 'fk_chart_of_accounts_biz_parent',
    }),
    check(
      'chk_chart_of_accounts_type',
      sql`${t.accountType} IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')`,
    ),
    check('chk_chart_of_accounts_normal_balance', sql`${t.normalBalance} IN ('DEBIT', 'CREDIT')`),
  ],
);

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').notNull(),
    entryNumber: text('entry_number').notNull(),
    entryDate: date('entry_date').notNull(),
    status: text('status').notNull().default('DRAFT'),
    currency: char('currency', { length: 3 }).notNull().default('INR'),
    description: text('description').notNull(),
    sourceType: text('source_type').notNull().default('MANUAL'),
    sourceId: text('source_id'),
    reversalOfEntryId: uuid('reversal_of_entry_id'),
    reversedByEntryId: uuid('reversed_by_entry_id'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_journal_entries_biz_number').on(t.businessId, t.entryNumber),
    unique('uq_journal_entries_biz_id').on(t.businessId, t.id),
    foreignKey({
      columns: [t.businessId, t.periodId],
      foreignColumns: [accountingPeriods.businessId, accountingPeriods.id],
      name: 'fk_journal_entries_biz_period',
    }),
    foreignKey({
      columns: [t.businessId, t.reversalOfEntryId],
      foreignColumns: [t.businessId, t.id],
      name: 'fk_journal_entries_biz_reversal',
    }),
    check('chk_journal_entries_status', sql`${t.status} IN ('DRAFT', 'POSTED', 'REVERSED')`),
    check('chk_journal_entries_currency_inr', sql`${t.currency} = 'INR'`),
  ],
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    journalEntryId: uuid('journal_entry_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    accountId: uuid('account_id').notNull(),
    debitPaise: bigint('debit_paise', { mode: 'bigint' }).notNull().default(0n),
    creditPaise: bigint('credit_paise', { mode: 'bigint' }).notNull().default(0n),
    memo: text('memo'),
    quantity: numeric('quantity', { precision: 20, scale: 6 }),
    unitCostPaise: numeric('unit_cost_paise', { precision: 20, scale: 6 }),
    taxRatePercent: numeric('tax_rate_percent', { precision: 7, scale: 4 }),
    partyType: text('party_type'),
    partyId: uuid('party_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_journal_lines_biz_entry_line').on(t.businessId, t.journalEntryId, t.lineNumber),
    foreignKey({
      columns: [t.businessId, t.journalEntryId],
      foreignColumns: [journalEntries.businessId, journalEntries.id],
      name: 'fk_journal_lines_biz_entry',
    }),
    foreignKey({
      columns: [t.businessId, t.accountId],
      foreignColumns: [chartOfAccounts.businessId, chartOfAccounts.id],
      name: 'fk_journal_lines_biz_account',
    }),
    check('chk_journal_lines_line_number_pos', sql`${t.lineNumber} > 0`),
    check(
      'chk_journal_lines_one_sided_positive',
      sql`(${t.debitPaise} > 0 AND ${t.creditPaise} = 0) OR (${t.creditPaise} > 0 AND ${t.debitPaise} = 0)`,
    ),
  ],
);

export const documentSequences = pgTable(
  'document_sequences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    docType: text('doc_type').notNull(),
    fiscalYear: text('fiscal_year').notNull(),
    prefix: text('prefix').notNull(),
    nextValue: bigint('next_value', { mode: 'bigint' }).notNull().default(1n),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_document_sequences_biz_type_fy').on(t.businessId, t.docType, t.fiscalYear),
    check('chk_document_sequences_next_value_pos', sql`${t.nextValue} >= 1`),
  ],
);

export const periodCloseRuns = pgTable(
  'period_close_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').notNull(),
    closedByActorId: uuid('closed_by_actor_id').notNull(),
    checklistJson: jsonb('checklist_json').notNull().default({}),
    closedAt: timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.businessId, t.periodId],
      foreignColumns: [accountingPeriods.businessId, accountingPeriods.id],
      name: 'fk_period_close_runs_biz_period',
    }),
  ],
);

export const periodReopenRequests = pgTable(
  'period_reopen_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').notNull(),
    requestedByActorId: uuid('requested_by_actor_id').notNull(),
    reason: text('reason').notNull(),
    stepUpVerified: boolean('step_up_verified').notNull().default(false),
    reopenedAt: timestamp('reopened_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.businessId, t.periodId],
      foreignColumns: [accountingPeriods.businessId, accountingPeriods.id],
      name: 'fk_period_reopen_requests_biz_period',
    }),
  ],
);

export const cashBankAccounts = pgTable(
  'cash_bank_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id').notNull(),
    accountKind: text('account_kind').notNull(),
    name: text('name').notNull(),
    bankName: text('bank_name'),
    accountMask: text('account_mask'),
    ifsc: text('ifsc'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_cash_bank_accounts_biz_id').on(t.businessId, t.id),
    unique('uq_cash_bank_accounts_biz_account').on(t.businessId, t.accountId),
    foreignKey({
      columns: [t.businessId, t.accountId],
      foreignColumns: [chartOfAccounts.businessId, chartOfAccounts.id],
      name: 'fk_cash_bank_accounts_biz_coa',
    }),
    check('chk_cash_bank_accounts_kind', sql`${t.accountKind} IN ('CASH', 'BANK', 'CLEARING')`),
  ],
);

export const subledgerDocuments = pgTable(
  'subledger_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    ledgerType: text('ledger_type').notNull(),
    docType: text('doc_type').notNull(),
    docNumber: text('doc_number').notNull(),
    partyType: text('party_type').notNull(),
    partyId: uuid('party_id').notNull(),
    journalEntryId: uuid('journal_entry_id').notNull(),
    docDate: date('doc_date').notNull(),
    dueDate: date('due_date'),
    totalPaise: bigint('total_paise', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_subledger_documents_biz_id').on(t.businessId, t.id),
    uniqueIndex('uq_subledger_documents_biz_number')
      .on(t.businessId, t.docType, t.docNumber)
      .where(sql`${t.docType} <> 'BILL'`),
    uniqueIndex('uq_subledger_documents_biz_supplier_bill')
      .on(t.businessId, t.partyId, t.docNumber)
      .where(sql`${t.docType} = 'BILL'`),
    foreignKey({
      columns: [t.businessId, t.journalEntryId],
      foreignColumns: [journalEntries.businessId, journalEntries.id],
      name: 'fk_subledger_documents_biz_journal',
    }),
    check('chk_subledger_documents_ledger_type', sql`${t.ledgerType} IN ('AR', 'AP')`),
    check(
      'subledger_documents_doc_type_check',
      sql`${t.docType} IN ('INVOICE', 'BILL', 'RECEIPT', 'PAYMENT', 'ADVANCE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REFUND')`,
    ),
    check('chk_subledger_documents_party_type', sql`${t.partyType} IN ('CUSTOMER', 'SUPPLIER')`),
    check('chk_subledger_documents_total_pos', sql`${t.totalPaise} > 0`),
  ],
);

export const subledgerAllocations = pgTable(
  'subledger_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    sourceDocId: uuid('source_doc_id').notNull(),
    targetDocId: uuid('target_doc_id').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    journalEntryId: uuid('journal_entry_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.businessId, t.sourceDocId],
      foreignColumns: [subledgerDocuments.businessId, subledgerDocuments.id],
      name: 'fk_subledger_allocations_biz_source',
    }),
    foreignKey({
      columns: [t.businessId, t.targetDocId],
      foreignColumns: [subledgerDocuments.businessId, subledgerDocuments.id],
      name: 'fk_subledger_allocations_biz_target',
    }),
    foreignKey({
      columns: [t.businessId, t.journalEntryId],
      foreignColumns: [journalEntries.businessId, journalEntries.id],
      name: 'fk_subledger_allocations_biz_journal',
    }),
    check('chk_subledger_allocations_amount_pos', sql`${t.amountPaise} > 0`),
  ],
);
