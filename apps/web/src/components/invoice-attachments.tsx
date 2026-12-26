/* eslint-disable @next/next/no-img-element */
"use client";

import { useRef, useState, type DragEvent } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileImage,
  FileText,
  Maximize2,
  Paperclip,
  Plus,
  RotateCw,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge, Button, IconButton, Modal } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { cn, inr } from "@/lib/utils";
import type { Invoice, InvoiceAttachment } from "@/types";

function extension(name: string) {
  return name.split(".").pop()?.toUpperCase() ?? "FILE";
}

export function BillDocumentPreview({
  invoice,
  variant = "invoice",
  compact = false,
}: {
  invoice: Invoice;
  variant?: "invoice" | "challan" | "receipt";
  compact?: boolean;
}) {
  const title =
    variant === "invoice"
      ? "TAX INVOICE"
      : variant === "challan"
        ? "DELIVERY CHALLAN"
        : "PAYMENT RECEIPT";

  return (
    <div
      className={cn(
        "mx-auto bg-[#eae8e1] text-[#23261f] shadow-xl",
        compact ? "min-h-[170px] rounded-md p-3" : "min-h-[560px] max-w-2xl rounded-lg p-6 sm:p-8"
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#b8b8ae] pb-3">
        <div>
          <div
            className={cn(
              "flex items-center justify-center rounded bg-[#2a3526] font-mono font-bold text-white",
              compact ? "h-6 w-6 text-[9px]" : "h-9 w-9 text-[12px]"
            )}
          >
            {invoice.supplier
              .split(" ")
              .map((word) => word[0])
              .slice(0, 2)
              .join("")}
          </div>
          <p className={cn("mt-2 font-bold tracking-tight", compact ? "text-[8px]" : "text-[13px]")}>
            {invoice.supplier.toUpperCase()}
          </p>
          {!compact && <p className="mt-1 text-[10px] text-[#5c5e56]">Wholesale supply · New Delhi</p>}
        </div>
        <div className="text-right">
          <p className={cn("font-mono font-bold", compact ? "text-[7px]" : "text-[12px]")}>{title}</p>
          <p className={cn("mt-1 font-mono", compact ? "text-[6px]" : "text-[10px]")}>{invoice.number}</p>
          <p className={cn(compact ? "mt-0.5 text-[6px]" : "mt-1 text-[10px]")}>{invoice.date}</p>
        </div>
      </div>

      <div className={cn("grid grid-cols-2 gap-3", compact ? "mt-2 text-[6px]" : "mt-5 text-[11px]")}>
        <div>
          <p className="font-mono font-bold uppercase text-[#66685f]">Bill to</p>
          <p className="mt-1 font-semibold">Sharma General Store</p>
          {!compact && <p className="text-[#66685f]">Karol Bagh, New Delhi · 07AAACS1234A1Z5</p>}
        </div>
        <div className="text-right">
          <p className="font-mono font-bold uppercase text-[#66685f]">
            {variant === "receipt" ? "Receipt against" : "Due date"}
          </p>
          <p className="mt-1 font-semibold">{variant === "receipt" ? invoice.number : invoice.dueDate}</p>
        </div>
      </div>

      {variant === "receipt" ? (
        <div className={cn("text-center", compact ? "py-4" : "my-10 py-12")}>
          <p className={cn("font-mono uppercase text-[#66685f]", compact ? "text-[6px]" : "text-[10px]")}>
            Amount received
          </p>
          <p className={cn("font-mono font-bold", compact ? "mt-1 text-[14px]" : "mt-3 text-4xl")}>
            {inr(invoice.total)}
          </p>
          {!compact && (
            <p className="mt-3 text-[11px] text-[#66685f]">
              UPI reference VYV-DEMO-2026-0884 · Prototype receipt
            </p>
          )}
        </div>
      ) : (
        <>
          <div className={cn(compact ? "mt-2 space-y-1.5" : "mt-6 space-y-3")}>
            {invoice.items.map((item) => (
              <div
                key={item.name}
                className={cn(
                  "flex justify-between gap-3 border-b border-[#cfcec5]",
                  compact ? "pb-1 text-[6px]" : "pb-2.5 text-[11px]"
                )}
              >
                <span>
                  <strong>{item.name}</strong>
                  <br />
                  <span className="text-[#606259]">
                    {item.quantity} {item.unit}
                    {variant === "invoice" ? ` × ₹${item.rate}` : ""}
                  </span>
                </span>
                <span className="shrink-0 font-mono font-bold">
                  {variant === "invoice" ? `₹${item.amount.toLocaleString("en-IN")}` : "Received"}
                </span>
              </div>
            ))}
          </div>

          {variant === "invoice" && (
            <div className={cn("ml-auto", compact ? "mt-2 w-24 space-y-0.5 text-[6px]" : "mt-6 w-56 space-y-2 text-[11px]")}>
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono">₹{invoice.subtotal.toLocaleString("en-IN")}</span>
              </div>
              <div className="flex justify-between">
                <span>GST</span>
                <span className="font-mono">₹{invoice.tax.toLocaleString("en-IN")}</span>
              </div>
              <div className={cn("flex justify-between border-t border-[#777] font-bold", compact ? "pt-1 text-[7px]" : "pt-2 text-[13px]")}>
                <span>TOTAL</span>
                <span className="font-mono">₹{invoice.total.toLocaleString("en-IN")}</span>
              </div>
            </div>
          )}
        </>
      )}

      {!compact && (
        <p className="mt-10 border-t border-[#cfcec5] pt-4 text-center text-[9px] text-[#6d6e66]">
          Fictional source document generated for the Vyavora prototype · Not a valid tax document
        </p>
      )}
    </div>
  );
}

function AttachmentThumbnail({ invoice, attachment }: { invoice: Invoice; attachment: InvoiceAttachment }) {
  if (attachment.kind === "image" && attachment.src) {
    return <img src={attachment.src} alt={attachment.name} className="h-full w-full object-cover" />;
  }
  if (attachment.preview) {
    return (
      <div className="h-full w-full overflow-hidden bg-[#d8d6ce] p-1.5">
        <BillDocumentPreview invoice={invoice} variant={attachment.preview} compact />
      </div>
    );
  }
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface2 text-muted">
      {attachment.kind === "pdf" ? <FileText size={24} /> : <File size={24} />}
      <span className="font-mono text-[10px] font-medium">{extension(attachment.name)}</span>
    </div>
  );
}

function AttachmentSurface({
  invoice,
  attachment,
  zoom,
  rotation,
}: {
  invoice: Invoice;
  attachment: InvoiceAttachment;
  zoom: number;
  rotation: number;
}) {
  if (attachment.kind === "image" && attachment.src) {
    return (
      <div className="flex min-h-full min-w-full items-center justify-center overflow-auto p-4">
        <img
          src={attachment.src}
          alt={attachment.name}
          className="max-h-full max-w-full rounded-md object-contain shadow-2xl transition-transform duration-200"
          style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
        />
      </div>
    );
  }

  if (attachment.kind === "pdf" && attachment.src && attachment.local) {
    return (
      <iframe
        src={attachment.src}
        title={attachment.name}
        className="h-full min-h-[560px] w-full rounded-md border-0 bg-white"
      />
    );
  }

  if (attachment.preview) {
    return (
      <div className="flex min-h-full items-start justify-center overflow-auto p-5">
        <div style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}>
          <BillDocumentPreview invoice={invoice} variant={attachment.preview} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
      <span className="os-panel flex h-16 w-16 items-center justify-center rounded-2xl text-muted">
        <File size={28} />
      </span>
      <h3 className="display-type mt-4 text-[17px] font-semibold text-ink">{attachment.name}</h3>
      <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted">
        This local file is attached for reference. It is staged only in this browser and is not uploaded.
      </p>
      {attachment.src && (
        <a href={attachment.src} download={attachment.name} className="mt-5">
          <Button size="sm" variant="primary">
            <Download size={14} />
            Download local file
          </Button>
        </a>
      )}
    </div>
  );
}

function FileViewer({
  invoice,
  attachments,
  active,
  open,
  onClose,
  onSelect,
}: {
  invoice: Invoice;
  attachments: InvoiceAttachment[];
  active: InvoiceAttachment | null;
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const { removeInvoiceAttachment, pushToast } = useVyavora();
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  if (!active) return null;

  const index = Math.max(0, attachments.findIndex((item) => item.id === active.id));
  const select = (id: string) => {
    onSelect(id);
    setZoom(1);
    setRotation(0);
  };
  const move = (delta: number) => {
    if (!attachments.length) return;
    select(attachments[(index + delta + attachments.length) % attachments.length].id);
  };

  const download = () => {
    if (active.src) {
      const anchor = document.createElement("a");
      anchor.href = active.src;
      anchor.download = active.name;
      anchor.click();
      pushToast("Bill file downloaded", active.local ? "The local prototype file was downloaded." : "The sample bill image was downloaded.");
    } else {
      pushToast(
        "In-browser fictional document",
        "This sample PDF is rendered from invoice data. No external file was downloaded."
      );
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`${active.name} · ${index + 1} of ${attachments.length}`} width="max-w-6xl">
      <div className="flex flex-col bg-canvas">
        <div className="flex flex-wrap items-center gap-2 border-b border-linesoft bg-surface px-4 py-2.5 sm:px-5">
          <Badge tone={active.local ? "lime" : "neutral"}>
            {active.local ? "Local prototype file" : "Sample bill document"}
          </Badge>
          <span className="font-mono text-[11px] text-muted">
            {active.mimeType} · {active.sizeLabel}
          </span>
          <span className="text-line">·</span>
          <span className="font-mono text-[11px] text-faint">Added {active.addedAt}</span>
          <div className="flex-1" />
          <IconButton label="Previous file" onClick={() => move(-1)} disabled={attachments.length < 2}>
            <ChevronLeft size={16} />
          </IconButton>
          <IconButton label="Next file" onClick={() => move(1)} disabled={attachments.length < 2}>
            <ChevronRight size={16} />
          </IconButton>
          <span className="mx-1 h-4 w-px bg-linesoft" />
          <IconButton label="Zoom out" onClick={() => setZoom((value) => Math.max(0.6, value - 0.2))}>
            <ZoomOut size={15} />
          </IconButton>
          <span className="w-11 text-center font-mono text-[11px] tabular text-muted">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton label="Zoom in" onClick={() => setZoom((value) => Math.min(2.4, value + 0.2))}>
            <ZoomIn size={15} />
          </IconButton>
          <IconButton label="Rotate preview" onClick={() => setRotation((value) => (value + 90) % 360)}>
            <RotateCw size={15} />
          </IconButton>
          <IconButton label="Download file" onClick={download}>
            <Download size={15} />
          </IconButton>
          <IconButton
            label="Remove bill file"
            className="hover:bg-danger/10 hover:text-danger"
            onClick={() => {
              const next = attachments.filter((item) => item.id !== active.id);
              removeInvoiceAttachment(invoice.id, active.id);
              if (next[0]) select(next[0].id);
              else onClose();
            }}
          >
            <Trash2 size={15} />
          </IconButton>
        </div>

        <div className="relative h-[58vh] min-h-[380px] overflow-auto bg-[#111519]">
          <AttachmentSurface invoice={invoice} attachment={active} zoom={zoom} rotation={rotation} />
        </div>

        <div className="border-t border-linesoft bg-surface p-3">
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {attachments.map((item, itemIndex) => (
              <button
                key={item.id}
                onClick={() => select(item.id)}
                className={cn(
                  "flex w-48 shrink-0 items-center gap-2.5 rounded-lg border p-2 text-left transition-all",
                  item.id === active.id
                    ? "border-lime/50 bg-lime/[0.08]"
                    : "border-linesoft bg-surface2/45 hover:border-line"
                )}
              >
                <span className="h-11 w-10 shrink-0 overflow-hidden rounded border border-linesoft">
                  <AttachmentThumbnail invoice={invoice} attachment={item} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-medium text-ink">{item.name}</span>
                  <span className="mt-0.5 block font-mono text-[10px] text-faint">
                    {itemIndex + 1}/{attachments.length} · {extension(item.name)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function InvoiceAttachmentStrip({ invoice }: { invoice: Invoice }) {
  const { addInvoiceFiles } = useVyavora();
  const attachments = invoice.attachments ?? [];
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const active = attachments.find((item) => item.id === activeId) ?? null;

  const process = (files: FileList | null) => {
    if (files?.length) addInvoiceFiles(invoice.id, files);
  };
  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    process(event.dataTransfer.files);
  };

  return (
    <section className="border-b border-linesoft bg-surface/70 px-5 py-4 sm:px-6">
      <input ref={fileRef} type="file" multiple accept="image/*,.pdf,application/pdf" className="hidden" onChange={(event) => { process(event.target.files); event.currentTarget.value = ""; }} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => { process(event.target.files); event.currentTarget.value = ""; }} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime">
            <Paperclip size={15} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="display-type text-[14px] font-semibold text-ink">Bill files &amp; images</h3>
              <Badge>{attachments.length} attached</Badge>
            </div>
            <p className="mt-0.5 text-[11.5px] text-muted">Open any page, or stage more images and PDFs for this invoice</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => cameraRef.current?.click()}>
            <Camera size={13} />
            <span className="hidden sm:inline">Scan bill</span>
          </Button>
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload size={13} />
            Add files
          </Button>
        </div>
      </div>

      <div
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={cn("no-scrollbar mt-3.5 flex gap-3 overflow-x-auto rounded-xl p-1 transition-colors", dragging && "bg-lime/[0.08] ring-1 ring-lime/40")}
      >
        {attachments.map((attachment, index) => (
          <article
            key={attachment.id}
            className="group relative w-38 shrink-0 overflow-hidden rounded-xl border border-linesoft bg-canvas transition-all hover:border-lime/35 hover:shadow-[var(--shadow-panel)] sm:w-42"
          >
            <button onClick={() => setActiveId(attachment.id)} className="block w-full text-left">
              <div className="relative h-26 overflow-hidden border-b border-linesoft bg-surface2">
                <AttachmentThumbnail invoice={invoice} attachment={attachment} />
                <span className="absolute left-2 top-2 rounded border border-white/15 bg-black/65 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-white backdrop-blur-sm">
                  {index + 1}/{attachments.length}
                </span>
                <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all group-hover:bg-black/35 group-hover:opacity-100">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-limefill text-limeink">
                    <Maximize2 size={14} />
                  </span>
                </span>
              </div>
              <div className="p-2.5">
                <p className="truncate text-[11.5px] font-medium text-ink">{attachment.name}</p>
                <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-faint">
                  <span>{extension(attachment.name)}</span>
                  <span>{attachment.sizeLabel}</span>
                </div>
              </div>
            </button>
          </article>
        ))}

        <button
          onClick={() => fileRef.current?.click()}
          className="flex h-[146px] w-38 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface2/30 text-muted transition-colors hover:border-lime/45 hover:bg-lime/[0.05] hover:text-lime sm:w-42"
        >
          <Plus size={20} />
          <span className="mt-2 text-[12px] font-medium">Add bill pages</span>
          <span className="mt-1 text-[10.5px] text-faint">Drop files or browse</span>
        </button>
      </div>

      <FileViewer
        invoice={invoice}
        attachments={attachments}
        active={active}
        open={!!active}
        onClose={() => setActiveId(null)}
        onSelect={setActiveId}
      />
    </section>
  );
}

export function InvoiceAttachmentPanel({ invoice }: { invoice: Invoice }) {
  const { addInvoiceFiles, removeInvoiceAttachment } = useVyavora();
  const attachments = invoice.attachments ?? [];
  const [activeId, setActiveId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const active = attachments.find((item) => item.id === activeId) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <input ref={fileRef} type="file" multiple accept="image/*,.pdf,application/pdf" className="hidden" onChange={(event) => { if (event.target.files?.length) addInvoiceFiles(invoice.id, event.target.files); event.currentTarget.value = ""; }} />
      <div className="border-b border-linesoft p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="display-type text-[14.5px] font-semibold text-ink">Attached bill files</h3>
            <p className="mt-0.5 text-[11.5px] text-muted">Compare any source with extracted line items</p>
          </div>
          <Badge tone="lime">{attachments.length} files</Badge>
        </div>
        <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => fileRef.current?.click()}>
          <Upload size={13} />
          Add images or PDFs
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {attachments.map((attachment) => (
          <div key={attachment.id} className="os-panel-interactive flex items-center gap-3 rounded-xl p-2.5">
            <button onClick={() => setActiveId(attachment.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className="h-14 w-13 shrink-0 overflow-hidden rounded-lg border border-linesoft">
                <AttachmentThumbnail invoice={invoice} attachment={attachment} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-ink">{attachment.name}</span>
                <span className="mt-1 block font-mono text-[10.5px] text-muted">
                  {extension(attachment.name)} · {attachment.sizeLabel}
                </span>
                <span className="mt-1 flex items-center gap-1 text-[10.5px] text-lime">
                  <ExternalLink size={10} />
                  Open preview
                </span>
              </span>
            </button>
            <IconButton label={`Remove ${attachment.name}`} className="h-8 w-8 hover:bg-danger/10 hover:text-danger" onClick={() => removeInvoiceAttachment(invoice.id, attachment.id)}>
              <Trash2 size={13} />
            </IconButton>
          </div>
        ))}
        {attachments.length === 0 && (
          <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <FileImage size={24} className="text-faint" />
            <p className="mt-3 text-[13px] font-medium text-ink">No bill files attached</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">Add one or more bill images or PDF pages.</p>
          </div>
        )}
      </div>

      <FileViewer
        invoice={invoice}
        attachments={attachments}
        active={active}
        open={!!active}
        onClose={() => setActiveId(null)}
        onSelect={setActiveId}
      />
    </div>
  );
}
