"use client";

import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  FileText,
  Lightbulb,
  PackageOpen,
  Sparkles,
  X,
} from "lucide-react";
import { Badge, Button, EmptyState, Modal } from "@/components/ui";
import { InvoiceReview } from "@/components/invoice-review";
import { ExpenseChart, MiniSparkline } from "@/components/charts";
import { cn, compactInr, inr } from "@/lib/utils";
import { useVyavora } from "@/components/vyavora-provider";
import type { Approval, Business, Product } from "@/types";

export function BusinessKPI({
  label,
  value,
  delta,
  deltaLabel = "vs last month",
  icon,
  positive = true,
  spark = false,
}: {
  label: string;
  value: string;
  delta?: string;
  deltaLabel?: string;
  icon?: ReactNode;
  positive?: boolean;
  spark?: boolean;
}) {
  return (
    <div className="group relative min-w-0 border-b border-linesoft px-5 py-5 transition-colors duration-200 hover:bg-surface2/35 odd:border-r lg:border-b-0 lg:border-r lg:last:border-r-0 sm:px-6">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12.5px] font-medium text-muted">{label}</span>
        {icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-faint transition-all duration-200 group-hover:border-lime/20 group-hover:bg-lime/10 group-hover:text-lime">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <span className="display-type truncate text-[26px] font-semibold leading-none tracking-[-0.038em] tabular text-ink sm:text-[28px]">
          {value}
        </span>
        {spark && <MiniSparkline positive={positive} />}
      </div>
      {delta && (
        <div className="mt-3 flex items-center gap-2 text-[11.5px]">
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium tabular",
              positive ? "bg-positive/10 text-positive" : "bg-danger/10 text-danger"
            )}
          >
            {positive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {delta}
          </span>
          <span className="truncate text-faint">{deltaLabel}</span>
        </div>
      )}
    </div>
  );
}

export function AIInsightCard({
  title,
  children,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  compact = false,
}: {
  title: string;
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  compact?: boolean;
}) {
  return (
    <section
      className={cn(
        "ai-surface relative overflow-hidden",
        compact ? "rounded-xl p-4 sm:p-5" : "rounded-xl p-5 sm:p-6"
      )}
    >
      <span className="absolute bottom-0 left-0 top-0 w-[2.5px] bg-limefill" />
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
          <Sparkles size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="display-type text-[14px] font-semibold tracking-[-0.015em] text-ink">
              {title}
            </h3>
            <span className="rounded border border-lime/25 bg-lime/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-[0.08em] text-lime">
              VYAVORA AI
            </span>
          </div>
          <div className="mt-2.5 max-w-4xl text-[13.5px] leading-[1.68] text-muted">{children}</div>
          {(actionLabel || secondaryLabel) && (
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {actionLabel && (
                <Button size="sm" variant="primary" onClick={onAction}>
                  {actionLabel}
                  <ArrowRight size={13} />
                </Button>
              )}
              {secondaryLabel && (
                <Button size="sm" variant="secondary" onClick={onSecondary}>
                  {secondaryLabel}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function StockAlert({ items, onReview }: { items: Product[]; onReview?: () => void }) {
  const low = items.filter((item) => item.stock <= item.reorderAt).slice(0, 4);
  return (
    <section className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-linesoft px-5 py-4">
        <div>
          <h3 className="display-type text-[14px] font-semibold tracking-[-0.015em] text-ink">
            Inventory attention
          </h3>
          <p className="mt-0.5 text-[12px] text-muted">Items at or below reorder threshold</p>
        </div>
        <Badge tone="amber" dot>
          {low.length} alerts
        </Badge>
      </div>
      {low.length ? (
        <div className="flex-1 divide-y divide-linesoft">
          {low.map((item) => {
            const critical = item.stock < item.reorderAt / 2;
            const ratio = Math.min(100, Math.round((item.stock / Math.max(1, item.reorderAt)) * 100));
            return (
              <div
                key={item.id}
                className="flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-surface2/45"
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    critical
                      ? "border-danger/20 bg-danger/10 text-danger"
                      : "border-warning/20 bg-warning/10 text-warning"
                  )}
                >
                  <PackageOpen size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">{item.name}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="font-mono text-[10.5px] text-faint">{item.sku}</span>
                    <span className="text-line">·</span>
                    <span className="truncate text-[11.5px] text-muted">{item.supplier}</span>
                  </div>
                </div>
                <div className="w-22 shrink-0 text-right">
                  <p
                    className={cn(
                      "text-[12.5px] font-semibold tabular",
                      critical ? "text-danger" : "text-warning"
                    )}
                  >
                    {item.stock} left
                  </p>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface3">
                    <div
                      className={cn("h-full rounded-full", critical ? "bg-danger" : "bg-warning")}
                      style={{ width: `${ratio}%` }}
                    />
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-faint">Min {item.reorderAt}</p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="Stock levels look healthy"
          detail="No items are below their reorder level."
        />
      )}
      {onReview && (
        <div className="border-t border-linesoft bg-surface2/25 p-3">
          <Button variant="ghost" size="sm" className="w-full justify-between" onClick={onReview}>
            <span>Inspect inventory ledger</span>
            <ChevronRight size={14} />
          </Button>
        </div>
      )}
    </section>
  );
}

export function ExpenseSummary({ onDetails }: { onDetails?: () => void }) {
  const { expenseData } = useVyavora();
  const total = expenseData.reduce((sum, item) => sum + item.value, 0);
  return (
    <section>
      <div className="flex items-center justify-between border-b border-linesoft px-5 py-4">
        <div>
          <h3 className="display-type text-[14px] font-semibold tracking-[-0.015em] text-ink">
            Expense breakdown
          </h3>
          <p className="mt-0.5 text-[12px] text-muted">June 2026 · prototype allocation</p>
        </div>
        {onDetails && (
          <Button size="sm" variant="ghost" onClick={onDetails}>
            Details
            <ArrowRight size={12} />
          </Button>
        )}
      </div>
      <div className="grid items-center gap-4 p-5 sm:grid-cols-[180px_1fr]">
        <ExpenseChart />
        <div className="space-y-3">
          {expenseData.slice(0, 4).map((item) => {
            const share = Math.round((item.value / Math.max(1, total)) * 100);
            return (
              <div key={item.name} className="space-y-1.5">
                <div className="flex items-center gap-2 text-[12px]">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />
                  <span className="min-w-0 flex-1 truncate text-muted">{item.name}</span>
                  <span className="font-mono text-[11px] text-faint">{share}%</span>
                  <span className="font-semibold tabular text-ink">{compactInr(item.value)}</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-surface2">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${share}%`, background: item.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function ApprovalCard({
  approval,
  onOpen,
}: {
  approval: Approval;
  onOpen?: (approval: Approval) => void;
}) {
  const { resolveApproval, invoices } = useVyavora();
  const [confirming, setConfirming] = useState<"approved" | "rejected" | null>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const pending = approval.status === "pending";
  const linkedInvoice = approval.invoiceId
    ? invoices.find((invoice) => invoice.id === approval.invoiceId)
    : undefined;

  return (
    <article className="border-b border-linesoft p-5 transition-colors hover:bg-surface2/25 last:border-b-0 sm:p-6">
      <div className="flex items-start gap-3.5">
        <span
          className={cn(
            "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
            pending
              ? "border-warning/25 bg-warning/10 text-warning"
              : approval.status === "approved"
                ? "border-positive/25 bg-positive/10 text-positive"
                : "border-danger/25 bg-danger/10 text-danger"
          )}
        >
          {pending ? (
            <Clock3 size={16} />
          ) : approval.status === "approved" ? (
            <CheckCircle2 size={16} />
          ) : (
            <X size={16} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                pending ? "amber" : approval.status === "approved" ? "green" : "red"
              }
            >
              {approval.type}
            </Badge>
            <span className="font-mono text-[11px] text-faint">{approval.requestedBy}</span>
            <span className="text-line">·</span>
            <span className="text-[11.5px] text-faint">{approval.time}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[14px] font-semibold leading-snug text-ink">{approval.title}</h3>
            <span className="display-type text-[15px] font-semibold tabular text-ink">
              {inr(approval.amount)}
            </span>
          </div>
          <p className="mt-1 text-[12.5px] text-muted">{approval.entity}</p>
        </div>
      </div>
      <p className="mt-3 pl-12.5 text-[12.5px] leading-relaxed text-muted">{approval.detail}</p>

      {pending ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 pl-12.5">
          <Button size="sm" variant="primary" onClick={() => setConfirming("approved")}>
            <Check size={13} />
            Approve
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setConfirming("rejected")}>
            Reject
          </Button>
          {linkedInvoice && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setInvoiceOpen(true)}
            >
              <FileText size={13} />
              Open invoice · {linkedInvoice.attachments?.length ?? 0} files
            </Button>
          )}
          {onOpen && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => onOpen(approval)}
            >
              Inspect context
              <ChevronRight size={13} />
            </Button>
          )}
        </div>
      ) : (
        <p className="mt-3 pl-12.5 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
          Status: {approval.status} in prototype
        </p>
      )}

      <Modal
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title={`${confirming === "approved" ? "Approve" : "Reject"} prototype item`}
      >
        <div className="p-5 sm:p-6">
          <div className="os-well rounded-xl p-4">
            <p className="text-[14px] font-semibold text-ink">{approval.title}</p>
            <p className="mt-1.5 text-[12.5px] text-muted">
              {approval.entity} · <span className="font-semibold tabular text-ink">{inr(approval.amount)}</span>
            </p>
          </div>
          <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
            This records your decision in local demo state only. It does not post accounting entries, pay a supplier, or contact an external service.
          </p>
          <div className="mt-6 flex justify-end gap-2.5">
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              variant={confirming === "rejected" ? "danger" : "primary"}
              onClick={() => {
                if (confirming) resolveApproval(approval.id, confirming);
                setConfirming(null);
              }}
            >
              {confirming === "approved" ? "Confirm approval" : "Confirm rejection"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={invoiceOpen}
        onClose={() => setInvoiceOpen(false)}
        title={
          linkedInvoice
            ? `${linkedInvoice.number} · ${linkedInvoice.attachments?.length ?? 0} bill files`
            : "Invoice"
        }
        width="max-w-7xl"
      >
        {linkedInvoice && <InvoiceReview invoice={linkedInvoice} />}
      </Modal>
    </article>
  );
}

export function RecommendationList({ onAction }: { onAction: (module: string) => void }) {
  const { visibleCustomers, scopedBusinesses, products } = useVyavora();
  const overdue = visibleCustomers.reduce((sum, customer) => sum + customer.overdue, 0);
  const overdueCount = visibleCustomers.filter((customer) => customer.overdue > 0).length;
  const scopedIds = scopedBusinesses.map((business) => business.id);
  const lowStock = products.filter(
    (product) => scopedIds.includes(product.businessId) && product.stock <= product.reorderAt
  );
  const sales = scopedBusinesses.reduce((sum, business) => sum + business.monthlySales, 0);
  const profit = scopedBusinesses.reduce((sum, business) => sum + business.profit, 0);
  const delta = sales
    ? scopedBusinesses.reduce((sum, business) => sum + business.salesDelta * business.monthlySales, 0) / sales
    : 0;

  const recommendations = [
    {
      icon: CircleDollarSign,
      title: overdue > 0 ? `Follow up on ${inr(overdue)} overdue` : "No visible overdue balances",
      detail: `${overdueCount} customer ${overdueCount === 1 ? "account is" : "accounts are"} past due in this scope.`,
      action: "View receivables",
      module: "customers",
      tone: "border-warning/20 bg-warning/10 text-warning",
    },
    {
      icon: PackageOpen,
      title: lowStock[0] ? `Reorder ${lowStock[0].name}` : "Stock levels are healthy",
      detail: lowStock[0]
        ? `${lowStock[0].stock} ${lowStock[0].unit} remaining · reorder threshold ${lowStock[0].reorderAt}.`
        : "No scoped products are below their reorder level.",
      action: lowStock[0] ? "Prepare PO draft" : "Review inventory",
      module: lowStock[0] ? "purchases" : "inventory",
      tone: "border-info/20 bg-info/10 text-info",
    },
    {
      icon: Lightbulb,
      title: `Sales are ${delta >= 0 ? "up" : "down"} ${Math.abs(delta).toFixed(1)}% this month`,
      detail: `Scoped net profit is ${inr(profit)} · ${(sales ? (profit / sales) * 100 : 0).toFixed(1)}% net margin.`,
      action: "Explain performance",
      module: "analytics",
      tone: "border-lime/25 bg-lime/10 text-lime",
    },
  ];

  return (
    <div className="divide-y divide-linesoft">
      {recommendations.map((item) => (
        <button
          key={item.title}
          onClick={() => onAction(item.module)}
          className="group flex w-full items-start gap-3.5 px-5 py-4 text-left transition-colors duration-150 hover:bg-surface2/50"
        >
          <span
            className={cn(
              "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
              item.tone
            )}
          >
            <item.icon size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-medium text-ink">{item.title}</span>
            <span className="mt-1 block text-[12px] leading-relaxed text-muted">{item.detail}</span>
            <span className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-lime">
              {item.action}
              <ArrowRight
                size={12}
                className="transition-transform duration-200 group-hover:translate-x-1"
              />
            </span>
          </span>
          <ChevronRight
            size={15}
            className="mt-1 shrink-0 text-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ink"
          />
        </button>
      ))}
    </div>
  );
}

export function BusinessStatus({
  business,
  consolidated = false,
}: {
  business?: Business;
  consolidated?: boolean;
}) {
  const { scopedBusinesses } = useVyavora();
  const sales = consolidated
    ? scopedBusinesses.reduce((sum, item) => sum + item.monthlySales, 0)
    : (business?.monthlySales ?? 0);

  return (
    <div className="os-well inline-flex h-8 items-center gap-2 rounded-full px-3 text-[11.5px] text-muted">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-positive opacity-35" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-positive" />
      </span>
      <span>Books synced</span>
      <span className="text-line">·</span>
      <span className="font-mono text-[11px] font-medium tabular text-ink">
        {compactInr(sales)} Jun
      </span>
    </div>
  );
}

export function AgentNotice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-line bg-surface2/70 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
      <Bot size={15} className="mt-0.5 shrink-0 text-lime" />
      <div>{children}</div>
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linesoft px-5 py-4">
      <div>
        <h2 className="display-type text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-[12px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ retry }: { retry: () => void }) {
  return (
    <EmptyState
      icon={<AlertTriangle size={20} />}
      title="This view couldn’t be loaded"
      detail="The simulated component provider returned an error. Your business data is unchanged."
      action={
        <Button size="sm" onClick={retry}>
          Try again
        </Button>
      }
    />
  );
}
