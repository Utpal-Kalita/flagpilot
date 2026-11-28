"use client";

import { Flag, Plug } from "lucide-react";
import { useState } from "react";
import { RolloutTable } from "@/components/flow/RolloutTable";
import { PageHeader } from "@/components/shell/AppShell";
import { Button, ButtonLink, Empty, Panel, Skeleton } from "@/components/ui/primitives";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "attention", label: "Needs attention" },
  { id: "rolled_back", label: "Rolled back" },
] as const;

export default function Rollouts() {
  const s = useStore();
  const [f, setF] = useState<(typeof FILTERS)[number]["id"]>("all");
  const list = s.rollouts.filter((r) =>
    f === "all" ? true : f === "active" ? r.pct > 0 : f === "attention" ? r.status === "incident" || r.status === "at_risk" : r.status === "rolled_back");

  return (
    <>
      <PageHeader title="Rollouts" description="Every feature being released through Flagsmith, with live health against its thresholds." />
      <div className="mb-3 flex gap-1" role="tablist" aria-label="Filter rollouts">
        {FILTERS.map((x) => (
          <button key={x.id} role="tab" aria-selected={f === x.id} onClick={() => setF(x.id)}
            className={cn("h-7 rounded-md px-2.5 text-xs transition-colors", f === x.id ? "bg-raised text-fg" : "text-muted hover:text-fg")}>
            {x.label}
          </button>
        ))}
      </div>
      <Panel>
        {!s.simulated && s.liveStatus === "loading" ? (
          <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : s.rollouts.length === 0 ? (
          s.simulated ? (
            <Empty icon={Flag} title="No rollouts yet" action={<Button variant="primary" onClick={s.connectDemo} loading={s.connecting}><Plug />Connect Demo Shop</Button>}>
              Rollouts appear once an application is connected.
            </Empty>
          ) : (
            <Empty icon={Flag} title="No rollout plans in your workspace" action={<ButtonLink href="/dashboard">Open advanced console</ButtonLink>}>
              Create a flag and prepare a staged rollout in the advanced console. It will show up here.
            </Empty>
          )
        ) : list.length === 0 ? (
          <Empty icon={Flag} title="Nothing matches this filter" />
        ) : (
          <RolloutTable rollouts={list} apps={s.apps} errorThreshold={s.thresholds.errorRate} />
        )}
      </Panel>
    </>
  );
}
