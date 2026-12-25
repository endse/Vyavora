"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { apiRequest } from "@/lib/api-client";
import { inr } from "@/lib/utils";

export interface AgentAction {
  id: string;
  status: "PENDING_APPROVAL" | "EXECUTING" | "SUCCEEDED" | "REJECTED" | "EXPIRED" | "FAILED" | "UNKNOWN";
  preview: { title: string; rows: Array<{ label: string; value: string }>; warnings: string[] };
  amountPaise: number | null;
  payloadHash: string;
  needsSecondApprover: boolean;
  result: { number: string | null } | null;
}

const STATUS: Record<AgentAction["status"], string> = {
  PENDING_APPROVAL: "Waiting for approval",
  EXECUTING: "Recording…",
  SUCCEEDED: "Recorded",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
  FAILED: "Refused",
  UNKNOWN: "Result not confirmed",
};

function useAgentApi() {
  const { session, activeBusinessId } = useVyavora();
  return useCallback(
    async <T,>(path: string, body?: unknown): Promise<T> => {
      if (!session) throw new Error("Sign in first");
      const res = await apiRequest<T>(`/api/v1/assistant${path}`, {
        token: session.accessToken,
        businessId: activeBusinessId || session.businessId,
        ...(body === undefined ? {} : { method: "POST", body }),
      });
      return res.data;
    },
    [session, activeBusinessId],
  );
}

/**
 * Shows exactly what the server will record. Approving sends back the fingerprint of what is on
 * screen, and "Recorded" appears only when the server says so.
 */
export function AgentActionCard({ actionId, initial }: { actionId: string; initial?: AgentAction }) {
  const api = useAgentApi();
  const { refreshLiveData } = useVyavora();
  const [action, setAction] = useState<AgentAction | null>(initial ?? null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(
    () => api<AgentAction>(`/actions/${actionId}`).then(setAction),
    [api, actionId],
  );
  useEffect(() => {
    reload().catch((e: Error) => setError(e.message));
  }, [reload]);

  const decide = async (decision: "approve" | "reject") => {
    if (!action) return;
    setBusy(true);
    setError(null);
    try {
      await api(
        `/actions/${action.id}/${decision}`,
        decision === "approve" ? { payloadHash: action.payloadHash, ...(code ? { totpCode: code } : {}) } : {},
      );
      if (decision === "approve") await refreshLiveData();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await reload().catch(() => undefined);
      setBusy(false);
    }
  };

  if (!action) return error ? <p className="p-3 text-[12px] text-danger">{error}</p> : null;
  const open = action.status === "PENDING_APPROVAL" || action.status === "UNKNOWN";

  return (
    <article className="os-well rounded-xl p-3.5" aria-label={action.preview.title}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-ink">{action.preview.title}</h3>
        <Badge tone={action.status === "SUCCEEDED" ? "green" : open ? "amber" : "neutral"}>
          {STATUS[action.status]}
        </Badge>
      </div>
      {action.amountPaise !== null && (
        <p className="mt-1 text-[15px] font-semibold tabular text-ink">{inr(action.amountPaise / 100)}</p>
      )}
      <dl className="mt-2 space-y-1">
        {action.preview.rows.map((row, index) => (
          <div key={index} className="flex justify-between gap-3 text-[12px]">
            <dt className="text-muted">{row.label}</dt>
            <dd className="text-right text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
      {action.preview.warnings.map((warning) => (
        <p key={warning} className="mt-2 text-[11.5px] text-warning">{warning}</p>
      ))}
      {action.result?.number && <p className="mt-2 font-mono text-[11px] text-muted">{action.result.number}</p>}
      {open && action.needsSecondApprover && (
        <label className="mt-2 block text-[11.5px] text-muted">
          Above the approval limit. Another member approves it; if there is none, enter your authenticator code.
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            className="mt-1 w-full rounded-md border border-line bg-surface2 px-2 py-1 text-ink"
          />
        </label>
      )}
      {error && <p role="alert" className="mt-2 text-[11.5px] text-danger">{error}</p>}
      {open && (
        <div className="mt-3 flex justify-end gap-2">
          {action.status === "PENDING_APPROVAL" && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decide("reject")}>
              Reject
            </Button>
          )}
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void decide("approve")}>
            {action.status === "UNKNOWN" ? "Retry" : "Approve"}
          </Button>
        </div>
      )}
    </article>
  );
}

/** Everything the assistant prepared that this person can see, newest first. */
export function AgentActionList() {
  const api = useAgentApi();
  const { session } = useVyavora();
  const [actions, setActions] = useState<AgentAction[]>([]);

  useEffect(() => {
    if (!session) return;
    api<{ actions: AgentAction[] }>("/actions")
      .then((data) => setActions(data.actions))
      .catch(() => setActions([]));
  }, [api, session]);

  if (actions.length === 0) return null;
  return (
    <section className="mb-5 space-y-3" aria-label="Prepared by the assistant">
      <h2 className="text-[13px] font-semibold text-ink">Prepared by the assistant</h2>
      {actions.slice(0, 20).map((action) => (
        <AgentActionCard key={action.id} actionId={action.id} initial={action} />
      ))}
    </section>
  );
}
