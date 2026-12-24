"use client";

import {
  ArrowRight,
  Bell,
  Building2,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  FileText,
  IndianRupee,
  LayoutGrid,
  Package,
  PackagePlus,
  ReceiptText,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  WalletCards,
} from "lucide-react";
import { SalesChart } from "@/components/charts";
import { AndroidButton, AndroidIconButton, AndroidSectionTitle } from "@/components/android/android-primitives";
import type { AndroidDashboardMode, AndroidSheetRequest } from "@/components/android/types";
import { Badge, Logo } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { products, salesTrend } from "@/data/mock";
import { cn, compactInr, inr } from "@/lib/utils";

export function AndroidDashboard({
  onOpenSheet,
  onOpenTab,
  onStartVoice,
  mode,
  onModeChange,
}: {
  onOpenSheet: (request: AndroidSheetRequest) => void;
  onOpenTab: (tab: "insights" | "approvals" | "more") => void;
  onStartVoice: () => void;
  mode: AndroidDashboardMode;
  onModeChange: (mode: AndroidDashboardMode) => void;
}) {
  const {
    activeBusiness,
    scopedBusinesses,
    isConsolidated,
    visibleCustomers,
    visibleApprovals,
  } = useVyavora();

  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
      lowStock: acc.lowStock + business.lowStock,
      pending: acc.pending + business.pendingApprovals,
    }),
    { sales: 0, profit: 0, receivables: 0, lowStock: 0, pending: 0 }
  );

  const scale = totals.sales / 482650;
  const trend = salesTrend.map((item) => ({
    ...item,
    sales: Math.round(item.sales * scale),
    purchases: Math.round(item.purchases * scale),
    profit: Math.round(item.profit * scale),
  }));
  const overdue = [...visibleCustomers]
    .sort((a, b) => b.outstanding - a.outstanding)
    .slice(0, 3);
  const pending = visibleApprovals.filter((approval) => approval.status === "pending");
  const lowStock = products
    .filter(
      (product) =>
        scopedBusinesses.some((business) => business.id === product.businessId) &&
        product.stock <= product.reorderAt
    )
    .slice(0, 2);

  const orders: Record<AndroidDashboardMode, Record<string, number>> = {
    priority: { briefing: 10, kpis: 20, actions: 30, pulse: 40, customers: 50, approvals: 60, stock: 70, workspace: 80 },
    performance: { briefing: 10, pulse: 20, kpis: 30, customers: 40, approvals: 50, actions: 60, stock: 70, workspace: 80 },
    operations: { briefing: 10, actions: 20, stock: 30, kpis: 40, pulse: 50, customers: 60, approvals: 70, workspace: 80 },
  };
  const modeCopy: Record<AndroidDashboardMode, { label: string; detail: string }> = {
    priority: { label: "Priorities first", detail: "Collections and decisions are surfaced before trends." },
    performance: { label: "Performance first", detail: "Momentum and profitability lead this arrangement." },
    operations: { label: "Operations first", detail: "Counter actions and stock tasks lead this arrangement." },
  };
  const order = orders[mode];

  const quickActions = [
    {
      label: "New sale",
      icon: IndianRupee,
      tone: "bg-lime/12 text-lime",
      action: { type: "sale" } as AndroidSheetRequest,
    },
    {
      label: "Stock in",
      icon: PackagePlus,
      tone: "bg-info/12 text-info",
      action: { type: "stock" } as AndroidSheetRequest,
    },
    {
      label: "Purchase",
      icon: FileText,
      tone: "bg-warning/12 text-warning",
      action: { type: "purchase" } as AndroidSheetRequest,
    },
    {
      label: "Expense",
      icon: ReceiptText,
      tone: "bg-danger/10 text-danger",
      action: { type: "expense" } as AndroidSheetRequest,
    },
  ];

  return (
    <div className="android-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {/* Native app bar */}
      <header className="flex h-16 items-center gap-2 bg-canvas px-3">
        <div className="flex flex-1 items-center gap-2 pl-1">
          <Logo compact />
          <Badge tone="lime" className="px-2 py-1 text-[9.5px]">
            ANDROID
          </Badge>
        </div>
        <AndroidIconButton
          label="Notifications"
          className="relative"
          onClick={() => onOpenSheet({ type: "notifications" })}
        >
          <Bell size={21} />
          {pending.length > 0 && (
            <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-lime ring-2 ring-canvas" />
          )}
        </AndroidIconButton>
        <button
          aria-label="Open owner profile"
          onClick={() => onOpenSheet({ type: "settings" })}
          className="android-touch android-press flex h-11 w-11 items-center justify-center rounded-full bg-[#d7c5a5] text-[12px] font-semibold text-[#282319]"
        >
          AS
        </button>
      </header>

      <main className="flex flex-col px-4 pb-6">
        <button
          onClick={() => onOpenSheet({ type: "business" })}
          className="android-press mb-5 flex min-h-14 w-full items-center gap-3 rounded-2xl border border-linesoft bg-surface px-3.5 text-left shadow-[inset_0_1px_0_var(--specular)]"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-lime/25 bg-lime/12 text-lime">
            <Building2 size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-ink">
              {isConsolidated
                ? `${scopedBusinesses.length} business scope`
                : activeBusiness.name}
            </span>
            <span className="mt-0.5 block text-[11.5px] text-muted">
              {isConsolidated
                ? "Consolidated reporting · books isolated"
                : `${activeBusiness.kind} · ${activeBusiness.location}`}
            </span>
          </span>
          <ChevronDown size={18} className="text-muted" />
        </button>

        <section className="mb-5">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
            <span className="h-2 w-2 rounded-full bg-positive" />
            Saturday, 20 June · All books synced
          </div>
          <h1 className="display-type mt-2 text-[29px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink">
            Good morning,
            <br />
            Arjun.
          </h1>
        </section>

        <section className="mb-4" aria-label="Adaptive dashboard arrangement">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">Adaptive home</p>
            <button
              onClick={() => onOpenSheet({ type: "dashboard" })}
              className="android-touch android-press -my-1 flex items-center gap-1.5 rounded-xl px-2 text-[11.5px] font-medium text-lime"
            >
              <SlidersHorizontal size={14} />
              Customize
            </button>
          </div>
          <div className="os-well grid grid-cols-3 rounded-2xl p-1">
            {([
              ["priority", "Priority"],
              ["performance", "Performance"],
              ["operations", "Operations"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={mode === id}
                onClick={() => onModeChange(id)}
                className={cn(
                  "android-touch android-press min-h-11 rounded-xl px-1 text-[11.5px] font-semibold transition-colors",
                  mode === id ? "bg-surface2 text-lime shadow-xs" : "text-muted"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">{modeCopy[mode].detail}</p>
        </section>

        <section style={{ order: order.briefing }} className="ai-surface relative overflow-hidden rounded-3xl p-5">
          <span className="absolute inset-y-0 left-0 w-[3px] bg-lime" />
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-lime/25 bg-lime/12 text-lime">
              <Sparkles size={16} />
            </span>
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-lime">
              {modeCopy[mode].label}
            </span>
            <Badge tone="lime" className="ml-auto">
              {pending.length + lowStock.length} priorities
            </Badge>
          </div>
          <p className="mt-3.5 text-[14px] leading-[1.65] text-muted">
            {mode === "performance" ? (
              <>
                Net margin is <strong className="font-semibold text-ink">17.9%</strong> and sales are up 12.4%. Your receivables-less-payables position leads the performance queue.
              </>
            ) : mode === "operations" ? (
              <>
                Start with counter actions and {lowStock.length} visible stock alerts. {pending.length} approvals remain available in the priority queue.
              </>
            ) : (
              <>
                Sales are <strong className="font-semibold text-ink">up 12.4%</strong>. There is <span className="font-semibold tabular text-ink">{inr(totals.receivables)}</span> to collect, while {lowStock.length} stock alerts and {pending.length} approvals need a decision.
              </>
            )}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <AndroidButton
              variant="primary"
              className="px-3 text-[13px]"
              onClick={() => onOpenSheet({ type: "module", module: "customers" })}
            >
              Review dues
              <ArrowRight size={16} />
            </AndroidButton>
            <AndroidButton
              variant="secondary"
              className="px-3 text-[13px]"
              onClick={onStartVoice}
            >
              <Sparkles size={15} className="text-lime" />
              Ask Vyavora
            </AndroidButton>
          </div>
        </section>

        <section style={{ order: order.kpis }} className="mt-5 grid grid-cols-2 gap-3">
          {[
            {
              label: "Net sales · Jun",
              value: compactInr(totals.sales),
              delta: "+12.4%",
              icon: CircleDollarSign,
              onClick: () => onOpenTab("insights"),
            },
            {
              label: "Net profit",
              value: compactInr(totals.profit),
              delta: "+8.2%",
              icon: TrendingUp,
              onClick: () => onOpenTab("insights"),
            },
            {
              label: "Receivables",
              value: compactInr(totals.receivables),
              delta: `${visibleCustomers.filter((item) => item.overdue > 0).length} overdue`,
              icon: WalletCards,
              warning: true,
              onClick: () => onOpenSheet({ type: "module", module: "customers" }),
            },
            {
              label: "Low stock",
              value: String(totals.lowStock),
              delta: "Reorder now",
              icon: Package,
              warning: true,
              onClick: () => onOpenSheet({ type: "stock" }),
            },
          ].map((kpi) => (
            <button
              key={kpi.label}
              onClick={kpi.onClick}
              className="android-press rounded-2xl border border-linesoft bg-surface p-4 text-left shadow-[inset_0_1px_0_var(--specular)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-muted">{kpi.label}</span>
                <kpi.icon size={17} className={kpi.warning ? "text-warning" : "text-lime"} />
              </div>
              <p className="display-type mt-3 text-[23px] font-semibold tracking-[-0.035em] tabular text-ink">
                {kpi.value}
              </p>
              <p
                className={cn(
                  "mt-1.5 font-mono text-[11px]",
                  kpi.warning ? "text-warning" : "text-positive"
                )}
              >
                {kpi.delta}
              </p>
            </button>
          ))}
        </section>

        <section style={{ order: order.actions }} className="mt-6">
          <AndroidSectionTitle title="Quick actions" subtitle="Common counter workflows" />
          <div className="grid grid-cols-4 gap-2">
            {quickActions.map((action) => (
              <button
                key={action.label}
                onClick={() => onOpenSheet(action.action)}
                className="android-press flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-2xl border border-linesoft bg-surface px-1"
              >
                <span
                  className={cn(
                    "flex h-11 w-11 items-center justify-center rounded-2xl border border-white/5",
                    action.tone
                  )}
                >
                  <action.icon size={20} />
                </span>
                <span className="text-[11px] font-medium text-ink">{action.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section style={{ order: order.pulse }} className="mt-6 overflow-hidden rounded-3xl border border-linesoft bg-surface shadow-[inset_0_1px_0_var(--specular)]">
          <div className="flex items-center justify-between px-4 pb-1 pt-4">
            <div>
              <h2 className="display-type text-[16px] font-semibold text-ink">Business pulse</h2>
              <p className="mt-0.5 text-[11.5px] text-muted">Sales vs purchases · 7 days</p>
            </div>
            <button
              onClick={() => onOpenTab("insights")}
              className="android-touch android-press flex items-center gap-1 rounded-xl px-2 text-[12px] font-medium text-lime"
            >
              Insights
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="px-2 pb-2">
            <SalesChart data={trend} compact />
          </div>
        </section>

        <section style={{ order: order.customers }} className="mt-6">
          <AndroidSectionTitle
            title="Collect first"
            subtitle="Highest customer balances"
            action={
              <button
                onClick={() => onOpenSheet({ type: "module", module: "customers" })}
                className="android-touch android-press flex items-center gap-1 rounded-xl px-2 text-[12px] font-medium text-lime"
              >
                View all
                <ChevronRight size={15} />
              </button>
            }
          />
          <div className="overflow-hidden rounded-3xl border border-linesoft bg-surface">
            {overdue.map((customer) => (
              <button
                key={customer.id}
                onClick={() => onOpenSheet({ type: "customer", customerId: customer.id })}
                className="android-press flex min-h-[72px] w-full items-center gap-3 border-b border-linesoft px-4 text-left last:border-b-0"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-line bg-surface2 font-mono text-[11px] font-semibold text-muted">
                  {customer.initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-semibold text-ink">
                      {customer.name}
                    </span>
                    {customer.overdue > 0 && <span className="h-2 w-2 rounded-full bg-warning" />}
                  </span>
                  <span className="mt-1 block text-[11.5px] text-muted">
                    Due {customer.dueDate}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-[14px] font-semibold tabular text-ink">
                    {inr(customer.outstanding)}
                  </span>
                  {customer.overdue > 0 && (
                    <span className="mt-1 block font-mono text-[10.5px] text-warning">
                      {inr(customer.overdue)} overdue
                    </span>
                  )}
                </span>
                <ChevronRight size={16} className="text-faint" />
              </button>
            ))}
          </div>
        </section>

        <section style={{ order: order.approvals }} className="mt-6">
          <AndroidSectionTitle
            title="Needs authorization"
            subtitle="Agent-prepared drafts"
            action={
              <button
                onClick={() => onOpenTab("approvals")}
                className="android-touch android-press flex items-center gap-1 rounded-xl px-2 text-[12px] font-medium text-lime"
              >
                {pending.length} pending
                <ChevronRight size={15} />
              </button>
            }
          />
          <div className="space-y-2.5">
            {pending.slice(0, 2).map((approval) => (
              <button
                key={approval.id}
                onClick={() =>
                  approval.invoiceId
                    ? onOpenSheet({ type: "invoice", invoiceId: approval.invoiceId })
                    : onOpenTab("approvals")
                }
                className="android-press flex min-h-[76px] w-full items-center gap-3 rounded-2xl border border-linesoft bg-surface p-3.5 text-left"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-warning/25 bg-warning/10 text-warning">
                  <CheckCheck size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-ink">
                    {approval.title}
                  </span>
                  <span className="mt-1 block text-[11.5px] text-muted">
                    {approval.entity} · {approval.time}
                  </span>
                </span>
                <span className="text-[13.5px] font-semibold tabular text-ink">
                  {compactInr(approval.amount)}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section style={{ order: order.stock }} className="mt-6">
          <AndroidSectionTitle
            title="Stock watch"
            subtitle="Below reorder threshold"
            action={
              <button
                onClick={() => onOpenSheet({ type: "stock" })}
                className="android-touch android-press flex items-center gap-1 rounded-xl px-2 text-[12px] font-medium text-lime"
              >
                Manage
                <ChevronRight size={15} />
              </button>
            }
          />
          <div className="overflow-hidden rounded-3xl border border-linesoft bg-surface">
            {lowStock.map((product) => (
              <button
                key={product.id}
                onClick={() => onOpenSheet({ type: "stock" })}
                className="android-press flex min-h-[68px] w-full items-center gap-3 border-b border-linesoft px-4 text-left last:border-b-0"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-warning/20 bg-warning/10 text-warning">
                  <TriangleAlert size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-ink">
                    {product.name}
                  </span>
                  <span className="mt-0.5 block font-mono text-[10.5px] text-faint">
                    {product.sku}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-[13px] font-semibold tabular text-warning">
                    {product.stock} left
                  </span>
                  <span className="mt-0.5 block text-[10.5px] text-muted">
                    Min. {product.reorderAt}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <button
          onClick={() => onOpenSheet({ type: "module", module: "workspace" })}
          style={{ order: order.workspace }}
          className="android-press mt-6 flex min-h-[76px] w-full items-center gap-3 rounded-3xl border border-lime/25 bg-lime/[0.06] p-4 text-left"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lime text-limeink">
            <LayoutGrid size={21} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-ink">Open business workspace</span>
            <span className="mt-1 block text-[11.5px] text-muted">
              Sales, customers, inventory, purchases &amp; accounting
            </span>
          </span>
          <ChevronRight size={18} className="text-lime" />
        </button>

        <p style={{ order: order.workspace + 10 }} className="mt-6 text-center font-mono text-[10px] leading-relaxed text-faint">
          Native Android visual prototype · Simulated agent events
          <br />
          No background microphone or wake-word execution
        </p>
      </main>
    </div>
  );
}
