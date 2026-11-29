"use client";

import GithubPanel from "./GithubPanel";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import { supabase } from "../../lib/supabase";

type Flag = { id: number; name: string; description?: string };
type Plan = {
  id: number; flag: string; feature_id: number; environment: string;
  stages: number[]; current_stage: number; status: string;
  flag_enabled_now?: boolean | null;
};
type Incident = {
  id: number; flag: string; environment: string; metric: string;
  baseline: number; observed: number; status: string; resolution?: string;
};
type AuditRow = { id: number; ts: number; actor: string; action: string; detail: string };

function rel(ts: number) {
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
const ist = (ts: number) =>
  new Date(ts * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";

export default function Dashboard() {
  const [flags, setFlags] = useState<Flag[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [busy, setBusy] = useState<string>("");
  const [alloc, setAlloc] = useState<Record<number, { text: string; warn: boolean }>>({});
  const [error, setError] = useState<string>("");
  const [newFlag, setNewFlag] = useState<string>("");
  const [flagState, setFlagState] = useState<{ kind: "idle" | "pending" | "ok" | "fail"; text: string }>({ kind: "idle", text: "" });

  const refresh = useCallback(async () => {
    try {
      const [f, p, i, a] = await Promise.all([
        api.flags(), api.plans(), api.incidents(), api.audit(),
      ]);
      setFlags(f); setPlans(p); setIncidents(i); setAudit(a);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  const inflight = useRef(false);
  const DEMOSHOP = process.env.NEXT_PUBLIC_DEMOSHOP_URL || "https://flagpilot-demoshop.onrender.com";
  // Hand a 12h, flag-bound, telemetry-write-only key to the sample app by POST form
  // (never in a URL, history or referrer, and never shown on screen).
  async function connectSampleApp(flag: string) {
    // Open the target window now, inside the click, so the browser allows it even if the sample app
    // takes a minute to wake from its free-tier spin-down.
    const w = window.open("about:blank", "fp_demoshop");
    if (w) w.document.body.innerText = "Waking the sample app (free instance, up to about a minute)...";
    // Bounded readiness check before the POST: only a real JSON answer from DemoShop counts, not Render's loading page.
    let ready = false;
    for (let i = 0; i < 20 && !ready; i++) {
      try {
        const hr = await fetch(`${DEMOSHOP}/health`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
        ready = hr.ok && (await hr.json()).ok === true;
        if (!ready) await new Promise((r) => setTimeout(r, 3000));
      } catch { await new Promise((r) => setTimeout(r, 3000)); }
    }
    if (!ready) { if (w) w.close(); throw new Error("The sample app did not wake up in time. Try again in a minute."); }
    const r = await api.ingestKey(flag);
    const f = document.createElement("form");
    f.method = "POST"; f.action = `${DEMOSHOP}/connect`; f.target = "fp_demoshop";
    for (const [k, v] of Object.entries({ key: r.ingest_key, flag })) {
      const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = String(v); f.appendChild(i);
    }
    document.body.appendChild(f); f.submit(); f.remove();
  }
  async function act(label: string, fn: () => Promise<unknown>) {
    if (inflight.current) return;   // synchronous guard: a double click cannot start two actions
    inflight.current = true;
    setBusy(label);
    try { await fn(); }
    catch (e) { setError(String(e)); }
    finally { inflight.current = false; setBusy(""); }   // pending never waits on the follow-up refresh
    void refresh();
  }

  async function signOut() {
    try { await supabase?.auth.signOut(); } catch { /* ignore */ }
    try {
      Object.keys(window.localStorage)
        .filter((k) => k.startsWith("sb-") && k.endsWith("-auth-token"))
        .forEach((k) => window.localStorage.removeItem(k));
    } catch { /* ignore */ }
    window.location.href = "/login";
  }

  return (
    <>
      <header className="nav">
        <div className="wrap nav__bar">
          <Link className="nav__logo" href="/">
            <span className="mark mark--initial" aria-hidden="true">F</span>
            FlagPilot
          </Link>
          <nav className="nav__links" aria-label="Main">
            <div className="nav__item"><Link className="nav__link" href="/">Home</Link></div>
          </nav>
          <div className="nav__actions">
            <button className="btn btn--secondary btn--sm" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </header>

      <main className="app-main">
        <div className="wrap">
          <div className="app-head">
            <div>
              <h1>Console</h1>
              <p>Detection rules propose. Flagsmith controls. Monitoring verifies. You approve.</p>
            </div>
          </div>
          {error && <p className="err">Backend error: {error}</p>}

          <GithubPanel />

          <section>
            <div className="fpanel">
              <h2>Flags</h2>
              {flags.length === 0 && (
                <p className="muted">
                  No flags yet. This is the FlagPilot demo workspace: new flags are created in the
                  shared demo Flagsmith project and listed here only for your account. Connecting
                  your own Flagsmith project is not built yet.
                </p>
              )}
              <div className="prow">
                <input
                  value={newFlag}
                  onChange={(e) => setNewFlag(e.target.value)}
                  placeholder="new_flag_name"
                  aria-label="New flag name"
                  style={{ flex: 1, minWidth: 180, height: 40, padding: "0 12px",
                    background: "var(--bg)", color: "var(--ink)",
                    border: "1px solid color-mix(in oklab, var(--ink) 16%, transparent)",
                    borderRadius: "var(--r-sm)", font: "400 14px/1 var(--font-mono)" }}
                />
                <button
                  className="btn btn--primary btn--sm"
                  disabled={!!busy || !/^[a-z][a-z0-9_]{2,}$/.test(newFlag)}
                  onClick={() => act("create-flag", async () => {
                    const name = newFlag;
                    setFlagState({ kind: "pending", text: `Creating ${name} in Flagsmith...` });
                    try {
                      await api.createFlag({ name, description: "Created from the FlagPilot console" });
                      setNewFlag("");
                      setFlagState({ kind: "ok", text: `Created ${name}. It is listed below.` });
                    } catch (e) {
                      setFlagState({ kind: "fail", text: `Could not create ${name}: ${String(e)}. Retrying is safe, it will not duplicate the flag.` });
                    }
                  })}
                >
                  {busy === "create-flag" ? "Creating..." : "Create flag"}
                </button>
              </div>
              {flagState.kind !== "idle" && (
                <div role="status" className={`msg ${flagState.kind === "fail" ? "msg--warn" : "msg--ok"}`}>
                  {flagState.text}
                </div>
              )}
              {flags.map((f) => (
                <div key={f.id} className="prow">
                  <code>{f.name}</code>
                  <span className="muted grow">{f.description}</span>
                  <button
                    className="btn btn--secondary btn--sm"
                    disabled={!!busy}
                    onClick={() => act(`plan-${f.id}`, () =>
                      api.prepareRollout({ flag: f.name, feature_id: f.id, environment: "development", stages: [10, 25, 50, 100] }))}
                  >
                    Prepare staged rollout
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section>
            <div className="fpanel">
              <h2>Rollout plans</h2>
              {plans.length === 0 && <p className="muted">No plans yet.</p>}
              {plans.filter((x) => x.status !== "superseded").map((p) => {
                const planned = p.current_stage > 0 ? p.stages[p.current_stage - 1] : null;
                const finalStage = p.stages[p.stages.length - 1];
                const rolledBack = p.status === "rolled_back";
                const complete = p.status === "complete";
                const flagOff = p.flag_enabled_now === false;
                const stateUnknown = p.flag_enabled_now === null || p.flag_enabled_now === undefined;
                return (
                  <div key={p.id} className="prow">
                    <div className="grow">
                      <b>{p.flag}</b> <span className="muted">({p.environment})</span>
                      <div className="muted" style={{ marginTop: 4 }}>
                        stages [{p.stages.join("%, ")}%] · at stage {p.current_stage}/{p.stages.length}
                      </div>
                      {(rolledBack || flagOff) && (
                        <div className="muted" style={{ marginTop: 2 }}>
                          Effective 0% — flag disabled for all identities{" "}
                          {rolledBack && planned !== null && <>(plan target was {planned}%)</>}
                          {!rolledBack && complete && <>(this plan completed at {finalStage}% before the flag was disabled)</>}
                          {!rolledBack && !complete && planned !== null && <>(this plan reached {planned}% before the flag was disabled)</>}
                        </div>
                      )}
                      {!rolledBack && !flagOff && !stateUnknown && complete && (
                        <div className="muted" style={{ marginTop: 2 }}>
                          Live at {finalStage}% — rollout complete
                        </div>
                      )}
                      {!rolledBack && !flagOff && !stateUnknown && !complete && planned !== null && (
                        <div className="muted" style={{ marginTop: 2 }}>
                          Live target {planned}%
                        </div>
                      )}
                      {!rolledBack && stateUnknown && !flagOff && (
                        <div className="muted" style={{ marginTop: 2 }}>
                          Plan {complete ? `completed at ${finalStage}%` : planned !== null ? `reached ${planned}%` : "prepared"} — live flag state unverified
                        </div>
                      )}
                      {alloc[p.id] && (!(rolledBack || flagOff) || alloc[p.id].text.includes("effective 0%")) && (
                        <div className={`msg ${alloc[p.id].warn ? "msg--warn" : "msg--ok"}`}>
                          {alloc[p.id].text}
                        </div>
                      )}
                    </div>
                    {rolledBack && <span className="st st--warn">rolled back</span>}
                    {!rolledBack && flagOff && <span className="st st--warn">flag disabled</span>}
                    {!rolledBack && !flagOff && complete && <span className="st st--done">complete</span>}
                    {!rolledBack && !flagOff && !complete && p.current_stage === 0 && <span className="st">prepared</span>}
                    {!rolledBack && !flagOff && !complete && p.current_stage > 0 && <span className="st st--live">live · {planned}%</span>}
                    {!rolledBack && !complete && p.current_stage < p.stages.length && (
                      <button className="btn btn--secondary btn--sm" disabled={!!busy}
                        onClick={() => act(`approve-${p.id}`, () => api.approveStage(p.id, p.current_stage))}>
                        Approve next stage ({p.stages[p.current_stage]}%)
                      </button>
                    )}
                    {!rolledBack && !flagOff && p.current_stage > 0 && (
                      <button className="btn btn--secondary btn--sm" disabled={!!busy}
                        title="Opens the sample app (synthetic shoppers, planted fault) wired to this flag with a private 12h telemetry-only key"
                        onClick={() => act(`conn-${p.id}`, () => connectSampleApp(p.flag))}>
                        Open sample app for this flag
                      </button>
                    )}
                    {!rolledBack && !flagOff && p.current_stage > 0 && (
                      <button className="btn btn--secondary btn--sm" disabled={!!busy}
                        title="Adds labelled synthetic events (not a real app) so you can see detection and the approval step"
                        onClick={() => act(`sim-${p.id}`, () => api.simulateTraffic(p.flag, p.environment, "failing", 100))}>
                        Simulate failing traffic (synthetic)
                      </button>
                    )}
                    {p.current_stage > 0 && (
                      <button className="btn btn--secondary btn--sm" disabled={!!busy}
                        onClick={() => act(`alloc-${p.id}`, async () => {
                          const r = await api.allocationCheck(p.id);
                          const drift = Math.abs(r.observed_pct - r.target_pct);
                          // After a rollback the plan target no longer applies: effective
                          // state is 0%, and 0% observed is consistent, not a miss.
                          const warn = (rolledBack || flagOff) ? r.observed_pct !== 0 : drift > 3;
                          setAlloc((a) => ({
                            ...a,
                            [p.id]: {
                              text: `${r.observed_pct}% of ${r.n} synthetic identities ON` +
                                ((rolledBack || flagOff) ? " (effective 0% — flag disabled)" : ` (target ${r.target_pct}%)`),
                              warn,
                            },
                          }));
                        })}>
                        Verify allocation
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <div className="fpanel">
              <h2>Incidents</h2>
              {incidents.length === 0 && <p className="muted">No incidents.</p>}
              {incidents.map((i) => (
                <div key={i.id} className="prow">
                  <div className="grow">
                    <b>{i.metric}</b> on <code>{i.flag}</code>: observed {(i.observed * 100).toFixed(1)}%
                    vs baseline {(i.baseline * 100).toFixed(1)}%
                    {i.resolution && <div className="muted" style={{ marginTop: 2 }}>{i.resolution}</div>}
                  </div>
                  {i.status === "awaiting_approval" && <span className="st st--bad">awaiting approval</span>}
                  {i.status === "rolled_back" && <span className="st st--warn">rolled back</span>}
                  {i.status === "rejected" && <span className="st st--done">rejected</span>}
                  {i.status === "awaiting_approval" && (
                    <>
                      <button className="btn btn--primary btn--sm" disabled={!!busy}
                        onClick={() => act(`rb-${i.id}`, () => api.approveRollback(i.id))}>
                        Approve rollback
                      </button>
                      <button className="btn btn--secondary btn--sm" disabled={!!busy}
                        onClick={() => act(`rj-${i.id}`, () => api.rejectRollback(i.id))}>
                        Reject
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section>
            <div className="fpanel">
              <h2>Audit log</h2>
              <p className="hint">Times relative, hover for IST.</p>
              {audit.slice(0, 20).map((a) => (
                <div key={a.id} className="audit-row">
                  <time title={ist(a.ts)}>{rel(a.ts)}</time>
                  <span><b>{a.actor}</b> {a.action} {a.detail}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
