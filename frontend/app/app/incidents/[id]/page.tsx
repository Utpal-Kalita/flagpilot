"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { MetricChart } from "@/components/charts";
import { fmtMetric, fmtThreshold, IncidentNotFound, ProposalCard, Timeline } from "@/components/flow/Incident";
import { PageHeader } from "@/components/shell/AppShell";
import { EnvTag, IncidentStatusBadge, SeverityBadge } from "@/components/status";
import { Badge, Panel, PanelHeader, Term } from "@/components/ui/primitives";
import { GLOSSARY } from "@/lib/rules";
import { useStore } from "@/lib/store";
import { stamp } from "@/lib/utils";

export default function IncidentDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc) return <IncidentNotFound />;
  const r = s.rollouts.find((x) => x.id === inc.rolloutId);
  const app = s.apps.find((a) => a.id === inc.appId);
  const series = r?.series.length ? r.series : s.appSeries;
  const key = inc.metric.includes("checkout") || inc.metric.includes("payment") ? "checkoutFail" : inc.unit === "ms" ? "p95" : "errorRate";

  const facts: Array<[React.ReactNode, React.ReactNode]> = [
    ["Application", app?.name ?? "—"],
    ["Feature", <span key="f">{inc.featureName} <span className="font-mono text-2xs text-faint">{inc.flag}</span></span>],
    ["Environment", <EnvTag key="e" env={inc.env} />],
    ["Detected", <span key="d" className="tabular">{stamp(inc.detectedAt)}</span>],
    [inc.metricLabel, <span key="o" className="font-mono text-[#f87171] tabular">{fmtMetric(inc, inc.observed)}</span>],
    [<Term key="t" tip={GLOSSARY.threshold}>Configured threshold</Term>, <span key="tv" className="font-mono tabular">{fmtThreshold(inc)}</span>],
    ["Baseline", <span key="b" className="font-mono tabular text-muted">{fmtMetric(inc, inc.baseline)}</span>],
    ["Request volume", <span key="r" className="font-mono tabular">{inc.requests !== null ? `${inc.requests.toLocaleString()} ${inc.source === "sandbox" ? "requests in window" : "attempts (5 min)"}` : "—"}</span>],
  ];

  return (
    <>
      <Link href="/app/incidents" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" />Incidents</Link>
      <PageHeader
        meta={<><span className="font-mono text-xs text-muted">{inc.code}</span><Term tip={GLOSSARY.severity}><SeverityBadge severity={inc.severity} /></Term><IncidentStatusBadge status={inc.status} />{inc.source === "sandbox" && <Badge tone="sim">Synthetic</Badge>}</>}
        title={`${inc.featureName}: ${inc.metricLabel.toLowerCase()} above threshold`}
        description={inc.reason}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <Panel>
            <dl className="grid grid-cols-2 sm:grid-cols-4">
              {facts.map(([k, v], i) => (
                <div key={i} className="border-b border-line-soft px-4 py-3 [&:nth-last-child(-n+4)]:sm:border-b-0 [&:nth-last-child(-n+2)]:border-b-0">
                  <dt className="text-2xs text-muted">{k}</dt>
                  <dd className="mt-1 text-[13px]">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel>
            <PanelHeader title={`${inc.metricLabel} history`} description={r ? `Users exposed to ${inc.featureName}. The amber line marks detection.` : "Application-wide. The amber line marks detection."} />
            <div className="px-2 pb-2 pt-3">
              <MetricChart data={series} dataKey={key} threshold={inc.threshold} incidentAt={series.some((p) => p.t >= inc.detectedAt) ? series.find((p) => p.t >= inc.detectedAt)?.t : undefined} color="#ef4444" height={220} label={inc.metricLabel} />
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Timeline" />
            <Timeline items={inc.timeline} />
          </Panel>
        </div>

        <div className="lg:sticky lg:top-16">
          <ProposalCard inc={inc} />
        </div>
      </div>
    </>
  );
}
