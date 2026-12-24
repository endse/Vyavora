"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CircleAlert,
  FileText,
  Paperclip,
  Send,
  Sparkles,
} from "lucide-react";
import { Badge, Button, EmptyState, Modal } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { InvoiceAttachmentPanel, InvoiceAttachmentStrip } from "@/components/invoice-attachments";
import { cn, inr } from "@/lib/utils";
import type { Invoice } from "@/types";

export function InvoiceReview({
  invoice: suppliedInvoice,
  onOpenPO,
}: {
  invoice?: Invoice;
  onOpenPO?: () => void;
}) {
  const {
    invoice: contextInvoice,
    setInvoice,
    pushToast,
    scopedBusinesses,
    setActiveBusinessId,
    setScope,
  } = useVyavora();
  const invoice = suppliedInvoice ?? contextInvoice;
  const inScope = scopedBusinesses.some((business) => business.id === invoice.businessId);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correction, setCorrection] = useState(
    "Please confirm the agreed rate for Aashirvaad Atta. The purchase rate on record is ₹425 per bag, but the invoice shows ₹438."
  );

  const discrepancies = invoice.items.filter((item) => item.rate !== item.expectedRate);
  const difference = discrepancies.reduce(
    (sum, item) => sum + (item.rate - item.expectedRate) * item.quantity,
    0
  );

  const approve = () => {
    setInvoice({ ...invoice, status: "approved" });
    setConfirmOpen(false);
    pushToast(
      "Invoice marked approved in prototype",
      "No purchase was posted and no supplier payment was initiated.",
      "success"
    );
  };

  const requestCorrection = () => {
    setInvoice({ ...invoice, status: "correction" });
    setCorrectionOpen(false);
    pushToast(
      "Correction request drafted",
      "Saved locally. No message was sent to the supplier.",
      "warning"
    );
  };

  if (!inScope) {
    return (
      <EmptyState
        icon={<FileText size={20} />}
        title="No supplier invoice in this book"
        detail={`${invoice.number} belongs to Sharma General Store. Switch books explicitly to review it; no accounting records have been mixed.`}
        action={
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setActiveBusinessId("sharma");
              setScope("current");
            }}
          >
            Open Sharma General Store
          </Button>
        }
      />
    );
  }

  return (
    <section className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="flex flex-col gap-4 border-b border-linesoft bg-surface px-5 py-4.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="display-type text-[18px] font-semibold tracking-[-0.025em] text-ink">
              Supplier invoice review
            </h2>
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
                ? "Approved in prototype"
                : invoice.status === "correction"
                  ? "Correction requested"
                  : "Needs review"}
            </Badge>
          </div>
          <p className="mt-1 text-[12.5px] text-muted">
            Extracted by Vyavora Document Specialist · Verify before ledger posting
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={sourceOpen ? "primary" : "secondary"}
            onClick={() => setSourceOpen(!sourceOpen)}
          >
            <Paperclip size={13} />
            Bill files · {invoice.attachments?.length ?? 0}
            {sourceOpen ? " · Hide panel" : " · Compare"}
          </Button>
          {onOpenPO && (
            <Button size="sm" variant="ghost" onClick={onOpenPO}>
              PO draft
              <ArrowRight size={13} />
            </Button>
          )}
        </div>
      </div>

      <InvoiceAttachmentStrip invoice={invoice} />

      <div className={cn("grid", sourceOpen && "xl:grid-cols-[1fr_360px]")}>
        <div className="min-w-0">
          <div className="grid gap-4 border-b border-linesoft bg-surface/55 p-5 sm:grid-cols-3 sm:px-6">
            <div className="os-well rounded-xl p-4">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                Supplier
              </p>
              <p className="mt-1.5 text-[14px] font-semibold text-ink">{invoice.supplier}</p>
              <p className="mt-0.5 text-[11.5px] text-positive">GSTIN format verified</p>
            </div>
            <div className="os-well rounded-xl p-4">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                Invoice number
              </p>
              <p className="mt-1.5 font-mono text-[14px] font-semibold tabular text-ink">
                {invoice.number}
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted">Dated {invoice.date}</p>
            </div>
            <div className="os-well rounded-xl p-4">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                Payment due
              </p>
              <p className="mt-1.5 text-[14px] font-semibold text-ink">{invoice.dueDate}</p>
              <p className="mt-0.5 text-[11.5px] text-muted">30-day credit terms</p>
            </div>
          </div>

          {discrepancies.length > 0 && invoice.status === "review" && (
            <div className="mx-5 mt-5 flex items-start gap-3.5 rounded-xl border border-warning/30 bg-warning/[0.07] p-4 sm:mx-6">
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
              <div className="flex-1">
                <p className="text-[13.5px] font-semibold text-warning">
                  {discrepancies.length} rate discrepancy detected against purchase master
                </p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  <strong className="font-medium text-ink">Aashirvaad Atta · 10 kg</strong> is billed at{" "}
                  <span className="font-semibold tabular text-warning">₹438</span> vs your recorded rate of{" "}
                  <span className="font-semibold tabular text-ink">₹425</span>. Total variance:{" "}
                  <span className="font-semibold tabular text-warning">{inr(difference)}</span>.
                </p>
              </div>
            </div>
          )}

          <div className="p-5 sm:p-6">
            <div className="mb-3.5 flex items-center justify-between">
              <h3 className="display-type text-[14.5px] font-semibold text-ink">
                Extracted line items
              </h3>
              <Badge tone="blue">
                <Sparkles size={10} />
                96% extraction confidence
              </Badge>
            </div>

            <div className="os-panel overflow-x-auto rounded-xl">
              <table className="w-full min-w-[620px] text-left">
                <thead className="border-b border-linesoft bg-surface2/60 font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  <tr>
                    <th className="px-5 py-3.5 font-medium">Item description</th>
                    <th className="px-4 py-3.5 text-right font-medium">Qty</th>
                    <th className="px-4 py-3.5 text-right font-medium">Billed rate</th>
                    <th className="px-4 py-3.5 text-right font-medium">Agreed rate</th>
                    <th className="px-5 py-3.5 text-right font-medium">Line total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linesoft">
                  {invoice.items.map((item) => {
                    const mismatch = item.rate !== item.expectedRate;
                    return (
                      <tr
                        key={item.name}
                        className={cn(
                          "transition-colors hover:bg-surface2/40",
                          mismatch && invoice.status === "review" && "bg-warning/[0.045]"
                        )}
                      >
                        <td className="px-5 py-4">
                          <p className="text-[13.5px] font-medium text-ink">{item.name}</p>
                          {mismatch && invoice.status === "review" && (
                            <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-warning">
                              <CircleAlert size={12} />
                              +{inr(item.rate - item.expectedRate)} per {item.unit.slice(0, -1)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-4 text-right text-[13px] tabular text-muted">
                          {item.quantity} {item.unit}
                        </td>
                        <td
                          className={cn(
                            "px-4 py-4 text-right text-[13.5px] tabular",
                            mismatch ? "font-semibold text-warning" : "text-ink"
                          )}
                        >
                          {inr(item.rate)}
                        </td>
                        <td className="px-4 py-4 text-right text-[13px] tabular text-muted">
                          {inr(item.expectedRate)}
                        </td>
                        <td className="px-5 py-4 text-right text-[13.5px] font-semibold tabular text-ink">
                          {inr(item.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="os-panel ml-auto mt-4 max-w-xs space-y-2.5 rounded-xl p-4 text-[13px]">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span className="font-medium tabular text-ink">{inr(invoice.subtotal)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>GST (6%)</span>
                <span className="font-medium tabular text-ink">{inr(invoice.tax)}</span>
              </div>
              <div className="flex justify-between border-t border-linesoft pt-2.5 text-[15px] font-semibold text-ink">
                <span>Invoice total</span>
                <span className="display-type tabular text-lime">{inr(invoice.total)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-linesoft bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="flex items-center gap-2 text-[12px] text-muted">
              <CircleAlert size={14} className="shrink-0 text-faint" />
              <span>AI extraction can contain errors. Verify against the source document before approving.</span>
            </p>
            {invoice.status === "review" ? (
              <div className="flex shrink-0 gap-2.5">
                <Button size="sm" variant="secondary" onClick={() => setCorrectionOpen(true)}>
                  Request correction
                </Button>
                <Button size="sm" variant="primary" onClick={() => setConfirmOpen(true)}>
                  <Check size={14} />
                  Approve invoice
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setInvoice({ ...invoice, status: "review" })}
              >
                Reset demo review
              </Button>
            )}
          </div>
        </div>

        {sourceOpen && (
          <div className="animate-slide-in max-h-[760px] border-t border-linesoft bg-surface xl:border-l xl:border-t-0">
            <InvoiceAttachmentPanel invoice={invoice} />
          </div>
        )}
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm invoice approval"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/[0.06] p-4">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <p className="text-[13.5px] font-semibold text-ink">
                Approve with {discrepancies.length} unresolved rate discrepancy?
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                The billed rate exceeds your recorded rate by {inr(difference)}.
              </p>
            </div>
          </div>
          <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
            This updates the review status in local demo state only. It does not post a purchase or initiate payment.
          </p>
          <div className="mt-6 flex justify-end gap-2.5">
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              Keep reviewing
            </Button>
            <Button variant="primary" onClick={approve}>
              Approve in prototype
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={correctionOpen}
        onClose={() => setCorrectionOpen(false)}
        title="Draft supplier correction request"
      >
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2 text-[12.5px] text-muted">
            <Building2 size={15} className="text-lime" />
            <span>
              To: <strong className="font-medium text-ink">{invoice.supplier}</strong>
            </span>
            <Badge className="ml-auto">Local draft only</Badge>
          </div>
          <label className="block">
            <span className="mb-2 block text-[12px] font-medium text-muted">Correction note</span>
            <textarea
              value={correction}
              onChange={(event) => setCorrection(event.target.value)}
              rows={5}
              className="os-well w-full resize-none rounded-xl p-3.5 text-[13px] leading-relaxed text-ink outline-none focus:border-lime"
            />
          </label>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
            Saving marks this invoice as needing correction in the prototype. No email, WhatsApp message, or supplier notification is sent.
          </p>
          <div className="mt-5 flex justify-end gap-2.5">
            <Button variant="ghost" onClick={() => setCorrectionOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!correction.trim()}
              onClick={requestCorrection}
            >
              <Send size={13} />
              Save correction draft
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}

