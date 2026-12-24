"use client";

import { useId } from "react";
import { useVyavora } from "@/components/vyavora-provider";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { compactInr, inr } from "@/lib/utils";

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color?: string; stroke?: string; fill?: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="os-elevated rounded-lg px-3.5 py-2.5">
      {label && (
        <p className="mb-1.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted">
          {label}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((item) => {
          const swatch = item.color || item.stroke || item.fill || "var(--lime)";
          return (
            <div key={item.name} className="flex min-w-40 items-center justify-between gap-5 text-[12px]">
              <span className="flex items-center gap-2 capitalize text-muted">
                <span className="h-2 w-2 rounded-full" style={{ background: swatch }} />
                {item.name}
              </span>
              <span className="font-semibold tabular text-ink">{inr(item.value)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SalesChart({
  mode = "weekly",
  compact = false,
  data: suppliedData,
}: {
  mode?: "weekly" | "monthly";
  compact?: boolean;
  data?: { label: string; sales: number; purchases: number; profit: number }[];
}) {
  const gradId = useId();
  const { salesTrend, monthlyTrend } = useVyavora();
  const data = suppliedData ?? (mode === "weekly" ? salesTrend : monthlyTrend);

  return (
    <div className={compact ? "h-48 w-full" : "h-68 w-full"}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 14, right: 12, left: -8, bottom: 2 }}>
          <defs>
            <linearGradient id={`sales-grad-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--lime)" stopOpacity={0.2} />
              <stop offset="85%" stopColor="var(--lime)" stopOpacity={0.01} />
              <stop offset="100%" stopColor="var(--lime)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--line-soft)" strokeDasharray="3 5" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            dy={8}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            tickFormatter={(value) => compactInr(value)}
            width={62}
          />
          <Tooltip
            content={<ChartTooltip />}
            cursor={{ stroke: "var(--line)", strokeWidth: 1, strokeDasharray: "3 3" }}
          />
          <Area
            type="monotone"
            dataKey="purchases"
            name="Purchases"
            stroke="var(--muted)"
            strokeWidth={1.6}
            strokeDasharray="4 4"
            fill="transparent"
            dot={false}
            activeDot={{ r: 3.5, fill: "var(--muted)", stroke: "var(--surface)", strokeWidth: 2 }}
          />
          <Area
            type="monotone"
            dataKey="sales"
            name="Sales"
            stroke="var(--lime)"
            strokeWidth={2.25}
            fill={`url(#sales-grad-${gradId})`}
            dot={false}
            activeDot={{ r: 4.5, fill: "var(--lime)", stroke: "var(--surface)", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ProfitChart({
  data: suppliedData,
}: {
  data?: { label: string; sales: number; purchases: number; profit: number }[];
}) {
  const { monthlyTrend } = useVyavora();
  const data = suppliedData ?? monthlyTrend;
  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 8, left: -8, bottom: 2 }} barGap={6}>
          <CartesianGrid vertical={false} stroke="var(--line-soft)" strokeDasharray="3 5" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            tickFormatter={compactInr}
            width={60}
          />
          <Tooltip content={<ChartTooltip />} cursor={{ fill: "color-mix(in srgb, var(--surface-2) 65%, transparent)" }} />
          <Bar dataKey="sales" name="Sales" fill="var(--surface-3)" radius={[5, 5, 0, 0]} maxBarSize={28} />
          <Bar dataKey="profit" name="Net profit" fill="var(--lime)" radius={[5, 5, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ExpenseChart() {
  const { expenseData } = useVyavora();
  const total = expenseData.reduce((sum, item) => sum + item.value, 0);
  return (
    <div className="relative h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={expenseData}
            dataKey="value"
            nameKey="name"
            innerRadius={56}
            outerRadius={76}
            paddingAngle={3}
            stroke="none"
          >
            {expenseData.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip content={<ChartTooltip />} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">Total</span>
        <span className="display-type mt-0.5 text-[18px] font-semibold tracking-[-0.03em] tabular text-ink">
          {compactInr(total)}
        </span>
      </div>
    </div>
  );
}

export function MiniSparkline({ positive = true }: { positive?: boolean }) {
  const gradId = useId();
  const data = positive ? [4, 7, 5, 9, 8, 13, 12, 16] : [15, 13, 14, 10, 11, 8, 9, 6];
  const color = positive ? "var(--green)" : "var(--red)";
  return (
    <div className="h-9 w-22 shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data.map((value, index) => ({ index, value }))}>
          <defs>
            <linearGradient id={`spark-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.75}
            fill={`url(#spark-${gradId})`}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
