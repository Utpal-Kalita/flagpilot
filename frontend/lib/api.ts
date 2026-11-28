// FlagPilot API client. All dashboard data flows through the backend,
// which is the only component holding Flagsmith management credentials.
import { getToken } from "./supabase";

const API = process.env.NEXT_PUBLIC_FLAGPILOT_API || "http://127.0.0.1:8000";

async function req(path: string, init?: RequestInit) {
  const token = await getToken();
  if (!token) throw new Error("not signed in");
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`${init?.method || "GET"} ${path}: ${r.status}`);
  return r.json();
}

export const api = {
  ghStatus: () => req("/api/github/status"),
  ghConnect: (token: string) => req("/api/github/connect", { method: "POST", body: JSON.stringify({ token }) }),
  ghDisconnect: () => req("/api/github/connect", { method: "DELETE" }),
  ghRepos: () => req("/api/github/repos"),
  ghSelect: (repo: string, branch: string) => req("/api/github/select", { method: "POST", body: JSON.stringify({ repo, branch }) }),
  ghAnalyse: () => req("/api/github/analyse", { method: "POST" }),
  ghProposePatches: () => req("/api/github/propose-patches", { method: "POST" }),
  ghPatchPr: () => req("/api/github/patch-pr", { method: "POST", body: JSON.stringify({ confirm: true }) }),
  propose: (description: string) => req("/api/integrate/propose", { method: "POST", body: JSON.stringify({ description }) }),
  aiStatus: () => req("/api/ai/status"),
  flags: () => req("/api/flags"),
  createFlag: (body: { name: string; description?: string }) =>
    req("/api/flags", { method: "POST", body: JSON.stringify(body) }),
  plans: () => req("/api/rollouts"),
  prepareRollout: (body: { flag: string; feature_id: number; environment: string; stages: number[] }) =>
    req("/api/rollouts", { method: "POST", body: JSON.stringify(body) }),
  approveStage: (pid: number, stage?: number) => req(`/api/rollouts/${pid}/approve${stage === undefined ? "" : `?expected_stage=${stage}`}`, { method: "POST" }),
  allocationCheck: (pid: number, n = 200) =>
    req(`/api/rollouts/${pid}/allocation-check?n=${n}`, { method: "POST" }),
  simulateTraffic: (flag: string, environment: string, scenario: "normal" | "failing", count = 100) =>
    req("/api/simulate/traffic", { method: "POST", body: JSON.stringify({ flag, environment, scenario, count }) }),
  ingestKey: (flag: string) =>
    req("/api/ingest-key", { method: "POST", body: JSON.stringify({ flag }) }),
  incidents: () => req("/api/incidents"),
  approveRollback: (iid: number) => req(`/api/incidents/${iid}/approve-rollback`, { method: "POST" }),
  rejectRollback: (iid: number) => req(`/api/incidents/${iid}/reject`, { method: "POST" }),
  metrics: (flag: string, environment = "development") =>
    req(`/api/metrics?flag=${encodeURIComponent(flag)}&environment=${environment}`),
  audit: () => req("/api/audit"),
};

export { API };
