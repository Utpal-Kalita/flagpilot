"use client";

import { ArrowRight, CheckCircle2, Flag, LogIn, Plug, ShieldCheck, Siren, UserCheck } from "lucide-react";
import { Button, ButtonLink, Panel } from "@/components/ui/primitives";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const FLOW = [
  { icon: Flag, title: "Release gradually", body: "Flagsmith serves a new feature to a percentage of users." },
  { icon: Siren, title: "Detect", body: "Fixed thresholds on errors, latency and checkout failures open an incident." },
  { icon: UserCheck, title: "Approve", body: "FlagPilot prepares a rollback. Nothing runs until a person approves it." },
  { icon: ShieldCheck, title: "Verify", body: "Flagsmith sets exposure to 0% and FlagPilot checks the result." },
];

export function Onboarding() {
  const s = useStore();
  const live = !s.simulated;
  return (
    <Panel className="overflow-hidden animate-in">
      <div className="grid gap-8 p-6 md:p-10 lg:grid-cols-[1fr_1.1fr] lg:gap-12">
        <div className="flex flex-col justify-center">
          <h1 className="text-2xl font-semibold tracking-tight text-balance md:text-[28px] md:leading-tight">
            Roll out features safely. Roll back only when a person approves.
          </h1>
          <p className="mt-3 max-w-md text-[14px] leading-relaxed text-muted">
            FlagPilot watches each feature rollout on Flagsmith. When a metric crosses its threshold, it opens an incident
            and prepares a rollback for you to approve. Detection uses fixed rules, not predictions.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {live ? (
              s.liveStatus === "signed_out" ? (
                <ButtonLink href="/login" variant="primary" size="lg"><LogIn />Sign in to your live workspace</ButtonLink>
              ) : (
                <Button variant="primary" size="lg" loading={s.liveStatus === "loading"} onClick={s.refresh}>Retry connection</Button>
              )
            ) : (
              <Button variant="primary" size="lg" loading={s.connecting} onClick={s.connectDemo}>
                <Plug />{s.connecting ? "Connecting Demo Shop…" : "Connect Demo Shop"}
              </Button>
            )}
            {live && (
              <Button variant="ghost" size="lg" onClick={() => s.setSource("sandbox")}>Use the sandbox instead <ArrowRight /></Button>
            )}
          </div>
          {!live && (
            <p className="mt-3 text-xs text-faint">Demo Shop is a sample store that generates synthetic traffic in your browser. Takes about two seconds.</p>
          )}
          {live && s.liveStatus === "error" && (
            <p role="alert" className="mt-3 text-xs text-[#fca5a5]">Could not reach the FlagPilot backend: {s.liveError}. Free instances can take about a minute to wake.</p>
          )}
        </div>

        <ol className="relative grid gap-0 sm:grid-cols-2 lg:grid-cols-1">
          {FLOW.map((f, i) => (
            <li key={f.title} className="relative flex gap-4 pb-6 last:pb-0">
              {i < FLOW.length - 1 && <span className="absolute left-[15px] top-9 bottom-1 w-px bg-line max-lg:sm:hidden" aria-hidden />}
              <span className={cn("relative z-10 grid size-8 shrink-0 place-items-center rounded-md border", i === 2 ? "border-accent/40 bg-accent/10 text-accent" : "border-line bg-raised text-muted")}>
                <f.icon className="size-4" />
              </span>
              <div className="pt-1">
                <p className="text-[13px] font-medium text-fg">{f.title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{f.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}

const JOURNEY = ["Connect", "Monitor", "Trigger failure", "Detect", "Approve", "Verify"];

export function JourneyTracker() {
  const s = useStore();
  if (!s.simulated || !s.connected) return null;
  const inc = s.incidents[0];
  let at = 1;
  if (s.scenario !== "normal") at = 2;
  if (inc?.status === "awaiting_approval") at = 4;
  if (inc?.status === "executing") at = 5;
  if (inc?.status === "mitigated" || inc?.status === "rejected") at = 6;
  const hint = [
    "", "Open Demo controls and choose Checkout failure.", "Watching for a threshold breach…", "",
    "Review the rollback proposal and approve it.", "Executing the approved rollback…", inc?.status === "rejected" ? "Rollback rejected. Exposure was left unchanged." : "Demo complete. The incident is mitigated.",
  ][at];
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-card px-4 py-2.5">
      <span className="text-xs font-medium text-muted">Demo path</span>
      <ol className="flex flex-wrap items-center gap-1">
        {JOURNEY.map((j, i) => (
          <li key={j} className="flex items-center gap-1">
            <span className={cn(
              "inline-flex h-6 items-center gap-1 rounded px-2 text-xs transition-colors",
              i < at ? "text-ok" : i === at ? "bg-accent/10 font-medium text-accent" : "text-faint",
            )}>
              {i < at && <CheckCircle2 className="size-3.5" />}{j}
            </span>
            {i < JOURNEY.length - 1 && <span className="h-px w-3 bg-line" aria-hidden />}
          </li>
        ))}
      </ol>
      {hint && <span className="text-xs text-muted md:ml-auto">{hint}</span>}
    </div>
  );
}
