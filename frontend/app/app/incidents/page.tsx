"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { fmtMetric, fmtThreshold } from "@/components/flow/Incident";
import { PageHeader } from "@/components/shell/AppShell";
import { IncidentStatusBadge, SeverityBadge } from "@/components/status";
import { ButtonLink, Empty, Panel, Table, Td, Th } from "@/components/ui/primitives";
import { useStore } from "@/lib/store";
import { ago } from "@/lib/utils";

export default function Incidents() {
  const s = useStore();
  const router = useRouter();
  return (
    <>
      <PageHeader title="Incidents" description="Opened automatically when a rollout crosses a configured threshold. Each one carries a rollback proposal that waits for a person." />
      <Panel>
        {s.incidents.length === 0 ? (
          <Empty icon={ShieldCheck} title="No incidents" action={s.simulated && s.connected ? <span className="text-xs text-muted">Open Demo controls and choose Checkout failure to trigger one.</span> : undefined}>
            Every active rollout is within its thresholds.
          </Empty>
        ) : (
          <Table>
            <thead><tr><Th>Incident</Th><Th>Feature</Th><Th className="max-md:hidden">Metric</Th><Th className="text-right max-sm:hidden">Observed</Th><Th>Status</Th><Th className="max-sm:hidden">Detected</Th><Th aria-label="Action" /></tr></thead>
            <tbody>
              {s.incidents.map((i) => (
                <tr key={i.id} tabIndex={0} className="cursor-pointer hover:bg-raised/50" onClick={() => router.push(`/app/incidents/${i.id}`)} onKeyDown={(e) => e.key === "Enter" && router.push(`/app/incidents/${i.id}`)}>
                  <Td><div className="flex items-center gap-2"><SeverityBadge severity={i.severity} /><span className="font-mono text-xs">{i.code}</span></div></Td>
                  <Td className="font-medium">{i.featureName}</Td>
                  <Td className="text-muted max-md:hidden">{i.metricLabel}</Td>
                  <Td className="text-right font-mono text-xs tabular max-sm:hidden"><span className="text-[#f87171]">{fmtMetric(i, i.observed)}</span><span className="text-faint"> / {fmtThreshold(i)}</span></Td>
                  <Td><IncidentStatusBadge status={i.status} /></Td>
                  <Td className="text-xs text-muted tabular max-sm:hidden">{ago(i.detectedAt)}</Td>
                  <Td className="text-right" onClick={(e) => e.stopPropagation()}>
                    {i.status === "awaiting_approval" && <ButtonLink href={`/app/incidents/${i.id}/rollback`} variant="primary" size="sm">Review <ArrowRight /></ButtonLink>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
