import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS, AgentPolicySchema, agentToolsFor, toJsonSchema } from '../src/agent.js';

describe('agent tools', () => {
  it('rejects privilege-bearing fields a model might add', () => {
    for (const tool of AGENT_TOOLS) {
      const result = tool.input.safeParse({ businessId: 'x', approved: true });
      expect(result.success).toBe(false);
    }
  });

  it('offers only what the permissions allow', () => {
    const ids = agentToolsFor(['commerce.sales.write', 'commerce.sales.read']).map((t) => t.id);
    expect(ids).toEqual(['get_sales_summary', 'find_bills', 'get_bill', 'list_paper_bills', 'create_sale_draft']);
  });

  it('describes every input as JSON Schema', () => {
    for (const tool of AGENT_TOOLS) {
      expect(toJsonSchema(tool.input)).toMatchObject({ type: 'object', additionalProperties: false });
    }
  });

  it('defaults to approval for every action, with a second approver above ₹10,000', () => {
    const policy = AgentPolicySchema.parse({});
    expect(policy.enabled).toBe(true);
    for (const action of Object.values(policy.actions)) {
      expect(action).toEqual({ mode: 'APPROVAL_REQUIRED', secondApproverAbovePaise: 1_000_000 });
    }
    expect(AgentPolicySchema.safeParse({ surprise: true }).success).toBe(false);
  });
});
