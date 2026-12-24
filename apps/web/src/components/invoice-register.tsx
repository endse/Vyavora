/* eslint-disable @next/next/no-img-element */
"use client";

import { useMemo, useState } from "react";
import { ArrowRight, FileImage, FileText, Paperclip, Search } from "lucide-react";
import { Badge } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { cn, inr } from "@/lib/utils";
import type { Invoice } from "@/types";

export function InvoiceRegister({
  onOpenInvoice,
  invoices: suppliedInvoices,
  title = "Purchase invoice register",
  subtitle = "Open any invoice to inspect extracted items and all attached bill files.",
}: {
  onOpenInvoice: (invoice: Invoice) => void;
  invoices?: Invoice[];
  title?: string;
  subtitle?: string;
}) {
  const { invoices, scopedBusinesses } = useVyavora();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "review" | "approved" | "correction">("all");

  const scopedIds = scopedBusinesses.map((business) => business.id);
  const base = suppliedInvoices ?? invoices;

  const filtered = useMemo(
    () =>
      base
        .filter((invoice) => scopedIds.includes(invoice.businessId))
        .filter((invoice) => status === "all" || invoice.status === status)
        .filter((invoice) =>
          `${invoice.number} ${invoice.supplier}`
            .toLowerCase()
            .includes(query.toLowerCase())
        ),
    [base, scopedIds, status, query]
  );

  const total = filtered.reduce((sum, invoice) => sum + invoice.total, 0);

  return (
    <section className="animate-os-enter flex min-h-0 flex-1 flex-col bg-canvas">
      <div className="border-b border-linesoft bg-surface px-5 py-4.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="display-type text-[18px] font-semibold tracking-[-0.025em] text-ink">
            {title}
          </h2>
          <Badge tone="lime">
            <Paperclip size={10} />
            Multi-file bills
          </Badge>
        </div>
        <p className="mt-1 text-[12.5px] text-muted">
          {subtitle} <span className="tabular text-ink">{inr(total)}</span> across {filtered.length} invoices.
        </p>
      </div>

      <div className="flex flex-col gap-3 border-b border-linesoft bg-surface/65 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
        <label className="relative flex-1 sm:max-w-sm">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search invoice number or supplier…"
            className="os-well h-9 w-full rounded-lg pl-9 pr-3 text-[13px] text-ink outline-none focus:border-lime/55"
          />
        </label>
        <div className="os-well no-scrollbar inline-flex gap-1 self-start overflow-x-auto rounded-lg p-1 sm:self-auto">
          {(["all", "review", "approved", "correction"] as const).map((item) => (
            <button
              key={item}
              onClick={() => setStatus(item)}
              className={cn(
                "whitespace-nowrap rounded-md px-3 py-1.5 text-[11.5px] font-medium capitalize transition-colors",
                status === item ? "bg-surface2 text-ink shadow-xs" : "text-muted hover:text-ink"
              )}
            >
              {item === "all" ? "All invoices" : item === "review" ? "Needs review" : item}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[850px] text-left">
          <thead className="sticky top-0 z-10 border-b border-linesoft bg-surface/95 font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint backdrop-blur-md">
            <tr>
              <th className="px-6 py-3.5 font-medium">Invoice / supplier</th>
              <th className="px-4 py-3.5 font-medium">Date</th>
              <th className="px-4 py-3.5 font-medium">Bill files</th>
              <th className="px-4 py-3.5 text-right font-medium">Invoice total</th>
              <th className="px-4 py-3.5 font-medium">Status</th>
              <th className="px-6 py-3.5 text-right font-medium">Open</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-linesoft bg-surface/40">
            {filtered.map((invoice) => {
              const files = invoice.attachments ?? [];
              const image = files.find((file) => file.kind === "image" && file.src);
              return (
                <tr
                  key={invoice.id}
                  onClick={() => onOpenInvoice(invoice)}
                  className="group cursor-pointer transition-colors hover:bg-surface2/75"
                >
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3.5">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-linesoft bg-surface2 text-muted">
                        {image?.src ? (
                          <img src={image.src} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <FileText size={18} />
                        )}
                      </span>
                      <div>
                        <p className="font-mono text-[13px] font-semibold text-ink">
                          {invoice.number}
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-muted">{invoice.supplier}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-[12.5px] font-medium text-ink">{invoice.date}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">Due {invoice.dueDate}</p>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-2">
                      <div className="flex -space-x-2">
                        {files.slice(0, 3).map((file) => (
                          <span
                            key={file.id}
                            className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-md border-2 border-surface bg-surface2 text-muted"
                          >
                            {file.kind === "image" && file.src ? (
                              <img src={file.src} alt="" className="h-full w-full object-cover" />
                            ) : file.kind === "pdf" ? (
                              <FileText size={12} />
                            ) : (
                              <FileImage size={12} />
                            )}
                          </span>
                        ))}
                      </div>
                      <span className="font-mono text-[11px] text-muted">
                        {files.length} {files.length === 1 ? "file" : "files"}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-right text-[14px] font-semibold tabular text-ink">
                    {inr(invoice.total)}
                  </td>
                  <td className="px-4 py-4">
                    <Badge
                      tone={
                        invoice.status === "approved"
                          ? "green"
                          : invoice.status === "correction"
                            ? "red"
                            : "amber"
                      }
                      dot
                    >
                      {invoice.status === "approved"
                        ? "Approved"
                        : invoice.status === "correction"
                          ? "Correction requested"
                          : "Needs review"}
                    </Badge>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted transition-all group-hover:border-lime/40 group-hover:text-lime">
                      <ArrowRight size={15} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <FileText size={24} className="text-faint" />
            <p className="mt-3 text-[14px] font-medium text-ink">No invoices match</p>
            <p className="mt-1 text-[12.5px] text-muted">
              Try another invoice number, supplier, or status filter.
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-linesoft bg-surface px-6 py-2.5 font-mono text-[11px] text-faint">
        <span>Each invoice keeps its own bill attachments and audit state</span>
        <span>{filtered.length} of {base.length} records</span>
      </div>
    </section>
  );
}
