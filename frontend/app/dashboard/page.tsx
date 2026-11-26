"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";

type Flag = { id: number; name: string; description?: string };
type Plan = {
  id: number; flag: string; feature_id: number; environment: string;
  stages: number[]; current_stage: number; status: string;
};
type Incident = {
  id: number; flag: string; environment: string; metric: string;
  baseline: number; observed: number; status: string; resolution?: string;
};
type AuditRow = { id: number; ts: number; actor: string; action: string; detail: string };

export default function Dashboard() {
  const [flags, setFlags] = useState<Flag[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [busy, setBusy] = useState<string>("");
  const [alloc, setAlloc] = useState<Record<number, string>>({});
  const [error, setError] = useState<string>("");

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

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    try { await fn(); await refresh(); }
    catch (e) { setError(String(e)); }
    finally { setBusy(""); }
  }

  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "32px 20px", fontFamily: "system-ui" }}>
      <h1>FlagPilot console</h1>
      <p style={{ color: "#666" }}>
        AI proposes. Flagsmith controls. Monitoring verifies. You approve.
      </p>
      {error && <p style={{ color: "#b00" }}>Backend error: {error}</p>}

      <section>
        <h2>Flags</h2>
        {flags.map((f) => (
          <div key={f.id} style={{ padding: "8px 0", borderBottom: "1px solid #eee" }}>
            <code>{f.name}</code> <span style={{ color: "#888" }}>{f.description}</span>
            <button
              disabled={!!busy}
              style={{ marginLeft: 12 }}
              onClick={() => act(`plan-${f.id}`, () =>
                api.prepareRollout({ flag: f.name, feature_id: f.id, environment: "development", stages: [10, 25, 50, 100] }))}
            >
              Prepare staged rollout
            </button>
          </div>
        ))}
      </section>

      <section style={{ marginTop: 32 }}>
        <h2>Rollout plans</h2>
        {plans.length === 0 && <p style={{ color: "#888" }}>No plans yet.</p>}
        {plans.map((p) => (
          <div key={p.id} style={{ padding: "10px 0", borderBottom: "1px solid #eee" }}>
            <b>{p.flag}</b> ({p.environment}) — stages [{p.stages.join("%, ")}%],
            at stage {p.current_stage}/{p.stages.length} — <i>{p.status}</i>
            {p.current_stage > 0 && (
              <span> — live allocation target {p.stages[p.current_stage - 1]}%</span>
            )}
            {" "}
            {p.current_stage < p.stages.length && (
              <button disabled={!!busy} onClick={() => act(`approve-${p.id}`, () => api.approveStage(p.id))}>
                Approve next stage ({p.stages[p.current_stage]}%)
              </button>
            )}
            {p.current_stage > 0 && (
              <button
                disabled={!!busy}
                style={{ marginLeft: 8 }}
                onClick={() => act(`alloc-${p.id}`, async () => {
                  const r = await api.allocationCheck(p.id);
                  setAlloc((a) => ({ ...a, [p.id]: `${r.observed_pct}% of ${r.n} synthetic identities ON (target ${r.target_pct}%)` }));
                })}
              >
                Verify allocation
              </button>
            )}
            {alloc[p.id] && <div style={{ color: "#060" }}>{alloc[p.id]}</div>}
          </div>
        ))}
      </section>

      <section style={{ marginTop: 32 }}>
        <h2>Incidents</h2>
        {incidents.length === 0 && <p style={{ color: "#888" }}>No incidents.</p>}
        {incidents.map((i) => (
          <div key={i.id} style={{ padding: "10px 0", borderBottom: "1px solid #eee" }}>
            <b>{i.metric}</b> on <code>{i.flag}</code>: observed {(i.observed * 100).toFixed(1)}%
            vs baseline {(i.baseline * 100).toFixed(1)}% — <i>{i.status}</i>
            {i.resolution && <span style={{ color: "#888" }}> ({i.resolution})</span>}
            {i.status === "awaiting_approval" && (
              <>
                <button disabled={!!busy} style={{ marginLeft: 8 }}
                  onClick={() => act(`rb-${i.id}`, () => api.approveRollback(i.id))}>
                  Approve rollback
                </button>
                <button disabled={!!busy} style={{ marginLeft: 8 }}
                  onClick={() => act(`rj-${i.id}`, () => api.rejectRollback(i.id))}>
                  Reject
                </button>
              </>
            )}
          </div>
        ))}
      </section>

      <section style={{ marginTop: 32 }}>
        <h2>Audit log</h2>
        {audit.slice(0, 20).map((a) => (
          <div key={a.id} style={{ fontSize: 13, color: "#555", padding: "3px 0" }}>
            {new Date(a.ts * 1000).toLocaleTimeString()} — <b>{a.actor}</b> {a.action} {a.detail}
          </div>
        ))}
      </section>
    </main>
  );
}
