import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  foreignKey,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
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
