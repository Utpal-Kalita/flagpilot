// Sandbox engine for the Demo Shop. Everything here is synthetic and runs in
// the browser: no request reaches Flagsmith or the FlagPilot backend. Records
// are tagged `source: "sandbox"` and every execution step says it is simulated.
import type {
  App, AuditEvent, ExecStep, Incident, MetricPoint, Rollout, Scenario, Severity, Thresholds, TimelineEntry,
} from "../types";

export const TICK_MS = 2000;
const HISTORY = 90;
const APP_ID = "demo-shop";

export type SandboxState = {
  connected: boolean;
  running: boolean;
  scenario: Scenario;
  apps: App[];
  rollouts: Rollout[];
  incidents: Incident[];
  audit: AuditEvent[];
  appSeries: MetricPoint[];
  seq: number;
  incSeq: number;
};

export const initialSandbox = (): SandboxState => ({
  connected: false,
  running: false,
  scenario: "normal",
  apps: [],
  rollouts: [],
  incidents: [],
  audit: [],
  appSeries: [],
  seq: 1,
  incSeq: 1041,
});

type Profile = { errorRate: number; checkoutFail: number; p95: number };

const BASE: Record<string, Profile> = {
  new_checkout: { errorRate: 0.006, checkoutFail: 0.018, p95: 240 },
  search_v2: { errorRate: 0.004, checkoutFail: 0.018, p95: 310 },
  express_shipping: { errorRate: 0.005, checkoutFail: 0.018, p95: 220 },
  saved_carts: { errorRate: 0.003, checkoutFail: 0.018, p95: 200 },
  recommendations_rail: { errorRate: 0.004, checkoutFail: 0.018, p95: 260 },
};
const APP_BASE: Profile = { errorRate: 0.005, checkoutFail: 0.018, p95: 230 };

function target(flag: string, scenario: Scenario): Profile {
  const b = BASE[flag] ?? APP_BASE;
  if (flag === "new_checkout" && scenario === "elevated_errors") return { ...b, errorRate: 0.068, checkoutFail: 0.041, p95: 290 };
  if (flag === "new_checkout" && scenario === "checkout_failure") return { ...b, errorRate: 0.092, checkoutFail: 0.19, p95: 340 };
  if (flag === "search_v2" && scenario === "latency_spike") return { ...b, p95: 1480 };
  return b;
}

const jitter = (v: number, spread: number) => v * (1 + (Math.random() - 0.5) * spread);
const approach = (cur: number, tgt: number, k = 0.45) => cur + (tgt - cur) * k;

function seriesPoint(prev: MetricPoint | undefined, t: number, tgt: Profile, requests: number): MetricPoint {
  const p = prev ?? { t, requests, ...tgt };
  return {
    t,
    requests: Math.round(requests),
    errorRate: Math.max(0, jitter(approach(p.errorRate, tgt.errorRate), 0.18)),
    checkoutFail: Math.max(0, jitter(approach(p.checkoutFail, tgt.checkoutFail), 0.14)),
    p95: Math.max(60, jitter(approach(p.p95, tgt.p95), 0.08)),
  };
}

const appRequests = () => jitter(410, 0.12);
const push = <T,>(arr: T[], v: T) => (arr.length >= HISTORY ? [...arr.slice(1), v] : [...arr, v]);

function audit(s: SandboxState, e: Omit<AuditEvent, "id" | "source">): SandboxState {
  return { ...s, seq: s.seq + 1, audit: [{ ...e, id: `sb-${s.seq}`, source: "sandbox" as const }, ...s.audit].slice(0, 200) };
}

// ---------------------------------------------------------------- connect

export function connectDemoShop(s: SandboxState, now = Date.now()): SandboxState {
  const min = 60_000;
  const defs: Array<Omit<Rollout, "series" | "errorRate" | "p95">> = [
    { id: "r-new-checkout", flag: "new_checkout", name: "New Checkout", description: "One-page checkout with saved payment methods and address autocomplete.", appId: APP_ID, env: "production", pct: 25, stages: [5, 10, 25, 50, 100], status: "healthy", updatedAt: now - 38 * min, createdAt: now - 3 * 60 * min },
    { id: "r-search-v2", flag: "search_v2", name: "Search ranking v2", description: "Re-ranked product search using purchase history signals.", appId: APP_ID, env: "production", pct: 50, stages: [10, 25, 50, 100], status: "healthy", updatedAt: now - 2 * 60 * min, createdAt: now - 26 * 60 * min },
    { id: "r-express-shipping", flag: "express_shipping", name: "Express shipping option", description: "Adds a next-day delivery tier at checkout for eligible postcodes.", appId: APP_ID, env: "production", pct: 10, stages: [10, 25, 50, 100], status: "healthy", updatedAt: now - 14 * min, createdAt: now - 50 * min },
    { id: "r-saved-carts", flag: "saved_carts", name: "Saved carts", description: "Persists carts across devices for signed-in shoppers.", appId: APP_ID, env: "production", pct: 100, stages: [10, 50, 100], status: "complete", updatedAt: now - 3 * 24 * 60 * min, createdAt: now - 6 * 24 * 60 * min },
    { id: "r-reco-rail", flag: "recommendations_rail", name: "Recommendations rail", description: "Horizontal 'often bought together' rail on product pages.", appId: APP_ID, env: "staging", pct: 0, stages: [10, 25, 50, 100], status: "prepared", updatedAt: now - 5 * min, createdAt: now - 5 * min },
  ];

  // Backfill a short window of normal synthetic history so charts are readable immediately.
  const rollouts: Rollout[] = defs.map((d) => {
    let series: MetricPoint[] = [];
    for (let i = 60; i > 0; i--) {
      const t = now - i * TICK_MS;
      series = push(series, seriesPoint(series[series.length - 1], t, target(d.flag, "normal"), appRequests() * (d.pct / 100)));
    }
    const last = series[series.length - 1];
    return { ...d, series, errorRate: d.pct > 0 ? last.errorRate : null, p95: d.pct > 0 ? last.p95 : null };
  });
  let appSeries: MetricPoint[] = [];
  for (let i = 60; i > 0; i--) {
    appSeries = push(appSeries, seriesPoint(appSeries[appSeries.length - 1], now - i * TICK_MS, APP_BASE, appRequests()));
  }

  const app: App = {
    id: APP_ID, name: "Demo Shop", kind: "demo", env: "production", status: "connected",
    activeFlags: rollouts.filter((r) => r.pct > 0).length, lastActivity: now,
    description: "Sample storefront that emits synthetic shopper traffic.",
  };

  let next: SandboxState = { ...s, connected: true, running: true, scenario: "normal", apps: [app], rollouts, appSeries };
  next = audit(next, { ts: now - 38 * min, actor: "demo operator", actorKind: "human", kind: "rollout", message: "Approved New Checkout stage 25% in production", ref: "r-new-checkout" });
  next = audit(next, { ts: now - 14 * min, actor: "demo operator", actorKind: "human", kind: "rollout", message: "Approved Express shipping option stage 10% in production", ref: "r-express-shipping" });
  next = audit(next, { ts: now, actor: "demo operator", actorKind: "human", kind: "connected", message: "Connected Demo Shop (production). Synthetic traffic started." });
  return next;
}

export function disconnect(): SandboxState {
  return initialSandbox();
}

// ---------------------------------------------------------------- traffic

export function setScenario(s: SandboxState, scenario: Scenario): SandboxState {
  if (s.scenario === scenario) return s;
  const labels: Record<Scenario, string> = {
    normal: "Normal traffic", elevated_errors: "Elevated error rate",
    checkout_failure: "Checkout failure", latency_spike: "Latency spike",
  };
  return audit({ ...s, scenario, running: true }, {
    ts: Date.now(), actor: "demo operator", actorKind: "human", kind: "traffic",
    message: `Switched synthetic traffic to "${labels[scenario]}"`,
  });
}

export function setRunning(s: SandboxState, running: boolean): SandboxState {
  return audit({ ...s, running }, {
    ts: Date.now(), actor: "demo operator", actorKind: "human", kind: "traffic",
    message: running ? "Started synthetic traffic" : "Stopped synthetic traffic",
  });
}

export function tick(s: SandboxState, th: Thresholds, now = Date.now()): SandboxState {
  if (!s.connected || !s.running) return s;
  const req = appRequests();
  const rollouts = s.rollouts.map((r) => {
    const tgt = r.pct > 0 ? target(r.flag, s.scenario) : BASE[r.flag] ?? APP_BASE;
    const pt = seriesPoint(r.series[r.series.length - 1], now, tgt, req * (r.pct / 100));
    const status =
      r.status === "rolled_back" || r.status === "complete" || r.status === "prepared" || r.status === "incident"
        ? r.status
        : pt.errorRate > th.errorRate * 0.7 || pt.p95 > th.p95 * 0.8 ? "at_risk" : "healthy";
    return { ...r, series: push(r.series, pt), errorRate: r.pct > 0 ? pt.errorRate : null, p95: r.pct > 0 ? pt.p95 : null, status } as Rollout;
  });

  // Application-level aggregate: each rollout's deviation weighted by its exposure.
  let er = APP_BASE.errorRate, cf = APP_BASE.checkoutFail, p95 = APP_BASE.p95;
  for (const r of rollouts) {
    const last = r.series[r.series.length - 1];
    const b = BASE[r.flag] ?? APP_BASE;
    const w = r.pct / 100;
    er += (last.errorRate - b.errorRate) * w;
    cf += (last.checkoutFail - b.checkoutFail) * w;
    p95 += (last.p95 - b.p95) * Math.min(1, w * 1.6);
  }
  const appPt: MetricPoint = { t: now, requests: Math.round(req), errorRate: Math.max(0, er), checkoutFail: Math.max(0, cf), p95 };

  const next: SandboxState = {
    ...s, rollouts, appSeries: push(s.appSeries, appPt),
    apps: s.apps.map((a) => ({ ...a, lastActivity: now, activeFlags: rollouts.filter((r) => r.pct > 0).length })),
  };
  return detect(next, th, now);
}

// ---------------------------------------------------------------- detection

const WINDOW = 3;

function detect(s: SandboxState, th: Thresholds, now: number): SandboxState {
  let next = s;
  for (const r of s.rollouts) {
    if (r.pct <= 0 || r.status === "incident") continue;
    if (next.incidents.some((i) => i.rolloutId === r.id && (i.status === "awaiting_approval" || i.status === "executing"))) continue;
    const win = r.series.slice(-WINDOW);
    const reqs = win.reduce((a, p) => a + p.requests, 0) * (TICK_MS / 1000);
    if (win.length < WINDOW || reqs < th.minRequests) continue;
    const avg = (k: keyof MetricPoint) => win.reduce((a, p) => a + (p[k] as number), 0) / win.length;

    const checks: Array<{ metric: string; label: string; unit: "pct" | "ms"; observed: number; threshold: number; baseline: number; sev: Severity }> = [];
    if (r.flag === "new_checkout") {
      const v = avg("checkoutFail");
      if (v > th.checkoutFail) checks.push({ metric: "checkout_failure_rate", label: "Checkout failure rate", unit: "pct", observed: v, threshold: th.checkoutFail, baseline: BASE[r.flag].checkoutFail, sev: "SEV1" });
    }
    const e = avg("errorRate");
    if (e > th.errorRate) checks.push({ metric: "error_rate", label: "Error rate", unit: "pct", observed: e, threshold: th.errorRate, baseline: (BASE[r.flag] ?? APP_BASE).errorRate, sev: e > th.errorRate * 2 ? "SEV1" : "SEV2" });
    const l = avg("p95");
    if (l > th.p95) checks.push({ metric: "p95_latency", label: "p95 latency", unit: "ms", observed: l, threshold: th.p95, baseline: (BASE[r.flag] ?? APP_BASE).p95, sev: "SEV2" });
    if (!checks.length) continue;

    const c = checks[0];
    const code = `INC-${next.incSeq + 1}`;
    const fmt = (v: number) => (c.unit === "pct" ? `${(v * 100).toFixed(1)}%` : `${Math.round(v)} ms`);
    const reason = `${c.label} reached ${fmt(c.observed)}, above the configured threshold of ${fmt(c.threshold)}, among users exposed to ${r.name}.`;
    const timeline: TimelineEntry[] = [
      { ts: now, label: "Incident detected", detail: `${c.label} ${fmt(c.observed)} over a ${WINDOW * TICK_MS / 1000}s window (threshold ${fmt(c.threshold)})`, tone: "bad" },
      { ts: now + 400, label: "Rollback proposal prepared", detail: `${r.name}: ${r.pct}% → 0%`, tone: "accent" },
      { ts: now + 800, label: "Human approval requested", detail: "No change is made until someone approves", tone: "warn" },
    ];
    const inc: Incident = {
      id: code.toLowerCase(), code, severity: c.sev, appId: r.appId, rolloutId: r.id, flag: r.flag, featureName: r.name,
      env: r.env, metric: c.metric, metricLabel: c.label, unit: c.unit, observed: c.observed, threshold: c.threshold,
      baseline: c.baseline, requests: Math.round(reqs), detectedAt: now, status: "awaiting_approval",
      fromPct: r.pct, toPct: 0, reason, steps: freshSteps(), timeline, source: "sandbox",
    };
    next = {
      ...next, incSeq: next.incSeq + 1, incidents: [inc, ...next.incidents],
      rollouts: next.rollouts.map((x) => (x.id === r.id ? { ...x, status: "incident" } : x)),
    };
    next = audit(next, { ts: now, actor: "detection rules", actorKind: "system", kind: "detected", message: `${code} opened: ${c.label} ${fmt(c.observed)} on ${r.name} (threshold ${fmt(c.threshold)})`, ref: inc.id });
    next = audit(next, { ts: now + 400, actor: "FlagPilot", actorKind: "system", kind: "prepared", message: `Prepared rollback for ${r.name}: ${r.pct}% → 0%`, ref: inc.id });
    next = audit(next, { ts: now + 800, actor: "FlagPilot", actorKind: "system", kind: "requested", message: `Requested human approval for ${code}`, ref: inc.id });
  }
  return next;
}

export const freshSteps = (): ExecStep[] => [
  { key: "approval", label: "Approval recorded", state: "pending" },
  { key: "flagsmith", label: "Flagsmith updates exposure", state: "pending" },
  { key: "verify", label: "Rollout percentage verified", state: "pending" },
  { key: "mitigate", label: "Incident marked mitigated", state: "pending" },
];

// ---------------------------------------------------------------- approval workflow

const updInc = (s: SandboxState, id: string, f: (i: Incident) => Incident): SandboxState => ({
  ...s, incidents: s.incidents.map((i) => (i.id === id ? f(i) : i)),
});
const step = (i: Incident, key: ExecStep["key"], patch: Partial<ExecStep>): Incident => ({
  ...i, steps: i.steps.map((x) => (x.key === key ? { ...x, ...patch } : x)),
});

export function approve(s: SandboxState, id: string, who: string, now = Date.now()): SandboxState {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc || inc.status !== "awaiting_approval") return s;
  let next = updInc(s, id, (i) => {
    let x: Incident = { ...i, status: "executing", approvedBy: who, decidedAt: now };
    x = step(x, "approval", { state: "done", ts: now, detail: `Approved by ${who}` });
    x = step(x, "flagsmith", { state: "running", ts: now });
    return { ...x, timeline: [...x.timeline, { ts: now, label: "Rollback approved", detail: `by ${who}`, tone: "ok" }] };
  });
  next = audit(next, { ts: now, actor: who, actorKind: "human", kind: "approved", message: `Approved rollback for ${inc.code}: ${inc.featureName} ${inc.fromPct}% → 0%`, ref: id });
  return next;
}

export function flagsmithApplied(s: SandboxState, id: string, now = Date.now()): SandboxState {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc) return s;
  let next = updInc(s, id, (i) => {
    let x = step(i, "flagsmith", { state: "done", ts: now, detail: `Simulated in sandbox: ${i.flag} exposure set to 0%. No Flagsmith API call was made.` });
    x = step(x, "verify", { state: "running", ts: now });
    return { ...x, timeline: [...x.timeline, { ts: now, label: "Exposure set to 0% (simulated)", detail: "Sandbox only: no Flagsmith API call", tone: "accent" }] };
  });
  next = {
    ...next,
    rollouts: next.rollouts.map((r) => (r.id === inc.rolloutId ? { ...r, pct: 0, status: "rolled_back", updatedAt: now, errorRate: null, p95: null } : r)),
  };
  next = audit(next, { ts: now, actor: "Flagsmith (simulated)", actorKind: "flagsmith", kind: "executed", message: `Sandbox: set ${inc.flag} exposure to 0% in ${inc.env}. No real Flagsmith call.`, ref: id });
  return next;
}

export function verified(s: SandboxState, id: string, now = Date.now()): SandboxState {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc) return s;
  const n = 200;
  let next = updInc(s, id, (i) => {
    let x = step(i, "verify", { state: "done", ts: now, detail: `0 of ${n} synthetic identities receive ${i.flag} (0.0%, target 0%)` });
    x = step(x, "mitigate", { state: "running", ts: now });
    return { ...x, verify: { observedPct: 0, n, target: 0 }, timeline: [...x.timeline, { ts: now, label: "Rollout verified at 0%", detail: `0 of ${n} sample identities exposed`, tone: "ok" }] };
  });
  next = audit(next, { ts: now, actor: "FlagPilot", actorKind: "system", kind: "verified", message: `Verified ${inc.flag}: 0 of ${n} synthetic identities exposed (target 0%)`, ref: id });
  return next;
}

export function mitigated(s: SandboxState, id: string, now = Date.now()): SandboxState {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc) return s;
  let next = updInc(s, id, (i) => {
    const x = step(i, "mitigate", { state: "done", ts: now, detail: "Exposure is 0%; no users receive the failing feature" });
    return { ...x, status: "mitigated", resolution: `Rolled back to 0% after approval by ${i.approvedBy}`, timeline: [...x.timeline, { ts: now, label: "Incident mitigated", tone: "ok" }] };
  });
  next = audit(next, { ts: now, actor: "FlagPilot", actorKind: "system", kind: "mitigated", message: `${inc.code} marked mitigated`, ref: id });
  return next;
}

export function reject(s: SandboxState, id: string, who: string, now = Date.now()): SandboxState {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc || inc.status !== "awaiting_approval") return s;
  let next = updInc(s, id, (i) => ({
    ...i, status: "rejected", decidedAt: now, approvedBy: who, resolution: `Rollback rejected by ${who}. Exposure unchanged at ${i.fromPct}%.`,
    timeline: [...i.timeline, { ts: now, label: "Rollback rejected", detail: `by ${who}; exposure unchanged`, tone: "muted" }],
  }));
  next = { ...next, rollouts: next.rollouts.map((r) => (r.id === inc.rolloutId ? { ...r, status: "at_risk" } : r)) };
  next = audit(next, { ts: now, actor: who, actorKind: "human", kind: "rejected", message: `Rejected rollback for ${inc.code}. ${inc.featureName} stays at ${inc.fromPct}%.`, ref: id });
  return next;
}
