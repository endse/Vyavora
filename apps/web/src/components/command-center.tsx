"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Truck,
  UsersRound,
  WalletCards,
  X,
} from "lucide-react";
import { AppShell, moduleItems } from "@/layouts/app-shell";
import { ModuleView } from "@/components/module-view";
import { SalesChart } from "@/components/charts";
import {
  ApprovalCard,
  BusinessKPI,
  RecommendationList,
  SectionHeader,
  StockAlert,
} from "@/components/business-components";
import { Badge, Button } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { businesses, products, salesTrend } from "@/data/mock";
import { cn, compactInr, inr } from "@/lib/utils";
import type { ModuleId } from "@/types";

export function CommandCenter() {
  const router = useRouter();
  const {
    scopedBusinesses,
    isConsolidated,
    visibleCustomers,
    visibleApprovals,
    activeBusiness,
    setActiveInvoiceId,
  } = useVyavora();

  const [activeModule, setActiveModule] = useState<ModuleId>("overview");
  const [purchaseInvoiceId, setPurchaseInvoiceId] = useState<string | undefined>();
  const [purchaseRequest, setPurchaseRequest] = useState(0);
  const [range, setRange] = useState<"weekly" | "monthly">("weekly");
  const [customize, setCustomize] = useState(false);
  const [compact, setCompact] = useState(false);
  const [sections, setSections] = useState({
    briefing: true,
    inventory: true,
    recommendations: true,
    approvals: true,
  });
  const [briefingDone, setBriefingDone] = useState<string[]>([]);

  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
      payables: acc.payables + business.payables,
      lowStock: acc.lowStock + business.lowStock,
      cash: acc.cash + business.cash,
    }),
    { sales: 0, profit: 0, receivables: 0, payables: 0, lowStock: 0, cash: 0 }
  );

  const delta = totals.sales
    ? scopedBusinesses.reduce((sum, business) => sum + business.salesDelta * business.monthlySales, 0) /
      totals.sales
    : 0;

  const scale = totals.sales / businesses[0].monthlySales;
  const weeklyData = salesTrend.map((item) => ({
    ...item,
    sales: Math.round(item.sales * scale),
    purchases: Math.round(item.purchases * scale),
    profit: Math.round(item.profit * scale),
  }));

  const monthlyData = Array.from({ length: 6 }, (_, index) => ({
    label: ["Jan", "Feb", "Mar", "Apr", "May", "Jun"][index],
    sales: Math.round(totals.sales * [0.64, 0.72, 0.81, 0.78, 0.89, 1][index]),
    purchases: Math.round(totals.sales * 0.62 * [0.67, 0.72, 0.8, 0.76, 0.85, 1][index]),
    profit: Math.round(totals.profit * [0.6, 0.7, 0.8, 0.74, 0.9, 1][index]),
  }));

  const scopedProducts = products.filter((product) =>
    scopedBusinesses.some((business) => business.id === product.businessId)
  );
  const customers = [...visibleCustomers]
    .sort((a, b) => b.outstanding - a.outstanding)
    .slice(0, 5);
  const pending = visibleApprovals.filter((item) => item.status === "pending");

  const navigate = (module: ModuleId) => {
    if (module === "workspace") router.push("/workspace");
    else {
      if (module !== "purchases") setPurchaseInvoiceId(undefined);
      setActiveModule(module);
      window.scrollTo({ top: 0 });
    }
  };

  const openInvoice = (invoiceId: string) => {
    setPurchaseInvoiceId(invoiceId);
    setPurchaseRequest((request) => request + 1);
    setActiveInvoiceId(invoiceId);
    setActiveModule("purchases");
    window.scrollTo({ top: 0 });
  };

  return (
    <AppShell navigation={false} activeModule={activeModule} onModuleChange={navigate}>
      {activeModule !== "overview" ? (
        <div className="flex min-h-0 flex-1 flex-col bg-canvas">
          <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-linesoft bg-surface px-4 sm:px-6">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setActiveModule("overview")}
              className="gap-1.5"
            >
              <ArrowLeft size={14} />
              Command Center
            </Button>
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
              {moduleItems
                .filter((item) =>
                  ["sales", "customers", "inventory", "purchases", "analytics", "approvals"].includes(
                    item.id
                  )
                )
                .map((item) => (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                      activeModule === item.id
                        ? "bg-lime/12 text-lime"
                        : "text-muted hover:bg-surface2 hover:text-ink"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
            </div>
          </div>
          <ModuleView
            key={activeModule === "purchases" ? `purchases-${purchaseInvoiceId ?? "current"}-${purchaseRequest}` : activeModule}
            module={activeModule}
            onModuleChange={navigate}
            initialPurchaseTab="invoice"
            initialInvoiceId={purchaseInvoiceId}
          />
        </div>
      ) : (
        <main className="relative min-h-0 flex-1 overflow-auto bg-canvas">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-60 agent-grid opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent)]" />

          <div
            className={cn(
              "relative mx-auto max-w-[1540px]",
              compact ? "p-4 md:p-5" : "p-5 md:p-7"
            )}
          >
            <div className="animate-os-enter flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="mb-2 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-lime">
                  <Sparkles size={12} />
                  <span>Adaptive Business Command Center</span>
                </div>
                <h1 className="display-type text-[28px] font-semibold tracking-[-0.04em] text-ink sm:text-[32px]">
                  Good morning, Arjun.
                </h1>
                <p className="mt-1.5 text-[13.5px] text-muted">
                  Saturday, 20 June · Live operating state{" "}
                  {isConsolidated ? (
                    <span>across your selected books</span>
                  ) : (
                    <span>
                      for <strong className="font-medium text-ink">{activeBusiness.name}</strong>
                    </span>
                  )}
                  .
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  size="sm"
                  variant={customize ? "primary" : "secondary"}
                  onClick={() => setCustomize(!customize)}
                >
                  <SlidersHorizontal size={14} />
                  Customize deck
                </Button>
                <Button size="sm" variant="primary" onClick={() => router.push("/voice")}>
                  <Sparkles size={14} />
                  Ask Vyavora
                </Button>
              </div>
            </div>

            {isConsolidated && (
              <div className="os-well animate-os-enter mt-5 flex items-center gap-3 rounded-xl border-info/25 bg-info/[0.06] px-4 py-3 text-[12.5px] text-muted">
                <BarChart3 size={15} className="shrink-0 text-info" />
                <span>
                  <strong className="font-semibold text-ink">Consolidated scope:</strong>{" "}
                  {scopedBusinesses.map((business) => business.name).join(" · ")}. Reporting figures are combined; underlying accounting books stay isolated.
                </span>
              </div>
            )}

            {customize && (
              <section className="os-elevated animate-slide-up mt-5 rounded-xl border-lime/30 p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="display-type text-[14.5px] font-semibold text-ink">
                      Configure Command Deck
                    </h2>
                    <p className="mt-0.5 text-[12px] text-muted">
                      Toggle active intelligence modules and information density for this session.
                    </p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => setCustomize(false)}
                    aria-label="Close customization"
                  >
                    <X size={16} />
                  </Button>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {(
                    [
                      { key: "briefing", label: "Daily AI briefing" },
                      { key: "inventory", label: "Inventory alerts" },
                      { key: "recommendations", label: "Recommendations" },
                      { key: "approvals", label: "Pending approvals" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      onClick={() =>
                        setSections((current) => ({
                          ...current,
                          [item.key]: !current[item.key],
                        }))
                      }
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px] font-medium transition-colors",
                        sections[item.key]
                          ? "border-lime/35 bg-lime/[0.09] text-lime"
                          : "border-line bg-surface2/50 text-muted"
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-4 w-4 items-center justify-center rounded border",
                          sections[item.key]
                            ? "border-lime bg-lime text-limeink"
                            : "border-line"
                        )}
                      >
                        {sections[item.key] && <Check size={10} strokeWidth={2.5} />}
                      </span>
                      {item.label}
                    </button>
                  ))}

                  <button
                    onClick={() => setCompact(!compact)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-[12px] font-medium transition-colors",
                      compact
                        ? "border-lime/35 bg-lime/[0.09] text-lime"
                        : "border-line bg-surface2/50 text-muted"
                    )}
                  >
                    {compact ? "Switch to comfortable spacing" : "Switch to compact density"}
                  </button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => {
                      setSections({
                        briefing: true,
                        inventory: true,
                        recommendations: true,
                        approvals: true,
                      });
                      setCompact(false);
                    }}
                  >
                    <RotateCcw size={13} />
                    Reset defaults
                  </Button>
                </div>
              </section>
            )}

            {sections.briefing && (
              <section className="ai-surface animate-os-enter stagger-1 relative mt-5 overflow-hidden rounded-2xl">
                <span className="absolute bottom-0 left-0 top-0 w-[3px] bg-lime" />
                <div className="grid lg:grid-cols-[1.3fr_1fr]">
                  <div className="p-5 sm:p-6">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime">
                        <Sparkles size={15} />
                      </span>
                      <h2 className="display-type text-[15px] font-semibold text-ink">
                        Daily AI executive briefing
                      </h2>
                      <Badge tone="lime">Synthesized now</Badge>
                    </div>

                    <p className="mt-4 max-w-2xl text-[14px] leading-[1.72] text-muted">
                      <span className="font-semibold text-ink">
                        Sales are {delta >= 0 ? "up" : "down"} {Math.abs(delta).toFixed(1)}% this month.
                      </span>{" "}
                      You hold{" "}
                      <span className="font-medium tabular text-ink">{inr(totals.receivables)}</span>{" "}
                      in customer receivables, {pending.length} items awaiting authorization, and{" "}
                      {totals.lowStock} low-stock SKUs.{" "}
                      {customers.filter((customer) => customer.overdue > 0).length} visible accounts are past due and prioritized for collection follow-up today.
                    </p>

                    <div className="mt-5 flex flex-wrap gap-2.5">
                      <Button size="sm" variant="primary" onClick={() => navigate("customers")}>
                        Review receivables
                        <ArrowRight size={13} />
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => router.push("/workspace")}
                      >
                        Open in Agent Workspace
                        <Sparkles size={13} className="text-lime" />
                      </Button>
                    </div>
                  </div>

                  <div className="border-t border-linesoft bg-surface2/35 p-5 sm:p-6 lg:border-l lg:border-t-0">
                    <div className="flex items-center justify-between">
                      <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">
                        Priority Queue
                      </p>
                      <span className="font-mono text-[10.5px] tabular text-muted">
                        {briefingDone.length}/3 reviewed
                      </span>
                    </div>

                    <div className="mt-3 space-y-2">
                      {[
                        {
                          id: "collections",
                          label: "Follow up on overdue customer balances",
                          module: "customers" as ModuleId,
                        },
                        {
                          id: "stock",
                          label: "Inspect low-stock items and PO draft",
                          module: "inventory" as ModuleId,
                        },
                        {
                          id: "invoice",
                          label: "Resolve supplier invoice rate discrepancy",
                          module: "purchases" as ModuleId,
                        },
                      ].map((item) => {
                        const done = briefingDone.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            onClick={() => {
                              setBriefingDone((current) =>
                                current.includes(item.id)
                                  ? current.filter((id) => id !== item.id)
                                  : [...current, item.id]
                              );
                              if (item.id === "invoice") openInvoice("inv-krishna-88");
                              else navigate(item.module);
                            }}
                            className="group flex w-full items-center gap-3 rounded-lg border border-transparent bg-surface/65 px-3 py-2.5 text-left transition-all hover:border-line hover:bg-surface"
                          >
                            <span
                              className={cn(
                                "flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition-colors",
                                done
                                  ? "border-positive bg-positive text-canvas"
                                  : "border-line text-transparent group-hover:border-lime"
                              )}
                            >
                              <Check size={10} strokeWidth={2.5} />
                            </span>
                            <span
                              className={cn(
                                "flex-1 text-[12.5px] leading-snug",
                                done ? "text-faint line-through" : "font-medium text-ink"
                              )}
                            >
                              {item.label}
                            </span>
                            <ChevronRight
                              size={14}
                              className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-lime"
                            />
                          </button>
                        );
                      })}
                    </div>

                    <button
                      onClick={() =>
                        setBriefingDone(
                          briefingDone.length === 3 ? [] : ["collections", "stock", "invoice"]
                        )
                      }
                      className="mt-3.5 text-[11.5px] font-medium text-lime hover:underline"
                    >
                      {briefingDone.length === 3 ? "Reset priority queue" : "Mark all as reviewed"}
                    </button>
                  </div>
                </div>
              </section>
            )}

            <section className="os-panel animate-os-enter stagger-2 mt-5 grid grid-cols-2 overflow-hidden rounded-xl xl:grid-cols-4">
              <BusinessKPI
                label="Net sales · June"
                value={compactInr(totals.sales)}
                delta={`${Math.abs(delta).toFixed(1)}%`}
                positive={delta >= 0}
                icon={<CircleDollarSign size={16} />}
                spark
              />
              <BusinessKPI
                label="Net profit"
                value={compactInr(totals.profit)}
                delta="8.2%"
                icon={<TrendingUp size={16} />}
                spark
              />
              <BusinessKPI
                label="Customer receivables"
                value={compactInr(totals.receivables)}
                delta="4.2%"
                positive={false}
                icon={<UsersRound size={16} />}
              />
              <BusinessKPI
                label="Cash & bank"
                value={compactInr(totals.cash)}
                delta="6.8%"
                icon={<WalletCards size={16} />}
                spark
              />
            </section>

            <div
              className={cn(
                "animate-os-enter stagger-3 mt-5 grid gap-5 xl:grid-cols-12",
                compact && "mt-3.5 gap-3.5"
              )}
            >
              <section
                className={cn(
                  "os-panel overflow-hidden rounded-xl",
                  sections.inventory ? "xl:col-span-8" : "xl:col-span-12"
                )}
              >
                <div className="flex flex-col gap-3 border-b border-linesoft px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="display-type text-[14.5px] font-semibold text-ink">
                      Sales &amp; purchase trajectory
                    </h2>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {isConsolidated ? "Consolidated scope" : activeBusiness.name} · INR telemetry
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="hidden gap-4 text-[11.5px] text-muted sm:flex">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-lime" />
                        Sales
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-muted" />
                        Purchases
                      </span>
                    </div>

                    <div className="os-well flex rounded-lg p-1">
                      {(["weekly", "monthly"] as const).map((item) => (
                        <button
                          key={item}
                          onClick={() => setRange(item)}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                            range === item
                              ? "bg-surface2 text-ink shadow-xs"
                              : "text-muted hover:text-ink"
                          )}
                        >
                          {item === "weekly" ? "7 days" : "6 months"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className={cn("px-3", compact ? "py-1.5" : "py-3.5")}>
                  <SalesChart
                    mode={range}
                    compact={compact}
                    data={range === "weekly" ? weeklyData : monthlyData}
                  />
                </div>
              </section>

              {sections.inventory && (
                <section className="os-panel overflow-hidden rounded-xl xl:col-span-4">
                  <StockAlert items={scopedProducts} onReview={() => navigate("inventory")} />
                </section>
              )}
            </div>

            <div
              className={cn(
                "animate-os-enter stagger-4 mt-5 grid gap-5 xl:grid-cols-12",
                compact && "mt-3.5 gap-3.5"
              )}
            >
              <section className="os-panel flex flex-col overflow-hidden rounded-xl xl:col-span-7">
                <SectionHeader
                  title="Customer receivables"
                  subtitle="Highest open balances in active scope"
                  action={
                    <Button size="sm" variant="ghost" onClick={() => navigate("customers")}>
                      Open ledger
                      <ArrowRight size={13} />
                    </Button>
                  }
                />

                <div className="flex-1 divide-y divide-linesoft">
                  {customers.map((customer) => (
                    <button
                      key={customer.id}
                      onClick={() => navigate("customers")}
                      className="group flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition-colors hover:bg-surface2/50"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface2 font-mono text-[11px] font-semibold text-muted">
                        {customer.initials}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-[13.5px] font-medium text-ink">
                          {customer.name}
                          {customer.overdue > 0 && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                          )}
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-muted">
                          {businesses.find((business) => business.id === customer.businessId)
                            ?.shortName}{" "}
                          · Due {customer.dueDate}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[13.5px] font-semibold tabular text-ink">
                          {inr(customer.outstanding)}
                        </p>
                        {customer.overdue > 0 ? (
                          <p className="mt-0.5 font-mono text-[11px] text-warning">
                            {inr(customer.overdue)} overdue
                          </p>
                        ) : (
                          <p className="mt-0.5 font-mono text-[11px] text-positive">Current</p>
                        )}
                      </div>
                      <ChevronRight
                        size={14}
                        className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                      />
                    </button>
                  ))}
                  {customers.length === 0 && (
                    <p className="p-8 text-center text-[13px] text-muted">
                      No customer accounts in this scope.
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-linesoft bg-surface2/35 px-5 py-3 text-[12px]">
                  <span className="text-muted">Displayed account subtotal</span>
                  <span className="font-semibold tabular text-ink">
                    {inr(customers.reduce((sum, customer) => sum + customer.outstanding, 0))}
                  </span>
                </div>
              </section>

              <section className="os-panel flex flex-col overflow-hidden rounded-xl xl:col-span-5">
                <SectionHeader
                  title="Supplier & purchase activity"
                  subtitle="Payables, document checks, and inbound orders"
                  action={<Truck size={16} className="text-faint" />}
                />

                <div className="flex-1 divide-y divide-linesoft">
                  {scopedBusinesses.some((business) => business.id === "sharma") ? (
                    [
                      {
                        title: "Krishna Trading Co.",
                        detail: "Invoice KTC/0884 · 3 bill files · discrepancy flagged",
                        invoiceId: "inv-krishna-88",
                        amount: 18342,
                        tone: "amber" as const,
                        label: "Needs review",
                      },
                      {
                        title: "North Star FMCG",
                        detail: "Invoice NSF/2210 · 3 bill files · payment draft staged",
                        invoiceId: "inv-northstar-2210",
                        amount: 24800,
                        tone: "blue" as const,
                        label: "Approval pending",
                      },
                      {
                        title: "Punjab Grain House",
                        detail: "Invoice PGH/0118 · 2 bill files · delivery expected tomorrow",
                        invoiceId: "inv-punjab-0118",
                        amount: 32400,
                        tone: "green" as const,
                        label: "In transit",
                      },
                    ].map((item) => (
                      <button
                        key={item.title}
                        onClick={() => openInvoice(item.invoiceId)}
                        className="group flex w-full items-center gap-3.5 px-5 py-4 text-left transition-colors hover:bg-surface2/50"
                      >
                        <span
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                            item.tone === "amber"
                              ? "border-warning/20 bg-warning/10 text-warning"
                              : item.tone === "blue"
                                ? "border-info/20 bg-info/10 text-info"
                                : "border-positive/20 bg-positive/10 text-positive"
                          )}
                        >
                          <Truck size={15} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-ink">
                            {item.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11.5px] text-muted">{item.detail}</p>
                          <Badge tone={item.tone} className="mt-2">
                            {item.label}
                          </Badge>
                        </div>
                        <div className="text-right">
                          <p className="text-[13.5px] font-semibold tabular text-ink">
                            {inr(item.amount)}
                          </p>
                          <ChevronRight
                            size={14}
                            className="ml-auto mt-3 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                          />
                        </div>
                      </button>
                    ))
                  ) : (
                    <p className="p-8 text-center text-[12.5px] text-muted">
                      No supplier demo activity in this book.
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-linesoft bg-surface2/35 px-5 py-3 text-[12px]">
                  <span className="text-muted">Total supplier payables</span>
                  <span className="font-semibold tabular text-warning">
                    {inr(totals.payables)}
                  </span>
                </div>
              </section>
            </div>

            {(sections.recommendations || sections.approvals) && (
              <div
                className={cn(
                  "mb-2 mt-5 grid gap-5 xl:grid-cols-12",
                  compact && "mt-3.5 gap-3.5"
                )}
              >
                {sections.recommendations && (
                  <section
                    className={cn(
                      "os-panel overflow-hidden rounded-xl",
                      sections.approvals ? "xl:col-span-7" : "xl:col-span-12"
                    )}
                  >
                    <SectionHeader
                      title="Recommended next actions"
                      subtitle="Explainable guidance · always under owner authorization"
                      action={
                        <Badge tone="lime">
                          <Sparkles size={10} />3 insights
                        </Badge>
                      }
                    />
                    <RecommendationList
                      onAction={(module) =>
                        module === "purchases"
                          ? openInvoice("inv-krishna-88")
                          : navigate(module as ModuleId)
                      }
                    />
                  </section>
                )}

                {sections.approvals && (
                  <section
                    className={cn(
                      "os-panel overflow-hidden rounded-xl",
                      sections.recommendations ? "xl:col-span-5" : "xl:col-span-12"
                    )}
                  >
                    <SectionHeader
                      title="Pending approvals"
                      subtitle="Explicit authorization required before posting"
                      action={
                        <Button size="sm" variant="ghost" onClick={() => navigate("approvals")}>
                          View all
                          <ArrowRight size={13} />
                        </Button>
                      }
                    />
                    {pending.slice(0, 2).map((approval) => (
                      <ApprovalCard
                        key={approval.id}
                        approval={approval}
                        onOpen={() => navigate("approvals")}
                      />
                    ))}
                    {pending.length === 0 && (
                      <div className="flex flex-col items-center p-10 text-center">
                        <CheckCircle2 size={24} className="text-positive" />
                        <p className="mt-3 text-[13.5px] font-medium text-ink">All caught up</p>
                        <p className="mt-1 text-[12px] text-muted">
                          No pending approvals in this scope.
                        </p>
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}

            <footer className="flex flex-col gap-2 py-6 font-mono text-[11px] text-faint sm:flex-row sm:items-center sm:justify-between">
              <span>Vyavora Command Center · Concept 01</span>
              <span>Fictional data · Local prototype state · Zero real transactions</span>
            </footer>
          </div>
        </main>
      )}
    </AppShell>
  );
}
