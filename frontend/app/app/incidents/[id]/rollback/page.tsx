"use client";

import { ArrowLeft, Check, CheckCircle2, Lock, ShieldCheck, TriangleAlert, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ExecSteps, ExposureChange, fmtMetric, fmtThreshold, IncidentNotFound } from "@/components/flow/Incident";
import { PageHeader } from "@/components/shell/AppShell";
import { EnvTag, IncidentStatusBadge, SeverityBadge } from "@/components/status";
import { Badge, Button, ButtonLink, Panel, Term } from "@/components/ui/primitives";
import { GLOSSARY } from "@/lib/rules";
import { useStore } from "@/lib/store";
import type { IncidentStatus } from "@/lib/types";
import { cn, stamp } from "@/lib/utils";

const LIFECYCLE: Array<{ key: string; label: string }> = [
  { key: "proposed", label: "Proposed" },
  { key: "approved", label: "Approved" },
  { key: "executing", label: "Executing" },
  { key: "completed", label: "Completed" },
];

function stageIndex(status: IncidentStatus, flagsmithDone: boolean) {
  if (status === "awaiting_approval") return 0;
  if (status === "executing") return flagsmithDone ? 2 : 1;
  if (status === "mitigated") return 4;
  return -1;
}

function Lifecycle({ status, flagsmithDone }: { status: IncidentStatus; flagsmithDone: boolean }) {
  const at = stageIndex(status, flagsmithDone);
  const failed = status === "failed" || status === "rejected";
  return (
    <ol className="grid grid-cols-4 gap-1" aria-label="Rollback state">
      {LIFECYCLE.map((l, i) => {
        const done = at > i;
        const current = at === i;
        return (
          <li key={l.key} className="min-w-0">
            <div className={cn(
              "h-1 rounded-full transition-colors duration-500",
              done ? "bg-ok" : current ? (i === 0 ? "bg-warn" : "bg-accent") : failed && i === 0 ? "bg-faint" : "bg-line",
            )} />
            <p className={cn("mt-2 truncate text-xs", done ? "text-ok" : current ? "font-medium text-fg" : "text-faint")}>
              {l.label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export default function RollbackApproval() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const [ack, setAck] = useState(false);
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc) return <IncidentNotFound />;

  const app = s.apps.find((a) => a.id === inc.appId);
  const waiting = inc.status === "awaiting_approval";
  const flagsmithDone = inc.steps.find((x) => x.key === "flagsmith")?.state === "done";
  const sandbox = inc.source === "sandbox";

  const rows: Array<[React.ReactNode, React.ReactNode]> = [
    ["Feature", <span key="f" className="font-medium">{inc.featureName} <span className="ml-1 font-mono text-2xs font-normal text-faint">{inc.flag}</span></span>],
    ["Application", app?.name ?? "—"],
    ["Environment", <EnvTag key="e" env={inc.env} />],
    ["Reason", <span key="r">{inc.metricLabel} reached <span className="font-mono text-[#f87171]">{fmtMetric(inc, inc.observed)}</span>, above the configured threshold of <span className="font-mono">{fmtThreshold(inc)}</span>.</span>],
    ["Incident", <Link key="i" href={`/app/incidents/${inc.id}`} className="font-mono text-xs text-accent hover:underline">{inc.code}</Link>],
    ["Execution provider", <span key="p" className="inline-flex flex-wrap items-center gap-2">Flagsmith {sandbox && <Badge tone="sim">Simulated in sandbox</Badge>}</span>],
  ];

  return (
    <>
      <Link href={`/app/incidents/${inc.id}`} className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" />{inc.code}</Link>
      <PageHeader
        meta={<><SeverityBadge severity={inc.severity} /><IncidentStatusBadge status={inc.status} /></>}
        title={`Roll back ${inc.featureName}`}
        description={`Change the exposure of ${inc.featureName} in ${inc.env} from ${inc.fromPct}% to ${inc.toPct}%.`}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        {/* Change request */}
        <Panel className={cn("min-w-0 overflow-hidden", waiting && "border-warn/40")}>
          <div className="border-b border-line-soft p-5">
            <Lifecycle status={inc.status} flagsmithDone={flagsmithDone} />
          </div>

          <div className="space-y-5 p-5">
            <ExposureChange from={inc.status === "mitigated" ? inc.toPct : inc.fromPct} to={inc.toPct} large fromLabel={inc.status === "rejected" ? "Exposure when proposed" : "Current exposure"} />

            <dl className="divide-y divide-line-soft rounded-md border border-line-soft">
              {rows.map(([k, v], i) => (
                <div key={i} className="grid gap-1 px-3.5 py-2.5 text-[13px] sm:grid-cols-[150px_1fr] sm:gap-3">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0">{v}</dd>
                </div>
              ))}
            </dl>

            {waiting && (
              <>
                <div className="flex gap-3 rounded-md border border-warn/30 bg-warn/[0.06] p-3.5">
                  <Lock className="mt-0.5 size-4 shrink-0 text-warn" />
                  <div className="text-[13px] leading-relaxed">
                    <p className="font-medium text-fg">No production change has been made.</p>
                    <p className="mt-0.5 text-muted">
                      {sandbox
                        ? <>Approving updates the sandbox only. In a live workspace, FlagPilot would ask Flagsmith to set <span className="font-mono text-xs text-fg">{inc.flag}</span> to 0% in {inc.env}.</>
                        : <>Approving asks Flagsmith to disable <span className="font-mono text-xs text-fg">{inc.flag}</span> for every user in {inc.env}, then checks the result.</>}
                      {" "}Rejecting leaves exposure at {inc.fromPct}%.
                    </p>
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-3 rounded-md px-1 text-[13px]">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="peer sr-only" />
                  <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center rounded border border-line bg-bg text-[#0b0b0d] transition-colors peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                    {ack && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="text-muted">I have reviewed this change. {inc.fromPct}% of {inc.env} users will stop receiving {inc.featureName}.</span>
                </label>

                <div className="flex flex-col-reverse gap-2 border-t border-line-soft pt-4 sm:flex-row sm:justify-end">
                  <Button size="lg" onClick={() => s.reject(inc.id)} disabled={!!s.busy}>
                    <XCircle />Reject proposal
                  </Button>
                  <Button variant="danger" size="lg" onClick={() => s.approve(inc.id)} disabled={!ack} loading={s.busy === inc.id}>
                    <ShieldCheck />Approve &amp; Roll Back
                  </Button>
                </div>
              </>
            )}

            {inc.status === "mitigated" && (
              <div className="flex gap-3 rounded-md border border-ok/30 bg-ok/[0.06] p-4 animate-in">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok" />
                <div className="text-[13px] leading-relaxed">
                  <p className="font-medium text-fg">Rollback complete. {inc.featureName} is at 0% and the incident is mitigated.</p>
                  <p className="mt-0.5 text-muted">
                    Approved by <span className="text-fg">{inc.approvedBy}</span>{inc.decidedAt && <> at <span className="tabular">{stamp(inc.decidedAt)}</span></>}.
                    {inc.verify && <> Verified: {inc.verify.observedPct}% of {inc.verify.n} sample identities receive the feature.</>}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ButtonLink href="/app" size="sm">Back to overview</ButtonLink>
                    <ButtonLink href="/app/activity" variant="ghost" size="sm">View audit trail</ButtonLink>
                  </div>
                </div>
              </div>
            )}
            {inc.status === "rejected" && (
              <div className="flex gap-3 rounded-md border border-line bg-raised p-4 text-[13px]">
                <XCircle className="mt-0.5 size-5 shrink-0 text-muted" />
                <div>
                  <p className="font-medium">Proposal rejected{inc.approvedBy && ` by ${inc.approvedBy}`}.</p>
                  <p className="mt-0.5 text-muted">Rejecting this proposal did not change exposure.</p>
                </div>
              </div>
            )}
            {inc.status === "failed" && (
              <div role="alert" className="flex gap-3 rounded-md border border-bad/40 bg-bad/[0.07] p-4 text-[13px]">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-bad" />
                <div>
                  <p className="font-medium">The rollback did not complete.</p>
                  <p className="mt-0.5 text-muted">FlagPilot has not marked this incident mitigated. Check the step that failed, then retry from the advanced console or Flagsmith.</p>
                </div>
              </div>
            )}
          </div>
        </Panel>

        {/* Execution record */}
        <div className="space-y-4 lg:sticky lg:top-16">
          <Panel>
            <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
              <h2 className="text-[13px] font-semibold">Execution</h2>
              {sandbox && <Badge tone="sim">Simulated</Badge>}
            </div>
            <div className="p-4">
              {waiting ? (
                <div className="text-[13px]">
                  <p className="text-muted">These steps run only after approval:</p>
                  <div className="mt-4"><ExecSteps steps={inc.steps} /></div>
                </div>
              ) : inc.status === "rejected" ? (
                <p className="text-[13px] text-muted">Nothing was executed.</p>
              ) : (
                <ExecSteps steps={inc.steps} />
              )}
            </div>
          </Panel>
          <Panel className="p-4 text-xs leading-relaxed text-muted">
            <p className="font-medium text-fg">How this was decided</p>
            <p className="mt-1">
              A fixed <Term tip={GLOSSARY.threshold}>threshold rule</Term> opened this incident. FlagPilot prepares exactly one action, a <Term tip={GLOSSARY.rollback}>rollback</Term> to 0%,
              and records who approved it. After execution it runs a <Term tip={GLOSSARY.verification}>verification</Term> against Flagsmith.
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
