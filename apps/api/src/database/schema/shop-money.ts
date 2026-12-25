import type { DayFigures } from '@vyavora/contracts';
import { bigint, boolean, date, integer, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './identity';

/** Money moved between the drawer, the bank and the owner. Cancelled when its journal is reversed. */
export const moneyMoves = pgTable(
  'money_moves',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    moveNumber: text('move_number').notNull(),
    kind: text('kind').notNull(),
    place: text('place'),
    moveDate: date('move_date').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    note: text('note'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_money_moves_biz_id').on(t.businessId, t.id),
    unique('uq_money_moves_biz_number').on(t.businessId, t.moveNumber),
  ],
);

/** What the shop had and owed when it started. The one in force has a journal that is not reversed. */
export const openingBalances = pgTable(
  'opening_balances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    partyId: uuid('party_id'),
    asOf: date('as_of').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    paidAhead: boolean('paid_ahead').notNull().default(false),
    dueSince: date('due_since'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    documentId: uuid('document_id'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_opening_balances_biz_id').on(t.businessId, t.id),
    unique('uq_opening_balances_biz_journal').on(t.businessId, t.journalEntryId),
  ],
);

/** The drawer counted at the end of a day. Only added to: the highest version of a day is the one that counts. */
export const dayEnds = pgTable(
  'day_ends',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    day: date('day').notNull(),
    version: integer('version').notNull(),
    expectedPaise: bigint('expected_paise', { mode: 'bigint' }).notNull(),
    countedPaise: bigint('counted_paise', { mode: 'bigint' }).notNull(),
    figures: jsonb('figures').$type<DayFigures>().notNull(),
    note: text('note'),
    journalEntryId: uuid('journal_entry_id'),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_day_ends_biz_id').on(t.businessId, t.id),
    unique('uq_day_ends_biz_day_version').on(t.businessId, t.day, t.version),
  ],
);
