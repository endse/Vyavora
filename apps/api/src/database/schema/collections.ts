import { bigint, boolean, date, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const customerNotificationPreferences = pgTable(
  'customer_notification_preferences',
  {
    businessId: uuid('business_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    remindersOn: boolean('reminders_on').notNull().default(false),
    channelOrder: text('channel_order').array().notNull(),
    language: text('language').notNull().default('EN'),
    updatedByActorId: uuid('updated_by_actor_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.customerId] })],
);

export const customerConsents = pgTable('customer_consents', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  channel: text('channel').notNull(),
  given: boolean('given').notNull(),
  contact: text('contact'),
  how: text('how'),
  recordedByActorId: uuid('recorded_by_actor_id').notNull(),
  seq: bigint('seq', { mode: 'bigint' }).generatedAlwaysAsIdentity(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const customerPromises = pgTable('customer_promises', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  promisedOn: date('promised_on'),
  amountPaise: bigint('amount_paise', { mode: 'bigint' }),
  note: text('note'),
  createdByActorId: uuid('created_by_actor_id').notNull(),
  seq: bigint('seq', { mode: 'bigint' }).generatedAlwaysAsIdentity(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentRequests = pgTable('payment_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  saleId: uuid('sale_id'),
  amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
  reference: text('reference').notNull(),
  provider: text('provider').notNull().default('OWN_UPI'),
  payText: text('pay_text').notNull(),
  status: text('status').notNull().default('WAITING'),
  receiptDocumentId: uuid('receipt_document_id'),
  createdByActorId: uuid('created_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});
