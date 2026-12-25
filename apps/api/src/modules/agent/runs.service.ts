import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AGENT_TOOLS, AssistantMessageRequestSchema, agentToolsFor, toJsonSchema, type AssistantComponentId } from '@vyavora/contracts';
import { and, asc, desc, eq, gt, lt, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { agentRunEvents, agentRuns, agentToolCalls, assistantMessages, assistantThreads } from '../../database/schema';
import { isUuid, parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { AssistantService } from '../assistant/assistant.service';
import { AuthService } from '../identity/auth.service';
import { AgentActionsService } from './actions.service';
import { guardAnswer, type RecordRef } from './agent-util';
import { AGENT_PLANNER, type AgentPlanner, type PlannerMessage } from './planner';
import { AgentToolsService, type ToolResult } from './tools.service';

const MAX_TOOL_CALLS = 6;
const RUN_TIMEOUT_MS = 60_000;

export interface RunActor {
  businessId: string;
  userId: string;
  email: string;
  sessionId: string;
}

interface Answer {
  text: string;
  componentId: AssistantComponentId;
  payload: Record<string, unknown>;
}

type AgentEvent = { type: string } & Record<string, unknown>;

/** One model call at a time by default: the pilot server has no GPU. */
class Semaphore {
  private readonly waiting: Array<() => void> = [];
  constructor(private free: number) {}
  async use<T>(fn: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free -= 1;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.free += 1;
    }
  }
}

@Injectable()
export class AgentRunsService {
  private readonly model = new Semaphore(Math.max(1, Number(process.env['AGENT_MODEL_CONCURRENCY'] ?? 1) || 1));
  private readonly running = new Map<string, AbortController>();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AssistantService) private readonly assistant: AssistantService,
    @Inject(AgentToolsService) private readonly tools: AgentToolsService,
    @Inject(AgentActionsService) private readonly actions: AgentActionsService,
    @Inject(AGENT_PLANNER) private readonly planner: AgentPlanner,
  ) {}

  /** Current session and permissions, read again before every step so removed access stops a run. */
  private async currentPermissions(actor: RunActor): Promise<string[]> {
    await this.auth.assertSessionActive(actor.sessionId, actor.userId);
    const res = await this.db.queryRaw<{ membership_status: string; permission_codes: string[] | null }>(sql`
      SELECT membership_status, permission_codes
      FROM get_user_membership_permissions(${actor.userId}::uuid, ${actor.businessId}::uuid)
    `);
    const row = res.rows[0];
    const permissions = row?.membership_status === 'ACTIVE' ? (row.permission_codes ?? []) : [];
    if (!permissions.includes('agent.use')) {
      throw new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'Your access to the assistant has been removed');
    }
    return permissions;
  }

  /** Records the question and starts answering in the background. */
  async start(actor: RunActor, rawBody: unknown) {
    const dto = parseWithZod(AssistantMessageRequestSchema, rawBody);
    const { businessId, userId } = actor;
    if (dto.threadId) await this.assistant.requireOwnThread(businessId, userId, dto.threadId);
    const deadlineAt = new Date(Date.now() + RUN_TIMEOUT_MS);

    // A restart leaves runs RUNNING for ever; past the deadline they are failed, not resumed.
    await this.db.withTenant(businessId, (tx) =>
      tx
        .update(agentRuns)
        .set({ status: 'FAILED', errorCode: 'INTERRUPTED', finishedAt: new Date() })
        .where(and(eq(agentRuns.businessId, businessId), eq(agentRuns.status, 'RUNNING'), lt(agentRuns.deadlineAt, new Date()))),
    );

    const { runId, threadId } = await this.db.withTenant(businessId, async (tx) => {
      let threadId = dto.threadId;
      if (!threadId) {
        const [thread] = await tx
          .insert(assistantThreads)
          .values({ businessId, userId, title: dto.text.slice(0, 60), channel: dto.channel })
          .returning();
        threadId = thread!.id;
      } else {
        await tx.update(assistantThreads).set({ updatedAt: new Date() })
          .where(and(eq(assistantThreads.businessId, businessId), eq(assistantThreads.id, threadId)));
      }
      const [run] = await tx
        .insert(agentRuns)
        .values({ businessId, userId, sessionId: actor.sessionId, threadId, inputText: dto.text, deadlineAt })
        .onConflictDoNothing()
        .returning();
      if (!run) {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'Wait for the current answer to finish');
      }
      await tx.insert(assistantMessages).values({ businessId, threadId, role: 'owner', text: dto.text });
      return { runId: run.id, threadId: threadId! };
    });

    const abort = new AbortController();
    this.running.set(runId, abort);
    const done = this.execute(actor, runId, threadId, dto.text, abort.signal).finally(() => this.running.delete(runId));
    return { runId, threadId, done };
  }

  private async execute(actor: RunActor, runId: string, threadId: string, question: string, cancelled: AbortSignal) {
    const { businessId } = actor;
    let seq = 0;
    // Stored before anyone can read it, so a reconnecting client never misses an event.
    const emit = (event: AgentEvent) => {
      seq += 1;
      const row = { businessId, runId, seq, event };
      return this.db.withTenant(businessId, (tx) => tx.insert(agentRunEvents).values(row)).then(() => undefined);
    };
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(RUN_TIMEOUT_MS)]);
    const results: ToolResult[] = [];
    const steps: Array<{ id: string; title: string; detail: string; status: 'done' | 'failed' }> = [];
    let toolCalls = 0;

    try {
      await emit({ type: 'RUN_STARTED', threadId, runId });
      const history = await this.history(businessId, threadId);
      const messages: PlannerMessage[] = [...history];
      let answer: Answer | null = null;
      let intent = 'agent';
      let source = 'model';

      for (let step = 0; step <= MAX_TOOL_CALLS && !answer; step += 1) {
        signal.throwIfAborted();
        await this.assertStillRunning(businessId, runId);
        const permissions = await this.currentPermissions(actor);
        const { policy } = await this.actions.getPolicy(businessId);
        const offered = agentToolsFor(permissions).filter((t) => policy.enabled || t.mode === 'READ');
        const next = await this.model.use(() =>
          this.planner.next({
            messages,
            tools: offered.map((t) => ({ id: t.id, description: t.description, parameters: toJsonSchema(t.input) })),
            today: getCurrentIstDateString(),
            signal,
          }),
        );
        if (!next) break;
        if (next.type === 'answer') {
          const text = guardAnswer(next.text, results.map((r) => r.summary));
          const last = results.at(-1);
          answer = { text, componentId: last?.componentId ?? 'AIInsightCard', payload: last?.payload ?? {} };
          break;
        }
        if (toolCalls >= MAX_TOOL_CALLS) break;
        toolCalls += 1;
        const toolCallId = `${runId}:${toolCalls}`;
        await emit({ type: 'TOOL_CALL_START', toolCallId, toolCallName: next.toolId });
        await emit({ type: 'TOOL_CALL_ARGS', toolCallId, delta: JSON.stringify(next.arguments ?? {}) });
        await emit({ type: 'TOOL_CALL_END', toolCallId });
        const startedAt = Date.now();
        let content: string;
        let errorCode: string | null = null;
        let refs: RecordRef[] = [];
        try {
          // Permissions are read again here: the model call above may have taken a while.
          const ctx = { ...actor, runId, permissions: await this.currentPermissions(actor) };
          const result = await this.tools.run(ctx, next.toolId, next.arguments);
          results.push(result);
          refs = result.refs;
          content = JSON.stringify({ summary: result.summary, records: result.refs });
        } catch (error) {
          if (!(error instanceof ApiException) || error.getStatus() >= 500) throw error;
          errorCode = error.code;
          const message = error.message;
          content = JSON.stringify({ error: message });
          if (error.getStatus() === HttpStatus.FORBIDDEN) {
            results.push({ summary: message, componentId: 'AIInsightCard', payload: { restricted: true }, refs: [] });
          }
        }
        messages.push({ role: 'tool', toolId: next.toolId, content });
        await this.db.withTenant(businessId, (tx) =>
          tx.insert(agentToolCalls).values({
            businessId, runId, toolId: next.toolId,
            toolVersion: AGENT_TOOLS.find((t) => t.id === next.toolId)?.version ?? 'unknown',
            arguments: next.arguments ?? {}, outcome: errorCode ? 'REJECTED' : 'OK', errorCode,
            resultSummary: errorCode ? null : results.at(-1)!.summary, recordRefs: refs, durationMs: Date.now() - startedAt,
          }),
        );
        steps.push({
          id: toolCallId,
          title: next.toolId.replace(/_/g, ' '),
          detail: errorCode ? 'Refused' : 'Read from your business records',
          status: errorCode ? 'failed' : 'done',
        });
        await emit({ type: 'TOOL_CALL_RESULT', messageId: toolCallId, toolCallId, content });
      }

      if (!answer && results.length) {
        const last = results.at(-1)!;
        answer = { text: results.map((r) => r.summary).join(' '), componentId: last.componentId, payload: last.payload };
      }
      if (!answer && toolCalls > 0) {
        // The model tried and failed; a keyword guess here would answer a question nobody asked.
        answer = { text: 'I could not answer that from your records. Try asking another way.', componentId: 'AIInsightCard', payload: {} };
      }
      if (!answer) {
        // No model, or it gave nothing usable: keyword answers keep the assistant working.
        const fallback = await this.assistant.fallback(businessId, await this.currentPermissions(actor), question);
        ({ intent, source } = fallback);
        answer = fallback.answer;
        steps.push(...fallback.activitySteps);
      }
      signal.throwIfAborted();
      await this.assertStillRunning(businessId, runId);
      return await this.finish(actor, runId, threadId, answer, steps, toolCalls, { intent, source }, emit);
    } catch (error) {
      const code = cancelled.aborted ? 'CANCELLED' : signal.aborted ? 'TIMEOUT' : error instanceof ApiException ? error.code : 'INTERNAL_ERROR';
      await this.db.withTenant(businessId, (tx) =>
        tx.update(agentRuns)
          .set({ status: 'FAILED', errorCode: code, toolCallCount: toolCalls, finishedAt: new Date() })
          .where(and(eq(agentRuns.businessId, businessId), eq(agentRuns.id, runId), eq(agentRuns.status, 'RUNNING'))),
      );
      const message = code === 'TIMEOUT' ? 'That took too long. Please try again.'
        : error instanceof ApiException ? error.message : 'Something went wrong. Please try again.';
      await emit({ type: 'RUN_ERROR', message, code });
      throw error instanceof ApiException ? error : new ApiException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCodes.INTERNAL_ERROR, message);
    }
  }

  private async finish(
    actor: RunActor,
    runId: string,
    threadId: string,
    answer: Answer,
    activitySteps: unknown[],
    toolCalls: number,
    route: { intent: string; source: string },
    emit: (event: AgentEvent) => Promise<void>,
  ) {
    const { businessId } = actor;
    const message = await this.db.withTenant(businessId, async (tx) => {
      const [msg] = await tx
        .insert(assistantMessages)
        .values({
          businessId, threadId, role: 'agent', text: answer.text, componentId: answer.componentId,
          componentPayload: answer.payload, activitySteps,
        })
        .returning();
      await tx.update(agentRuns)
        .set({ status: 'SUCCEEDED', answerMessageId: msg!.id, toolCallCount: toolCalls, model: route.source, finishedAt: new Date() })
        .where(and(eq(agentRuns.businessId, businessId), eq(agentRuns.id, runId)));
      return msg!;
    });
    await emit({ type: 'TEXT_MESSAGE_START', messageId: message.id, role: 'assistant' });
    await emit({ type: 'TEXT_MESSAGE_CONTENT', messageId: message.id, delta: answer.text });
    await emit({ type: 'TEXT_MESSAGE_END', messageId: message.id });
    await emit({
      type: 'CUSTOM',
      name: 'vyavora.component.v1',
      value: { messageId: message.id, componentId: answer.componentId, payload: answer.payload },
    });
    await emit({ type: 'RUN_FINISHED', threadId, runId });
    return {
      threadId,
      runId,
      intent: route.intent,
      routerSource: route.source,
      message: {
        id: message.id,
        role: 'agent' as const,
        text: answer.text,
        componentId: answer.componentId,
        componentPayload: answer.payload,
        activitySteps,
        createdAt: message.createdAt,
      },
    };
  }

  private async history(businessId: string, threadId: string): Promise<PlannerMessage[]> {
    const rows = await this.db.withTenant(businessId, (tx) =>
      tx.select().from(assistantMessages)
        .where(and(eq(assistantMessages.businessId, businessId), eq(assistantMessages.threadId, threadId)))
        .orderBy(desc(assistantMessages.createdAt))
        .limit(10),
    );
    return rows.reverse().map((r) => ({ role: r.role === 'owner' ? 'user' : 'assistant', content: r.text.slice(0, 1000) }));
  }

  private async load(actor: RunActor, runId: string) {
    const [run] = isUuid(runId)
      ? await this.db.withTenant(actor.businessId, (tx) =>
          tx.select().from(agentRuns).where(
            and(eq(agentRuns.businessId, actor.businessId), eq(agentRuns.userId, actor.userId), eq(agentRuns.id, runId)),
          ),
        )
      : [];
    if (!run) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Run not found');
    return run;
  }

  private async assertStillRunning(businessId: string, runId: string) {
    const [run] = await this.db.withTenant(businessId, (tx) =>
      tx.select({ status: agentRuns.status }).from(agentRuns)
        .where(and(eq(agentRuns.businessId, businessId), eq(agentRuns.id, runId))),
    );
    if (run?.status !== 'RUNNING') throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'This answer was stopped');
  }

  async get(actor: RunActor, runId: string) {
    const run = await this.load(actor, runId);
    const stale = run.status === 'RUNNING' && run.deadlineAt < new Date();
    return {
      id: run.id,
      threadId: run.threadId,
      status: stale ? 'FAILED' : run.status,
      errorCode: stale ? 'INTERRUPTED' : run.errorCode,
      toolCallCount: run.toolCallCount,
      createdAt: run.createdAt,
      finishedAt: run.finishedAt,
    };
  }

  async events(actor: RunActor, runId: string, after: number) {
    const run = await this.get(actor, runId);
    const rows = await this.db.withTenant(actor.businessId, (tx) =>
      tx.select().from(agentRunEvents)
        .where(and(eq(agentRunEvents.businessId, actor.businessId), eq(agentRunEvents.runId, runId), gt(agentRunEvents.seq, after)))
        .orderBy(asc(agentRunEvents.seq)),
    );
    return { status: run.status, events: rows.map((r) => ({ seq: r.seq, event: r.event as AgentEvent })) };
  }

  async cancel(actor: RunActor, runId: string) {
    await this.load(actor, runId);
    await this.db.withTenant(actor.businessId, (tx) =>
      tx.update(agentRuns)
        .set({ status: 'CANCELLED', finishedAt: new Date() })
        .where(and(eq(agentRuns.businessId, actor.businessId), eq(agentRuns.id, runId), eq(agentRuns.status, 'RUNNING'))),
    );
    this.running.get(runId)?.abort();
    return this.get(actor, runId);
  }
}
