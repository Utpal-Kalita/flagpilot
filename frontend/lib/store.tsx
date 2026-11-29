"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { fetchLive, pointOf, type LiveSnapshot } from "./live";
import { DEFAULT_THRESHOLDS } from "./rules";
import * as sim from "./sim/engine";
import { getToken, supabase } from "./supabase";
import type { App, AuditEvent, ExecStep, Incident, MetricPoint, Rollout, Scenario, Source, Thresholds } from "./types";

type LiveStatus = "idle" | "loading" | "ok" | "error" | "signed_out";
type Overlay = Partial<Pick<Incident, "status" | "steps" | "verify" | "approvedBy" | "decidedAt" | "resolution">> & { error?: string };

type Store = {
  source: Source;
  simulated: boolean;
  setSource: (s: Source) => void;
  apps: App[];
  rollouts: Rollout[];
  incidents: Incident[];
  audit: AuditEvent[];
  appSeries: MetricPoint[];
  thresholds: Thresholds;
  setThresholds: (t: Thresholds) => void;
  operator: string;
  // sandbox
  connected: boolean;
  connecting: boolean;
  running: boolean;
  scenario: Scenario;
  connectDemo: () => Promise<void>;
  disconnectDemo: () => void;
  setScenario: (s: Scenario) => Promise<void>;
  setRunning: (r: boolean) => void;
  // live
  liveStatus: LiveStatus;
  liveError: string;
  refresh: () => Promise<void>;
  // workflow
  approve: (id: string) => Promise<void>;
  reject: (id: string) => Promise<void>;
  busy: string | null;
  notice: { kind: "ok" | "error"; text: string } | null;
  clearNotice: () => void;
};

const Ctx = createContext<Store | null>(null);

const read = <T,>(k: string, d: T): T => {
  try { const v = window.localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
};
const write = (k: string, v: unknown) => { try { window.localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [source, setSourceState] = useState<Source>("sandbox");
  const [thresholds, setThresholdsState] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [sb, setSb] = useState<sim.SandboxState>(sim.initialSandbox);
  const [connecting, setConnecting] = useState(false);
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("idle");
  const [liveError, setLiveError] = useState("");
  const [liveAppSeries, setLiveAppSeries] = useState<MetricPoint[]>([]);
  const [overlay, setOverlay] = useState<Record<string, Overlay>>({});
  const [email, setEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Store["notice"]>(null);
  const [hydrated, setHydrated] = useState(false);
  const seriesRef = useRef<Record<string, MetricPoint[]>>({});
  const thRef = useRef(thresholds);
  useEffect(() => { thRef.current = thresholds; }, [thresholds]);

  useEffect(() => {
    setSourceState(read<Source>("fp.source", "sandbox"));
    setThresholdsState(read<Thresholds>("fp.thresholds", DEFAULT_THRESHOLDS));
    try {
      const saved = window.sessionStorage.getItem("fp.sandbox");
      if (saved) {
        const st = JSON.parse(saved) as sim.SandboxState;
        // an execution interrupted by a reload resumes from its last recorded step
        st.incidents = st.incidents.map((i) => (i.status === "executing" ? { ...i, status: "failed", steps: i.steps.map((x) => (x.state === "running" ? { ...x, state: "failed", detail: "Interrupted by a page reload (sandbox)" } : x)) } : i));
        setSb(st);
      }
    } catch { /* storage unavailable: start fresh */ }
    setHydrated(true);
    supabase?.auth.getSession().then((r) => setEmail(r.data.session?.user?.email ?? null)).catch(() => {});
  }, []);

  const setSource = useCallback((s: Source) => { setSourceState(s); write("fp.source", s); }, []);
  const setThresholds = useCallback((t: Thresholds) => { setThresholdsState(t); write("fp.thresholds", t); }, []);

  useEffect(() => {
    if (!hydrated) return;
    try { window.sessionStorage.setItem("fp.sandbox", JSON.stringify(sb)); } catch { /* quota or blocked */ }
  }, [sb, hydrated]);

  // ---- sandbox clock
  useEffect(() => {
    if (source !== "sandbox") return;
    const t = setInterval(() => setSb((s) => sim.tick(s, thRef.current)), sim.TICK_MS);
    return () => clearInterval(t);
  }, [source]);

  // ---- live polling
  const refresh = useCallback(async () => {
    if (!(await getToken())) { setLiveStatus("signed_out"); return; }
    setLiveStatus((s) => (s === "ok" ? s : "loading"));
    try {
      const snap = await fetchLive(seriesRef.current);
      seriesRef.current = Object.fromEntries(snap.rollouts.map((r) => [r.id, r.series]));
      const now = Date.now();
      const agg = Object.values(snap.metrics).map((m) => pointOf(now, m)).filter(Boolean) as MetricPoint[];
      if (agg.length) {
        const req = agg.reduce((a, p) => a + p.requests, 0) || 1;
        const w = (k: "errorRate" | "checkoutFail") => agg.reduce((a, p) => a + p[k] * p.requests, 0) / req;
        setLiveAppSeries((s) => [...s, { t: now, requests: req, errorRate: w("errorRate"), checkoutFail: w("checkoutFail"), p95: 0 }].slice(-90));
      }
      setLive(snap); setLiveStatus("ok"); setLiveError("");
    } catch (e) {
      setLiveStatus("error"); setLiveError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (source !== "live") return;
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [source, refresh]);

  const operator = source === "live" ? email ?? "signed-in user" : "demo operator";

  // ---- sandbox actions
  const connectDemo = useCallback(async () => {
    setConnecting(true);
    await wait(1600);
    setSb((s) => sim.connectDemoShop(s));
    setConnecting(false);
    setNotice({ kind: "ok", text: "Demo Shop connected. Synthetic traffic is flowing." });
  }, []);

  const disconnectDemo = useCallback(() => setSb(sim.disconnect()), []);
  const setRunning = useCallback((r: boolean) => setSb((s) => sim.setRunning(s, r)), []);

  const setScenario = useCallback(async (sc: Scenario) => {
    if (source === "sandbox") { setSb((s) => sim.setScenario(s, sc)); return; }
    // Live backend supports two scenarios; both write clearly-labelled synthetic events.
    const r = live?.rollouts.find((x) => x.pct > 0);
    if (!r) { setNotice({ kind: "error", text: "No live rollout above 0% to send synthetic traffic to." }); return; }
    setBusy("traffic");
    try {
      const res = await api.simulateTraffic(r.flag, r.env, sc === "checkout_failure" ? "failing" : "normal", 100);
      setNotice({ kind: "ok", text: `Sent ${res.events} synthetic events to ${r.flag}.${res.breaches?.length ? ` ${res.breaches.length} rule breach detected.` : ""}` });
      await refresh();
    } catch (e) {
      setNotice({ kind: "error", text: `Could not send synthetic traffic: ${e instanceof Error ? e.message : e}` });
    } finally { setBusy(null); }
  }, [source, live, refresh]);

  // ---- approval workflow
  const patchSteps = (id: string, key: ExecStep["key"], p: Partial<ExecStep>) =>
    setOverlay((o) => {
      const cur = o[id] ?? {};
      const steps = (cur.steps ?? sim.freshSteps()).map((s) => (s.key === key ? { ...s, ...p, ts: Date.now() } : s));
      return { ...o, [id]: { ...cur, steps } };
    });
  const patch = (id: string, p: Overlay) => setOverlay((o) => ({ ...o, [id]: { ...o[id], ...p } }));

  const approve = useCallback(async (id: string) => {
    if (busy) return;
    setBusy(id);
    try {
      if (source === "sandbox") {
        setSb((s) => sim.approve(s, id, operator));
        await wait(1500); setSb((s) => sim.flagsmithApplied(s, id));
        await wait(1600); setSb((s) => sim.verified(s, id));
        await wait(1100); setSb((s) => sim.mitigated(s, id));
        return;
      }
      // Live: every step reflects a real backend / Flagsmith response.
      const num = Number(id.replace("live-", ""));
      const inc = live?.incidents.find((i) => i.id === id);
      patch(id, { status: "executing", approvedBy: operator, decidedAt: Date.now(), steps: sim.freshSteps() });
      patchSteps(id, "approval", { state: "done", detail: `Approved by ${operator}` });
      patchSteps(id, "flagsmith", { state: "running" });
      let res: { flagsmith?: { feature_id: number; enabled?: boolean; disabled_states?: number } };
      try {
        res = await api.approveRollback(num);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        patchSteps(id, "flagsmith", { state: "failed", detail: `Flagsmith change did not complete: ${msg}. Nothing was marked as rolled back.` });
        patch(id, { status: "failed", error: msg });
        return;
      }
      const fs = res.flagsmith;
      patchSteps(id, "flagsmith", { state: "done", detail: `Flagsmith feature #${fs?.feature_id}: enabled=${String(fs?.enabled)}${fs?.disabled_states !== undefined ? `, ${fs.disabled_states} feature state(s) disabled` : ""}` });
      patchSteps(id, "verify", { state: "running" });
      const plan = live?.plans.find((p) => p.flag === inc?.flag && p.environment === inc?.env && p.current_stage > 0);
      let ok = false;
      if (plan) {
        try {
          const v = await api.allocationCheck(plan.id, 200);
          ok = v.observed_pct === 0;
          patch(id, { verify: { observedPct: v.observed_pct, n: v.n, target: 0 } });
          patchSteps(id, "verify", { state: ok ? "done" : "failed", detail: `${v.on} of ${v.n} identities evaluated ON in Flagsmith (${v.observed_pct}%, target 0%)` });
        } catch (e) {
          patchSteps(id, "verify", { state: "failed", detail: `Allocation check failed: ${e instanceof Error ? e.message : e}` });
        }
      } else {
        ok = fs?.enabled === false;
        patchSteps(id, "verify", { state: ok ? "done" : "failed", detail: ok ? "Flagsmith reports the flag disabled (no staged plan to sample)" : "Flagsmith did not confirm the flag is disabled" });
      }
      patchSteps(id, "mitigate", { state: ok ? "done" : "failed", detail: ok ? "Exposure verified at 0%" : "Verification did not pass; check Flagsmith" });
      patch(id, { status: ok ? "mitigated" : "failed" });
      await refresh();
    } finally {
      setBusy(null);
    }
  }, [busy, source, operator, live, refresh]);

  const reject = useCallback(async (id: string) => {
    if (busy) return;
    if (source === "sandbox") { setSb((s) => sim.reject(s, id, operator)); return; }
    setBusy(id);
    try {
      await api.rejectRollback(Number(id.replace("live-", "")));
      patch(id, { status: "rejected", approvedBy: operator, decidedAt: Date.now() });
      await refresh();
    } catch (e) {
      setNotice({ kind: "error", text: `Could not record rejection: ${e instanceof Error ? e.message : e}` });
    } finally { setBusy(null); }
  }, [busy, source, operator, refresh]);

  const value = useMemo<Store>(() => {
    const isSb = source === "sandbox";
    const incidents = isSb
      ? sb.incidents
      : (live?.incidents ?? []).map((i) => {
          const o = overlay[i.id];
          if (!o) return i;
          // keep live execution detail; backend status wins once it has resolved
          const status = i.status === "awaiting_approval" ? o.status ?? i.status : o.status === "failed" ? "failed" : o.status === "executing" ? "executing" : i.status;
          return { ...i, ...o, status, resolution: i.resolution ?? o.resolution };
        });
    return {
      source, simulated: isSb, setSource,
      apps: isSb ? sb.apps : live?.apps ?? [],
      rollouts: isSb ? sb.rollouts : live?.rollouts ?? [],
      incidents,
      audit: isSb ? sb.audit : live?.audit ?? [],
      appSeries: isSb ? sb.appSeries : liveAppSeries,
      thresholds, setThresholds, operator,
      connected: isSb ? sb.connected : liveStatus === "ok",
      connecting, running: isSb ? sb.running : true, scenario: sb.scenario,
      connectDemo, disconnectDemo, setScenario, setRunning,
      liveStatus, liveError, refresh,
      approve, reject, busy, notice, clearNotice: () => setNotice(null),
    };
  }, [source, sb, live, overlay, liveAppSeries, thresholds, operator, connecting, liveStatus, liveError, busy, notice,
      setSource, setThresholds, connectDemo, disconnectDemo, setScenario, setRunning, refresh, approve, reject]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore outside StoreProvider");
  return v;
}
