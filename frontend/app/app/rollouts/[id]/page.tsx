"use client";

import { ArrowLeft, ArrowRight, Flag, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { MetricChart } from "@/components/charts";
import { PageHeader } from "@/components/shell/AppShell";
import { EnvTag, RolloutStatusBadge } from "@/components/status";
import { Badge, Button, ButtonLink, Empty, Panel, PanelHeader, Term } from "@/components/ui/primitives";
import { GLOSSARY } from "@/lib/rules";
import { useStore } from "@/lib/store";
import { ago, cn, ms, pct, stamp } from "@/lib/utils";

export default function RolloutDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const r = s.rollouts.find((x) => x.id === id);
  const [stageBusy, setStageBusy] = useState<"" | "approve" | "verify">("");
  const [stageMsg, setStageMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!r) {
    return (
      <Panel>
        <Empty icon={Flag} title="Rollout not found" action={<ButtonLink href="/app/rollouts"><ArrowLeft />Back to rollouts</ButtonLink>}>
          {s.simulated && !s.connected ? "The sandbox resets when the page reloads. Connect Demo Shop again." : "It may have been removed from this workspace."}
        </Empty>
      </Panel>
    );
  }

  const app = s.apps.find((a) => a.id === r.appId);
  const inc = s.incidents.find((i) => i.rolloutId === r.id && (i.status === "awaiting_approval" || i.status === "executing"));
  const pastInc = s.incidents.filter((i) => i.rolloutId === r.id);
  const reached = r.stages.filter((st) => st <= r.pct).length;
  const hasLatency = s.simulated;
  // Live mode only: a person approves each stage, then FlagPilot reads the real exposure back from Flagsmith.
  const livePlan = !s.simulated && r.planId !== undefined;
  const nextStage = r.stages[reached];
  const canApprove = livePlan && r.status !== "rolled_back" && r.status !== "complete" && r.status !== "incident" && nextStage !== undefined;
  const approveStage = async () => {
    if (!r.planId) return;
    setStageBusy("approve"); setStageMsg(null);
    try {
      await api.approveStage(r.planId, reached);
      setStageMsg({ ok: true, text: `Stage ${nextStage}% approved by ${s.operator}. Flagsmith now serves it. Run the allocation check to read the real exposure back.` });
      await s.refresh();
    } catch (e) { setStageMsg({ ok: false, text: `Could not approve the stage: ${e instanceof Error ? e.message : e}` }); }
    finally { setStageBusy(""); }
  };
  const verifyAllocation = async () => {
    if (!r.planId) return;
    setStageBusy("verify"); setStageMsg(null);
    try {
      const v = await api.allocationCheck(r.planId, 200);
      setStageMsg({ ok: true, text: `${v.on ?? "?"} of ${v.n ?? 200} synthetic identities evaluated ON in Flagsmith (${v.observed_pct ?? "?"}%, target ${v.target_pct ?? r.pct}%).` });
      await s.refresh();
    } catch (e) { setStageMsg({ ok: false, text: `Allocation check failed: ${e instanceof Error ? e.message : e}` }); }
    finally { setStageBusy(""); }
  };

  return (
    <>
      <Link href="/app/rollouts" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" />Rollouts</Link>
      <PageHeader
        title={r.name}
        meta={<><RolloutStatusBadge status={r.status} /><EnvTag env={r.env} />{s.simulated && <Badge tone="sim">Synthetic</Badge>}</>}
        description={r.description || undefined}
      />

      {inc && (
        <Link href={`/app/incidents/${inc.id}/rollback`} className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-bad/35 bg-bad/[0.06] px-4 py-3 text-[13px] hover:bg-bad/[0.09]">
          <ShieldAlert className="size-4 text-bad" />
          <span className="flex-1"><span className="font-medium">{inc.code}</span> is open for this rollout. {inc.status === "executing" ? "The approved rollback is running." : "A rollback is waiting for approval."}</span>
          <span className="inline-flex items-center gap-1 font-medium">Review <ArrowRight className="size-3.5" /></span>
        </Link>
      )}

      <Panel className="mb-4 p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-muted"><Term tip={GLOSSARY.exposure}>Current exposure</Term></p>
            <p className={cn("mt-1 font-mono text-3xl font-semibold tabular tracking-tight", r.status === "incident" ? "text-[#f87171]" : "")}>{r.pct}%</p>
          </div>
          <dl className="grid grid-cols-3 gap-6 text-right">
            <div><dt className="text-xs text-muted">Error rate</dt><dd className="mt-1 font-mono text-sm tabular">{pct(r.errorRate, 2)}</dd></div>
            <div><dt className="text-xs text-muted"><Term tip={GLOSSARY.p95}>p95</Term></dt><dd className="mt-1 font-mono text-sm tabular">{ms(r.p95)}</dd></div>
            <div><dt className="text-xs text-muted">Updated</dt><dd className="mt-1 text-sm tabular">{ago(r.updatedAt)}</dd></div>
          </dl>
        </div>
        {/* staged plan */}
        <div className="mt-5">
          <div className="relative flex items-center">
            <div className="absolute inset-x-0 h-1 rounded-full bg-line" />
            <div className={cn("absolute h-1 rounded-full transition-[width] duration-700 ease-out-expo", r.status === "incident" ? "bg-bad" : "bg-accent")} style={{ width: `${r.pct}%` }} />
            {r.stages.map((st) => (
              <span key={st} className="absolute -translate-x-1/2" style={{ left: `${st}%` }}>
                <span className={cn("block size-2.5 rounded-full border-2 border-card", st <= r.pct ? (r.status === "incident" ? "bg-bad" : "bg-accent") : "bg-line")} />
              </span>
            ))}
          </div>
          <div className="relative mt-3 h-4 text-2xs text-faint">
            {r.stages.map((st) => (
              <span key={st} className={cn("absolute -translate-x-1/2 font-mono tabular", st === r.pct && "text-fg")} style={{ left: `${Math.min(st, 97)}%` }}>{st}%</span>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Stage {reached} of {r.stages.length}. Each stage is approved by a person before Flagsmith applies it.</p>
          {livePlan && r.status !== "rolled_back" && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {canApprove && <Button variant="primary" onClick={approveStage} loading={stageBusy === "approve"}>Approve stage {nextStage}%</Button>}
              <Button onClick={verifyAllocation} loading={stageBusy === "verify"}>Check allocation in Flagsmith</Button>
              {stageMsg && <span className={cn("text-xs", stageMsg.ok ? "text-muted" : "text-[#f87171]")} role="status">{stageMsg.text}</span>}
            </div>
          )}
        </div>
      </Panel>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader title={<Term tip={GLOSSARY.errorRate}>Error rate, exposed users</Term>} description={`Threshold ${pct(s.thresholds.errorRate, 0)}`} />
          <div className="px-2 pb-2 pt-3">
            {r.series.length ? <MetricChart data={r.series} dataKey="errorRate" threshold={s.thresholds.errorRate} color={r.status === "incident" ? "#ef4444" : "#7aa2f7"} label="Error rate" /> : <Empty icon={Flag} title="No telemetry yet" />}
          </div>
        </Panel>
        {r.flag === "new_checkout" || !hasLatency ? (
          <Panel>
            <PanelHeader title="Checkout failure rate" description={`Threshold ${pct(s.simulated ? s.thresholds.checkoutFail : 0.1, 0)}`} />
            <div className="px-2 pb-2 pt-3">
              {r.series.length ? <MetricChart data={r.series} dataKey="checkoutFail" threshold={s.simulated ? s.thresholds.checkoutFail : 0.1} color="#f59e0b" label="Checkout failures" /> : <Empty icon={Flag} title="No telemetry yet" />}
            </div>
          </Panel>
        ) : (
          <Panel>
            <PanelHeader title={<Term tip={GLOSSARY.p95}>p95 latency</Term>} description={`Threshold ${s.thresholds.p95} ms`} />
            <div className="px-2 pb-2 pt-3"><MetricChart data={r.series} dataKey="p95" threshold={s.thresholds.p95} color="#22c55e" label="p95 latency" /></div>
          </Panel>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Panel>
          <PanelHeader title="Feature" />
          <dl className="grid grid-cols-[140px_1fr] gap-y-2.5 px-4 py-4 text-[13px]">
            <dt className="text-muted">Flagsmith key</dt><dd className="font-mono text-xs">{r.flag}</dd>
            <dt className="text-muted">Application</dt><dd>{app?.name ?? "—"}</dd>
            <dt className="text-muted">Environment</dt><dd><EnvTag env={r.env} /></dd>
            <dt className="text-muted">Planned stages</dt><dd className="font-mono text-xs">{r.stages.map((x) => `${x}%`).join(" → ")}</dd>
            <dt className="text-muted">Plan created</dt><dd className="tabular">{stamp(r.createdAt)}</dd>
            {r.planId && <><dt className="text-muted">Plan id</dt><dd className="font-mono text-xs">#{r.planId}</dd></>}
          </dl>
        </Panel>
        <Panel>
          <PanelHeader title="Incidents on this rollout" />
          {pastInc.length === 0 ? <Empty icon={ShieldAlert} title="No incidents" className="py-8" /> : (
            <ul className="divide-y divide-line-soft">
              {pastInc.map((i) => (
                <li key={i.id}><Link href={`/app/incidents/${i.id}`} className="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-raised/50">
                  <span className="font-mono text-xs text-muted">{i.code}</span>
                  <span className="flex-1 truncate">{i.metricLabel}</span>
                  <span className="text-2xs text-faint tabular">{ago(i.detectedAt)}</span>
                </Link></li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
