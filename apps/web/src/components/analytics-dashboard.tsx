"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CircleDollarSign,
  Download,
  Info,
  Percent,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { ProfitChart, SalesChart } from "@/components/charts";
import { AIInsightCard, BusinessKPI } from "@/components/business-components";
import { Badge, Button } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { businesses, monthlyTrend } from "@/data/mock";
import { cn, compactInr, inr } from "@/lib/utils";

export function useScopedTrend() {
  const { scopedBusinesses } = useVyavora();
  const scale =
    scopedBusinesses.reduce((sum, business) => sum + business.monthlySales, 0) /
    businesses[0].monthlySales;
  return useMemo(
    () =>
      monthlyTrend.map((item) => ({
        ...item,
        sales: Math.round(item.sales * scale),
        purchases: Math.round(item.purchases * scale),
        profit: Math.round(item.profit * scale),
      })),
    [scale]
  );
}

export function AnalyticsDashboard({ onAsk }: { onAsk?: () => void }) {
  const { scopedBusinesses, isConsolidated, pushToast } = useVyavora();
  const [period, setPeriod] = useState<"6M" | "30D">("6M");
  const trend = useScopedTrend();

  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
      payables: acc.payables + business.payables,
    }),
    { sales: 0, profit: 0, receivables: 0, payables: 0 }
  );

  const margin = totals.sales ? (totals.profit / totals.sales) * 100 : 0;
  const delta =
    scopedBusinesses.reduce(
      (sum, business) => sum + business.salesDelta * business.monthlySales,
      0
    ) / Math.max(1, totals.sales);

  const exportReport = () => {
    const csv = [
      "Business,Monthly sales,Net profit,Margin,Receivables,Payables",
      ...scopedBusinesses.map(
        (business) =>
          `"${business.name}",${business.monthlySales},${business.profit},${business.profitMargin}%,${business.receivables},${business.payables}`
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "vyavora-analytics-prototype.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    pushToast("Analytics report exported", "The CSV contains fictional prototype data.");
  };

  return (
    <div className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="flex flex-col gap-4 border-b border-linesoft bg-surface px-5 py-4.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="display-type text-[19px] font-semibold tracking-[-0.025em] text-ink">
              Business analytics &amp; profitability
            </h1>
            {isConsolidated && <Badge tone="blue">Consolidated reports</Badge>}
          </div>
          <p className="mt-1 text-[12.5px] text-muted">
            Performance, margins, and working-capital telemetry across{" "}
            {scopedBusinesses.map((business) => business.shortName).join(", ")}.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="os-well flex rounded-lg p-1">
            {(["6M", "30D"] as const).map((item) => (
              <button
                key={item}
                onClick={() => setPeriod(item)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[11.5px] font-medium transition-colors",
                  period === item
                    ? "bg-surface2 text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                )}
              >
                {item === "6M" ? "6 months" : "30 days"}
              </button>
            ))}
          </div>
          <Button size="sm" variant="secondary" onClick={exportReport}>
            <Download size={13} />
            Export
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] p-5 sm:p-6">
        <div className="os-panel grid grid-cols-2 overflow-hidden rounded-xl lg:grid-cols-4">
          <BusinessKPI
            label="Net sales"
            value={compactInr(totals.sales)}
            delta={`${Math.abs(delta).toFixed(1)}%`}
            positive={delta >= 0}
            icon={<CircleDollarSign size={15} />}
            spark
          />
          <BusinessKPI
            label="Net profit"
            value={compactInr(totals.profit)}
            delta="8.2%"
            icon={<TrendingUp size={15} />}
            spark
          />
          <BusinessKPI
            label="Net margin"
            value={`${margin.toFixed(1)}%`}
            delta="0.6%"
            icon={<Percent size={15} />}
          />
          <BusinessKPI
            label="Working capital"
            value={compactInr(totals.receivables - totals.payables)}
            delta="3.1%"
            positive={false}
            deltaLabel="receivables less payables"
            icon={<WalletCards size={15} />}
          />
        </div>

        <div className="mt-5">
          <AIInsightCard
            title="Vyavora’s reading of this period"
            actionLabel={onAsk ? "Ask a follow-up" : undefined}
            onAction={onAsk}
          >
            <span className="font-semibold text-ink">
              Sales are {delta >= 0 ? "growing" : "under pressure"} at{" "}
              {Math.abs(delta).toFixed(1)}%, while net profit margin holds at{" "}
              {margin.toFixed(1)}%.
            </span>{" "}
            {totals.receivables > totals.payables
              ? `Receivables exceed payables by ${inr(totals.receivables - totals.payables)}; accelerating collections would unlock immediate cash flexibility.`
              : "Current payables exceed receivables; review upcoming supplier due dates."}{" "}
            Generated from fictional prototype metrics, not a live accounting feed.
          </AIInsightCard>
        </div>

        <div className="mt-5 grid gap-5 2xl:grid-cols-2">
          <section className="os-panel overflow-hidden rounded-xl">
            <div className="flex items-center justify-between border-b border-linesoft px-5 py-4">
              <div>
                <h2 className="display-type text-[14.5px] font-semibold text-ink">
                  Sales &amp; purchase trend
                </h2>
                <p className="mt-0.5 text-[12px] text-muted">
                  INR · {period === "6M" ? "Jan–Jun 2026" : "Latest 30-day window"}
                </p>
              </div>
              <div className="flex gap-4 text-[11.5px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-lime" />
                  Sales
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-muted" />
                  Purchases
                </span>
              </div>
            </div>
            <div className="p-3.5">
              <SalesChart
                mode="monthly"
                data={
                  period === "6M"
                    ? trend
                    : trend
                        .slice(-2)
                        .concat(trend.slice(-1).map((item) => ({ ...item, label: "Today" })))
                }
              />
            </div>
          </section>

          <section className="os-panel overflow-hidden rounded-xl">
            <div className="flex items-center justify-between border-b border-linesoft px-5 py-4">
              <div>
                <h2 className="display-type text-[14.5px] font-semibold text-ink">
                  Profitability vs revenue
                </h2>
                <p className="mt-0.5 text-[12px] text-muted">Net profit captured each month</p>
              </div>
              <div className="flex gap-4 text-[11.5px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-lime" />
                  Net profit
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-surface3" />
                  Sales
                </span>
              </div>
            </div>
            <div className="p-3.5">
              <ProfitChart data={trend} />
            </div>
          </section>
        </div>

        <section className="os-panel mt-5 overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-linesoft px-5 py-4">
            <div>
              <h2 className="display-type text-[14.5px] font-semibold text-ink">
                {isConsolidated ? "Entity performance comparison" : "Active book position"}
              </h2>
              <p className="mt-0.5 text-[12px] text-muted">
                Reports aggregate in view only; underlying accounting books stay isolated.
              </p>
            </div>
            <TrendingUp size={16} className="text-faint" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <thead className="border-b border-linesoft bg-surface2/60 font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                <tr>
                  <th className="px-6 py-3.5 font-medium">Business</th>
                  <th className="px-4 py-3.5 text-right font-medium">Monthly sales</th>
                  <th className="px-4 py-3.5 text-right font-medium">Growth</th>
                  <th className="px-4 py-3.5 text-right font-medium">Net profit</th>
                  <th className="px-4 py-3.5 text-right font-medium">Margin</th>
                  <th className="px-6 py-3.5 text-right font-medium">Receivables</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linesoft">
                {scopedBusinesses.map((business) => (
                  <tr key={business.id} className="transition-colors hover:bg-surface2/45">
                    <td className="px-6 py-4">
                      <p className="text-[13.5px] font-semibold text-ink">{business.name}</p>
                      <p className="mt-0.5 text-[12px] text-muted">{business.kind}</p>
                    </td>
                    <td className="px-4 py-4 text-right text-[13.5px] font-medium tabular text-ink">
                      {inr(business.monthlySales)}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-4 text-right text-[13px] font-medium tabular",
                        business.salesDelta >= 0 ? "text-positive" : "text-danger"
                      )}
                    >
                      <span className="inline-flex items-center gap-1">
                        {business.salesDelta >= 0 ? (
                          <ArrowUpRight size={13} />
                        ) : (
                          <ArrowDownRight size={13} />
                        )}
                        {Math.abs(business.salesDelta)}%
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right text-[13.5px] font-semibold tabular text-ink">
                      {inr(business.profit)}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="ml-auto h-1.5 w-20 overflow-hidden rounded-full bg-surface3">
                        <div
                          className="h-full rounded-full bg-lime"
                          style={{ width: `${business.profitMargin * 4}%` }}
                        />
                      </div>
                      <span className="mt-1 block font-mono text-[11px] tabular text-muted">
                        {business.profitMargin}%
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right text-[13.5px] font-medium tabular text-warning">
                      {inr(business.receivables)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <p className="mt-5 flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
          <Info size={13} className="mt-0.5 shrink-0 text-faint" />
          <span>
            Analytics use deterministic fictional data scaled to the selected business scope for demonstration.
          </span>
        </p>
      </div>
    </div>
  );
}
