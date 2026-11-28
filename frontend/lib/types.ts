// Shared view model. Both data sources (the in-browser sandbox and the live
// FlagPilot backend) are mapped into these shapes so every screen renders
// one way, while each record keeps its `source` so nothing simulated is ever
// presented as a production measurement.

export type Source = "sandbox" | "live";
export type Env = "production" | "staging" | "development";

export type App = {
  id: string;
  name: string;
  kind: "demo" | "flagsmith";
  env: Env;
  status: "connected" | "connecting" | "disconnected";
  activeFlags: number;
  lastActivity: number;
  description: string;
};

export type MetricPoint = {
  t: number;
  requests: number;
  errorRate: number;
  checkoutFail: number;
  p95: number;
};

export type RolloutStatus = "healthy" | "at_risk" | "incident" | "rolled_back" | "complete" | "prepared";

export type Rollout = {
  id: string;
  flag: string;
  name: string;
  description: string;
  appId: string;
  env: Env;
  pct: number;
  stages: number[];
  status: RolloutStatus;
  errorRate: number | null;
  p95: number | null;
  updatedAt: number;
  createdAt: number;
  series: MetricPoint[];
  planId?: number;
  featureId?: number;
};

export type Severity = "SEV1" | "SEV2" | "SEV3";

export type IncidentStatus =
  | "awaiting_approval"
  | "executing"
  | "mitigated"
  | "rejected"
  | "failed";

export type StepState = "pending" | "running" | "done" | "failed";
export type ExecStep = {
  key: "approval" | "flagsmith" | "verify" | "mitigate";
  label: string;
  state: StepState;
  detail?: string;
  ts?: number;
};

export type TimelineEntry = { ts: number; label: string; detail?: string; tone: "bad" | "warn" | "accent" | "ok" | "muted" };

export type Incident = {
  id: string;
  code: string;
  severity: Severity;
  appId: string;
  rolloutId: string | null;
  flag: string;
  featureName: string;
  env: Env;
  metric: string;
  metricLabel: string;
  unit: "pct" | "ms";
  observed: number;
  threshold: number;
  baseline: number;
  requests: number | null;
  detectedAt: number;
  status: IncidentStatus;
  fromPct: number;
  toPct: number;
  reason: string;
  approvedBy?: string;
  decidedAt?: number;
  resolution?: string;
  steps: ExecStep[];
  timeline: TimelineEntry[];
  verify?: { observedPct: number; n: number; target: number };
  source: Source;
};

export type AuditKind =
  | "detected" | "prepared" | "requested" | "approved" | "rejected"
  | "executed" | "verified" | "mitigated" | "failed"
  | "connected" | "traffic" | "rollout" | "other";

export type AuditEvent = {
  id: string;
  ts: number;
  actor: string;
  actorKind: "system" | "human" | "flagsmith";
  kind: AuditKind;
  message: string;
  ref?: string;
  source: Source;
};

export type Scenario = "normal" | "elevated_errors" | "checkout_failure" | "latency_spike";

export type Thresholds = {
  errorRate: number;
  checkoutFail: number;
  p95: number;
  minRequests: number;
};
