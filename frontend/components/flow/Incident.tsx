"use client";

import { ArrowRight, Check, CircleDashed, Loader2, X } from "lucide-react";
import Link from "next/link";
import { INCIDENT } from "@/components/status";
import { Badge, ButtonLink, Panel } from "@/components/ui/primitives";
import type { ExecStep, Incident, TimelineEntry } from "@/lib/types";
import { clock, cn, pct } from "@/lib/utils";

export const fmtMetric = (i: Incident, v: number) => (i.unit === "pct" ? pct(v) : `${Math.round(v)} ms`);
export const fmtThreshold = (i: Incident) => (i.unit === "pct" ? pct(i.threshold, 0) : `${i.threshold} ms`);

/** Exposure change, drawn as two bars so "25% → 0%" reads at a glance. */
export function ExposureChange({ from, to, large, fromLabel = "Current exposure" }: { from: number; to: number; large?: boolean; fromLabel?: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <div className="rounded-md border border-line bg-bg/50 p-3">
        <p className="text-2xs text-muted">{fromLabel}</p>
        <p className={cn("mt-1 font-mono font-semibold tabular text-[#f87171]", large ? "text-3xl" : "text-xl")}>{from}%</p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-bad" style={{ width: `${from}%` }} /></div>
      </div>
      <ArrowRight className="size-4 text-faint" />
      <div className="rounded-md border border-line bg-bg/50 p-3">
        <p className="text-2xs text-muted">Proposed exposure</p>
        <p className={cn("mt-1 font-mono font-semibold tabular text-fg", large ? "text-3xl" : "text-xl")}>{to}%</p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-ok" style={{ width: `${to}%` }} /></div>
      </div>
    </div>
  );
}

export function ProposalCard({ inc }: { inc: Incident }) {
  const st = INCIDENT[inc.status];
  const waiting = inc.status === "awaiting_approval";
  return (
    <Panel className={cn("overflow-hidden", waiting && "border-warn/40")}>
      <div className={cn("flex items-center justify-between gap-2 border-b px-4 py-3", waiting ? "border-warn/25 bg-warn/[0.06]" : "border-line-soft")}>
        <h2 className="text-[13px] font-semibold">Rollback proposal</h2>
        <Badge tone={st.tone} dot pulse={waiting || inc.status === "executing"}>{st.label}</Badge>
      </div>
      <div className="space-y-4 p-4">
        <ExposureChange from={inc.fromPct} to={inc.toPct} />
        <dl className="grid grid-cols-[96px_1fr] gap-y-2 text-[13px]">
          <dt className="text-muted">Feature</dt><dd className="font-medium">{inc.featureName}</dd>
          <dt className="text-muted">Reason</dt><dd className="text-muted">{inc.metricLabel} exceeded the configured threshold ({fmtMetric(inc, inc.observed)} vs {fmtThreshold(inc)}).</dd>
          <dt className="text-muted">Executes via</dt><dd>Flagsmith{inc.source === "sandbox" && <span className="text-faint"> (simulated in sandbox)</span>}</dd>
          {inc.approvedBy && <><dt className="text-muted">{inc.status === "rejected" ? "Rejected by" : "Approved by"}</dt><dd>{inc.approvedBy}</dd></>}
        </dl>
        {waiting ? (
          <ButtonLink href={`/app/incidents/${inc.id}/rollback`} variant="primary" size="lg" className="w-full">Review rollback <ArrowRight /></ButtonLink>
        ) : (
          <ButtonLink href={`/app/incidents/${inc.id}/rollback`} size="lg" className="w-full">View execution record</ButtonLink>
        )}
        {waiting && <p className="text-center text-2xs text-faint">No change is made until a person approves.</p>}
      </div>
    </Panel>
  );
}

const toneDot: Record<TimelineEntry["tone"], string> = {
  bad: "bg-bad", warn: "bg-warn", accent: "bg-accent", ok: "bg-ok", muted: "bg-faint",
};

export function Timeline({ items }: { items: TimelineEntry[] }) {
  return (
    <ol className="px-4 py-4">
      {items.map((t, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-0 animate-in">
          {i < items.length - 1 && <span className="absolute left-[4px] top-4 bottom-0 w-px bg-line" aria-hidden />}
          <span className={cn("relative mt-1.5 size-[9px] shrink-0 rounded-full ring-4 ring-card", toneDot[t.tone])} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[13px] font-medium">{t.label}</p>
              <time className="shrink-0 font-mono text-2xs text-faint tabular">{clock(t.ts)}</time>
            </div>
            {t.detail && <p className="mt-0.5 text-xs text-muted">{t.detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ExecSteps({ steps }: { steps: ExecStep[] }) {
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0">
          {i < steps.length - 1 && <span className={cn("absolute left-[11px] top-7 bottom-1 w-px", s.state === "done" ? "bg-ok/50" : "bg-line")} aria-hidden />}
          <span className={cn(
            "relative grid size-6 shrink-0 place-items-center rounded-full border transition-colors duration-300",
            s.state === "done" && "border-ok/50 bg-ok/15 text-ok",
            s.state === "running" && "border-accent/50 bg-accent/15 text-accent",
            s.state === "failed" && "border-bad/50 bg-bad/15 text-bad",
            s.state === "pending" && "border-line bg-raised text-faint",
          )}>
            {s.state === "done" ? <Check className="size-3.5" /> : s.state === "running" ? <Loader2 className="size-3.5 animate-spin" /> : s.state === "failed" ? <X className="size-3.5" /> : <CircleDashed className="size-3.5" />}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex items-baseline justify-between gap-3">
              <p className={cn("text-[13px] font-medium", s.state === "pending" && "text-faint")}>{s.label}</p>
              {s.ts && s.state !== "pending" && <time className="font-mono text-2xs text-faint tabular">{clock(s.ts)}</time>}
            </div>
            {s.detail && <p className={cn("mt-0.5 text-xs", s.state === "failed" ? "text-[#fca5a5]" : "text-muted")}>{s.detail}</p>}
            {s.state === "running" && !s.detail && <p className="mt-0.5 text-xs text-accent">In progress…</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function IncidentNotFound() {
  return (
    <Panel className="px-6 py-12 text-center">
      <p className="text-sm font-medium">Incident not found</p>
      <p className="mt-1 text-xs text-muted">The sandbox resets when the page reloads. Live incidents may belong to another workspace.</p>
      <Link href="/app/incidents" className="mt-4 inline-block text-xs text-accent hover:underline">Back to incidents</Link>
    </Panel>
  );
}
