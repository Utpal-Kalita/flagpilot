"use client";

import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MetricPoint } from "@/lib/types";
import { clock } from "@/lib/utils";

type Key = "errorRate" | "checkoutFail" | "p95" | "requests";

const fmt: Record<Key, (v: number) => string> = {
  errorRate: (v) => `${(v * 100).toFixed(1)}%`,
  checkoutFail: (v) => `${(v * 100).toFixed(1)}%`,
  p95: (v) => `${Math.round(v)} ms`,
  requests: (v) => `${Math.round(v)} req/s`,
};
const axis: Record<Key, (v: number) => string> = {
  errorRate: (v) => `${(v * 100).toFixed(0)}%`,
  checkoutFail: (v) => `${(v * 100).toFixed(0)}%`,
  p95: (v) => `${Math.round(v)}`,
  requests: (v) => `${Math.round(v)}`,
};

export function MetricChart({
  data, dataKey, color = "#818cf8", threshold, height = 180, label, incidentAt,
}: {
  data: MetricPoint[]; dataKey: Key; color?: string; threshold?: number; height?: number; label: string; incidentAt?: number;
}) {
  const id = `g-${dataKey}-${color.slice(1)}`;
  const max = Math.max(threshold ? threshold * 1.35 : 0, ...data.map((d) => d[dataKey] as number)) || 1;
  return (
    <div style={{ height }} className="w-full" role="img" aria-label={`${label} over time`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#1c2330" vertical={false} />
          <XAxis dataKey="t" tickFormatter={(t) => clock(t).slice(0, 5)} stroke="#6b7789" fontSize={10} tickLine={false} axisLine={false} minTickGap={48} />
          <YAxis tickFormatter={axis[dataKey]} stroke="#6b7789" fontSize={10} tickLine={false} axisLine={false} width={44} domain={[0, max * 1.08]} />
          <Tooltip
            cursor={{ stroke: "#323b4b" }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as MetricPoint;
              return (
                <div className="rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs shadow-[0_8px_24px_-6px_rgb(0_0_0/0.6)]">
                  <div className="text-faint tabular">{clock(p.t)}</div>
                  <div className="mt-0.5 font-medium text-fg tabular">{label}: {fmt[dataKey](p[dataKey] as number)}</div>
                </div>
              );
            }}
          />
          {threshold !== undefined && (
            <ReferenceLine y={threshold} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity={0.7}
              label={{ value: `threshold ${fmt[dataKey](threshold)}`, position: "insideTopRight", fill: "#f87171", fontSize: 10 }} />
          )}
          {incidentAt && <ReferenceLine x={incidentAt} stroke="#f59e0b" strokeOpacity={0.6} />}
          <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={1.5} fill={`url(#${id})`} isAnimationActive={false} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
