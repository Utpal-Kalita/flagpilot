// Live workspace adapter: reads the existing FlagPilot backend (which is the
// only component holding Flagsmith credentials) and maps its records into the
// shared view model. API contracts are used as-is.
import { api } from "./api";
import { LIVE_RULES } from "./rules";
import { freshSteps } from "./sim/engine";
import type { App, AuditEvent, AuditKind, Env, Incident, MetricPoint, Rollout, RolloutStatus } from "./types";

type Plan = {
  id: number; ts: number; flag: string; feature_id: number; environment: string;
  stages: number[]; current_stage: number; status: string; flag_enabled_now?: boolean | null;
};
type RawIncident = {
  id: number; ts: number; flag: string; environment: string; metric: string;
  baseline: number; observed: number; status: string; resolution?: string | null;
};
type RawAudit = { id: number; ts: number; actor: string; action: string; detail: string };
type Flag = { id: number; name: string; description?: string };
type Counts = Record<string, number>;

export type LiveSnapshot = {
  apps: App[];
  rollouts: Rollout[];
  incidents: Incident[];
  audit: AuditEvent[];
  flags: Flag[];
  plans: Plan[];
  metrics: Record<string, { counts: Counts; exposed: Counts }>;
};

const env = (e: string): Env => (e === "production" || e === "staging" ? e : "development");
const title = (flag: string) => flag.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function planPct(p: Plan) {
  if (p.status === "rolled_back" || p.flag_enabled_now === false) return 0;
  return p.current_stage > 0 ? p.stages[p.current_stage - 1] : 0;
}

function ratio(c: Counts | undefined, num: string, den: string) {
  const d = c?.[den] ?? 0;
  return d > 0 ? (c?.[num] ?? 0) / d : null;
}

export function errorRateOf(m?: { counts: Counts; exposed: Counts }) {
  if (!m) return null;
  return (
    ratio(m.exposed, "checkout_failed", "checkout_attempt") ??
    ratio(m.counts, "error", "request") ??
    ratio(m.counts, "checkout_failed", "checkout_attempt")
  );
}

export function pointOf(t: number, m?: { counts: Counts; exposed: Counts }): MetricPoint | null {
  if (!m) return null;
  const c = m.counts;
  const requests = (c.request ?? 0) + (c.checkout_attempt ?? 0) + (c.payment_attempt ?? 0);
  return {
    t,
    requests,
    errorRate: ratio(c, "error", "request") ?? ratio(c, "payment_failed", "payment_attempt") ?? 0,
    checkoutFail: ratio(c, "checkout_failed", "checkout_attempt") ?? 0,
    p95: 0,
  };
}

const ACTOR: Record<string, string> = {
  "monitoring-agent": "detection rules",
  "release-agent": "rollout planner",
  "integration-agent": "FlagPilot",
  system: "FlagPilot",
  human: "you",
  user: "you",
};

function parse(d: string): Record<string, unknown> {
  try { const v = JSON.parse(d); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}

function mapAudit(a: RawAudit): AuditEvent {
  const d = parse(a.detail);
  let kind: AuditKind = "other";
  let message = `${a.action.replace(/_/g, " ")}`;
  let actorKind: AuditEvent["actorKind"] = a.actor === "human" || a.actor === "user" ? "human" : "system";
  let ref: string | undefined;
  switch (a.action) {
    case "incident_detected":
      kind = "detected"; ref = `live-${d.incident}`;
      message = `Incident #${d.incident} opened: ${LIVE_RULES[String(d.metric)]?.label ?? d.metric} ${(Number(d.observed) * 100).toFixed(1)}% on ${d.flag}`;
      break;
    case "rollout_prepared":
      kind = "prepared"; message = `Prepared staged rollout for ${d.flag}: ${(d.stages as number[] | undefined)?.join("% → ")}%`;
      break;
    case "rollout_stage_approved":
      kind = "rollout"; message = `Approved rollout stage${d.pct ? ` ${d.pct}%` : ""}${d.flag ? ` for ${d.flag}` : ""}`;
      break;
    case "rollback_approved_executed":
      kind = "executed"; actorKind = "flagsmith"; ref = `live-${d.incident}`;
      message = `Rollback approved and executed in Flagsmith: ${d.flag} disabled in ${d.env}`;
      break;
    case "rollback_rejected":
      kind = "rejected"; ref = `live-${d.incident}`; message = `Rejected rollback for incident #${d.incident}`;
      break;
    case "allocation_check":
      kind = "verified";
      message = `Allocation check on ${d.flag}: ${d.observed_pct}% of ${d.n} identities ON (target ${d.target_pct}%)`;
      break;
    case "traffic_simulated":
      kind = "traffic"; message = `Synthetic traffic sent: ${d.count} shoppers, scenario "${d.scenario}" on ${d.flag}`;
      break;
    case "flag_created":
    case "flag_adopted":
      kind = "connected"; message = `Flag ${d.name} ${a.action === "flag_created" ? "created" : "adopted"} in Flagsmith`;
      break;
    default:
      message = `${a.action.replace(/_/g, " ")}`;
  }
  return { id: `live-a${a.id}`, ts: a.ts * 1000, actor: ACTOR[a.actor] ?? a.actor, actorKind, kind, message, ref, source: "live" };
}

function mapIncident(i: RawIncident, plans: Plan[], rollouts: Rollout[], metrics: LiveSnapshot["metrics"]): Incident {
  const rule = LIVE_RULES[i.metric] ?? { label: i.metric.replace(/_/g, " "), threshold: 0.1, baseline: i.baseline, min: 0 };
  const plan = plans.find((p) => p.flag === i.flag && p.environment === i.environment);
  const rollout = rollouts.find((r) => r.flag === i.flag && r.env === env(i.environment));
  const fromPct = plan ? (plan.current_stage > 0 ? plan.stages[plan.current_stage - 1] : 0) : 100;
  const status: Incident["status"] =
    i.status === "awaiting_approval" ? "awaiting_approval" : i.status === "rolled_back" ? "mitigated" : i.status === "rejected" ? "rejected" : "failed";
  const ts = i.ts * 1000;
  const m = metrics[`${i.flag}|${i.environment}`];
  const den = i.metric.includes("checkout") ? "checkout_attempt" : i.metric.includes("payment") ? "payment_attempt" : "request";
  const reqs = (i.metric.startsWith("exposed_") ? m?.exposed : m?.counts)?.[den] ?? null;
  const steps = freshSteps().map((s) => {
    if (status === "mitigated") return { ...s, state: "done" as const, detail: s.key === "flagsmith" ? i.resolution ?? "Flag disabled in Flagsmith" : undefined };
    return s;
  });
  return {
    id: `live-${i.id}`, code: `INC-${i.id}`, severity: i.metric.includes("checkout") || i.observed > rule.threshold * 2 ? "SEV1" : "SEV2",
    appId: "live-workspace", rolloutId: rollout?.id ?? null, flag: i.flag, featureName: title(i.flag), env: env(i.environment),
    metric: i.metric, metricLabel: rule.label, unit: "pct", observed: i.observed, threshold: rule.threshold, baseline: i.baseline,
    requests: reqs, detectedAt: ts, status, fromPct, toPct: 0,
    reason: `${rule.label} reached ${(i.observed * 100).toFixed(1)}%, above the configured threshold of ${(rule.threshold * 100).toFixed(0)}%.`,
    resolution: i.resolution ?? undefined, steps,
    timeline: [
      { ts, label: "Incident detected", detail: `${rule.label} ${(i.observed * 100).toFixed(1)}% (threshold ${(rule.threshold * 100).toFixed(0)}%)`, tone: "bad" },
      { ts, label: "Rollback proposal prepared", detail: `${i.flag}: ${fromPct}% → 0%`, tone: "accent" },
      { ts, label: "Human approval requested", tone: "warn" },
      ...(status === "mitigated" ? [{ ts, label: "Rolled back in Flagsmith", detail: i.resolution ?? undefined, tone: "ok" as const }] : []),
      ...(status === "rejected" ? [{ ts, label: "Rollback rejected", detail: i.resolution ?? undefined, tone: "muted" as const }] : []),
    ],
    source: "live",
  };
}

export async function fetchLive(prevSeries: Record<string, MetricPoint[]>): Promise<LiveSnapshot> {
  const [flags, plans, incidents, audit] = (await Promise.all([api.flags(), api.plans(), api.incidents(), api.audit()])) as [
    Flag[], Plan[], RawIncident[], RawAudit[],
  ];
  const open = plans.filter((p) => p.status !== "superseded");
  const keys = Array.from(new Set(open.map((p) => `${p.flag}|${p.environment}`))).slice(0, 8);
  const metrics: LiveSnapshot["metrics"] = {};
  await Promise.all(keys.map(async (k) => {
    const [flag, e] = k.split("|");
    try {
      const r = await api.metrics(flag, e);
      metrics[k] = { counts: r.counts ?? {}, exposed: r.exposed_counts ?? {} };
    } catch { /* metric unavailable: shown as "—", never invented */ }
  }));

  const now = Date.now();
  const rollouts: Rollout[] = open.map((p) => {
    const pct = planPct(p);
    const m = metrics[`${p.flag}|${p.environment}`];
    const er = errorRateOf(m);
    const openInc = incidents.some((i) => i.flag === p.flag && i.environment === p.environment && i.status === "awaiting_approval") && p.current_stage > 0 && p.status !== "rolled_back" && p.flag_enabled_now !== false;
    const status: RolloutStatus = openInc ? "incident" : p.status === "rolled_back" || (p.flag_enabled_now === false && p.current_stage > 0) ? "rolled_back"
      : p.status === "complete" ? "complete" : p.current_stage === 0 ? "prepared" : er !== null && er > 0.07 ? "at_risk" : "healthy";
    const id = `p${p.id}`;
    const pt = pointOf(now, m);
    const prev = prevSeries[id] ?? [];
    const series = pt ? [...prev, pt].slice(-90) : prev;
    return {
      id, flag: p.flag, name: title(p.flag), description: flags.find((f) => f.name === p.flag)?.description ?? "",
      appId: "live-workspace", env: env(p.environment), pct, stages: p.stages, status, errorRate: er, p95: null,
      updatedAt: p.ts * 1000, createdAt: p.ts * 1000, series, planId: p.id, featureId: p.feature_id,
    };
  });

  const lastTs = Math.max(0, ...audit.map((a) => a.ts * 1000));
  const apps: App[] = [{
    id: "live-workspace", name: "FlagPilot workspace", kind: "flagsmith",
    env: env(open[0]?.environment ?? "development"), status: "connected",
    activeFlags: rollouts.filter((r) => r.pct > 0).length || flags.length, lastActivity: lastTs || now,
    description: "Flags you own in the connected Flagsmith project.",
  }];

  return {
    apps, rollouts, flags, plans: open, metrics,
    incidents: incidents.map((i) => mapIncident(i, open, rollouts, metrics)),
    audit: audit.map(mapAudit),
  };
}
