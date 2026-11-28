"use client";

import { Activity, Check, CircleSlash, Flag, Plug, Radio, ShieldCheck, Siren, UserCheck, Wrench, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { Badge, Empty, Panel } from "@/components/ui/primitives";
import { useStore } from "@/lib/store";
import type { AuditKind } from "@/lib/types";
import { cn, stamp } from "@/lib/utils";

const KIND: Record<AuditKind, { icon: LucideIcon; label: string; cls: string }> = {
  detected: { icon: Siren, label: "Incident detected", cls: "text-bad border-bad/30 bg-bad/10" },
  prepared: { icon: Wrench, label: "Rollback prepared", cls: "text-accent border-accent/30 bg-accent/10" },
  requested: { icon: UserCheck, label: "Approval requested", cls: "text-warn border-warn/30 bg-warn/10" },
  approved: { icon: Check, label: "Approval granted", cls: "text-ok border-ok/30 bg-ok/10" },
  rejected: { icon: X, label: "Approval rejected", cls: "text-muted border-line bg-raised" },
  executed: { icon: Flag, label: "Flagsmith execution", cls: "text-accent border-accent/30 bg-accent/10" },
  verified: { icon: ShieldCheck, label: "Rollback verification", cls: "text-ok border-ok/30 bg-ok/10" },
  mitigated: { icon: ShieldCheck, label: "Mitigated", cls: "text-ok border-ok/30 bg-ok/10" },
  failed: { icon: CircleSlash, label: "Failed", cls: "text-bad border-bad/30 bg-bad/10" },
  connected: { icon: Plug, label: "Application", cls: "text-muted border-line bg-raised" },
  traffic: { icon: Radio, label: "Traffic", cls: "text-muted border-line bg-raised" },
  rollout: { icon: Flag, label: "Rollout", cls: "text-muted border-line bg-raised" },
  other: { icon: Activity, label: "Event", cls: "text-muted border-line bg-raised" },
};

const SAFETY: AuditKind[] = ["detected", "prepared", "requested", "approved", "rejected", "executed", "verified", "mitigated", "failed"];

export default function ActivityLog() {
  const s = useStore();
  const [safetyOnly, setSafetyOnly] = useState(false);
  const rows = [...s.audit].sort((a, b) => b.ts - a.ts).filter((a) => !safetyOnly || SAFETY.includes(a.kind));

  // group by day
  const groups: Array<{ day: string; items: typeof rows }> = [];
  for (const r of rows) {
    const day = new Date(r.ts).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const g = groups[groups.length - 1];
    if (g?.day === day) g.items.push(r); else groups.push({ day, items: [r] });
  }

  return (
    <>
      <PageHeader
        title="Activity log"
        description="An audit trail of every detection, proposal, decision and Flagsmith change, newest first."
        actions={
          <div className="flex gap-1" role="tablist">
            {[["All events", false], ["Safety workflow", true]].map(([l, v]) => (
              <button key={String(l)} role="tab" aria-selected={safetyOnly === v} onClick={() => setSafetyOnly(v as boolean)}
                className={cn("h-7 rounded-md px-2.5 text-xs", safetyOnly === v ? "bg-raised text-fg" : "text-muted hover:text-fg")}>{l}</button>
            ))}
          </div>
        }
      />
      <Panel>
        {rows.length === 0 ? (
          <Empty icon={Activity} title="No activity yet">Connect an application and the trail starts here.</Empty>
        ) : (
          groups.map((g) => (
            <div key={g.day}>
              <div className="sticky top-12 z-10 border-b border-line-soft bg-card/95 px-4 py-2 text-2xs font-medium uppercase tracking-wide text-faint backdrop-blur">{g.day}</div>
              <ol>
                {g.items.map((a) => {
                  const k = KIND[a.kind];
                  return (
                    <li key={a.id} className="flex items-start gap-3 border-b border-line-soft px-4 py-3 last:border-b-0">
                      <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border", k.cls)}><k.icon className="size-3.5" /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[13px] font-medium">{k.label}</span>
                          <span className="text-xs text-faint">by</span>
                          <span className={cn("text-xs", a.actorKind === "human" ? "text-fg" : "text-muted")}>{a.actor}</span>
                          {a.source === "sandbox" && <Badge tone="sim">Synthetic</Badge>}
                        </div>
                        <p className="mt-0.5 text-[13px] text-muted">{a.message}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <time className="block font-mono text-2xs text-faint tabular">{stamp(a.ts)}</time>
                        {a.ref && s.incidents.some((i) => i.id === a.ref) && (
                          <Link href={`/app/incidents/${a.ref}`} className="mt-1 inline-block font-mono text-2xs text-accent hover:underline">
                            {s.incidents.find((i) => i.id === a.ref)?.code}
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))
        )}
      </Panel>
    </>
  );
}
