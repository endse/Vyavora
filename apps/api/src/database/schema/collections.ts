import { bigint, boolean, date, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const customerNotificationPreferences = pgTable(
  'customer_notification_preferences',
  {
    businessId: uuid('business_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    remindersOn: boolean('reminders_on').notNull().default(false),
    channelOrder: text('channel_order').array().notNull(),
    language: text('language').notNull().default('EN'),
    /** Automatic reminders wait: until a day, or until someone ends it. */
    paused: boolean('paused').notNull().default(false),
    pausedUntil: date('paused_until'),
    pauseReason: text('pause_reason'),
    /** Null when the customer changed it on their own page. */
    updatedByActorId: uuid('updated_by_actor_id'),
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
  /** Null when the customer replied STOP, or chose it on their own page. */
  recordedByActorId: uuid('recorded_by_actor_id'),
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
  setBy: text('set_by').notNull().default('SHOP'),
  /** Null when the customer chose the date on the payment page. */
  createdByActorId: uuid('created_by_actor_id'),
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
  /** Who made it: someone in the shop, or the customer through a payment link. */
  createdByActorId: uuid('created_by_actor_id'),
  linkId: uuid('link_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});

/** The private address in one message. Only a hash of it is kept. */
export const paymentLinks = pgTable('payment_links', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  switchedOffAt: timestamp('switched_off_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const customerMessages = pgTable('customer_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  kind: text('kind').notNull(),
  startedBy: text('started_by').notNull(),
  startedByActorId: uuid('started_by_actor_id'),
  day: date('day').notNull(),
  channel: text('channel'),
  contact: text('contact'),
  language: text('language'),
  amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
  /** What it said, with the private link left out. */
  text: text('text'),
  linkId: uuid('link_id'),
  answerId: uuid('answer_id'),
  saleId: uuid('sale_id'),
  receiptDocumentId: uuid('receipt_document_id'),
  /** What the attached PDF listed, so the next one is attached only when that changed. */
  billsHash: text('bills_hash'),
  status: text('status').notNull(),
  /** A skip reason, or what the sending service said. */
  reason: text('reason'),
  providerId: text('provider_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A code sent to a customer to open their own page. Only a keyed hash of it is kept. */
export const customerOtps = pgTable('customer_otps', {
  id: uuid('id').primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  linkId: uuid('link_id').notNull(),
  channel: text('channel').notNull(),
  contact: text('contact').notNull(),
  codeHash: text('code_hash').notNull(),
  tries: integer('tries').notNull().default(0),
  status: text('status').notNull().default('SENDING'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A customer on their own page. It opens nothing else. */
export const customerSessions = pgTable('customer_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  linkId: uuid('link_id').notNull(),
  otpId: uuid('otp_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  channel: text('channel').notNull(),
  contact: text('contact').notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** What a customer said on the payment page. It never changes the books by itself. */
export const customerAnswers = pgTable('customer_answers', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  linkId: uuid('link_id').notNull(),
  kind: text('kind').notNull(),
  status: text('status').notNull().default('WAITING'),
  paymentRequestId: uuid('payment_request_id'),
  amountPaise: bigint('amount_paise', { mode: 'bigint' }),
  paidOn: date('paid_on'),
  paidHow: text('paid_how'),
  upiReference: text('upi_reference'),
  note: text('note'),
  /** The date they gave for the rest, dropped if this money never came. */
  promiseId: uuid('promise_id'),
  receiptDocumentId: uuid('receipt_document_id'),
  settledByActorId: uuid('settled_by_actor_id'),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text('kind').notNull(),
  customerId: uuid('customer_id').notNull(),
  answerId: uuid('answer_id'),
  promiseId: uuid('promise_id'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  pushStatus: text('push_status').notNull().default('NONE'),
  pushAt: timestamp('push_at', { withTimezone: true }),
  /** It replaces one already on the phone, so it makes no sound. */
  pushQuiet: boolean('push_quiet').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const notificationSettings = pgTable(
  'notification_settings',
  {
    businessId: uuid('business_id').notNull(),
    userId: uuid('user_id').notNull(),
    pushOn: boolean('push_on').notNull(),
    summaryOn: boolean('summary_on').notNull().default(true),
    quietFrom: integer('quiet_from').notNull(),
    quietTo: integer('quiet_to').notNull(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.userId] })],
);

/** The last morning an owner was told what waits, and what that was. */
export const morningSummaries = pgTable(
  'morning_summaries',
  {
    businessId: uuid('business_id').notNull(),
    userId: uuid('user_id').notNull(),
    day: date('day').notNull(),
    told: text('told').array().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.userId] })],
);

/** Tied to a sign-in, so signing out stops it. */
export const pushDevices = pgTable('push_devices', {
  /** `sessions.refresh_token_family_id`: the same through every refresh. */
  signInId: uuid('sign_in_id').primaryKey(),
  userId: uuid('user_id').notNull(),
  token: text('token').notNull(),
  platform: text('platform').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
