/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useRef, useState } from "react";
import {
  Building2,
  Camera,
  FileImage,
  FileText,
  ImagePlus,
  Info,
  Maximize2,
  Save,
  Trash2,
  UserRound,
} from "lucide-react";
import { Badge, Button, Modal } from "@/components/ui";
import { saleInr } from "@/lib/sales";
import { useVyavora } from "@/components/vyavora-provider";
import { cn } from "@/lib/utils";
import type { SaleAttachment, SaleRecord } from "@/types";

const statusView: Record<SaleRecord["status"], { label: string; tone: "blue" | "amber" | "green" | "red" }> = {
  draft: { label: "Local draft", tone: "blue" },
  unpaid: { label: "Unpaid", tone: "amber" },
  "part-paid": { label: "Part paid", tone: "amber" },
  paid: { label: "Paid", tone: "green" },
  overdue: { label: "Overdue", tone: "red" },
};

export function SaleDetail({
  sale,
  variant = "web",
  onPreviewAttachment,
}: {
  sale: SaleRecord;
  variant?: "web" | "android";
  onPreviewAttachment?: (file: SaleAttachment) => void;
}) {
  const { businesses, loadSale, saveSaleNotes, addSaleFiles, removeSaleAttachment, pushToast } = useVyavora();
  const [description, setDescription] = useState(sale.description);
  const [savingNotes, setSavingNotes] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [preview, setPreview] = useState<SaleAttachment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const business = businesses.find((item) => item.id === sale.businessId);
  const status = statusView[sale.status];
  const android = variant === "android";

  const openPreview = (file: SaleAttachment) => {
    if (onPreviewAttachment) {
      onPreviewAttachment(file);
      return;
    }
    if (!android) {
      setPreview(file);
      return;
    }
    if (file.src) window.open(file.src, "_blank", "noopener,noreferrer");
  };

  useEffect(() => {
    if (sale.detailed) return;
    setLoadError("");
    loadSale(sale.id).catch((e) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, [sale.id, sale.detailed, loadSale]);

  // Show the saved notes once they arrive.
  useEffect(() => setDescription(sale.description), [sale.description]);

  const saveNotes = () => {
    setSavingNotes(true);
    saveSaleNotes(sale.id, description.trim())
      .then(() => pushToast("Notes saved", sale.number, "success"))
      .catch((e) => pushToast("Notes not saved", e instanceof Error ? e.message : String(e), "warning"))
      .finally(() => setSavingNotes(false));
  };

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    addSaleFiles(sale.id, files);
  };

  return (
    <div className={cn("space-y-5", android ? "pb-2" : "p-5 sm:p-6")}>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(event) => {
          addFiles(event.target.files);
          event.currentTarget.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          addFiles(event.target.files);
          event.currentTarget.value = "";
        }}
      />

      <section className="ai-surface rounded-3xl p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-[12px] font-semibold text-lime">{sale.number}</p>
              <Badge tone={status.tone} dot>{status.label}</Badge>
            </div>
            <p className="display-type mt-3 text-[30px] font-semibold tracking-[-0.04em] tabular text-ink">
              {saleInr(sale.total)}
            </p>
            <p className="mt-1 text-[11.5px] text-muted">
              {sale.items.length} line {sale.items.length === 1 ? "item" : "items"} · {sale.attachments.length} physical bill {sale.attachments.length === 1 ? "image" : "images"}
            </p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-lime/25 bg-lime/12 text-lime">
            <FileText size={20} />
          </span>
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-lime/15 pt-3 text-[11.5px] text-muted">
          <Building2 size={14} className="text-lime" />
          <span className="truncate">{business?.name ?? sale.businessId}</span>
          <span className="text-line">·</span>
          <span className="shrink-0">Book isolated</span>
        </div>
      </section>

      <section className="rounded-2xl border border-linesoft bg-surface2/35 p-4">
        <div className="flex items-center gap-2">
          <UserRound size={16} className="text-lime" />
          <h3 className="display-type text-[14px] font-semibold text-ink">Customer snapshot</h3>
          <Badge className="ml-auto">Preserved</Badge>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">Name</p>
            <p className="mt-1 text-[13.5px] font-semibold text-ink">{sale.customer.name}</p>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">Customer ID</p>
            <p className="mt-1 font-mono text-[13px] font-semibold text-ink">{sale.customer.code}</p>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">Mobile number</p>
            <p className="mt-1 font-mono text-[12.5px] text-ink">{sale.customer.phone}</p>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">Internal customer ref</p>
            <p className="mt-1 font-mono text-[12px] text-muted">{sale.customer.id}</p>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="display-type text-[15px] font-semibold text-ink">Products &amp; amounts</h3>
            <p className="mt-0.5 text-[11.5px] text-muted">Exact quantities and rates stored on this sale</p>
          </div>
          <Badge>{sale.items.length}</Badge>
        </div>
        <div className="overflow-hidden rounded-2xl border border-linesoft">
          {!sale.detailed && (
            <p role={loadError ? "alert" : "status"} className="p-4 text-[12.5px] text-muted">
              {loadError ? `Could not load this sale: ${loadError}` : "Loading items…"}
            </p>
          )}
          {sale.items.map((item, index) => (
            <div key={item.id} className="border-b border-linesoft p-4 last:border-b-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-ink">
                    <span className="mr-2 font-mono text-[10px] text-faint">{String(index + 1).padStart(2, "0")}</span>
                    {item.productName}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-muted">{item.sku}</p>
                </div>
                <p className="shrink-0 text-[14px] font-semibold tabular text-ink">{saleInr(item.amount)}</p>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface2/55 p-3 text-[11.5px]">
                <div>
                  <p className="text-faint">Quantity</p>
                  <p className="mt-1 font-semibold tabular text-ink">{item.quantity} {item.unit}</p>
                </div>
                <div>
                  <p className="text-faint">Rate</p>
                  <p className="mt-1 font-semibold tabular text-ink">{saleInr(item.rate, 2)}</p>
                </div>
                <div>
                  <p className="text-faint">Product ref</p>
                  <p className="mt-1 truncate font-mono text-[10.5px] text-muted">{item.productId}</p>
                </div>
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between bg-surface2/55 px-4 py-3.5">
            <span className="text-[12.5px] font-medium text-muted">Stored sale total</span>
            <span className="display-type text-[19px] font-semibold tabular text-lime">{saleInr(sale.total)}</span>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-linesoft p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="display-type text-[14px] font-semibold text-ink">Description / additional notes</h3>
            <p className="mt-0.5 text-[11px] text-muted">Serves as extra sale information and is saved with the record</p>
          </div>
          <Badge tone={description.trim() === sale.description ? "neutral" : "lime"}>
            {description.trim() === sale.description ? "Saved" : "Edited"}
          </Badge>
        </div>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={android ? 4 : 3}
          maxLength={500}
          disabled={!sale.detailed}
          placeholder="Add delivery instructions, counter notes, or other sale information…"
          className="mt-3 w-full resize-none rounded-2xl border border-line bg-canvas p-3.5 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-lime"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="font-mono text-[10px] text-faint">{description.length}/500</span>
          <Button
            type="button"
            size="sm"
            variant={description.trim() === sale.description ? "secondary" : "primary"}
            disabled={savingNotes || !sale.detailed || description.trim() === sale.description}
            onClick={saveNotes}
            className="android-press min-h-11 rounded-xl"
          >
            <Save size={13} />
            Save notes
          </Button>
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="display-type text-[15px] font-semibold text-ink">Physical bill images</h3>
            <p className="mt-0.5 text-[11.5px] text-muted">Open, add, or remove photos on this exact sale</p>
          </div>
          <Badge tone={sale.attachments.length ? "lime" : "neutral"}>{sale.attachments.length} files</Badge>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()} className="android-press min-h-11 rounded-xl">
            <ImagePlus size={14} />
            Add images
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => cameraRef.current?.click()} className="android-press min-h-11 rounded-xl border border-linesoft">
            <Camera size={14} />
            Take photo
          </Button>
        </div>

        {sale.attachments.length > 0 ? (
          <div className={cn("mt-3 grid gap-3", android ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
            {sale.attachments.map((file, index) => (
              <article key={file.id} className="group relative overflow-hidden rounded-2xl border border-linesoft bg-surface2/40">
                <button type="button" onClick={() => openPreview(file)} className="relative block h-32 w-full overflow-hidden bg-canvas text-left">
                  {file.kind === "image" && file.src ? (
                    <img src={file.src} alt={file.name} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  ) : (
                    <span className="flex h-full flex-col items-center justify-center text-muted">
                      <FileImage size={25} />
                      <span className="mt-2 font-mono text-[10px]">{file.mimeType}</span>
                    </span>
                  )}
                  <span className="absolute left-2 top-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
                    {index + 1}/{sale.attachments.length}
                  </span>
                  <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all group-hover:bg-black/30 group-hover:opacity-100">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-limefill text-limeink"><Maximize2 size={15} /></span>
                  </span>
                </button>
                <div className="flex items-center gap-2 p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-medium text-ink">{file.name}</p>
                    <p className="mt-0.5 font-mono text-[9.5px] text-faint">{file.sizeLabel} · {file.addedAt}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => removeSaleAttachment(sale.id, file.id)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="mt-3 flex min-h-32 w-full flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-surface2/25 p-5 text-center hover:border-lime/40"
          >
            <FileImage size={23} className="text-faint" />
            <span className="mt-2 text-[12.5px] font-medium text-ink">No bill images yet</span>
            <span className="mt-1 text-[11px] text-muted">Tap to attach the physical bill for this sale</span>
          </button>
        )}
      </section>

      <div className="flex items-start gap-2 rounded-2xl border border-linesoft bg-surface2/35 p-3.5 text-[11px] leading-relaxed text-muted">
        <Info size={14} className="mt-0.5 shrink-0 text-lime" />
        <div>
          <p>Created {sale.createdAt} · Updated {sale.updatedAt}</p>
        </div>
      </div>

      {!android && (
        <Modal
          open={!!preview}
          onClose={() => setPreview(null)}
          title={preview?.name ?? "Physical bill image"}
          width="max-w-4xl"
        >
          {preview && (
            <div className="bg-[#111519] p-4 sm:p-6">
              {preview.src ? (
                <img src={preview.src} alt={preview.name} className="mx-auto max-h-[70vh] rounded-xl object-contain shadow-2xl" />
              ) : (
                <div className="flex min-h-72 flex-col items-center justify-center text-muted">
                  <FileImage size={32} />
                  <p className="mt-3 text-[13px]">{preview.name}</p>
                </div>
              )}
              <div className="mt-4 flex items-center justify-between gap-3 text-[11.5px] text-muted">
                <span>{preview.mimeType} · {preview.sizeLabel}</span>
                {preview.src && (
                  <a href={preview.src} download={preview.name} className="font-medium text-lime hover:underline">
                    Download local image
                  </a>
                )}
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
