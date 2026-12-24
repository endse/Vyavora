/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";
import {
  ArrowRight,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  FileText,
  Image as ImageIcon,
  IndianRupee,
  Languages,
  Layers3,
  Mic,
  MicOff,
  Moon,
  Package,
  Pause,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { AndroidButton, AndroidSectionTitle, AndroidSheet, AndroidSwitch } from "@/components/android/android-primitives";
import { SaleDetail } from "@/components/sales/sale-detail";
import { SaleDraftForm } from "@/components/sales/sale-draft-form";
import type { AndroidDashboardMode, AndroidSheetRequest, AndroidVoiceSession } from "@/components/android/types";
import { Badge } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { products } from "@/data/mock";
import { cn, compactInr, inr } from "@/lib/utils";
import type { Customer, InvoiceAttachment, SaleAttachment } from "@/types";

function Notice({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "lime" | "warning" }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-2xl border p-3.5 text-[12px] leading-relaxed",
        tone === "lime"
          ? "border-lime/25 bg-lime/[0.07] text-ink"
          : tone === "warning"
            ? "border-warning/25 bg-warning/[0.07] text-warning"
            : "border-linesoft bg-surface2/60 text-muted"
      )}
    >
      <ShieldCheck size={16} className="mt-0.5 shrink-0 text-lime" />
      <div>{children}</div>
    </div>
  );
}

function SuccessBlock({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col items-center py-8 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full border border-positive/30 bg-positive/12 text-positive">
        <CheckCircle2 size={30} />
      </span>
      <h3 className="display-type mt-4 text-[20px] font-semibold tracking-[-0.025em] text-ink">{title}</h3>
      <p className="mt-2 max-w-xs text-[13px] leading-relaxed text-muted">{detail}</p>
    </div>
  );
}

function BusinessSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { activeBusiness, activeBusinessId, setActiveBusinessId, scope, setScope } = useVyavora();
  return (
    <div className="space-y-5">
      <Notice tone="lime">
        Selecting a book changes the operating context. Consolidated reports never combine ledger postings.
      </Notice>
      <div>
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">Operating scope</p>
        <div className="grid grid-cols-3 gap-2">
          {(["current", "selected", "all"] as const).map((item) => (
            <button
              key={item}
              onClick={() => setScope(item)}
              className={cn(
                "android-touch android-press min-h-12 rounded-2xl border px-2 text-[12px] font-semibold capitalize",
                scope === item
                  ? "border-lime/40 bg-lime/12 text-lime"
                  : "border-linesoft bg-surface2 text-muted"
              )}
            >
              {item === "current" ? "Current" : item === "selected" ? "2 books" : "All books"}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">Active accounting book</p>
        <div className="overflow-hidden rounded-2xl border border-linesoft">
          {[
            { id: "sharma", name: "Sharma General Store", detail: "Retail · Karol Bagh", short: "SG" },
            { id: "northstar", name: "Northstar Wholesale", detail: "Wholesale · Okhla", short: "NW" },
            { id: "city", name: "City Retail Traders", detail: "Retail · Lajpat Nagar", short: "CR" },
          ].map((business) => (
            <button
              key={business.id}
              onClick={() => {
                setActiveBusinessId(business.id);
                if (scope === "current") setScope("current");
                onNavigate({ type: "business" });
              }}
              className="android-press flex min-h-[68px] w-full items-center gap-3 border-b border-linesoft bg-surface px-4 text-left last:border-b-0"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-linesoft bg-surface2 font-mono text-[11px] font-semibold text-muted">
                {business.short}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-ink">{business.name}</span>
                <span className="mt-0.5 block text-[11.5px] text-muted">{business.detail}</span>
              </span>
              {activeBusinessId === business.id && <Check size={19} className="text-lime" />}
            </button>
          ))}
        </div>
      </div>
      <p className="text-center text-[11px] text-faint">Current book: {activeBusiness.name}</p>
    </div>
  );
}

function NotificationsSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { visibleApprovals, resolveApproval } = useVyavora();
  return (
    <div className="space-y-3">
      {visibleApprovals.map((approval) => (
        <div key={approval.id} className="rounded-2xl border border-linesoft bg-surface2/45 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-warning/25 bg-warning/10 text-warning">
              <Bell size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold leading-snug text-ink">{approval.title}</p>
              <p className="mt-1 text-[11.5px] text-muted">
                {approval.requestedBy} · {approval.time}
              </p>
              <p className="mt-2 text-[12px] leading-relaxed text-muted">{approval.detail}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {approval.invoiceId && (
              <AndroidButton
                className="min-h-10 flex-1 rounded-xl text-[12px]"
                onClick={() => onNavigate({ type: "invoice", invoiceId: approval.invoiceId! })}
              >
                <FileText size={15} />
                Open invoice
              </AndroidButton>
            )}
            {approval.status === "pending" && (
              <AndroidButton
                variant="primary"
                className="min-h-10 flex-1 rounded-xl text-[12px]"
                onClick={() => resolveApproval(approval.id, "approved")}
              >
                <Check size={15} />
                Approve
              </AndroidButton>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function CustomerSheet({ customer, onPay }: { customer: Customer; onPay: () => void }) {
  const utilization = Math.min(100, Math.round((customer.outstanding / customer.creditLimit) * 100));
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-lime/25 bg-lime/12 font-mono text-[14px] font-semibold text-lime">
          {customer.initials}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="display-type truncate text-[19px] font-semibold text-ink">{customer.name}</h3>
          <p className="mt-1 font-mono text-[12px] text-muted">{customer.phone}</p>
          <div className="mt-2 flex gap-2">
            <Badge tone={customer.overdue > 0 ? "amber" : "green"} dot>
              {customer.overdue > 0 ? "Overdue" : "Current"}
            </Badge>
            <Badge>Since {customer.since}</Badge>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-linesoft bg-surface2/55 p-4">
          <p className="text-[11px] text-muted">Outstanding</p>
          <p className="display-type mt-1.5 text-[22px] font-semibold tabular text-ink">
            {inr(customer.outstanding)}
          </p>
        </div>
        <div className="rounded-2xl border border-linesoft bg-surface2/55 p-4">
          <p className="text-[11px] text-muted">Overdue</p>
          <p className={cn("display-type mt-1.5 text-[22px] font-semibold tabular", customer.overdue > 0 ? "text-warning" : "text-ink")}>
            {inr(customer.overdue)}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-linesoft p-4">
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-muted">Credit utilization</span>
          <span className="font-medium tabular text-ink">{utilization}% of {inr(customer.creditLimit)}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface3">
          <div
            className={cn("h-full rounded-full", utilization > 75 ? "bg-warning" : "bg-lime")}
            style={{ width: `${utilization}%` }}
          />
        </div>
        <p className="mt-3 text-[11.5px] text-muted">Due {customer.dueDate} · Last paid {customer.lastPayment}</p>
      </div>

      <div>
        <AndroidSectionTitle title="Recent purchases" subtitle="Open invoices associated with this account" />
        <div className="overflow-hidden rounded-2xl border border-linesoft">
          {customer.purchases.map((purchase) => (
            <button
              key={purchase.id}
              onClick={onPay}
              className="android-press flex min-h-[68px] w-full items-center gap-3 border-b border-linesoft px-4 text-left last:border-b-0"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface2 text-muted">
                <FileText size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[12.5px] font-semibold text-ink">{purchase.id}</span>
                <span className="mt-0.5 block text-[11px] text-muted">
                  {purchase.date} · {purchase.items} items
                </span>
              </span>
              <span className="text-right">
                <span className="block text-[13.5px] font-semibold tabular text-ink">{inr(purchase.amount)}</span>
                <span className="mt-0.5 block text-[10.5px] text-warning">{purchase.status}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <Notice>Entry below updates only the local prototype ledger. It does not collect money or send a receipt.</Notice>
      <AndroidButton variant="primary" className="w-full" onClick={onPay}>
        <IndianRupee size={17} />
        Record a payment
        <ArrowRight size={16} />
      </AndroidButton>
    </div>
  );
}

function PaymentSheet({ customer, onDone }: { customer: Customer; onDone: () => void }) {
  const { recordPayment, customers } = useVyavora();
  const live = customers.find((item) => item.id === customer.id) ?? customer;
  const [amount, setAmount] = useState("2500");
  const [method, setMethod] = useState("UPI");
  const [step, setStep] = useState<"edit" | "review" | "done">("edit");
  const numeric = Math.max(0, Number(amount) || 0);
  const valid = numeric > 0 && numeric <= live.outstanding;

  if (step === "done") {
    return (
      <div>
        <SuccessBlock
          title="Added to prototype ledger"
          detail={`${inr(numeric)} from ${live.name} is now reflected locally. No real payment occurred. New balance: ${inr(live.outstanding)}.`}
        />
        <AndroidButton variant="primary" className="w-full" onClick={onDone}>
          Done
        </AndroidButton>
      </div>
    );
  }

  if (step === "review") {
    return (
      <div className="space-y-5">
        <div className="rounded-3xl border border-lime/25 bg-lime/[0.06] p-5 text-center">
          <p className="text-[12px] text-muted">Confirm local draft</p>
          <p className="display-type mt-2 text-[34px] font-semibold tracking-[-0.04em] tabular text-ink">
            {inr(numeric)}
          </p>
          <p className="mt-2 text-[13px] text-muted">From {live.name} · {method}</p>
        </div>
        <div className="rounded-2xl border border-linesoft">
          <div className="flex justify-between border-b border-linesoft p-4 text-[13px]">
            <span className="text-muted">Allocated to</span>
            <span className="font-mono font-semibold text-ink">{live.purchases[0]?.id}</span>
          </div>
          <div className="flex justify-between p-4 text-[13px]">
            <span className="text-muted">Balance after entry</span>
            <span className="font-semibold tabular text-lime">{inr(Math.max(0, live.outstanding - numeric))}</span>
          </div>
        </div>
        <Notice tone="warning">
          This Android visual prototype updates mock data only. No UPI intent, bank request, receipt, or accounting posting is made.
        </Notice>
        <div className="grid grid-cols-2 gap-3">
          <AndroidButton onClick={() => setStep("edit")}>Back</AndroidButton>
          <AndroidButton
            variant="primary"
            onClick={() => {
              recordPayment(live.id, numeric, method);
              setStep("done");
            }}
          >
            <Check size={17} />
            Record locally
          </AndroidButton>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 rounded-2xl border border-linesoft bg-surface2/45 p-4">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lime/12 font-mono text-[11px] font-semibold text-lime">
          {live.initials}
        </span>
        <div>
          <p className="text-[14px] font-semibold text-ink">{live.name}</p>
          <p className="mt-0.5 text-[12px] text-muted">Outstanding {inr(live.outstanding)}</p>
        </div>
      </div>
      <label className="block">
        <span className="mb-2 block text-[12px] font-medium text-muted">Amount received</span>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-muted">₹</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="h-14 w-full rounded-2xl border border-line bg-canvas pl-10 pr-4 text-[22px] font-semibold tabular text-ink outline-none focus:border-lime"
          />
        </div>
      </label>
      {!valid && <p className="text-[12px] text-danger">Enter an amount up to {inr(live.outstanding)}.</p>}
      <div>
        <span className="mb-2 block text-[12px] font-medium text-muted">Payment method</span>
        <div className="grid grid-cols-4 gap-2">
          {["UPI", "Cash", "Bank", "Cheque"].map((item) => (
            <button
              key={item}
              onClick={() => setMethod(item)}
              className={cn(
                "android-touch android-press min-h-12 rounded-2xl border text-[12px] font-medium",
                method === item ? "border-lime/40 bg-lime/12 text-lime" : "border-linesoft bg-surface2 text-muted"
              )}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <Notice>Suggested allocation is oldest outstanding invoice first. You can review before saving.</Notice>
      <AndroidButton variant="primary" className="w-full" disabled={!valid} onClick={() => setStep("review")}>
        Review payment draft
        <ArrowRight size={16} />
      </AndroidButton>
    </div>
  );
}

function ExpenseEntrySheet({ onDone }: { onDone: () => void }) {
  const { pushToast } = useVyavora();
  const [step, setStep] = useState<"edit" | "done">("edit");
  const [vendor, setVendor] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Utilities");

  if (step === "done") {
    return (
      <div>
        <SuccessBlock
          title="Expense draft saved"
          detail="Stored only in this Android visual prototype. No expense, accounting entry, or payment was posted."
        />
        <AndroidButton variant="primary" className="w-full" onClick={onDone}>Done</AndroidButton>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-2 block text-[12px] font-medium text-muted">Vendor / description</span>
        <input
          value={vendor}
          onChange={(event) => setVendor(event.target.value)}
          placeholder="e.g. BSES electricity bill"
          className="h-13 w-full rounded-2xl border border-line bg-canvas px-3.5 text-[14px] text-ink outline-none focus:border-lime"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className="mb-2 block text-[12px] font-medium text-muted">Amount (INR)</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="h-13 w-full rounded-2xl border border-line bg-canvas px-3.5 text-[16px] font-semibold tabular text-ink outline-none focus:border-lime"
          />
        </label>
        <label>
          <span className="mb-2 block text-[12px] font-medium text-muted">Category</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="h-13 w-full rounded-2xl border border-line bg-canvas px-3 text-[13px] text-ink outline-none focus:border-lime"
          >
            <option>Utilities</option>
            <option>Transport</option>
            <option>Rent</option>
            <option>Salaries</option>
            <option>Other</option>
          </select>
        </label>
      </div>
      <Notice>Saving creates a local draft only. No external Android service or accounting API is called.</Notice>
      <AndroidButton
        variant="primary"
        className="w-full"
        disabled={!vendor.trim() || !Number(amount)}
        onClick={() => {
          pushToast("Expense draft saved in prototype", `${vendor} · ${category} · ${inr(Number(amount))}. Local state only.`, "success");
          setStep("done");
        }}
      >
        <Check size={17} />
        Save prototype draft
      </AndroidButton>
    </div>
  );
}

function SalesSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { visibleSales } = useVyavora();
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const digits = query.replace(/\D/g, "");
  const filtered = visibleSales.filter((sale) => {
    if (!normalized) return true;
    const haystack = `${sale.number} ${sale.customer.name} ${sale.customer.code} ${sale.customer.phone}`.toLowerCase();
    return haystack.includes(normalized) || (digits.length > 0 && sale.customer.phone.replace(/\D/g, "").includes(digits));
  });

  return (
    <div className="space-y-4">
      <AndroidButton variant="primary" className="w-full" onClick={() => onNavigate({ type: "sale" })}>
        <Plus size={17} />
        New searchable sale draft
      </AndroidButton>
      <label className="relative block">
        <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Sale, customer name/ID, or mobile…"
          className="h-12 w-full rounded-2xl border border-line bg-canvas pl-10 pr-3 text-[13px] text-ink outline-none focus:border-lime"
        />
      </label>
      <p className="text-[11.5px] text-muted">{filtered.length} of {visibleSales.length} sales · tap any record to open its exact details</p>
      <div className="overflow-hidden rounded-2xl border border-linesoft">
        {filtered.map((sale) => (
          <button
            key={sale.id}
            onClick={() => onNavigate({ type: "sale-detail", saleId: sale.id })}
            className="android-press flex min-h-[82px] w-full items-center gap-3 border-b border-linesoft bg-surface px-4 text-left last:border-b-0"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-linesoft bg-surface2 text-lime">
              <FileText size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[12px] font-semibold text-ink">{sale.number}</span>
              <span className="mt-1 block truncate text-[12.5px] font-medium text-ink">{sale.customer.name}</span>
              <span className="mt-0.5 block truncate font-mono text-[10px] text-muted">
                {sale.customer.code} · {sale.customer.phone}
              </span>
              <span className="mt-1 flex items-center gap-2 text-[10.5px] text-muted">
                <span>{sale.items.length} items</span>
                <span className="text-line">·</span>
                <ImageIcon size={11} />
                <span>{sale.attachments.length} bills</span>
                {sale.description && <span>· Notes</span>}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-[14px] font-semibold tabular text-ink">{inr(sale.total)}</span>
              <Badge tone={sale.status === "draft" ? "blue" : sale.status === "paid" ? "green" : sale.status === "overdue" ? "red" : "amber"} className="mt-1.5">
                {sale.status === "draft" ? "Draft" : sale.status.replace("-", " ")}
              </Badge>
            </span>
            <ChevronRight size={16} className="shrink-0 text-faint" />
          </button>
        ))}
        {filtered.length === 0 && (
          <div className="p-8 text-center">
            <Search size={22} className="mx-auto text-faint" />
            <p className="mt-3 text-[13px] font-medium text-ink">No matching sales</p>
            <p className="mt-1 text-[11.5px] text-muted">Try a sale number, customer ID, name, or mobile digits.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function SaleDetailSheet({ saleId }: { saleId: string }) {
  const { sales } = useVyavora();
  const [preview, setPreview] = useState<SaleAttachment | null>(null);
  const sale = sales.find((item) => item.id === saleId);
  if (!sale) return <p className="text-[13px] text-muted">This sale is not available in the current prototype state.</p>;

  return (
    <>
      <SaleDetail
        key={sale.id}
        sale={sale}
        variant="android"
        onPreviewAttachment={setPreview}
      />
      <AndroidSheet
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.name}
        eyebrow={`${sale.number} · Physical bill preview`}
        maxHeight="92%"
        zClass="z-[110]"
      >
        {preview && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl bg-[#111519]">
              {preview.src ? (
                <img src={preview.src} alt={preview.name} className="max-h-[60vh] w-full object-contain" />
              ) : (
                <div className="flex min-h-64 flex-col items-center justify-center p-6 text-muted">
                  <ImageIcon size={30} />
                  <p className="mt-3 text-[13px]">{preview.name}</p>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-linesoft p-3">
                <p className="font-mono text-[10px] uppercase text-faint">Type</p>
                <p className="mt-1 break-words text-[11.5px] text-ink">{preview.mimeType}</p>
              </div>
              <div className="rounded-2xl border border-linesoft p-3">
                <p className="font-mono text-[10px] uppercase text-faint">Size</p>
                <p className="mt-1 text-[12px] text-ink">{preview.sizeLabel}</p>
              </div>
            </div>
            {preview.src && (
              <a
                href={preview.src}
                download={preview.name}
                className="flex min-h-12 items-center justify-center rounded-2xl border border-line bg-surface2 text-[13px] font-semibold text-ink"
              >
                Download local image
              </a>
            )}
            <Notice>Physical bill image preserved on {sale.number}. Nothing is uploaded or shared.</Notice>
          </div>
        )}
      </AndroidSheet>
    </>
  );
}

function StockSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { scopedBusinesses } = useVyavora();
  const low = products.filter(
    (product) =>
      scopedBusinesses.some((business) => business.id === product.businessId) &&
      product.stock <= product.reorderAt
  );
  return (
    <div className="space-y-4">
      <Notice tone="lime">
        Vyavora estimates reorder needs from fictional sales velocity. Quantities remain editable before saving a PO draft.
      </Notice>
      <div className="overflow-hidden rounded-2xl border border-linesoft">
        {low.map((product) => (
          <div key={product.id} className="flex items-center gap-3 border-b border-linesoft p-4 last:border-b-0">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-warning/20 bg-warning/10 text-warning">
              <Package size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold text-ink">{product.name}</p>
              <p className="mt-0.5 font-mono text-[10.5px] text-faint">{product.sku}</p>
              <p className="mt-1 text-[11.5px] text-muted">
                Suggested order: {Math.max(product.reorderAt * 2 - product.stock, 10)} {product.unit}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[14px] font-semibold tabular text-warning">{product.stock} left</p>
              <p className="mt-1 text-[10.5px] text-muted">Min. {product.reorderAt}</p>
            </div>
          </div>
        ))}
      </div>
      <AndroidButton variant="primary" className="w-full" onClick={() => onNavigate({ type: "purchase" })}>
        <FileText size={17} />
        Prepare purchase order draft
      </AndroidButton>
    </div>
  );
}

function PurchaseSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { invoices, scopedBusinesses } = useVyavora();
  const scopedIds = scopedBusinesses.map((business) => business.id);
  const scoped = invoices.filter((invoice) => scopedIds.includes(invoice.businessId));
  return (
    <div className="space-y-4">
      <AndroidSectionTitle title="Purchase documents" subtitle="Open an invoice to inspect its bill files" />
      <div className="overflow-hidden rounded-2xl border border-linesoft">
        {scoped.map((invoice) => (
          <button
            key={invoice.id}
            onClick={() => onNavigate({ type: "invoice", invoiceId: invoice.id })}
            className="android-press flex min-h-[76px] w-full items-center gap-3 border-b border-linesoft px-4 text-left last:border-b-0"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-linesoft bg-surface2 text-muted">
              <FileText size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-[12.5px] font-semibold text-ink">
                {invoice.number}
              </span>
              <span className="mt-1 block text-[11.5px] text-muted">
                {invoice.supplier} · {invoice.attachments?.length ?? 0} files
              </span>
            </span>
            <span className="text-right">
              <span className="block text-[13.5px] font-semibold tabular text-ink">
                {inr(invoice.total)}
              </span>
              <Badge tone={invoice.status === "approved" ? "green" : invoice.status === "correction" ? "red" : "amber"} className="mt-1">
                {invoice.status === "approved" ? "Approved" : invoice.status === "correction" ? "Correction" : "Review"}
              </Badge>
            </span>
            <ChevronRight size={17} className="text-faint" />
          </button>
        ))}
      </div>
    </div>
  );
}

function InvoiceSheet({ invoiceId, onNavigate }: { invoiceId: string; onNavigate: (request: AndroidSheetRequest) => void }) {
  const { invoices, setInvoice } = useVyavora();
  const invoice = invoices.find((item) => item.id === invoiceId);
  const [selectedFile, setSelectedFile] = useState<InvoiceAttachment | null>(null);
  if (!invoice) return <p className="text-[13px] text-muted">Invoice not found in this book.</p>;

  const discrepancy = invoice.items.find((item) => item.rate !== item.expectedRate);
  const updateStatus = (status: "approved" | "correction") => {
    setInvoice({ ...invoice, status });
    onNavigate({ type: "invoice", invoiceId });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-linesoft bg-surface2/45 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[12px] font-semibold text-ink">{invoice.number}</p>
            <p className="mt-1 text-[13px] text-muted">{invoice.supplier}</p>
            <p className="mt-1 text-[11.5px] text-faint">Due {invoice.dueDate}</p>
          </div>
          <div className="text-right">
            <p className="display-type text-[22px] font-semibold tabular text-ink">{inr(invoice.total)}</p>
            <Badge tone={invoice.status === "approved" ? "green" : invoice.status === "correction" ? "red" : "amber"} className="mt-2">
              {invoice.status === "approved" ? "Approved" : invoice.status === "correction" ? "Correction requested" : "Needs review"}
            </Badge>
          </div>
        </div>
      </div>

      {discrepancy && invoice.status === "review" && (
        <div className="flex gap-3 rounded-2xl border border-warning/30 bg-warning/[0.07] p-4">
          <CircleAlert size={19} className="mt-0.5 shrink-0 text-warning" />
          <div>
            <p className="text-[13px] font-semibold text-warning">Rate discrepancy detected</p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              {discrepancy.name}: billed {inr(discrepancy.rate)} vs agreed {inr(discrepancy.expectedRate)}.
            </p>
          </div>
        </div>
      )}

      <div>
        <AndroidSectionTitle title={`Bill files · ${invoice.attachments?.length ?? 0}`} subtitle="Tap any image or document to open" />
        <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-1">
          {invoice.attachments?.map((file, index) => (
            <button
              key={file.id}
              onClick={() => setSelectedFile(file)}
              className="android-press w-36 shrink-0 overflow-hidden rounded-2xl border border-linesoft bg-surface2 text-left"
            >
              <div className="relative h-28 overflow-hidden bg-[#d8d6ce]">
                {file.kind === "image" && file.src ? (
                  <img src={file.src} alt={file.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center text-muted">
                    <FileText size={26} />
                    <span className="mt-2 font-mono text-[10px]">PDF · {index + 1}/{invoice.attachments?.length}</span>
                  </div>
                )}
                <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
                  {index + 1}/{invoice.attachments?.length}
                </span>
              </div>
              <div className="p-2.5">
                <p className="truncate text-[11.5px] font-medium text-ink">{file.name}</p>
                <p className="mt-1 font-mono text-[10px] text-faint">{file.sizeLabel}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <AndroidSectionTitle title="Extracted line items" subtitle="Compare against the attached source" />
        <div className="overflow-hidden rounded-2xl border border-linesoft">
          {invoice.items.map((item) => (
            <div key={item.name} className="border-b border-linesoft p-4 last:border-b-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-ink">{item.name}</p>
                  <p className="mt-1 text-[11.5px] text-muted">
                    {item.quantity} {item.unit} · Billed {inr(item.rate)} · Expected {inr(item.expectedRate)}
                  </p>
                </div>
                <span className="text-[13.5px] font-semibold tabular text-ink">{inr(item.amount)}</span>
              </div>
            </div>
          ))}
          <div className="space-y-2 bg-surface2/40 p-4 text-[12.5px]">
            <div className="flex justify-between text-muted"><span>Subtotal</span><span className="tabular text-ink">{inr(invoice.subtotal)}</span></div>
            <div className="flex justify-between text-muted"><span>GST</span><span className="tabular text-ink">{inr(invoice.tax)}</span></div>
            <div className="flex justify-between border-t border-linesoft pt-2.5 font-semibold text-ink"><span>Total</span><span className="tabular text-lime">{inr(invoice.total)}</span></div>
          </div>
        </div>
      </div>

      <Notice>Attachment previews are prototype files. Approval is local only and does not post a purchase or initiate supplier payment.</Notice>
      {invoice.status === "review" && (
        <div className="grid grid-cols-2 gap-3">
          <AndroidButton variant="danger" onClick={() => updateStatus("correction")}>Request correction</AndroidButton>
          <AndroidButton variant="primary" onClick={() => updateStatus("approved")}>
            <Check size={17} />
            Approve locally
          </AndroidButton>
        </div>
      )}

      <AndroidSheet open={!!selectedFile} onClose={() => setSelectedFile(null)} title={selectedFile?.name} eyebrow={`${invoice.number} · Bill preview`} maxHeight="92%" zClass="z-[110]">
        {selectedFile && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl bg-[#111519]">
              {selectedFile.kind === "image" && selectedFile.src ? (
                <img src={selectedFile.src} alt={selectedFile.name} className="max-h-[58vh] w-full object-contain" />
              ) : (
                <div className="flex min-h-[360px] flex-col items-center justify-center p-6 text-center">
                  <FileText size={36} className="text-muted" />
                  <p className="mt-4 text-[15px] font-semibold text-ink">{selectedFile.name}</p>
                  <p className="mt-2 max-w-xs text-[12.5px] leading-relaxed text-muted">
                    Fictional PDF preview rendered from this invoice. External file upload is not connected.
                  </p>
                  <div className="mt-5 w-full max-w-sm rounded-2xl bg-[#eae8e1] p-5 text-left text-[#23261f]">
                    <p className="font-mono text-[11px] font-bold">TAX INVOICE · {invoice.number}</p>
                    <p className="mt-2 text-[12px] font-semibold">{invoice.supplier}</p>
                    <div className="mt-4 space-y-2">
                      {invoice.items.map((item) => (
                        <div key={item.name} className="flex justify-between gap-3 border-b border-[#c8c6bd] pb-2 text-[10px]">
                          <span>{item.name} · {item.quantity} {item.unit}</span>
                          <span className="font-mono">₹{item.amount.toLocaleString("en-IN")}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 flex justify-between border-t border-[#888] pt-2 font-mono text-[12px] font-bold">
                      <span>TOTAL</span>
                      <span>₹{invoice.total.toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-linesoft p-3">
                <p className="font-mono text-[10px] uppercase text-faint">Type</p>
                <p className="mt-1 text-[12px] text-ink">{selectedFile.mimeType}</p>
              </div>
              <div className="rounded-2xl border border-linesoft p-3">
                <p className="font-mono text-[10px] uppercase text-faint">Size</p>
                <p className="mt-1 text-[12px] text-ink">{selectedFile.sizeLabel}</p>
              </div>
            </div>
            <Notice>Fictional or locally staged attachment. Nothing is uploaded or shared.</Notice>
          </div>
        )}
      </AndroidSheet>
    </div>
  );
}

function SupplierSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { scopedBusinesses, setActiveBusinessId, setScope } = useVyavora();
  const inScope = scopedBusinesses.some((business) => business.id === "sharma");
  if (!inScope) {
    return (
      <div className="space-y-4">
        <Notice tone="warning">Krishna Trading Co. belongs to Sharma General Store’s book.</Notice>
        <AndroidButton
          variant="primary"
          className="w-full"
          onClick={() => {
            setActiveBusinessId("sharma");
            setScope("current");
          }}
        >
          Switch to Sharma book
        </AndroidButton>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <span className="flex h-13 w-13 items-center justify-center rounded-2xl border border-lime/25 bg-lime/12 font-mono text-[14px] font-semibold text-lime">KT</span>
        <div>
          <h3 className="display-type text-[18px] font-semibold text-ink">Krishna Trading Co.</h3>
          <p className="mt-1 text-[12px] text-muted">Wholesale grocery · 30 day terms</p>
          <Badge tone="green" dot className="mt-2">Active supplier</Badge>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-linesoft p-4">
          <p className="text-[11px] text-muted">Open payable</p>
          <p className="display-type mt-1 text-[20px] font-semibold tabular text-warning">₹64,200</p>
        </div>
        <div className="rounded-2xl border border-linesoft p-4">
          <p className="text-[11px] text-muted">On-time delivery</p>
          <p className="display-type mt-1 text-[20px] font-semibold tabular text-positive">94%</p>
        </div>
      </div>
      <AndroidButton variant="primary" className="w-full" onClick={() => onNavigate({ type: "invoice", invoiceId: "inv-krishna-88" })}>
        <FileText size={16} />
        Open latest invoice &amp; 3 bill files
      </AndroidButton>
    </div>
  );
}

function AccountingSheet() {
  const { scopedBusinesses } = useVyavora();
  const totals = scopedBusinesses.reduce(
    (acc, business) => ({ cash: acc.cash + business.cash, receivables: acc.receivables + business.receivables, payables: acc.payables + business.payables }),
    { cash: 0, receivables: 0, payables: 0 }
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {[
          ["Cash & bank", inr(totals.cash)],
          ["Receivables", inr(totals.receivables)],
          ["Payables", inr(totals.payables)],
          ["Net position", inr(totals.cash + totals.receivables - totals.payables)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-linesoft bg-surface2/45 p-4">
            <p className="text-[11px] text-muted">{label}</p>
            <p className="display-type mt-1.5 text-[18px] font-semibold tabular text-ink">{value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-linesoft p-4">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <FileText size={16} className="text-lime" />
          GST summary
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
          Draft outward supplies are available per book. No GST return has been prepared or filed.
        </p>
      </div>
      <Notice>Figures are fictional prototype data. Reconciliation actions do not touch external accounting software.</Notice>
    </div>
  );
}

function DashboardSheet({
  mode,
  onModeChange,
}: {
  mode: AndroidDashboardMode;
  onModeChange: (mode: AndroidDashboardMode) => void;
}) {
  const { activeBusiness, scopedBusinesses } = useVyavora();
  const options: {
    id: AndroidDashboardMode;
    title: string;
    detail: string;
    icon: typeof Layers3;
  }[] = [
    {
      id: "priority",
      title: "Priority",
      detail: "AI briefing → KPIs → quick actions → collections → approvals",
      icon: Layers3,
    },
    {
      id: "performance",
      title: "Performance",
      detail: "AI briefing → sales pulse → KPIs → customer position",
      icon: Sparkles,
    },
    {
      id: "operations",
      title: "Operations",
      detail: "AI briefing → counter actions → stock watch → business pulse",
      icon: Package,
    },
  ];

  return (
    <div className="space-y-4">
      <Notice tone="lime">
        Layout changes are visual only. Every module remains available, and {activeBusiness.name}’s accounting book is unchanged.
      </Notice>
      <div className="space-y-2.5">
        {options.map((option) => (
          <button
            key={option.id}
            aria-pressed={mode === option.id}
            onClick={() => onModeChange(option.id)}
            className={cn(
              "android-press flex min-h-[82px] w-full items-center gap-3 rounded-2xl border p-4 text-left",
              mode === option.id
                ? "border-lime/40 bg-lime/[0.08]"
                : "border-linesoft bg-surface2/40"
            )}
          >
            <span className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border",
              mode === option.id ? "border-lime/30 bg-lime/12 text-lime" : "border-linesoft bg-surface2 text-muted"
            )}>
              <option.icon size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-ink">{option.title}</span>
              <span className="mt-1 block text-[11.5px] leading-relaxed text-muted">{option.detail}</span>
            </span>
            {mode === option.id && <Check size={19} className="shrink-0 text-lime" />}
          </button>
        ))}
      </div>
      <div className="rounded-2xl border border-linesoft p-4">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
          <Building2 size={16} className="text-lime" />
          Current data scope
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          {scopedBusinesses.length === 1
            ? activeBusiness.name
            : `${scopedBusinesses.length} businesses in consolidated reporting scope`}.
          Switch scope from the business selector on Home.
        </p>
      </div>
    </div>
  );
}

function SettingsSheet({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { theme, toggleTheme, pushToast } = useVyavora();
  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-2xl border border-linesoft">
        <button onClick={toggleTheme} className="android-press flex min-h-[64px] w-full items-center gap-3 border-b border-linesoft px-4 text-left">
          {theme === "dark" ? <Moon size={20} className="text-lime" /> : <Sun size={20} className="text-lime" />}
          <span className="flex-1 text-[14px] font-medium text-ink">Appearance</span>
          <span className="text-[12.5px] capitalize text-muted">{theme}</span>
        </button>
        <button onClick={() => onNavigate({ type: "language" })} className="android-press flex min-h-[64px] w-full items-center gap-3 border-b border-linesoft px-4 text-left">
          <Languages size={20} className="text-lime" />
          <span className="flex-1 text-[14px] font-medium text-ink">Voice language</span>
          <ChevronRight size={18} className="text-faint" />
        </button>
        <button onClick={() => onNavigate({ type: "session" })} className="android-press flex min-h-[64px] w-full items-center gap-3 px-4 text-left">
          <Layers3 size={20} className="text-lime" />
          <span className="flex-1 text-[14px] font-medium text-ink">Background session UI</span>
          <ChevronRight size={18} className="text-faint" />
        </button>
      </div>
      <div className="rounded-2xl border border-linesoft p-4">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <ShieldCheck size={17} className="text-positive" />
          Android implementation boundary
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
          Visual React prototype for a future React Native + Kotlin app. No microphone permission, foreground service, wake-word engine, or native notification is running.
        </p>
      </div>
      <AndroidButton
        variant="secondary"
        className="w-full"
        onClick={() => pushToast("Prototype settings", "Preferences are held in local UI state and reset on reload.")}
      >
        About this prototype
      </AndroidButton>
    </div>
  );
}

function SessionSheet({
  voice,
  onMinimize,
  onEnd,
  onToggleKeepContext,
  onToggleBackgroundCard,
}: {
  voice: AndroidVoiceSession;
  onMinimize: () => void;
  onEnd: () => void;
  onToggleKeepContext: (value: boolean) => void;
  onToggleBackgroundCard: (value: boolean) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-lime/25 bg-lime/[0.06] p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lime text-limeink">
            {voice.phase === "speaking" ? <Volume2 size={20} /> : voice.muted ? <MicOff size={20} /> : <Mic size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-ink">
              {voice.active ? "Voice session available" : "No active voice session"}
            </p>
            <p className="mt-0.5 text-[11.5px] text-muted">
              {Math.floor(voice.elapsed / 60).toString().padStart(2, "0")}:{(voice.elapsed % 60).toString().padStart(2, "0")} · {voice.language}
            </p>
          </div>
          <Badge tone={voice.active ? "green" : "neutral"}>{voice.active ? "UI active" : "Idle"}</Badge>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-linesoft">
        <div className="flex min-h-[68px] items-center gap-3 border-b border-linesoft px-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium text-ink">Preserve transcript context</p>
            <p className="mt-0.5 text-[11.5px] text-muted">Keep this conversation available in the compact dock</p>
          </div>
          <AndroidSwitch checked={voice.keepContext} onChange={onToggleKeepContext} label="Preserve transcript context" />
        </div>
        <div className="flex min-h-[68px] items-center gap-3 px-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium text-ink">Show background-session card</p>
            <p className="mt-0.5 text-[11.5px] text-muted">Visual control only; voice capture is paused when minimized</p>
          </div>
          <AndroidSwitch checked={voice.showBackgroundCard} onChange={onToggleBackgroundCard} label="Show background session card" />
        </div>
      </div>

      <Notice tone="warning">
        Android microphone permission is not requested. This prototype does not run a foreground service, background listener, or wake-word engine. The “background” state only preserves UI and transcript context.
      </Notice>

      <div className="grid grid-cols-2 gap-3">
        <AndroidButton variant="secondary" onClick={onMinimize} disabled={!voice.active}>
          <Pause size={16} />
          Minimize to dock
        </AndroidButton>
        <AndroidButton variant="danger" onClick={onEnd} disabled={!voice.active}>
          <X size={16} />
          End session
        </AndroidButton>
      </div>
    </div>
  );
}

function LanguageSheet({ voice, onLanguage }: { voice: AndroidVoiceSession; onLanguage: (language: string) => void }) {
  return (
    <div className="space-y-2">
      {[
        ["English (India)", "English"],
        ["हिन्दी (Hindi)", "Hindi"],
        ["ਪੰਜਾਬੀ (Punjabi)", "Punjabi"],
        ["தமிழ் (Tamil)", "Tamil"],
        ["বাংলা (Bengali)", "Bengali"],
      ].map(([id, label]) => (
        <button
          key={id}
          onClick={() => onLanguage(id)}
          className={cn(
            "android-press flex min-h-[58px] w-full items-center gap-3 rounded-2xl border px-4 text-left",
            voice.language === id ? "border-lime/40 bg-lime/10" : "border-linesoft bg-surface2/40"
          )}
        >
          <Languages size={19} className="text-muted" />
          <span className="flex-1">
            <span className="block text-[14px] font-medium text-ink">{id}</span>
            <span className="mt-0.5 block text-[11px] text-muted">{label} · visual selection only</span>
          </span>
          {voice.language === id && <Check size={18} className="text-lime" />}
        </button>
      ))}
      <p className="pt-2 text-center text-[11px] leading-relaxed text-faint">
        No speech recognition or translation service is connected.
      </p>
    </div>
  );
}

function ModuleSheet({ module, onNavigate }: { module: string; onNavigate: (request: AndroidSheetRequest) => void }) {
  const mapping: Record<string, { title: string; detail: string; action?: AndroidSheetRequest }> = {
    sales: { title: "Sales & POS", detail: "Search saved sales or create a draft with customer/product autocomplete, notes, and bill images.", action: { type: "sales" } },
    customers: { title: "Customers", detail: "Open customer balances and prepare a local payment entry." },
    inventory: { title: "Inventory", detail: "Inspect low stock and prepare a purchase order draft.", action: { type: "stock" } },
    purchases: { title: "Purchases", detail: "Open supplier invoices and their attached bill images.", action: { type: "purchase" } },
    suppliers: { title: "Suppliers", detail: "Review Krishna Trading Co. and its source documents.", action: { type: "supplier" } },
    expenses: { title: "Expenses", detail: "Capture an operating expense as a local draft.", action: { type: "expense" } },
    accounting: { title: "Accounting", detail: "Inspect cash, receivables, payables, and draft GST summaries.", action: { type: "accounting" } },
    workspace: { title: "Business workspace", detail: "Choose a module from the Android workspace launcher." },
  };
  const content = mapping[module] ?? mapping.workspace;

  if (module === "customers") {
    return <CustomerModuleList onNavigate={onNavigate} />;
  }

  return (
    <div className="space-y-4">
      <Notice tone="lime">{content.detail}</Notice>
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: "New sale", request: { type: "sale" } as AndroidSheetRequest },
          { label: "Stock movement", request: { type: "stock" } as AndroidSheetRequest },
          { label: "Purchase invoices", request: { type: "purchase" } as AndroidSheetRequest },
          { label: "Add expense", request: { type: "expense" } as AndroidSheetRequest },
        ].map((item) => (
          <button key={item.label} onClick={() => onNavigate(item.request)} className="android-press flex min-h-[72px] items-center justify-between rounded-2xl border border-linesoft bg-surface2/45 px-4 text-left">
            <span className="text-[13px] font-semibold text-ink">{item.label}</span>
            <ChevronRight size={17} className="text-lime" />
          </button>
        ))}
      </div>
      {content.action && (
        <AndroidButton variant="primary" className="w-full" onClick={() => onNavigate(content.action!)}>
          Open {content.title}
          <ArrowRight size={16} />
        </AndroidButton>
      )}
    </div>
  );
}

function CustomerModuleList({ onNavigate }: { onNavigate: (request: AndroidSheetRequest) => void }) {
  const { visibleCustomers } = useVyavora();
  return (
    <div className="overflow-hidden rounded-2xl border border-linesoft">
      {visibleCustomers.map((customer) => (
        <button
          key={customer.id}
          onClick={() => onNavigate({ type: "customer", customerId: customer.id })}
          className="android-press flex min-h-[70px] w-full items-center gap-3 border-b border-linesoft px-4 text-left last:border-b-0"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface2 font-mono text-[10px] font-semibold text-muted">
            {customer.initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold text-ink">{customer.name}</span>
            <span className="mt-0.5 block text-[11.5px] text-muted">
              {customer.overdue > 0 ? `${inr(customer.overdue)} overdue` : "Current account"}
            </span>
          </span>
          <span className="text-[13.5px] font-semibold tabular text-ink">{inr(customer.outstanding)}</span>
          <ChevronRight size={16} className="text-faint" />
        </button>
      ))}
    </div>
  );
}

export function AndroidSheetHost({
  request,
  onNavigate,
  onClose,
  voice,
  onMinimizeVoice,
  onEndVoice,
  onToggleKeepContext,
  onToggleBackgroundCard,
  onSetVoiceLanguage,
  dashboardMode,
  onDashboardMode,
}: {
  request: AndroidSheetRequest | null;
  onNavigate: (request: AndroidSheetRequest) => void;
  onClose: () => void;
  voice: AndroidVoiceSession;
  onMinimizeVoice: () => void;
  onEndVoice: () => void;
  onToggleKeepContext: (value: boolean) => void;
  onToggleBackgroundCard: (value: boolean) => void;
  onSetVoiceLanguage: (language: string) => void;
  dashboardMode: AndroidDashboardMode;
  onDashboardMode: (mode: AndroidDashboardMode) => void;
}) {
  const { customers } = useVyavora();
  if (!request) return null;

  const titles: Record<AndroidSheetRequest["type"], { title: string; eyebrow: string }> = {
    business: { title: "Business scope", eyebrow: "Isolated accounting books" },
    notifications: { title: "Notifications", eyebrow: "Agent activity & approvals" },
    customer: { title: "Customer account", eyebrow: "Ledger & purchase history" },
    payment: { title: "Record payment", eyebrow: "Explicit review required" },
    sale: { title: "New sale draft", eyebrow: "Search customer & products · notes · bill images" },
    sales: { title: "Sales records", eyebrow: "Open any saved sale" },
    "sale-detail": { title: "Saved sale details", eyebrow: "Exact customer, items, notes & physical bills" },
    expense: { title: "Expense draft", eyebrow: "Spending workspace" },
    stock: { title: "Stock movement", eyebrow: "Inventory workspace" },
    purchase: { title: "Purchase workspace", eyebrow: "Invoices & bill files" },
    supplier: { title: "Supplier profile", eyebrow: "Purchase context" },
    accounting: { title: "Accounting summary", eyebrow: "Per-book position" },
    invoice: { title: "Invoice review", eyebrow: "Source-backed extraction" },
    settings: { title: "Android preferences", eyebrow: "Visual prototype" },
    session: { title: "Background session", eyebrow: "Visual controls only" },
    language: { title: "Voice language", eyebrow: "Simulated conversation" },
    dashboard: { title: "Adaptive dashboard", eyebrow: "Choose your home arrangement" },
    module: { title: "Business workspace", eyebrow: "Android launcher" },
  };

  const meta = titles[request.type];

  return (
    <AndroidSheet open onClose={onClose} title={meta.title} eyebrow={meta.eyebrow} maxHeight={["invoice", "sale", "sales", "sale-detail"].includes(request.type) ? "94%" : "90%"}>
      {request.type === "business" && <BusinessSheet onNavigate={onNavigate} />}
      {request.type === "notifications" && <NotificationsSheet onNavigate={onNavigate} />}
      {request.type === "customer" && (() => {
        const customer = customers.find((item) => item.id === request.customerId);
        return customer ? <CustomerSheet customer={customer} onPay={() => onNavigate({ type: "payment", customerId: customer.id })} /> : null;
      })()}
      {request.type === "payment" && (() => {
        const customer = customers.find((item) => item.id === request.customerId);
        return customer ? <PaymentSheet customer={customer} onDone={onClose} /> : null;
      })()}
      {request.type === "sale" && (
        <SaleDraftForm
          variant="android"
          onCancel={onClose}
          onSaved={(sale) => onNavigate({ type: "sale-detail", saleId: sale.id })}
        />
      )}
      {request.type === "sales" && <SalesSheet onNavigate={onNavigate} />}
      {request.type === "sale-detail" && <SaleDetailSheet saleId={request.saleId} />}
      {request.type === "expense" && <ExpenseEntrySheet onDone={onClose} />}
      {request.type === "stock" && <StockSheet onNavigate={onNavigate} />}
      {request.type === "purchase" && <PurchaseSheet onNavigate={onNavigate} />}
      {request.type === "supplier" && <SupplierSheet onNavigate={onNavigate} />}
      {request.type === "accounting" && <AccountingSheet />}
      {request.type === "invoice" && <InvoiceSheet invoiceId={request.invoiceId} onNavigate={onNavigate} />}
      {request.type === "settings" && <SettingsSheet onNavigate={onNavigate} />}
      {request.type === "dashboard" && (
        <DashboardSheet
          mode={dashboardMode}
          onModeChange={(mode) => {
            onDashboardMode(mode);
            onClose();
          }}
        />
      )}
      {request.type === "session" && (
        <SessionSheet
          voice={voice}
          onMinimize={onMinimizeVoice}
          onEnd={onEndVoice}
          onToggleKeepContext={onToggleKeepContext}
          onToggleBackgroundCard={onToggleBackgroundCard}
        />
      )}
      {request.type === "language" && (
        <LanguageSheet voice={voice} onLanguage={(language) => { onSetVoiceLanguage(language); onClose(); }} />
      )}
      {request.type === "module" && <ModuleSheet module={request.module} onNavigate={onNavigate} />}
    </AndroidSheet>
  );
}
