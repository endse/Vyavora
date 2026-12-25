import { bigint, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Mirrors drizzle/0008_agent_foundation.sql, which owns the constraints, triggers and RLS. */
const id = () => uuid('id').defaultRandom().primaryKey();
const at = (name: string) => timestamp(name, { withTimezone: true });

export const agentRuns = pgTable('agent_runs', {
  id: id(),
  businessId: uuid('business_id').notNull(),
  userId: uuid('user_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  threadId: uuid('thread_id'),
  status: text('status').notNull().default('RUNNING'),
  inputText: text('input_text').notNull(),
  model: text('model'),
  answerMessageId: uuid('answer_message_id'),
  errorCode: text('error_code'),
  toolCallCount: integer('tool_call_count').notNull().default(0),
  deadlineAt: at('deadline_at').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  finishedAt: at('finished_at'),
});

export const agentRunEvents = pgTable(
  'agent_run_events',
  {
    businessId: uuid('business_id').notNull(),
    runId: uuid('run_id').notNull(),
    seq: integer('seq').notNull(),
    event: jsonb('event').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.seq] })],
);

export const agentToolCalls = pgTable('agent_tool_calls', {
  id: id(),
  businessId: uuid('business_id').notNull(),
  runId: uuid('run_id').notNull(),
  toolId: text('tool_id').notNull(),
  toolVersion: text('tool_version').notNull(),
  arguments: jsonb('arguments').notNull().default({}),
  outcome: text('outcome').notNull(),
  errorCode: text('error_code'),
  resultSummary: text('result_summary'),
  recordRefs: jsonb('record_refs').notNull().default([]),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const agentActions = pgTable('agent_actions', {
  id: id(),
  businessId: uuid('business_id').notNull(),
  runId: uuid('run_id').notNull(),
  requestedByUserId: uuid('requested_by_user_id').notNull(),
  actionType: text('action_type').notNull(),
  payload: jsonb('payload').notNull(),
  payloadHash: text('payload_hash').notNull(),
  preview: jsonb('preview').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }),
  basisHash: text('basis_hash').notNull(),
  policyVersion: integer('policy_version').notNull(),
  expiresAt: at('expires_at').notNull(),
  status: text('status').notNull().default('PENDING_APPROVAL'),
  executingUserId: uuid('executing_user_id'),
  result: jsonb('result'),
  errorCode: text('error_code'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const agentActionDecisions = pgTable('agent_action_decisions', {
  id: id(),
  businessId: uuid('business_id').notNull(),
  actionId: uuid('action_id').notNull(),
  userId: uuid('user_id').notNull(),
  decision: text('decision').notNull(),
  payloadHash: text('payload_hash').notNull(),
  comment: text('comment'),
  createdAt: at('created_at').notNull().defaultNow(),
});
