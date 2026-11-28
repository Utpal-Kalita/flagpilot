"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AppWindow, Check, Loader2, LogIn, Plug, ShoppingBag, X } from "lucide-react";
import { useState } from "react";
import { initials, PageHeader } from "@/components/shell/AppShell";
import { EnvTag } from "@/components/status";
import { Badge, Button, ButtonLink, Empty, Panel, Table, Td, Th } from "@/components/ui/primitives";
import { useStore } from "@/lib/store";
import { ago } from "@/lib/utils";

function ConnectDialog({ trigger }: { trigger: React.ReactNode }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<"choose" | "connecting" | "done">("choose");
  const steps = ["Registering Demo Shop", "Mapping 5 feature flags", "Receiving synthetic telemetry"];

  async function go() {
    setPhase("connecting");
    await s.connectDemo();
    setPhase("done");
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setPhase(s.connected ? "done" : "choose"); }}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-card shadow-[0_24px_64px_-16px_rgb(0_0_0/0.8)] animate-in focus:outline-none">
          <div className="flex items-start justify-between border-b border-line-soft px-5 py-4">
            <div>
              <Dialog.Title className="text-sm font-semibold">Connect an application</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-muted">FlagPilot monitors the feature flags an application evaluates.</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button variant="ghost" size="sm" aria-label="Close"><X /></Button></Dialog.Close>
          </div>
          <div className="space-y-3 p-5">
            <div className="flex items-start gap-3 rounded-md border border-accent/40 bg-accent/[0.05] p-3">
              <ShoppingBag className="mt-0.5 size-4 text-accent" />
              <div className="flex-1">
                <p className="flex items-center gap-2 text-[13px] font-medium">Demo Shop <Badge tone="sim">Synthetic</Badge></p>
                <p className="mt-0.5 text-xs text-muted">Sample storefront with five flags. Traffic is generated in your browser.</p>
              </div>
            </div>
            {!s.simulated && (
              <p className="text-xs text-muted">Your live workspace is connected through the FlagPilot backend. Switch to the sandbox in Settings to use Demo Shop.</p>
            )}
            {phase !== "choose" && (
              <ol className="space-y-2 pt-1">
                {steps.map((st, i) => {
                  const done = phase === "done";
                  return (
                    <li key={st} className="flex items-center gap-2.5 text-[13px] animate-in" style={{ animationDelay: `${i * 120}ms` }}>
                      {done ? <Check className="size-4 text-ok" /> : <Loader2 className="size-4 animate-spin text-accent" />}
                      <span className={done ? "text-fg" : "text-muted"}>{st}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-line-soft px-5 py-3">
            {phase === "done" || s.connected ? (
              <Dialog.Close asChild><ButtonLink href="/app" variant="primary">Go to overview</ButtonLink></Dialog.Close>
            ) : (
              <>
                <Dialog.Close asChild><Button variant="ghost">Cancel</Button></Dialog.Close>
                <Button variant="primary" onClick={go} loading={phase === "connecting"} disabled={!s.simulated}>Connect Demo Shop</Button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function Applications() {
  const s = useStore();
  return (
    <>
      <PageHeader
        title="Applications"
        description="Applications whose feature rollouts FlagPilot monitors."
        actions={<ConnectDialog trigger={<Button variant="primary"><Plug />Connect application</Button>} />}
      />
      <Panel>
        {s.apps.length === 0 ? (
          !s.simulated && s.liveStatus === "signed_out" ? (
            <Empty icon={LogIn} title="Sign in to see your live applications" action={<ButtonLink href="/login" variant="primary">Sign in</ButtonLink>}>
              Live applications come from your FlagPilot workspace and its Flagsmith project.
            </Empty>
          ) : (
            <Empty icon={AppWindow} title="No applications connected" action={<ConnectDialog trigger={<Button variant="primary"><Plug />Connect Demo Shop</Button>} />}>
              Connect an application to start monitoring its feature rollouts. Demo Shop generates synthetic traffic so you can try the full workflow.
            </Empty>
          )
        ) : (
          <Table>
            <thead><tr><Th>Application</Th><Th>Connection</Th><Th>Environment</Th><Th className="text-right">Active flags</Th><Th>Last activity</Th><Th aria-label="Actions" /></tr></thead>
            <tbody>
              {s.apps.map((a) => (
                <tr key={a.id}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <span className="grid size-7 place-items-center rounded bg-accent/15 text-2xs font-semibold text-accent">{initials(a.name)}</span>
                      <div>
                        <div className="flex items-center gap-2 font-medium">{a.name}{a.kind === "demo" && <Badge tone="sim">Synthetic</Badge>}</div>
                        <div className="text-2xs text-faint">{a.description}</div>
                      </div>
                    </div>
                  </Td>
                  <Td><Badge tone={a.status === "connected" ? "ok" : "warn"} dot>{a.status === "connected" ? "Connected" : "Connecting"}</Badge></Td>
                  <Td><EnvTag env={a.env} /></Td>
                  <Td className="text-right font-mono text-xs tabular">{a.activeFlags}</Td>
                  <Td className="text-xs text-muted tabular">{ago(a.lastActivity)}</Td>
                  <Td className="text-right">
                    {a.kind === "demo" && <Button variant="ghost" size="sm" onClick={s.disconnectDemo}>Disconnect</Button>}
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
