import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { businesses, users } from './identity';

export const documentAttachments = pgTable(
  'document_attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    kind: text('kind').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageBucket: text('storage_bucket').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    sha256Hex: text('sha256_hex').notNull(),
    /** Null when a customer added it on the payment page. */
    uploadedByActorId: uuid('uploaded_by_actor_id'),
    uploadedByLinkId: uuid('uploaded_by_link_id'),
    /** Set when someone removes the file. The file itself is kept. */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    removedByActorId: uuid('removed_by_actor_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_document_attachments_biz_id').on(t.businessId, t.id),
    index('idx_doc_attachments_entity').on(t.businessId, t.entityType, t.entityId, t.createdAt),
  ],
);

export const assistantThreads = pgTable(
  'assistant_threads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    channel: text('channel').notNull().default('WEB'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_assistant_threads_biz_id').on(t.businessId, t.id)],
);

export const assistantMessages = pgTable('assistant_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id, { onDelete: 'restrict' }),
  threadId: uuid('thread_id').notNull(),
  role: text('role').notNull(),
  text: text('text').notNull(),
  componentId: text('component_id'),
  componentPayload: jsonb('component_payload'),
  activitySteps: jsonb('activity_steps'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userPreferences = pgTable(
  'user_preferences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    theme: text('theme').notNull().default('dark'),
    voiceLanguage: text('voice_language').notNull().default('English (India)'),
    dashboardMode: text('dashboard_mode').notNull().default('priority'),
    keepVoiceContext: boolean('keep_voice_context').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_user_preferences_biz_user').on(t.businessId, t.userId)],
);
