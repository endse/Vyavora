"use client";

import { useState } from "react";
import { ArrowRight, Building2, ChevronRight, Download, FileText, Paperclip } from "lucide-react";
import { Badge, Button, EmptyState, Modal } from "@/components/ui";
import { InvoiceReview } from "@/components/inventory-purchases";
import { useVyavora } from "@/components/vyavora-provider";
import { inr } from "@/lib/utils";

export function SupplierProfile({ onReviewInvoice }: { onReviewInvoice?: () => void }) {
  const { pushToast, scopedBusinesses, setActiveBusinessId, setScope, invoices } = useVyavora();
  const [openInvoiceId, setOpenInvoiceId] = useState<string | null>(null);
  const openInvoice = invoices.find((item) => item.id === openInvoiceId) ?? null;
  const inScope = scopedBusinesses.some((business) => business.id === "sharma");
  const openSharmaBook = () => {
    setActiveBusinessId("sharma");
    setScope("current");
  };

  if (!inScope) {
    return (
      <EmptyState
        icon={<Building2 size={20} />}
        title="No supplier profile in this book"
        detail="The Krishna Trading Co. demo belongs to Sharma General Store. Switch books explicitly to inspect it; no records have been mixed."
        action={
          <Button size="sm" variant="primary" onClick={openSharmaBook}>
            Open Sharma General Store
          </Button>
        }
      />
    );
  }

  return (
    <div className="animate-os-enter grid min-h-0 flex-1 overflow-auto bg-canvas lg:grid-cols-[356px_1fr]">
      <aside className="border-b border-linesoft bg-surface p-6 lg:border-b-0 lg:border-r">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-lime/25 bg-lime/12 font-mono text-[14px] font-semibold text-lime">
          KT
        </span>
        <h2 className="display-type mt-4 text-[20px] font-semibold tracking-[-0.025em] text-ink">
          Krishna Trading Co.
        </h2>
        <p className="mt-1 text-[13px] text-muted">Wholesale grocery &amp; staples distributor</p>

        <div className="mt-3.5 flex flex-wrap gap-2">
          <Badge tone="green" dot>
            Active supplier
          </Badge>
          <Badge tone="blue">Sharma book</Badge>
        </div>

        <dl className="mt-6 space-y-4 border-t border-linesoft pt-5">
          {[
            ["Contact", "+91 98100 22456"],
            ["Email", "accounts@krishnatrading.in"],
            ["GSTIN", "07AAKFK2210L1Z4"],
            ["Payment terms", "30 days net"],
            ["Supplier since", "January 2019"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                {label}
              </dt>
              <dd className="mt-1 break-words text-[13px] font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 flex gap-2.5">
          <a href="tel:+919810022456">
            <Button size="sm" variant="secondary">
              Call supplier
            </Button>
          </a>
          <a href="mailto:accounts@krishnatrading.in">
            <Button size="sm" variant="ghost">
              Email
            </Button>
          </a>
        </div>
      </aside>

      <div className="p-6 sm:p-7">
        <div className="os-panel grid grid-cols-3 overflow-hidden rounded-xl">
          <div className="border-r border-linesoft p-5">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
              Total purchased
            </p>
            <p className="display-type mt-2 text-[22px] font-semibold tabular text-ink">₹8.42L</p>
          </div>
          <div className="border-r border-linesoft p-5">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
              Open payable
            </p>
            <p className="display-type mt-2 text-[22px] font-semibold tabular text-warning">
              ₹64,200
            </p>
          </div>
          <div className="p-5">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
              On-time delivery
            </p>
            <p className="display-type mt-2 text-[22px] font-semibold tabular text-positive">94%</p>
          </div>
        </div>

        <div className="mt-7 flex items-center justify-between">
          <div>
            <h3 className="display-type text-[15px] font-semibold text-ink">
              Recent purchase documents
            </h3>
            <p className="mt-0.5 text-[12px] text-muted">
              Linked bills and receipts in Sharma General Store
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              pushToast(
                "Supplier statement prepared",
                "A fictional statement is ready in this prototype."
              )
            }
          >
            <Download size={13} />
            Statement
          </Button>
        </div>

        <div className="os-panel mt-3.5 divide-y divide-linesoft overflow-hidden rounded-xl">
          {[
            {
              id: "KTC/26-27/0884",
              invoiceId: "inv-krishna-88",
              date: "20 Jun 2026",
              amount: 18342,
              status: "Needs review",
              tone: "amber" as const,
            },
            {
              id: "KTC/26-27/0879",
              invoiceId: "inv-krishna-79",
              date: "12 Jun 2026",
              amount: 24200,
              status: "Received",
              tone: "blue" as const,
            },
            {
              id: "KTC/26-27/0841",
              invoiceId: "inv-krishna-41",
              date: "28 May 2026",
              amount: 18600,
              status: "Paid",
              tone: "green" as const,
            },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setOpenInvoiceId(item.invoiceId)}
              className="group flex w-full items-center gap-3.5 px-5 py-4 text-left transition-colors hover:bg-surface2/55"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted transition-colors group-hover:border-lime/30 group-hover:text-lime">
                <FileText size={16} />
              </span>
              <div className="flex-1">
                <p className="font-mono text-[13px] font-semibold text-ink">{item.id}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                  {item.date}
                  <span className="text-line">·</span>
                  <Paperclip size={11} />
                  {invoices.find((invoice) => invoice.id === item.invoiceId)?.attachments?.length ?? 0} files
                </p>
              </div>
              <div className="text-right">
                <p className="text-[14px] font-semibold tabular text-ink">{inr(item.amount)}</p>
                <Badge tone={item.tone} className="mt-1">
                  {item.status}
                </Badge>
              </div>
              <ChevronRight
                size={15}
                className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
              />
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <Button variant="primary" size="sm" onClick={() => setOpenInvoiceId("inv-krishna-88")}>
            Open latest invoice &amp; bill files
            <ArrowRight size={13} />
          </Button>
          {onReviewInvoice && (
            <Button variant="secondary" size="sm" onClick={onReviewInvoice}>
              Open purchases workspace
            </Button>
          )}
        </div>
      </div>

      <Modal
        open={!!openInvoice}
        onClose={() => setOpenInvoiceId(null)}
        title={openInvoice ? `${openInvoice.number} · ${openInvoice.attachments?.length ?? 0} bill files` : "Invoice"}
        width="max-w-7xl"
      >
        {openInvoice && <InvoiceReview invoice={openInvoice} />}
      </Modal>
    </div>
  );
}
