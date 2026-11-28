"use client";

import { ExternalLink, FlaskConical, Radio } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { EnvTag } from "@/components/status";
import { Badge, Button, ButtonLink, Panel, PanelHeader, Term } from "@/components/ui/primitives";
import { API } from "@/lib/api";
import { DEFAULT_THRESHOLDS, GLOSSARY, LIVE_RULES } from "@/lib/rules";
import { useStore } from "@/lib/store";
import type { Thresholds } from "@/lib/types";
import { cn } from "@/lib/utils";

const input = "h-8 w-24 rounded-md border border-line bg-bg px-2.5 text-right font-mono text-[13px] text-fg tabular focus:border-accent/60 focus:outline-none";

function Row({ label, hint, children }: { label: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

export default function Settings() {
  const s = useStore();
  const [draft, setDraft] = useState<Thresholds>(s.thresholds);
  const [health, setHealth] = useState<"checking" | "ok" | "down">("checking");
  useEffect(() => setDraft(s.thresholds), [s.thresholds]);
  useEffect(() => {
    fetch(`${API}/api/health`, { cache: "no-store", signal: AbortSignal.timeout(8000) })
      .then((r) => setHealth(r.ok ? "ok" : "down")).catch(() => setHealth("down"));
  }, []);
  const dirty = JSON.stringify(draft) !== JSON.stringify(s.thresholds);
  const app = s.apps[0];

  return (
    <>
      <PageHeader title="Settings" description="Data source, application configuration, detection thresholds and the Flagsmith connection." />
      <div className="space-y-4">
        <Panel>
          <PanelHeader title="Data source" description="Simulated and live data are never mixed on screen." />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {([
              { id: "sandbox", icon: FlaskConical, title: "Sandbox", body: "Demo Shop with synthetic traffic generated in your browser. Flagsmith actions are simulated and labelled." },
              { id: "live", icon: Radio, title: "Live workspace", body: "Your flags, rollouts and incidents from the FlagPilot backend. Rollbacks are real Flagsmith changes." },
            ] as const).map((o) => (
              <button key={o.id} onClick={() => s.setSource(o.id)} aria-pressed={s.source === o.id}
                className={cn("flex gap-3 rounded-md border p-3.5 text-left transition-colors", s.source === o.id ? "border-accent/50 bg-accent/[0.06]" : "border-line hover:border-[#3a3a43]")}>
                <o.icon className={cn("mt-0.5 size-4 shrink-0", s.source === o.id ? "text-accent" : "text-muted")} />
                <span>
                  <span className="flex items-center gap-2 text-[13px] font-medium">{o.title}{s.source === o.id && <Badge tone="accent">In use</Badge>}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted">{o.body}</span>
                </span>
              </button>
            ))}
          </div>
          {s.source === "live" && s.liveStatus === "signed_out" && (
            <div className="flex items-center justify-between gap-3 border-t border-line-soft px-4 py-3 text-[13px]">
              <span className="text-muted">Sign in to load your live workspace.</span>
              <ButtonLink href="/login" variant="primary" size="sm">Sign in</ButtonLink>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader title="Application" />
          {app ? (
            <>
              <Row label="Name"><span className="text-[13px]">{app.name}</span></Row>
              <Row label="Environment"><EnvTag env={app.env} /></Row>
              <Row label="Detection window" hint="Thresholds must be exceeded on average over this window."><span className="font-mono text-[13px]">{s.simulated ? "6 s (3 samples)" : "5 min"}</span></Row>
              <Row label="Approval policy" hint="Applies to every rollback, in every environment."><Badge tone="ok">Human approval required</Badge></Row>
            </>
          ) : <p className="px-4 py-4 text-[13px] text-muted">No application connected. <Link href="/app/applications" className="text-accent hover:underline">Connect one</Link>.</p>}
        </Panel>

        <Panel>
          <PanelHeader title={<Term tip={GLOSSARY.threshold}>Monitoring thresholds</Term>} description={s.simulated ? "Applied to Demo Shop immediately." : "Enforced by the FlagPilot backend (read-only here)."} />
          {s.simulated ? (
            <>
              <Row label="Error rate" hint="Share of failed requests among exposed users"><input className={input} type="number" step="0.5" min="0.5" max="50" value={+(draft.errorRate * 100).toFixed(1)} onChange={(e) => setDraft({ ...draft, errorRate: Number(e.target.value) / 100 })} /><span className="w-7 text-xs text-muted">%</span></Row>
              <Row label="Checkout failure rate" hint="Failed checkouts among checkout attempts"><input className={input} type="number" step="0.5" min="0.5" max="50" value={+(draft.checkoutFail * 100).toFixed(1)} onChange={(e) => setDraft({ ...draft, checkoutFail: Number(e.target.value) / 100 })} /><span className="w-7 text-xs text-muted">%</span></Row>
              <Row label={<Term tip={GLOSSARY.p95}>p95 latency</Term>}><input className={input} type="number" step="50" min="100" value={draft.p95} onChange={(e) => setDraft({ ...draft, p95: Number(e.target.value) })} /><span className="w-7 text-xs text-muted">ms</span></Row>
              <Row label="Minimum requests" hint="Fewer requests than this in the window never open an incident"><input className={input} type="number" step="50" min="0" value={draft.minRequests} onChange={(e) => setDraft({ ...draft, minRequests: Number(e.target.value) })} /><span className="w-7" /></Row>
              <div className="flex justify-end gap-2 px-4 py-3">
                <Button variant="ghost" size="sm" onClick={() => setDraft(DEFAULT_THRESHOLDS)}>Reset to defaults</Button>
                <Button variant="primary" size="sm" disabled={!dirty} onClick={() => s.setThresholds(draft)}>Save thresholds</Button>
              </div>
            </>
          ) : (
            Object.entries(LIVE_RULES).map(([k, r]) => (
              <Row key={k} label={r.label} hint={`Minimum ${r.min} samples · baseline ${(r.baseline * 100).toFixed(0)}%`}><span className="font-mono text-[13px]">{(r.threshold * 100).toFixed(0)}%</span></Row>
            ))
          )}
        </Panel>

        <Panel>
          <PanelHeader title="Flagsmith connection" />
          <Row label="FlagPilot backend" hint={API}>
            <Badge tone={health === "ok" ? "ok" : health === "down" ? "bad" : "muted"} dot>{health === "ok" ? "Reachable" : health === "down" ? "Unreachable" : "Checking…"}</Badge>
          </Row>
          <Row label="Flagsmith management API" hint="Credentials stay on the backend and are never sent to the browser.">
            {s.simulated ? <Badge tone="sim">Not used in sandbox</Badge>
              : s.liveStatus === "ok" ? <Badge tone="ok" dot>Connected</Badge>
              : s.liveStatus === "error" ? <Badge tone="bad" dot>Error</Badge>
              : <Badge tone="muted">Sign in to check</Badge>}
          </Row>
          <Row label="Advanced console" hint="Create flags, prepare and approve staged rollouts, GitHub tools.">
            <ButtonLink href="/dashboard" size="sm">Open <ExternalLink /></ButtonLink>
          </Row>
        </Panel>
      </div>
    </>
  );
}
