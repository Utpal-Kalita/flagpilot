"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Activity, CreditCard, Gauge, Pause, Play, Plug, SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import { Badge, Button } from "@/components/ui/primitives";
import { useStore } from "@/lib/store";
import type { Scenario } from "@/lib/types";
import { cn } from "@/lib/utils";

const SCENARIOS: Array<{ id: Scenario; label: string; desc: string; icon: React.ComponentType<{ className?: string }>; live: boolean }> = [
  { id: "normal", label: "Normal traffic", desc: "Baseline shoppers. Every metric stays well under its threshold.", icon: Activity, live: true },
  { id: "elevated_errors", label: "Elevated error rate", desc: "New Checkout starts returning server errors (about 7%).", icon: TriangleAlert, live: false },
  { id: "checkout_failure", label: "Checkout failure", desc: "Payments fail for about 1 in 5 shoppers on New Checkout.", icon: CreditCard, live: true },
  { id: "latency_spike", label: "Latency spike", desc: "Search ranking v2 slows to about 1.5s at p95.", icon: Gauge, live: false },
];

export function DemoControls({ trigger }: { trigger: React.ReactNode }) {
  const s = useStore();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[380px] flex-col border-l border-line bg-sidebar shadow-[-16px_0_40px_-12px_rgb(0_0_0/0.6)] animate-in focus:outline-none">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="size-4 text-muted" />Demo controls</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-muted">
                {s.simulated ? "Drive the Demo Shop's synthetic traffic." : "Send labelled synthetic events to your live workspace."}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild><Button variant="ghost" size="sm" aria-label="Close"><X /></Button></Dialog.Close>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            <Badge tone="sim" dot>SIMULATED DATA · not production traffic</Badge>

            {s.simulated && !s.connected ? (
              <div className="rounded-md border border-line bg-card p-4">
                <p className="text-sm font-medium">Demo Shop is not connected</p>
                <p className="mt-1 text-xs text-muted">Connect it to start generating synthetic shopper traffic.</p>
                <Button variant="primary" className="mt-3" loading={s.connecting} onClick={s.connectDemo}><Plug />Connect Demo Shop</Button>
              </div>
            ) : (
              <>
                {s.simulated && (
                  <div className="flex items-center justify-between rounded-md border border-line bg-card px-3 py-2.5">
                    <div className="flex items-center gap-2 text-sm">
                      <span className={cn("size-2 rounded-full", s.running ? "bg-ok animate-pulse-dot" : "bg-faint")} />
                      {s.running ? "Traffic running" : "Traffic stopped"}
                    </div>
                    <Button size="sm" onClick={() => s.setRunning(!s.running)}>{s.running ? <><Pause />Stop</> : <><Play />Start</>}</Button>
                  </div>
                )}
                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-muted">Scenario</legend>
                  <div className="space-y-1.5">
                    {SCENARIOS.map((sc) => {
                      const active = s.simulated && s.scenario === sc.id;
                      const disabled = !s.simulated && !sc.live;
                      return (
                        <button
                          key={sc.id}
                          disabled={disabled || s.busy === "traffic"}
                          onClick={() => s.setScenario(sc.id)}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left transition-colors disabled:opacity-40",
                            active ? "border-accent/50 bg-accent/[0.07]" : "border-line bg-card hover:border-[#3a3a43]",
                          )}
                        >
                          <sc.icon className={cn("mt-0.5 size-4 shrink-0", active ? "text-accent" : sc.id === "normal" ? "text-ok" : "text-warn")} />
                          <span className="min-w-0">
                            <span className="flex items-center gap-2 text-[13px] font-medium">
                              {sc.label}
                              {active && <Badge tone="accent">Active</Badge>}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted">
                              {disabled ? "Not supported by the live backend (it offers normal and failing traffic)." : sc.desc}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <div className="rounded-md border border-line-soft bg-bg/60 p-3 text-xs leading-relaxed text-muted">
                  <p className="font-medium text-fg">What happens next</p>
                  <ol className="mt-1.5 list-decimal space-y-0.5 pl-4">
                    <li>Detection rules compare the metric to its threshold.</li>
                    <li>FlagPilot opens an incident and prepares a rollback.</li>
                    <li>Nothing changes until you approve it.</li>
                  </ol>
                </div>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
