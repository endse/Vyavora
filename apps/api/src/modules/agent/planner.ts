import { Injectable } from '@nestjs/common';

export interface PlannerMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolId?: string;
}

export interface PlannerTool {
  id: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type PlannerStep =
  | { type: 'tool_call'; toolId: string; arguments: unknown }
  | { type: 'answer'; text: string };

/** Chooses the next step. It gets no credentials and runs nothing; the API executes every tool. */
export interface AgentPlanner {
  /** null when no model is available, so the caller falls back to keyword answers. */
  next(input: { messages: PlannerMessage[]; tools: PlannerTool[]; today: string; signal: AbortSignal }): Promise<PlannerStep | null>;
}

export const AGENT_PLANNER = Symbol('AGENT_PLANNER');

/** Calls the Python agent service, which owns the prompts and talks to the model server. */
@Injectable()
export class HttpPlanner implements AgentPlanner {
  async next({ signal, ...body }: Parameters<AgentPlanner['next']>[0]): Promise<PlannerStep | null> {
    const base = process.env['AGENT_SERVICE_URL'];
    if (!base) return null;
    try {
      const res = await fetch(`${base.replace(/\/+$/, '')}/internal/v1/step`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!res.ok) return null;
      const step = (await res.json()) as Record<string, unknown>;
      if (step['type'] === 'tool_call' && typeof step['toolId'] === 'string') {
        return { type: 'tool_call', toolId: step['toolId'], arguments: step['arguments'] ?? {} };
      }
      if (step['type'] === 'answer' && typeof step['text'] === 'string') return { type: 'answer', text: step['text'] };
      return null;
    } catch {
      return null;
    }
  }
}
