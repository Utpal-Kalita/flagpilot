"use client";

import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------- Button

const button = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-[background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-fg text-bg hover:bg-white",
        secondary: "border border-line bg-raised text-fg hover:border-[#3a3a43] hover:bg-[#232329]",
        ghost: "text-muted hover:bg-raised hover:text-fg",
        danger: "bg-bad text-white hover:bg-[#f05252]",
        dangerOutline: "border border-bad/40 text-[#fca5a5] hover:border-bad/70 hover:bg-bad/10",
      },
      size: { sm: "h-7 px-2.5 text-xs", md: "h-8 px-3 text-[13px]", lg: "h-10 px-4 text-sm" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { loading?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, loading, children, disabled, ...props }, ref,
) {
  return (
    <button ref={ref} className={cn(button({ variant, size }), className)} disabled={disabled || loading} {...props}>
      {loading && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function ButtonLink({ href, className, variant, size, children }: { href: string; className?: string; children: React.ReactNode } & VariantProps<typeof button>) {
  return <Link href={href} className={cn(button({ variant, size }), className)}>{children}</Link>;
}

// ---------------------------------------------------------------- Panel

export function Panel({ className, ...p }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-md border border-line bg-card", className)} {...p} />;
}

export function PanelHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-start justify-between gap-4 border-b border-line-soft px-4 py-3", className)}>
      <div className="min-w-0">
        <h2 className="text-[13px] font-semibold text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}

// ---------------------------------------------------------------- Tooltip

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <TooltipPrimitive.Root delayDuration={150}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="z-50 max-w-[280px] rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs leading-relaxed text-fg shadow-[0_8px_24px_-6px_rgb(0_0_0/0.6)] animate-in"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/** A technical term with an explanatory tooltip. */
export function Term({ children, tip }: { children: React.ReactNode; tip: string }) {
  return (
    <Tip content={tip}>
      <span tabIndex={0} className="cursor-help underline decoration-faint decoration-dotted underline-offset-[3px]">{children}</span>
    </Tip>
  );
}

// ---------------------------------------------------------------- Badges

const tones = {
  ok: "text-[#4ade80] bg-ok/10 border-ok/25",
  warn: "text-[#fbbf24] bg-warn/10 border-warn/25",
  bad: "text-[#f87171] bg-bad/10 border-bad/30",
  accent: "text-[#a9c3fa] bg-accent/10 border-accent/25",
  muted: "text-muted bg-white/[0.03] border-line",
  sim: "text-sim bg-sim/10 border-sim/30",
} as const;
export type Tone = keyof typeof tones;

/** Status reads as coloured text with a small square, not a boxed pill. `boxed` keeps a frame for the few labels that need one. */
export function Badge({ tone = "muted", dot, pulse, boxed, className, children }: { tone?: Tone; dot?: boolean; pulse?: boolean; boxed?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium",
      boxed ? cn("h-5 rounded-sm border px-1.5 text-2xs", tones[tone]) : textTone[tone],
      className,
    )}>
      {(dot || !boxed) && <span className={cn("size-[7px] rounded-[1px] bg-current", pulse && "animate-pulse-dot")} aria-hidden />}
      {children}
    </span>
  );
}
const textTone: Record<Tone, string> = { ok: "text-[#4ade80]", warn: "text-[#fbbf24]", bad: "text-[#f87171]", accent: "text-[#a9c3fa]", muted: "text-muted", sim: "text-sim" };

// ---------------------------------------------------------------- Exposure bar

export function ExposureBar({ pct, tone = "accent", className }: { pct: number; tone?: "accent" | "bad" | "ok" | "muted"; className?: string }) {
  const color = { accent: "bg-accent", bad: "bg-bad", ok: "bg-ok", muted: "bg-faint" }[tone];
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-line" role="presentation">
        <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out-expo", color)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
      <span className="tabular w-9 text-right font-mono text-xs text-fg">{pct}%</span>
    </div>
  );
}

// ---------------------------------------------------------------- Empty / skeleton

export function Empty({ icon: Icon, title, children, action, className }: { icon: React.ComponentType<{ className?: string }>; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div className="mb-3 grid size-9 place-items-center rounded-md border border-line bg-raised text-muted"><Icon className="size-4" /></div>
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-raised", className)} />;
}

// ---------------------------------------------------------------- Table

export function Table({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <div className="overflow-x-auto"><table className={cn("w-full border-collapse text-[13px]", className)} {...p} /></div>;
}
export function Th({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn("h-8 whitespace-nowrap border-b border-line-soft px-4 text-left text-2xs font-medium uppercase tracking-wide text-faint", className)} {...p} />;
}
export function Td({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("h-11 whitespace-nowrap border-b border-line-soft px-4 align-middle", className)} {...p} />;
}
