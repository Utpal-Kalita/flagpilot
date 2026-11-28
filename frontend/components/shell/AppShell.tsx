"use client";

import { Activity, AppWindow, ArrowRight, ChevronsUpDown, FlaskConical, Flag, LayoutDashboard, Menu, Radio, Settings, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Badge, Button, Tip, TooltipProvider } from "@/components/ui/primitives";
import { GLOSSARY } from "@/lib/rules";
import { StoreProvider, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { DemoControls } from "./DemoControls";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="#1c1c21" stroke="#34343c" />
      <path d="M8 18V6.5" stroke="#ededef" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8 7h8.2l-2 2.75 2 2.75H8" fill="#7aa2f7" />
    </svg>
  );
}

export const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

const NAV = [
  { href: "/app", label: "Overview", icon: LayoutDashboard },
  { href: "/app/applications", label: "Applications", icon: AppWindow },
  { href: "/app/rollouts", label: "Rollouts", icon: Flag },
  { href: "/app/incidents", label: "Incidents", icon: ShieldAlert },
  { href: "/app/activity", label: "Activity log", icon: Activity },
  { href: "/app/settings", label: "Settings", icon: Settings },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  const s = useStore();
  const open = s.incidents.filter((i) => i.status === "awaiting_approval").length;
  const app = s.apps[0];
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 items-center gap-2.5 px-4">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">FlagPilot</span>
      </div>

      <div className="px-3 pb-3">
        <Link href="/app/applications" onClick={onNavigate} className="flex w-full items-center gap-2.5 rounded-md border border-line bg-card px-2.5 py-2 text-left hover:border-[#3a3a43]" aria-label="Choose application">
          <span className={cn("grid size-6 place-items-center rounded text-2xs font-semibold", app ? "bg-accent/15 text-accent" : "bg-raised text-faint")}>
            {app ? initials(app.name) : "—"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{app?.name ?? "No application"}</span>
            <span className="block truncate text-2xs text-faint">{app ? app.env : "Connect one to begin"}</span>
          </span>
          <ChevronsUpDown className="size-3.5 text-faint" />
        </Link>
      </div>

      <nav className="flex-1 space-y-0.5 px-3" aria-label="Main">
        {NAV.map((n) => {
          const active = n.href === "/app" ? path === "/app" : path.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
                active ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg",
              )}
            >
              <n.icon className={cn("size-4", active ? "text-accent" : "text-faint")} />
              {n.label}
              {n.href === "/app/incidents" && open > 0 && (
                <span className="ml-auto grid h-4 min-w-4 place-items-center rounded bg-bad px-1 text-2xs font-semibold text-white tabular">{open}</span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="m-3 rounded-md border border-line bg-card p-3">
        <div className="flex items-center gap-2 text-xs font-medium">
          {s.simulated ? <FlaskConical className="size-3.5 text-sim" /> : <Radio className="size-3.5 text-ok" />}
          {s.simulated ? "Sandbox workspace" : "Live workspace"}
        </div>
        <p className="mt-1 text-2xs leading-4 text-faint">
          {s.simulated ? "Demo Shop data is generated in your browser. No Flagsmith changes are made." : "Connected to the FlagPilot backend and Flagsmith."}
        </p>
        <Link href="/app/settings" onClick={onNavigate} className="mt-2 inline-flex items-center gap-1 text-2xs font-medium text-accent hover:underline">
          Change data source <ArrowRight className="size-3" />
        </Link>
      </div>
    </div>
  );
}

function IncidentBanner() {
  const s = useStore();
  const path = usePathname();
  const pending = s.incidents.find((i) => i.status === "awaiting_approval");
  if (!pending || path.includes("/rollback")) return null;
  return (
    <div className="border-b border-bad/25 bg-bad/[0.07] animate-in">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[13px] md:px-6">
        <span className="size-2 rounded-full bg-bad animate-pulse-dot" aria-hidden />
        <span className="font-medium text-[#fca5a5]">{pending.code}</span>
        <span className="text-fg">{pending.featureName}: {pending.metricLabel.toLowerCase()} is above its threshold. A rollback is waiting for your approval.</span>
        <Link href={`/app/incidents/${pending.id}/rollback`} className="ml-auto inline-flex items-center gap-1 font-medium text-fg hover:underline">
          Review rollback <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const s = useStore();
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-line bg-bg/95 px-4 backdrop-blur md:px-6">
      <Button variant="ghost" size="sm" className="md:hidden" onClick={onMenu} aria-label="Open navigation"><Menu /></Button>
      <div className="flex items-center gap-2 md:hidden"><Logo className="size-5" /><span className="text-sm font-semibold">FlagPilot</span></div>
      <div className="ml-auto flex items-center gap-2">
        {s.simulated ? (
          <Tip content={GLOSSARY.simulated} side="bottom">
            <span tabIndex={0}><Badge tone="sim" dot className="h-6 px-2 text-xs">SIMULATED<span className="max-sm:hidden"> DATA</span></Badge></span>
          </Tip>
        ) : (
          <Badge tone={s.liveStatus === "error" ? "bad" : "ok"} dot className="h-6 px-2 text-xs">
            {s.liveStatus === "error" ? "Backend unreachable" : s.liveStatus === "signed_out" ? "Signed out" : "Live data"}
          </Badge>
        )}
        <DemoControls trigger={<Button size="sm" aria-label="Demo controls"><SlidersHorizontal /><span className="max-sm:hidden">Demo controls</span></Button>} />
      </div>
    </header>
  );
}

function Notice() {
  const s = useStore();
  const { notice, clearNotice } = s;
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(clearNotice, 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice]);
  if (!s.notice) return null;
  return (
    <div role="status" className={cn(
      "fixed bottom-4 right-4 z-50 flex max-w-[calc(100%-32px)] items-center gap-3 rounded-md border bg-raised px-3.5 py-2.5 text-[13px] shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] animate-in",
      s.notice.kind === "ok" ? "border-ok/30" : "border-bad/40",
    )}>
      <span className={cn("size-1.5 rounded-full", s.notice.kind === "ok" ? "bg-ok" : "bg-bad")} />
      {s.notice.text}
      <button onClick={s.clearNotice} aria-label="Dismiss" className="text-faint hover:text-fg"><X className="size-3.5" /></button>
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 border-r border-line bg-sidebar md:block">
        <Suspense><Sidebar /></Suspense>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[260px] border-r border-line bg-sidebar animate-in">
            <Button variant="ghost" size="sm" className="absolute right-2 top-2.5" onClick={() => setOpen(false)} aria-label="Close navigation"><X /></Button>
            <Suspense><Sidebar onNavigate={() => setOpen(false)} /></Suspense>
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <Topbar onMenu={() => setOpen(true)} />
        <Suspense><IncidentBanner /></Suspense>
        <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-6 md:px-6 md:py-8"><Suspense fallback={<div className="h-8 w-40 animate-pulse rounded bg-raised" />}>{children}</Suspense></main>
      </div>
      <Notice />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <TooltipProvider>
        <Frame>{children}</Frame>
      </TooltipProvider>
    </StoreProvider>
  );
}

export function PageHeader({ title, description, actions, meta }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {meta && <div className="mb-2 flex flex-wrap items-center gap-2">{meta}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-balance">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
