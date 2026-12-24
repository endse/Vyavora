"use client";

import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Sparkles,
  TrendingUp,
  UsersRound,
  WalletCards,
} from "lucide-react";
import {
  AIInsightCard,
  BusinessKPI,
  RecommendationList,
  SectionHeader,
  StockAlert,
} from "@/components/business-components";
import { SalesChart } from "@/components/charts";
import { Badge, Button } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { businesses, products, salesTrend } from "@/data/mock";
import { compactInr, inr } from "@/lib/utils";
import type { ModuleId } from "@/types";

export function AgentOverview({
  onNavigate,
  onRunDemo,
}: {
  onNavigate: (module: ModuleId) => void;
  onRunDemo: (demo: "receivables" | "performance" | "invoice") => void;
}) {
  const { scopedBusinesses, activeBusiness, isConsolidated, visibleApprovals } = useVyavora();

  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
      cash: acc.cash + business.cash,
      lowStock: acc.lowStock + business.lowStock,
    }),
    { sales: 0, profit: 0, receivables: 0, cash: 0, lowStock: 0 }
  );

  const scale = totals.sales / businesses[0].monthlySales;
  const data = salesTrend.map((item) => ({
    ...item,
    sales: Math.round(item.sales * scale),
    purchases: Math.round(item.purchases * scale),
    profit: Math.round(item.profit * scale),
  }));

  const delta = totals.sales
    ? scopedBusinesses.reduce((sum, business) => sum + business.salesDelta * business.monthlySales, 0) /
      totals.sales
    : 0;

  const scopedProducts = products.filter((product) =>
    scopedBusinesses.some((business) => business.id === product.businessId)
  );
  const pending = visibleApprovals.filter((item) => item.status === "pending");

  return (
    <div className="relative min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-56 agent-grid opacity-35 [mask-image:linear-gradient(to_bottom,black,transparent)]" />

      <div className="relative mx-auto max-w-[1340px] p-5 md:p-6 lg:p-7">
        <div className="animate-os-enter flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="display-type text-[24px] font-semibold tracking-[-0.035em] text-ink sm:text-[26px]">
                Good morning, Arjun
              </h1>
              <Badge tone="lime">
                <Sparkles size={11} />
                Adaptive canvas
              </Badge>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              Composed from{" "}
              <span className="font-medium text-ink">
                {isConsolidated
                  ? `${scopedBusinesses.length} consolidated business reports`
                  : activeBusiness.name}
              </span>{" "}
              · Saturday, 20 June 2026
            </p>
          </div>

          <div className="os-well inline-flex items-center gap-2 self-start rounded-full px-3 py-1.5 font-mono text-[11px] text-muted sm:self-auto">
            <Boxes size={13} className="text-lime" />
            <span>5 registry components</span>
            <span className="h-1.5 w-1.5 rounded-full bg-positive" />
            <span className="text-ink">Live</span>
          </div>
        </div>

        <div className="animate-os-enter stagger-1 mt-5">
          <AIInsightCard
            title="Morning intelligence brief"
            actionLabel="Filter customer dues"
            onAction={() => onRunDemo("receivables")}
            secondaryLabel="Explain monthly performance"
            onSecondary={() => onRunDemo("performance")}
          >
            <span className="font-medium text-ink">
              Sales are {delta >= 0 ? "up" : "down"} {Math.abs(delta).toFixed(1)}% this month, generating{" "}
              {compactInr(totals.profit)} in net profit.
            </span>{" "}
            {pending.length} authorization {pending.length === 1 ? "request" : "requests"} and{" "}
            {totals.lowStock} stock alerts require review. Customer receivables stand at{" "}
            <span className="font-medium tabular text-ink">{inr(totals.receivables)}</span>—ask Vyavora to isolate accounts above ₹5,000 or prepare a payment entry.
          </AIInsightCard>
        </div>

        <section className="os-panel animate-os-enter stagger-2 mt-5 grid grid-cols-2 overflow-hidden rounded-xl lg:grid-cols-4">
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
            label="Receivables"
            value={compactInr(totals.receivables)}
            delta="4.2%"
            positive={false}
            icon={<UsersRound size={15} />}
          />
          <BusinessKPI
            label="Cash & bank"
            value={compactInr(totals.cash)}
            delta="6.8%"
            icon={<WalletCards size={15} />}
            spark
          />
        </section>

        <div className="animate-os-enter stagger-3 mt-5 grid gap-5 2xl:grid-cols-12">
          <section className="os-panel overflow-hidden rounded-xl 2xl:col-span-8">
            <SectionHeader
              title="Business momentum"
              subtitle="Sales trajectory vs purchase outflow · 7-day window"
              action={
                <Button size="sm" variant="ghost" onClick={() => onNavigate("analytics")}>
                  Full analytics
                  <ArrowRight size={13} />
                </Button>
              }
            />
            <div className="px-3 pb-2 pt-3">
              <SalesChart data={data} compact />
            </div>
            <div className="grid grid-cols-3 border-t border-linesoft bg-surface2/35">
              <div className="border-r border-linesoft px-4 py-3.5 sm:px-5">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  Peak day
                </p>
                <p className="mt-1 text-[13px] font-semibold tabular text-ink">
                  Today · {compactInr(data[data.length - 1].sales)}
                </p>
              </div>
              <div className="border-r border-linesoft px-4 py-3.5 sm:px-5">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  Daily average
                </p>
                <p className="mt-1 text-[13px] font-semibold tabular text-ink">
                  {compactInr(
                    Math.round(data.reduce((sum, item) => sum + item.sales, 0) / data.length)
                  )}
                </p>
              </div>
              <div className="px-4 py-3.5 sm:px-5">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  7D net profit
                </p>
                <p className="mt-1 text-[13px] font-semibold tabular text-positive">
                  {compactInr(data.reduce((sum, item) => sum + item.profit, 0))}
                </p>
              </div>
            </div>
          </section>

          <section className="os-panel overflow-hidden rounded-xl 2xl:col-span-4">
            <StockAlert items={scopedProducts} onReview={() => onNavigate("inventory")} />
          </section>
        </div>

        <div className="animate-os-enter stagger-4 mb-2 mt-5 grid gap-5 2xl:grid-cols-12">
          <section className="os-panel overflow-hidden rounded-xl 2xl:col-span-7">
            <SectionHeader
              title="Recommended operations"
              subtitle="Grounded in current scope · explicit confirmation required"
            />
            <RecommendationList
              onAction={(module) =>
                module === "purchases" ? onRunDemo("invoice") : onNavigate(module as ModuleId)
              }
            />
          </section>

          <section className="os-panel flex flex-col overflow-hidden rounded-xl 2xl:col-span-5">
            <SectionHeader
              title="Awaiting authorization"
              subtitle="Prepared drafts queued for owner review"
              action={<Badge tone="amber">{pending.length} pending</Badge>}
            />
            <div className="flex-1 divide-y divide-linesoft">
              {pending.slice(0, 3).map((approval) => (
                <button
                  key={approval.id}
                  onClick={() => onNavigate("approvals")}
                  className="group flex w-full items-center gap-3.5 px-5 py-4 text-left transition-colors hover:bg-surface2/50"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-warning/20 bg-warning/10 text-warning">
                    <Clock3 size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink">{approval.title}</p>
                    <p className="mt-1 truncate text-[12px] text-muted">
                      {approval.entity} ·{" "}
                      <span className="font-medium tabular text-ink">{inr(approval.amount)}</span>
                    </p>
                  </div>
                  <ChevronRight
                    size={15}
                    className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                  />
                </button>
              ))}
              {pending.length === 0 && (
                <div className="flex items-center justify-center gap-2 p-10 text-[13px] text-muted">
                  <CheckCircle2 size={16} className="text-positive" />
                  All queued approvals resolved
                </div>
              )}
            </div>
            <div className="border-t border-linesoft bg-surface2/25 p-3">
              <Button
                size="sm"
                variant="ghost"
                className="w-full justify-between"
                onClick={() => onNavigate("approvals")}
              >
                <span>Open approval centre</span>
                <ArrowRight size={13} />
              </Button>
            </div>
          </section>
        </div>

        <p className="pb-2 pt-4 text-center font-mono text-[11px] text-faint">
          Composed via Vyavora Registry · Fictional Indian business data · Zero arbitrary generated code
        </p>
      </div>
    </div>
  );
}
