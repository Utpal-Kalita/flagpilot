"use client";

import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { EnvTag, RolloutStatusBadge } from "@/components/status";
import { ExposureBar, Table, Td, Th } from "@/components/ui/primitives";
import type { App, Rollout } from "@/lib/types";
import { ago, cn, pct } from "@/lib/utils";

export function RolloutTable({ rollouts, apps, compact, errorThreshold }: { rollouts: Rollout[]; apps: App[]; compact?: boolean; errorThreshold: number }) {
  const router = useRouter();
  return (
    <Table>
      <thead>
        <tr>
          <Th>Feature</Th>
          {!compact && <Th className="max-md:hidden">Application</Th>}
          {!compact && <Th className="max-md:hidden">Environment</Th>}
          <Th>Exposure</Th>
          <Th className="text-right">Error rate</Th>
          <Th>Status</Th>
          <Th className="max-sm:hidden">Updated</Th>
          <Th className="w-8" aria-label="Open" />
        </tr>
      </thead>
      <tbody>
        {rollouts.map((r) => {
          const over = r.errorRate !== null && r.errorRate > errorThreshold;
          return (
            <tr
              key={r.id}
              tabIndex={0}
              onClick={() => router.push(`/app/rollouts/${r.id}`)}
              onKeyDown={(e) => e.key === "Enter" && router.push(`/app/rollouts/${r.id}`)}
              className="group cursor-pointer transition-colors hover:bg-raised/50 focus-visible:bg-raised/50"
            >
              <Td>
                <div className="font-medium text-fg">{r.name}</div>
                <div className="font-mono text-2xs text-faint">{r.flag}</div>
              </Td>
              {!compact && <Td className="text-muted max-md:hidden">{apps.find((a) => a.id === r.appId)?.name ?? "—"}</Td>}
              {!compact && <Td className="max-md:hidden"><EnvTag env={r.env} /></Td>}
              <Td><ExposureBar pct={r.pct} tone={r.status === "incident" ? "bad" : r.pct === 0 ? "muted" : "accent"} /></Td>
              <Td className={cn("text-right font-mono text-xs tabular", over ? "text-[#f87171]" : "text-fg")}>{pct(r.errorRate, 2)}</Td>
              <Td><RolloutStatusBadge status={r.status} /></Td>
              <Td className="text-xs text-muted max-sm:hidden tabular">{ago(r.updatedAt)}</Td>
              <Td><ChevronRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5" /></Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
