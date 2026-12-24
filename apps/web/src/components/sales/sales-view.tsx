"use client";

import { useState } from "react";
import {
  ChevronRight,
  FileImage,
  Plus,
  Search,
  X,
} from "lucide-react";
import { SalesChart } from "@/components/charts";
import { BusinessKPI, SectionHeader } from "@/components/business-components";
import { SaleDetail } from "@/components/sales/sale-detail";
import { SaleDraftForm } from "@/components/sales/sale-draft-form";
import { useScopedTrend } from "@/components/analytics-dashboard";
import { Badge, Button, EmptyState, Modal } from "@/components/ui";
import { saleInr } from "@/lib/sales";
import { useVyavora } from "@/components/vyavora-provider";
import { cn, compactInr } from "@/lib/utils";
import type { SaleRecord } from "@/types";

const saleStatus: Record<SaleRecord["status"], { label: string; tone: "blue" | "amber" | "green" | "red" }> = {
  draft: { label: "Draft", tone: "blue" },
  unpaid: { label: "Unpaid", tone: "amber" },
  "part-paid": { label: "Part paid", tone: "amber" },
  paid: { label: "Paid", tone: "green" },
  overdue: { label: "Overdue", tone: "red" },
};

export function SalesView() {
  const { scopedBusinesses, visibleSales, sales } = useVyavora();
  const trend = useScopedTrend();
  const [draftOpen, setDraftOpen] = useState(false);
  const [openSaleId, setOpenSaleId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "draft" | "recorded">("all");

  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      receivables: acc.receivables + business.receivables,
    }),
    { sales: 0, receivables: 0 }
  );
  const drafts = visibleSales.filter((sale) => sale.status === "draft");
  const normalizedQuery = query.trim().toLowerCase();
  const digits = query.replace(/\D/g, "");
  const filteredSales = visibleSales.filter((sale) => {
    const matchesFilter =
      filter === "all" ||
      (filter === "draft" ? sale.status === "draft" : sale.status !== "draft");
    const haystack = `${sale.number} ${sale.customer.name} ${sale.customer.code} ${sale.customer.id} ${sale.customer.phone}`.toLowerCase();
    const matchesQuery =
      !normalizedQuery ||
      haystack.includes(normalizedQuery) ||
      (digits.length > 0 && sale.customer.phone.replace(/\D/g, "").includes(digits));
    return matchesFilter && matchesQuery;
  });
  const openSale = openSaleId
    ? sales.find((sale) => sale.id === openSaleId) ?? visibleSales.find((sale) => sale.id === openSaleId)
    : null;
  const recordedTotal = visibleSales
    .filter((sale) => sale.status !== "draft")
    .reduce((sum, sale) => sum + sale.total, 0);
  const attachmentCount = visibleSales.reduce((sum, sale) => sum + sale.attachments.length, 0);

  return (
    <div className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linesoft bg-surface px-5 py-4.5 sm:px-6">
        <div>
          <h1 className="display-type text-[19px] font-semibold tracking-[-0.025em] text-ink">
            Sales &amp; POS activity
          </h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Searchable drafts, exact sale records, notes, and physical bill images.
          </p>
        </div>
        <Button size="sm" variant="primary" onClick={() => setDraftOpen(true)}>
          <Plus size={14} />
          New sale draft
        </Button>
      </div>

      <div className="mx-auto max-w-[1440px] p-5 sm:p-6">
        <div className="os-panel grid grid-cols-2 overflow-hidden rounded-xl lg:grid-cols-4">
          <BusinessKPI label="June sales" value={compactInr(totals.sales)} delta="12.4%" spark />
          <BusinessKPI label="Sales records" value={String(visibleSales.length)} delta={`${visibleSales.length - drafts.length} recorded`} />
          <BusinessKPI
            label="Open drafts"
            value={String(drafts.length)}
            delta={saleInr(drafts.reduce((sum, sale) => sum + sale.total, 0))}
            positive={false}
          />
          <BusinessKPI
            label="Receivables"
            value={compactInr(totals.receivables)}
            delta="4.2%"
            positive={false}
          />
        </div>

        <div className="mt-5 grid gap-5 xl:grid-cols-[1.5fr_1fr]">
          <section className="os-panel overflow-hidden rounded-xl">
            <SectionHeader title="Sales trajectory" subtitle="Monthly sales compared with purchase outflow" />
            <div className="p-3.5">
              <SalesChart mode="monthly" data={trend} />
            </div>
          </section>

          <div className="os-panel overflow-hidden rounded-xl">
            <SectionHeader title="Sales at a glance" subtitle="Current business scope · local records" />
            <div className="divide-y divide-linesoft">
              {[
                ["Recorded sales", String(visibleSales.length - drafts.length), saleInr(recordedTotal)],
                ["Open drafts", String(drafts.length), saleInr(drafts.reduce((sum, sale) => sum + sale.total, 0))],
                ["Physical bill images", String(attachmentCount), "attached"],
              ].map((row) => (
                <div key={row[0]} className="flex min-h-14 items-center px-5 py-3 text-[13px]">
                  <span className="flex-1 text-muted">{row[0]}</span>
                  <span className="mr-5 rounded bg-surface2 px-2 py-1 font-mono text-[12px] font-medium tabular text-ink">
                    {row[1]}
                  </span>
                  <span className="w-24 text-right font-semibold tabular text-ink">{row[2]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <section className="os-panel mt-5 overflow-hidden rounded-xl">
          <SectionHeader
            title="Sales records & drafts"
            subtitle="Open any row to preserve and inspect its exact details"
            action={<Badge>{filteredSales.length} of {visibleSales.length}</Badge>}
          />

          <div className="flex flex-col gap-3 border-b border-linesoft bg-surface2/25 px-5 py-3 sm:flex-row sm:items-center">
            <label className="relative flex-1 sm:max-w-md">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search sale, customer name/ID, or mobile…"
                className="os-well h-10 w-full rounded-xl pl-10 pr-9 text-[13px] text-ink outline-none focus:border-lime/55"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  aria-label="Clear sale search"
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-faint hover:text-ink"
                >
                  <X size={14} />
                </button>
              )}
            </label>
            <div className="os-well inline-flex self-start rounded-xl p-1 sm:self-auto">
              {(["all", "draft", "recorded"] as const).map((item) => (
                <button
                  key={item}
                  onClick={() => setFilter(item)}
                  className={cn(
                    "min-h-8 rounded-lg px-3 text-[11.5px] font-medium capitalize transition-colors",
                    filter === item ? "bg-surface2 text-ink shadow-xs" : "text-muted hover:text-ink"
                  )}
                >
                  {item === "all" ? "All sales" : item === "draft" ? "Drafts" : "Recorded"}
                </button>
              ))}
            </div>
          </div>

          {filteredSales.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left">
                <thead className="border-b border-linesoft bg-surface2/60 font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  <tr>
                    <th className="px-6 py-3.5 font-medium">Sale / customer</th>
                    <th className="px-4 py-3.5 font-medium">Items</th>
                    <th className="px-4 py-3.5 font-medium">Bill images</th>
                    <th className="px-4 py-3.5 font-medium">Created</th>
                    <th className="px-4 py-3.5 text-right font-medium">Total</th>
                    <th className="px-4 py-3.5 font-medium">Status</th>
                    <th className="px-6 py-3.5 text-right font-medium">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linesoft">
                  {filteredSales.map((sale) => {
                    const status = saleStatus[sale.status];
                    return (
                      <tr
                        key={sale.id}
                        onClick={() => setOpenSaleId(sale.id)}
                        className={cn(
                          "group cursor-pointer transition-colors hover:bg-surface2/65",
                          sale.status === "draft" && "bg-lime/[0.025]"
                        )}
                      >
                        <td className="px-6 py-4">
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              setOpenSaleId(sale.id);
                            }}
                            className="text-left"
                          >
                            <span className={cn("block font-mono text-[12.5px] font-semibold", sale.status === "draft" ? "text-lime" : "text-ink")}>
                              {sale.number}
                            </span>
                            <span className="mt-1 block text-[13px] font-medium text-ink">{sale.customer.name}</span>
                            <span className="mt-0.5 block font-mono text-[10.5px] text-muted">
                              {sale.customer.code} · {sale.customer.phone}
                            </span>
                          </button>
                        </td>
                        <td className="px-4 py-4">
                          <span className="text-[12.5px] font-medium text-ink">{sale.items.length}</span>
                          <span className="mt-1 block max-w-44 truncate text-[11px] text-muted">
                            {sale.items.map((item) => item.productName).join(", ")}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                            <FileImage size={14} className={sale.attachments.length ? "text-lime" : "text-faint"} />
                            {sale.attachments.length}
                          </span>
                          {sale.description && <span className="mt-1 block max-w-32 truncate text-[10.5px] text-faint">Notes saved</span>}
                        </td>
                        <td className="px-4 py-4 text-[12px] text-muted">{sale.createdAt}</td>
                        <td className="px-4 py-4 text-right text-[14px] font-semibold tabular text-ink">{saleInr(sale.total)}</td>
                        <td className="px-4 py-4"><Badge tone={status.tone} dot>{status.label}</Badge></td>
                        <td className="px-6 py-4 text-right">
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted transition-all group-hover:border-lime/40 group-hover:text-lime">
                            <ChevronRight size={16} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title={visibleSales.length ? "No sales match" : "No sales in this scope"}
              detail={visibleSales.length ? "Try another sale number, customer ID, name, or mobile number." : "Create a local sale draft to explore the workflow."}
              action={query || filter !== "all" ? (
                <Button size="sm" onClick={() => { setQuery(""); setFilter("all"); }}>Clear filters</Button>
              ) : (
                <Button size="sm" variant="primary" onClick={() => setDraftOpen(true)}>New sale draft</Button>
              )}
            />
          )}
        </section>
      </div>

      <Modal
        open={draftOpen}
        onClose={() => setDraftOpen(false)}
        title="New sale draft · customer, products, notes & bill"
        width="max-w-3xl"
      >
        <SaleDraftForm
          onCancel={() => setDraftOpen(false)}
          onSaved={(sale) => {
            setDraftOpen(false);
            setOpenSaleId(sale.id);
          }}
        />
      </Modal>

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
