"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Download,
  FileText,
  Filter,
  IndianRupee,
  Search,
  Sparkles,
  UserRound,
  WalletCards,
  X,
} from "lucide-react";
import { Badge, Button, EmptyState, IconButton, Modal } from "@/components/ui";
import { SaleDetail } from "@/components/sales/sale-detail";
import { useVyavora } from "@/components/vyavora-provider";
import { apiRequest } from "@/lib/api-client";
import { cn, inr } from "@/lib/utils";
import type { Customer } from "@/types";

export function CustomerLedger({
  customers: suppliedCustomers,
  onSelect,
  onPayment,
  initialMinOutstanding = 0,
  compact = false,
  title = "Customer receivables",
}: {
  customers?: Customer[];
  onSelect?: (customer: Customer) => void;
  onPayment?: (customer: Customer) => void;
  initialMinOutstanding?: number;
  compact?: boolean;
  title?: string;
}) {
  const { visibleCustomers, pushToast } = useVyavora();
  const customers = suppliedCustomers ?? visibleCustomers;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "overdue" | "current">("all");
  const [minOutstanding, setMinOutstanding] = useState(initialMinOutstanding);
  const [sort, setSort] = useState<"outstanding" | "name" | "due">("outstanding");
  const [descending, setDescending] = useState(true);

  const filtered = useMemo(
    () =>
      customers
        .filter((customer) => {
          const matchesQuery = `${customer.name} ${customer.phone}`
            .toLowerCase()
            .includes(query.toLowerCase());
          const matchesFilter =
            filter === "all" ||
            (filter === "overdue" ? customer.overdue > 0 : customer.overdue === 0);
          return matchesQuery && matchesFilter && customer.outstanding >= minOutstanding;
        })
        .sort((a, b) => {
          const result =
            sort === "name"
              ? a.name.localeCompare(b.name)
              : sort === "due"
                ? new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()
                : a.outstanding - b.outstanding;
          return descending ? -result : result;
        }),
    [customers, query, filter, minOutstanding, sort, descending]
  );

  const total = filtered.reduce((sum, customer) => sum + customer.outstanding, 0);
  const overdue = filtered.reduce((sum, customer) => sum + customer.overdue, 0);

  const changeSort = (next: typeof sort) => {
    if (sort === next) setDescending(!descending);
    else {
      setSort(next);
      setDescending(true);
    }
  };

  const exportCsv = () => {
    const csv = [
      "Customer,Phone,Outstanding,Overdue,Due date",
      ...filtered.map(
        (customer) =>
          `"${customer.name}",${customer.phone},${customer.outstanding},${customer.overdue},${customer.dueDate}`
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "vyavora-receivables-prototype.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    pushToast("Receivables CSV exported", "Exported from fictional prototype data.");
  };

  return (
    <section className="animate-os-enter flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Workspace Header */}
      <div className="flex flex-col gap-4 border-b border-linesoft bg-surface px-5 py-4.5 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="display-type text-[18px] font-semibold tracking-[-0.025em] text-ink">
              {title}
            </h2>
            {minOutstanding > 0 && (
              <Badge tone="lime">
                <Sparkles size={10} />
                Agent filter active
              </Badge>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
            <span>{filtered.length} accounts</span>
            <span className="text-line">·</span>
            <span>
              <strong className="font-semibold tabular text-ink">{inr(total)}</strong> outstanding
            </span>
            {overdue > 0 && (
              <>
                <span className="text-line">·</span>
                <span className="font-medium tabular text-warning">{inr(overdue)} overdue</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Download size={13} />
            Export CSV
          </Button>
          {onPayment && filtered[0] && (
            <Button size="sm" variant="primary" onClick={() => onPayment(filtered[0])}>
              <IndianRupee size={13} />
              Record payment
            </Button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 border-b border-linesoft bg-surface/65 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
        <label className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search customer or phone…"
            className="os-well h-9 w-full rounded-lg pl-9 pr-8 text-[13px] text-ink outline-none transition-colors placeholder:text-faint focus:border-lime/55"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-faint hover:text-ink"
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </label>

        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          <div className="os-well inline-flex items-center gap-0.5 rounded-lg p-1">
            <Filter size={13} className="mx-1.5 shrink-0 text-faint" />
            {(["all", "overdue", "current"] as const).map((item) => (
              <button
                key={item}
                onClick={() => setFilter(item)}
                className={cn(
                  "h-7 whitespace-nowrap rounded-md px-2.5 text-[11.5px] font-medium capitalize transition-colors",
                  filter === item
                    ? "bg-surface2 text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                )}
              >
                {item === "all" ? "All accounts" : item === "overdue" ? "Overdue" : "Current"}
              </button>
            ))}
          </div>

          {minOutstanding > 0 && (
            <button
              onClick={() => setMinOutstanding(0)}
              className="inline-flex h-8.5 items-center gap-1.5 whitespace-nowrap rounded-lg border border-lime/30 bg-lime/12 px-3 font-mono text-[11px] font-medium text-lime transition-colors hover:bg-lime/20"
            >
              <span>≥ {inr(minOutstanding)}</span>
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Ledger Surface */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<UserRound size={20} />}
          title="No matching customer accounts"
          detail="Try clearing the search or active filters. Your customer ledger data is unchanged."
          action={
            <Button
              size="sm"
              onClick={() => {
                setQuery("");
                setFilter("all");
                setMinOutstanding(0);
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <div className="hidden min-h-0 flex-1 overflow-auto md:block">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 border-b border-linesoft bg-surface/95 backdrop-blur-md">
                <tr className="font-mono text-[10.5px] font-medium uppercase tracking-[0.1em] text-faint">
                  <th className="px-6 py-3.5">
                    <button
                      onClick={() => changeSort("name")}
                      className="flex items-center gap-1.5 uppercase transition-colors hover:text-ink"
                    >
                      Customer
                      <ArrowDownUp size={11} />
                    </button>
                  </th>
                  <th className="px-4 py-3.5">Last payment</th>
                  <th className="px-4 py-3.5">
                    <button
                      onClick={() => changeSort("due")}
                      className="flex items-center gap-1.5 uppercase transition-colors hover:text-ink"
                    >
                      Due status
                      <ArrowDownUp size={11} />
                    </button>
                  </th>
                  <th className="px-4 py-3.5 text-right">
                    <button
                      onClick={() => changeSort("outstanding")}
                      className="ml-auto flex items-center gap-1.5 uppercase transition-colors hover:text-ink"
                    >
                      Outstanding
                      <ArrowDownUp size={11} />
                    </button>
                  </th>
                  <th className="px-6 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linesoft bg-surface/40">
                {filtered.map((customer) => {
                  const utilization = Math.min(
                    100,
                    Math.round((customer.outstanding / Math.max(1, customer.creditLimit)) * 100)
                  );
                  return (
                    <tr
                      key={customer.id}
                      onClick={() => onSelect?.(customer)}
                      className={cn(
                        "group cursor-pointer transition-colors duration-150 hover:bg-surface2/75",
                        customer.overdue > 0 && "bg-warning/[0.02]"
                      )}
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface2 font-mono text-[11px] font-semibold text-muted transition-colors group-hover:border-lime/35 group-hover:text-lime">
                            {customer.initials}
                          </span>
                          <div>
                            <p className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
                              {customer.name}
                              {customer.overdue > 0 && (
                                <Badge tone="amber" dot className="px-2 py-0.5 text-[10px]">
                                  Overdue
                                </Badge>
                              )}
                            </p>
                            <p className="mt-0.5 font-mono text-[11.5px] text-muted">
                              {customer.phone}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 text-[12.5px] text-muted">
                        {customer.lastPayment}
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={cn(
                            "text-[12.5px] font-medium",
                            customer.overdue > 0 ? "text-warning" : "text-muted"
                          )}
                        >
                          {customer.dueDate}
                        </span>
                        {customer.overdue > 0 ? (
                          <span className="mt-1 block font-mono text-[11px] text-danger">
                            {inr(customer.overdue)} past due
                          </span>
                        ) : (
                          <span className="mt-1 block font-mono text-[11px] text-positive">
                            Within terms
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-4 text-right">
                        <span className="display-type text-[14.5px] font-semibold tabular text-ink">
                          {inr(customer.outstanding)}
                        </span>
                        <div className="ml-auto mt-1.5 flex w-28 items-center justify-end gap-2">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface3">
                            <div
                              className={cn(
                                "h-full rounded-full",
                                utilization > 75 ? "bg-warning" : "bg-limefill"
                              )}
                              style={{ width: `${utilization}%` }}
                            />
                          </div>
                          <span className="font-mono text-[10px] text-faint">
                            {compactInrSafe(customer.creditLimit)}
                          </span>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {onPayment && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-8 px-2.5 text-[11.5px] opacity-75 transition-opacity group-hover:opacity-100"
                              onClick={(event) => {
                                event.stopPropagation();
                                onPayment(customer);
                              }}
                            >
                              <IndianRupee size={12} />
                              Pay
                            </Button>
                          )}
                          <IconButton label={`Open ${customer.name}`} className="h-8 w-8">
                            <ChevronRight size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-linesoft bg-surface/40 md:hidden">
            {filtered.map((customer) => (
              <button
                key={customer.id}
                onClick={() => onSelect?.(customer)}
                className="block w-full px-4 py-4 text-left transition-colors hover:bg-surface2"
              >
                <div className="flex items-center gap-3.5">
                  <span className="flex h-9.5 w-9.5 items-center justify-center rounded-full border border-line bg-surface2 font-mono text-[11px] font-semibold text-muted">
                    {customer.initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium text-ink">{customer.name}</p>
                    <p className="mt-0.5 text-[12px] text-muted">Due {customer.dueDate}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[14px] font-semibold tabular text-ink">
                      {inr(customer.outstanding)}
                    </p>
                    {customer.overdue > 0 && (
                      <p className="mt-0.5 font-mono text-[11px] text-warning">
                        {inr(customer.overdue)} overdue
                      </p>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {!compact && (
        <div className="flex items-center justify-between border-t border-linesoft bg-surface px-5 py-2.5 font-mono text-[11px] text-faint sm:px-6">
          <span>INR · Fictional prototype ledger</span>
          <span>
            Sorted by {sort} · {descending ? "desc" : "asc"}
          </span>
        </div>
      )}
    </section>
  );
}

function compactInrSafe(value: number) {
  return value >= 100000
    ? `₹${(value / 100000).toFixed(1)}L`
    : `₹${(value / 1000).toFixed(0)}K`;
}

export function CustomerProfile({
  customer,
  onPayment,
  onClose,
}: {
  customer: Customer;
  onPayment?: (customer: Customer) => void;
  onClose?: () => void;
}) {
  const { session, activeBusinessId, customers, sales, pushToast } = useVyavora();
  const baseLive = customers.find((item) => item.id === customer.id) ?? customer;
  const [detailData, setDetailData] = useState<{
    customer: { outstandingPaise: number; creditLimitPaise?: number };
    purchases: Array<{
      id: string;
      invoiceNumber: string;
      saleDate: string;
      totalPaise: number;
      paidPaise: number;
      creditPaise: number;
      status: string;
    }>;
    ledger: Array<{
      id: string;
      docType: string;
      docNumber: string;
      docDate: string;
      dueDate: string | null;
      totalPaise: number;
    }>;
  } | null>(null);
  const [tab, setTab] = useState<"ledger" | "purchases" | "details">("ledger");
  const [openSaleId, setOpenSaleId] = useState<string | null>(null);
  const openSale = sales.find((sale) => sale.id === openSaleId) ?? null;

  useEffect(() => {
    if (!session || !customer.id) return;
    let active = true;
    void apiRequest<{
      customer: { outstandingPaise: number; creditLimitPaise?: number };
      purchases: Array<{
        id: string;
        invoiceNumber: string;
        saleDate: string;
        totalPaise: number;
        paidPaise: number;
        creditPaise: number;
        status: string;
      }>;
      ledger: Array<{
        id: string;
        docType: string;
        docNumber: string;
        docDate: string;
        dueDate: string | null;
        totalPaise: number;
      }>;
    }>(`/api/v1/commerce/customers/${customer.id}`, {
      token: session.accessToken,
      businessId: activeBusinessId || session.businessId,
    })
      .then((res) => {
        if (active) setDetailData(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session, activeBusinessId, customer.id]);

  const live: Customer = useMemo(() => {
    if (!detailData) return baseLive;
    let running = 0;
    const mappedLedger = [...detailData.ledger].reverse().map((d) => {
      const isInvoice = d.docType === "INVOICE";
      const isCredit = d.docType === "CREDIT_NOTE";
      const amt = d.totalPaise / 100;
      const debit = isInvoice ? amt : 0;
      const credit = isInvoice ? 0 : amt;
      running += debit - credit;
      return {
        id: d.id,
        date: d.docDate,
        description: isInvoice
          ? `Sales Invoice ${d.docNumber}`
          : isCredit
            ? `Credit Note ${d.docNumber}`
            : `Receipt ${d.docNumber}`,
        type: (isInvoice ? "invoice" : isCredit ? "credit" : "payment") as
          | "invoice"
          | "payment"
          | "credit",
        debit,
        credit,
        balance: Math.max(0, running),
        reference: d.docNumber,
      };
    }).reverse();
    return {
      ...baseLive,
      outstanding: detailData.customer.outstandingPaise / 100,
      creditLimit:
        typeof detailData.customer.creditLimitPaise === "number"
          ? detailData.customer.creditLimitPaise / 100
          : baseLive.creditLimit,
      ledger: mappedLedger.length > 0 ? mappedLedger : baseLive.ledger,
      purchases:
        detailData.purchases.length > 0
          ? detailData.purchases.map((s) => ({
              id: s.invoiceNumber,
              date: s.saleDate,
              amount: s.totalPaise / 100,
              status: s.creditPaise > 0 ? "Credit Due" : s.status === "POSTED" ? "Paid" : s.status,
              items: 1,
            }))
          : baseLive.purchases,
    };
  }, [baseLive, detailData]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex items-start gap-4 border-b border-linesoft p-5 sm:p-6">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-lime/25 bg-lime/12 font-mono text-[13px] font-semibold text-lime">
          {live.initials}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="display-type truncate text-[18px] font-semibold tracking-[-0.02em] text-ink">
            {live.name}
          </h2>
          <p className="mt-1 font-mono text-[12px] text-muted">{live.phone}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {live.overdue > 0 ? (
              <Badge tone="amber" dot>
                Overdue account
              </Badge>
            ) : (
              <Badge tone="green" dot>
                Current account
              </Badge>
            )}
            <Badge>Customer since {live.since}</Badge>
          </div>
        </div>
        {onClose && (
          <IconButton label="Close customer profile" onClick={onClose}>
            <X size={17} />
          </IconButton>
        )}
      </div>

      <div className="grid grid-cols-3 border-b border-linesoft bg-canvas/55">
        <div className="border-r border-linesoft p-4 sm:px-6">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
            Outstanding
          </p>
          <p className="display-type mt-1.5 text-[20px] font-semibold tabular text-ink">
            {inr(live.outstanding)}
          </p>
        </div>
        <div className="border-r border-linesoft p-4 sm:px-6">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">Overdue</p>
          <p
            className={cn(
              "display-type mt-1.5 text-[20px] font-semibold tabular",
              live.overdue > 0 ? "text-warning" : "text-ink"
            )}
          >
            {inr(live.overdue)}
          </p>
        </div>
        <div className="p-4 sm:px-6">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
            Credit limit
          </p>
          <p className="display-type mt-1.5 text-[20px] font-semibold tabular text-ink">
            {inr(live.creditLimit)}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-linesoft px-5 py-3 sm:px-6">
        <div className="os-well flex gap-1 rounded-lg p-1">
          {(["ledger", "purchases", "details"] as const).map((item) => (
            <button
              key={item}
              onClick={() => setTab(item)}
              className={cn(
                "rounded-md px-3 py-1.5 text-[12px] font-medium capitalize transition-colors",
                tab === item ? "bg-surface2 text-ink shadow-xs" : "text-muted hover:text-ink"
              )}
            >
              {item === "purchases" ? "Purchase history" : item}
            </button>
          ))}
        </div>
        {onPayment && (
          <Button size="sm" variant="primary" onClick={() => onPayment(live)}>
            <IndianRupee size={13} />
            <span className="hidden sm:inline">Record payment</span>
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "ledger" &&
          (live.ledger.length ? (
            <table className="w-full text-left">
              <thead className="border-b border-linesoft bg-surface2/60 font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                <tr>
                  <th className="px-6 py-3 font-medium">Date &amp; description</th>
                  <th className="px-4 py-3 text-right font-medium">Debit</th>
                  <th className="px-4 py-3 text-right font-medium">Credit</th>
                  <th className="px-6 py-3 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linesoft">
                {live.ledger.map((entry) => (
                  <tr key={entry.id} className="transition-colors hover:bg-surface2/40">
                    <td className="px-6 py-3.5">
                      <p className="text-[13px] font-medium text-ink">{entry.description}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-faint">
                        {entry.date}
                        {entry.reference ? ` · ${entry.reference}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right text-[13px] tabular text-muted">
                      {entry.debit ? inr(entry.debit) : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[13px] font-medium tabular text-positive">
                      {entry.credit ? inr(entry.credit) : "—"}
                    </td>
                    <td className="px-6 py-3.5 text-right text-[13.5px] font-semibold tabular text-ink">
                      {inr(entry.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState
              title="No ledger entries"
              detail="Transactions will appear here."
            />
          ))}

        {tab === "purchases" && (
          <div className="divide-y divide-linesoft">
            {live.purchases.map((purchase) => (
              <button
                key={purchase.id}
                onClick={() => {
                  const sale = sales.find(
                    (item) => item.number === purchase.id && item.customer.id === live.id
                  );
                  if (sale) setOpenSaleId(sale.id);
                  else pushToast("Sale record unavailable", "This legacy purchase has no saved item-level record in the prototype.", "warning");
                }}
                className="flex w-full items-center gap-3.5 px-6 py-4 text-left transition-colors hover:bg-surface2/40"
              >
                <span className="flex h-9.5 w-9.5 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted">
                  <FileText size={16} />
                </span>
                <div className="flex-1">
                  <p className="font-mono text-[13px] font-semibold text-ink">{purchase.id}</p>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {purchase.date} · {purchase.items} items
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[14px] font-semibold tabular text-ink">
                    {inr(purchase.amount)}
                  </p>
                  <Badge
                    className="mt-1.5"
                    tone={
                      purchase.status === "Paid"
                        ? "green"
                        : purchase.status.includes("Overdue")
                          ? "red"
                          : "amber"
                    }
                  >
                    {purchase.status}
                  </Badge>
                </div>
                <ChevronRight size={15} className="shrink-0 text-faint" />
              </button>
            ))}
          </div>
        )}

        {tab === "details" && (
          <dl className="grid gap-x-6 gap-y-5 p-6 sm:grid-cols-2">
            {[
              ["Phone", live.phone],
              ["Email", live.email],
              ["GSTIN", live.gstin ?? "Not provided"],
              ["Customer since", live.since],
              ["Last payment", live.lastPayment],
              ["Next due date", live.dueDate],
            ].map(([label, value]) => (
              <div key={label} className="os-well rounded-xl p-4">
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  {label}
                </dt>
                <dd className="mt-1.5 break-words text-[13.5px] font-medium text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-linesoft bg-surface2/35 px-6 py-3 text-[11.5px] text-muted">
        <CircleAlert size={13} className="shrink-0 text-faint" />
        <span>Prototype ledger. Payment entries do not initiate real-world transactions.</span>
      </div>
      <Modal
        open={!!openSale}
        onClose={() => setOpenSaleId(null)}
        title={openSale ? `${openSale.number} · saved sale details` : "Sale details"}
        width="max-w-4xl"
      >
        {openSale && <SaleDetail key={openSale.id} sale={openSale} />}
      </Modal>
    </div>
  );
}

export function PaymentConfirmation({
  customer,
  open,
  onClose,
  onViewLedger,
}: {
  customer: Customer | null;
  open: boolean;
  onClose: () => void;
  onViewLedger?: (customer: Customer) => void;
}) {
  const { recordPayment, customers } = useVyavora();
  const [amount, setAmount] = useState("2500");
  const [method, setMethod] = useState("UPI");
  const [note, setNote] = useState("");
  const [recorded, setRecorded] = useState(false);

  if (!customer) return null;
  const live = customers.find((item) => item.id === customer.id) ?? customer;
  const numericAmount = Math.max(0, Number(amount) || 0);
  const valid = numericAmount > 0 && numericAmount <= live.outstanding;

  const close = () => {
    onClose();
    window.setTimeout(() => {
      setRecorded(false);
      setAmount("2500");
      setNote("");
    }, 250);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={recorded ? "Prototype ledger entry saved" : "Review customer payment draft"}
      width="max-w-[540px]"
    >
      {recorded ? (
        <div className="p-6 text-center sm:p-7">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-positive/30 bg-positive/12 text-positive">
            <CheckCircle2 size={28} />
          </span>
          <h3 className="display-type mt-4 text-[20px] font-semibold tracking-[-0.025em] text-ink">
            Reflected in prototype ledger
          </h3>
          <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-muted">
            {inr(numericAmount)} from {live.name} has been applied locally.{" "}
            <strong className="font-medium text-ink">No real payment was initiated.</strong>
          </p>

          <div className="os-well mt-6 grid grid-cols-2 rounded-xl p-4 text-left">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                Previous balance
              </p>
              <p className="mt-1 text-[16px] tabular text-muted line-through">
                {inr(live.outstanding + numericAmount)}
              </p>
            </div>
            <div className="border-l border-line pl-4">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                Updated demo balance
              </p>
              <p className="display-type mt-1 text-[18px] font-semibold tabular text-lime">
                {inr(live.outstanding)}
              </p>
            </div>
          </div>

          <div className="mt-6 flex justify-center gap-2.5">
            <Button variant="secondary" onClick={close}>
              Done
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onViewLedger?.(live);
                close();
              }}
            >
              Inspect updated ledger
              <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      ) : (
        <div className="p-5 sm:p-6">
          <div className="os-well flex items-center gap-3.5 rounded-xl p-4">
            <span className="flex h-10.5 w-10.5 items-center justify-center rounded-full border border-lime/25 bg-lime/12 font-mono text-[12px] font-semibold text-lime">
              {live.initials}
            </span>
            <div className="flex-1">
              <p className="text-[14px] font-semibold text-ink">{live.name}</p>
              <p className="mt-0.5 text-[12px] text-muted">
                Open balance · <span className="font-medium tabular text-ink">{inr(live.outstanding)}</span>
              </p>
            </div>
            <WalletCards size={19} className="text-muted" />
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Amount received</span>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] font-medium text-muted">
                  ₹
                </span>
                <input
                  type="number"
                  min="1"
                  max={live.outstanding}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className="os-well display-type h-11 w-full rounded-xl pl-8 pr-3 text-[16px] font-semibold tabular text-ink outline-none focus:border-lime"
                />
              </div>
            </label>

            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Payment method</span>
              <select
                value={method}
                onChange={(event) => setMethod(event.target.value)}
                className="os-well h-11 w-full rounded-xl px-3 text-[13.5px] text-ink outline-none focus:border-lime"
              >
                <option>UPI</option>
                <option>Cash</option>
                <option>Bank transfer</option>
                <option>Cheque</option>
              </select>
            </label>
          </div>

          {!valid && (
            <p className="mt-2.5 flex items-center gap-1.5 text-[12px] text-danger">
              <CircleAlert size={13} />
              Enter an amount between ₹1 and {inr(live.outstanding)}.
            </p>
          )}

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12px] font-medium text-muted">Proposed allocation</span>
              <Badge tone="blue">Oldest due first</Badge>
            </div>
            <div className="os-well overflow-hidden rounded-xl">
              <div className="flex items-center gap-3 border-b border-linesoft p-3.5">
                <FileText size={16} className="text-muted" />
                <div className="flex-1">
                  <p className="font-mono text-[12.5px] font-semibold text-ink">
                    {live.purchases[0]?.id ?? "Open balance"}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-muted">Oldest outstanding invoice</p>
                </div>
                <span className="text-[13.5px] font-semibold tabular text-ink">
                  {inr(Math.min(numericAmount, live.purchases[0]?.amount ?? live.outstanding))}
                </span>
              </div>
              {numericAmount > (live.purchases[0]?.amount ?? live.outstanding) && (
                <div className="flex items-center justify-between p-3.5 text-[12px] text-muted">
                  <span>Remaining applied to balance</span>
                  <span className="font-medium tabular text-ink">
                    {inr(numericAmount - (live.purchases[0]?.amount ?? live.outstanding))}
                  </span>
                </div>
              )}
            </div>
          </div>

          <label className="mt-4 block">
            <span className="mb-2 block text-[12px] font-medium text-muted">
              Internal memo <span className="text-faint">(optional)</span>
            </span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. Received at store counter"
              className="os-well h-10 w-full rounded-xl px-3.5 text-[13px] text-ink outline-none placeholder:text-faint focus:border-lime"
            />
          </label>

          <div className="mt-4 flex gap-2.5 rounded-xl border border-warning/25 bg-warning/[0.06] p-3.5 text-[11.5px] leading-relaxed text-warning">
            <CircleAlert size={15} className="mt-0.5 shrink-0" />
            <span>
              Demonstration only. Confirming updates local mock state; it does not collect money, send a receipt, or post to an external accounting system.
            </span>
          </div>

          <div className="mt-5 flex justify-end gap-2.5">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!valid}
              onClick={() => {
                recordPayment(live.id, numericAmount, method);
                setRecorded(true);
              }}
            >
              <Check size={14} />
              Record in prototype
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
