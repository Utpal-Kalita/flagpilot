"use client";

import { ArrowRight, CheckCircle2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { MetricChart } from "@/components/charts";
import { JourneyTracker, Onboarding } from "@/components/flow/Onboarding";
import { RolloutTable } from "@/components/flow/RolloutTable";
import { PageHeader } from "@/components/shell/AppShell";
import { IncidentStatusBadge, SeverityBadge } from "@/components/status";
import { Badge, ButtonLink, Empty, Panel, PanelHeader, Term } from "@/components/ui/primitives";
import { GLOSSARY } from "@/lib/rules";
import { useStore } from "@/lib/store";
import { ago, cn, pct } from "@/lib/utils";

export default function Overview() {
  const s = useStore();
  if (!s.connected || !s.apps.length) return <Onboarding />;

  const app = s.apps[0];
  const active = s.rollouts.filter((r) => r.pct > 0 && r.status !== "complete");
  const healthy = active.filter((r) => r.status === "healthy");
  const open = s.incidents.filter((i) => i.status === "awaiting_approval" || i.status === "executing");
  const pending = s.incidents.filter((i) => i.status === "awaiting_approval");
  const last = s.appSeries[s.appSeries.length - 1];
  const top = pending[0];

  const stats = [
    { label: "Active rollouts", value: active.length, sub: `${s.rollouts.length} features tracked`, tone: "" },
    { label: "Healthy", value: healthy.length, sub: active.length ? `${Math.round((healthy.length / active.length) * 100)}% of active` : "—", tone: "text-[#4ade80]" },
    { label: "Open incidents", value: open.length, sub: open.length ? "Needs attention" : "None open", tone: open.length ? "text-[#f87171]" : "" },
    { label: "Pending approvals", value: pending.length, sub: pending.length ? "Rollback waiting" : "Nothing waiting", tone: pending.length ? "text-[#fbbf24]" : "" },
  ];

  return (
    <>
      <PageHeader
        title="Overview"
        description={`${app.name} · ${app.env}. Updates every ${s.simulated ? "2" : "5"} seconds.`}
      />

      <JourneyTracker />

      {/* Health verdict first: the one line that answers "is everything OK?" */}
      {top ? (
        <Link href={`/app/incidents/${top.id}/rollback`} className="group mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-bad/35 bg-bad/[0.06] px-4 py-3.5 transition-colors hover:bg-bad/[0.09] animate-in">
          <ShieldAlert className="size-5 text-bad" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">{top.featureName} is failing. A rollback is ready for your approval.</p>
            <p className="mt-0.5 text-xs text-muted">{top.code} · {top.metricLabel} {top.unit === "pct" ? pct(top.observed) : `${Math.round(top.observed)} ms`}, threshold {top.unit === "pct" ? pct(top.threshold, 0) : `${top.threshold} ms`} · exposure {top.fromPct}% → 0%</p>
          </div>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-md bg-bad px-3 text-[13px] font-medium text-white">Review rollback <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /></span>
        </Link>
      ) : (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-ok/25 bg-ok/[0.05] px-4 py-3">
          <CheckCircle2 className="size-5 text-ok" />
          <p className="text-sm text-fg">
            <span className="font-medium">All rollouts are within their thresholds.</span>{" "}
            <span className="text-muted">{s.simulated ? "Try Demo controls → Checkout failure to see the safety workflow." : "Detection rules are watching every active rollout."}</span>
          </p>
        </div>
      )}

      <Panel className="mb-4 grid grid-cols-2 divide-line-soft lg:grid-cols-4 lg:divide-x [&>*:nth-child(-n+2)]:max-lg:border-b [&>*:nth-child(-n+2)]:max-lg:border-line-soft [&>*:nth-child(odd)]:max-lg:border-r [&>*:nth-child(odd)]:max-lg:border-line-soft">
        {stats.map((st) => (
          <div key={st.label} className="px-4 py-3.5">
            <p className="text-xs text-muted">{st.label}</p>
            <p className={cn("mt-1 text-2xl font-semibold tabular tracking-tight", st.tone)}>{st.value}</p>
            <p className="mt-0.5 text-2xs text-faint">{st.sub}</p>
          </div>
        ))}
      </Panel>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader
            title={<Term tip={GLOSSARY.errorRate}>Error rate</Term>}
            description="All Demo Shop requests, with the configured threshold"
            action={<span className={cn("font-mono text-sm tabular", last && last.errorRate > s.thresholds.errorRate ? "text-[#f87171]" : "text-fg")}>{pct(last?.errorRate, 2)}</span>}
          />
          <div className="px-2 pb-2 pt-3">
            {s.appSeries.length ? <MetricChart data={s.appSeries} dataKey="errorRate" color="#7aa2f7" threshold={s.thresholds.errorRate} label="Error rate" /> : <Empty icon={ShieldAlert} title="Waiting for the first data point" />}
          </div>
        </Panel>
        <Panel>
          <PanelHeader
            title="Request volume"
            description={s.simulated ? "Synthetic shopper requests per second" : "Telemetry events in the last 5 minutes"}
            action={<span className="font-mono text-sm tabular text-fg">{last ? Math.round(last.requests).toLocaleString() : "—"}<span className="ml-1 text-xs text-faint">{s.simulated ? "req/s" : "events"}</span></span>}
          />
          <div className="px-2 pb-2 pt-3">
            {s.appSeries.length ? <MetricChart data={s.appSeries} dataKey="requests" color="#8e8e98" label="Requests" /> : <Empty icon={ShieldAlert} title="Waiting for the first data point" />}
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Panel className="min-w-0">
          <PanelHeader title="Active feature rollouts" description="Exposure is the share of users Flagsmith serves the feature to" action={<ButtonLink href="/app/rollouts" variant="ghost" size="sm">All rollouts <ArrowRight /></ButtonLink>} />
          <RolloutTable rollouts={s.rollouts.filter((r) => r.status !== "complete")} apps={s.apps} compact errorThreshold={s.thresholds.errorRate} />
        </Panel>

        <Panel>
          <PanelHeader title="Recent incidents" action={<ButtonLink href="/app/incidents" variant="ghost" size="sm">View all <ArrowRight /></ButtonLink>} />
          {s.incidents.length === 0 ? (
            <Empty icon={CheckCircle2} title="No incidents">Incidents open automatically when a rollout crosses a threshold.</Empty>
          ) : (
            <ul className="divide-y divide-line-soft">
              {s.incidents.slice(0, 5).map((i) => (
                <li key={i.id}>
                  <Link href={`/app/incidents/${i.id}`} className="block px-4 py-3 transition-colors hover:bg-raised/50">
                    <div className="flex items-center gap-2">
                      <SeverityBadge severity={i.severity} />
                      <span className="font-mono text-xs text-muted">{i.code}</span>
                      <span className="ml-auto text-2xs text-faint tabular">{ago(i.detectedAt)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] font-medium text-fg">{i.featureName}: {i.metricLabel.toLowerCase()}</p>
                    <div className="mt-1.5"><IncidentStatusBadge status={i.status} /></div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {s.simulated && (
        <p className="mt-6 flex items-center gap-2 text-2xs text-faint">
          <Badge tone="sim">SIMULATED</Badge> All figures on this page come from synthetic Demo Shop traffic generated in your browser.
        </p>
      )}
    </>
  );
}
