import { Badge, type Tone } from "@/components/ui/primitives";
import type { IncidentStatus, RolloutStatus, Severity } from "@/lib/types";

const ROLLOUT: Record<RolloutStatus, { tone: Tone; label: string }> = {
  healthy: { tone: "ok", label: "Healthy" },
  at_risk: { tone: "warn", label: "At risk" },
  incident: { tone: "bad", label: "Incident" },
  rolled_back: { tone: "muted", label: "Rolled back" },
  complete: { tone: "accent", label: "Complete" },
  prepared: { tone: "muted", label: "Prepared" },
};

export function RolloutStatusBadge({ status }: { status: RolloutStatus }) {
  const s = ROLLOUT[status];
  return <Badge tone={s.tone} dot pulse={status === "incident"}>{s.label}</Badge>;
}

// The four decision states are deliberately distinct in colour and wording.
export const INCIDENT: Record<IncidentStatus, { tone: Tone; label: string }> = {
  awaiting_approval: { tone: "warn", label: "Awaiting approval" },
  executing: { tone: "accent", label: "Executing" },
  mitigated: { tone: "ok", label: "Mitigated" },
  rejected: { tone: "muted", label: "Rejected" },
  failed: { tone: "bad", label: "Execution failed" },
};

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const s = INCIDENT[status];
  return <Badge tone={s.tone} dot pulse={status === "awaiting_approval" || status === "executing"}>{s.label}</Badge>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge tone={severity === "SEV1" ? "bad" : severity === "SEV2" ? "warn" : "muted"} className="font-mono">{severity}</Badge>;
}

export function EnvTag({ env }: { env: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={`size-1.5 rounded-full ${env === "production" ? "bg-accent" : env === "staging" ? "bg-warn" : "bg-faint"}`} aria-hidden />
      {env}
    </span>
  );
}
