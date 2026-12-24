"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  Building2,
  Check,
  CircleAlert,
  Download,
  FileCheck2,
  FileText,
  Package,
  PackagePlus,
  Search,
  Send,
  Sparkles,
  Paperclip,
  Truck,
} from "lucide-react";
import { Badge, Button, EmptyState, Modal } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { InvoiceAttachmentPanel, InvoiceAttachmentStrip } from "@/components/invoice-attachments";
import { products } from "@/data/mock";
import { cn, inr } from "@/lib/utils";
import type { Invoice, Product } from "@/types";

export function InventoryTable({ onCreatePO }: { onCreatePO?: () => void }) {
  const { scopedBusinesses, pushToast } = useVyavora();
  const scopedIds = scopedBusinesses.map((business) => business.id);
  const [adjustments, setAdjustments] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "low" | "healthy">("all");
  const [sort, setSort] = useState<"name" | "stock" | "value">("name");
  const [descending, setDescending] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustProduct, setAdjustProduct] = useState(products[0].id);
  const [quantity, setQuantity] = useState("10");
  const [movement, setMovement] = useState<"received" | "damaged" | "count">("received");

  const items = products
    .filter((product) => scopedIds.includes(product.businessId))
    .map((product) => ({
      ...product,
      stock: Math.max(0, product.stock + (adjustments[product.id] ?? 0)),
    }))
    .filter((product) => {
      const matchesQuery = `${product.name} ${product.sku} ${product.supplier}`
        .toLowerCase()
        .includes(query.toLowerCase());
      const matchesFilter =
        filter === "all" ||
        (filter === "low" ? product.stock <= product.reorderAt : product.stock > product.reorderAt);
      return matchesQuery && matchesFilter;
    })
    .sort((a, b) => {
      const result =
        sort === "name"
          ? a.name.localeCompare(b.name)
          : sort === "stock"
            ? a.stock - b.stock
            : a.stock * a.purchaseRate - b.stock * b.purchaseRate;
      return descending ? -result : result;
    });

  const allScoped = products
    .filter((product) => scopedIds.includes(product.businessId))
    .map((product) => ({
      ...product,
      stock: Math.max(0, product.stock + (adjustments[product.id] ?? 0)),
    }));
  const lowCount = allScoped.filter((product) => product.stock <= product.reorderAt).length;
  const stockValue = allScoped.reduce(
    (sum, product) => sum + product.stock * product.purchaseRate,
    0
  );

  const exportCsv = () => {
    const csv = [
      "SKU,Product,Category,Stock,Unit,Reorder level,Stock value",
      ...items.map(
        (item) =>
          `${item.sku},"${item.name}",${item.category},${item.stock},"${item.unit}",${item.reorderAt},${item.stock * item.purchaseRate}`
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "vyavora-inventory-prototype.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    pushToast("Inventory CSV exported", "Exported from fictional prototype data.");
  };

  const submitAdjustment = () => {
    const amount = Number(quantity);
    if (!amount || amount <= 0) return;
    const delta =
      movement === "damaged"
        ? -amount
        : movement === "count"
          ? amount - (allScoped.find((item) => item.id === adjustProduct)?.stock ?? 0)
          : amount;
    setAdjustments((current) => ({
      ...current,
      [adjustProduct]: (current[adjustProduct] ?? 0) + delta,
    }));
    setAdjustOpen(false);
    setQuantity("10");
    pushToast(
      "Stock movement saved in prototype",
      `${movement === "damaged" ? "Damaged stock removed" : movement === "count" ? "Cycle count applied" : "Stock received"} · no external inventory system changed.`,
      "success"
    );
  };

  return (
    <section className="animate-os-enter flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Telemetry Strip */}
      <div className="grid grid-cols-3 border-b border-linesoft bg-surface">
        <div className="border-r border-linesoft px-5 py-4 sm:px-6">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
            Active SKUs
          </p>
          <p className="display-type mt-1.5 text-[22px] font-semibold tabular text-ink">
            {allScoped.length}
          </p>
        </div>
        <div className="border-r border-linesoft px-5 py-4 sm:px-6">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
            Stock valuation
          </p>
          <p className="display-type mt-1.5 text-[22px] font-semibold tabular text-ink">
            {inr(stockValue)}
          </p>
        </div>
        <div className="px-5 py-4 sm:px-6">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
            Reorder alerts
          </p>
          <p
            className={cn(
              "display-type mt-1.5 text-[22px] font-semibold tabular",
              lowCount ? "text-warning" : "text-positive"
            )}
          >
            {lowCount}{" "}
            <span className="font-sans text-[12px] font-normal text-muted">low stock</span>
          </p>
        </div>
      </div>

      {/* Action Header */}
      <div className="flex flex-col gap-3 border-b border-linesoft bg-surface/80 px-5 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="display-type text-[18px] font-semibold tracking-[-0.025em] text-ink">
            Inventory &amp; stock velocity
          </h2>
          <p className="mt-1 text-[12.5px] text-muted">
            Scoped stock across{" "}
            {scopedBusinesses.length === 1
              ? scopedBusinesses[0].name
              : `${scopedBusinesses.length} selected books`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Download size={13} />
            Export
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAdjustOpen(true)}>
            <PackagePlus size={13} />
            Stock movement
          </Button>
          {onCreatePO && (
            <Button size="sm" variant="primary" onClick={onCreatePO}>
              <FileText size={13} />
              Create PO draft
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 border-b border-linesoft bg-surface/55 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
        <label className="relative flex-1 sm:max-w-sm">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search product, SKU or supplier…"
            className="os-well h-9 w-full rounded-lg pl-9 pr-3 text-[13px] text-ink outline-none placeholder:text-faint focus:border-lime/55"
          />
        </label>

        <div className="os-well inline-flex self-start rounded-lg p-1 sm:self-auto">
          {(["all", "low", "healthy"] as const).map((item) => (
            <button
              key={item}
              onClick={() => setFilter(item)}
              className={cn(
                "rounded-md px-3 py-1.5 text-[11.5px] font-medium capitalize transition-colors",
                filter === item
                  ? "bg-surface2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              )}
            >
              {item === "all" ? "All stock" : item === "low" ? "Low stock" : "Healthy"}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Package size={20} />}
          title="No products match"
          detail="Clear your filters or switch to a business with inventory in this demo."
          action={
            <Button
              size="sm"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[880px] text-left">
            <thead className="sticky top-0 z-10 border-b border-linesoft bg-surface/95 font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint backdrop-blur-md">
              <tr>
                <th className="px-6 py-3.5 font-medium">
                  <button
                    className="flex items-center gap-1.5 uppercase hover:text-ink"
                    onClick={() => {
                      if (sort === "name") setDescending(!descending);
                      else {
                        setSort("name");
                        setDescending(false);
                      }
                    }}
                  >
                    Product &amp; SKU
                    <ArrowDownUp size={11} />
                  </button>
                </th>
                <th className="px-4 py-3.5 font-medium">Category</th>
                <th className="px-4 py-3.5 font-medium">
                  <button
                    className="flex items-center gap-1.5 uppercase hover:text-ink"
                    onClick={() => {
                      if (sort === "stock") setDescending(!descending);
                      else {
                        setSort("stock");
                        setDescending(true);
                      }
                    }}
                  >
                    Available stock
                    <ArrowDownUp size={11} />
                  </button>
                </th>
                <th className="px-4 py-3.5 font-medium">Purchase rate</th>
                <th className="px-4 py-3.5 font-medium">Sale rate</th>
                <th className="px-4 py-3.5 font-medium">Primary supplier</th>
                <th className="px-6 py-3.5 text-right font-medium">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-linesoft bg-surface/40">
              {items.map((item) => {
                const low = item.stock <= item.reorderAt;
                const critical = item.stock < item.reorderAt / 2;
                const marginPct = Math.round(
                  ((item.saleRate - item.purchaseRate) / Math.max(1, item.saleRate)) * 100
                );
                return (
                  <tr
                    key={item.id}
                    onClick={() => setSelected(item)}
                    className="group cursor-pointer transition-colors hover:bg-surface2/75"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3.5">
                        <span
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                            low
                              ? "border-warning/25 bg-warning/10 text-warning"
                              : "border-linesoft bg-surface2 text-muted"
                          )}
                        >
                          <Package size={15} />
                        </span>
                        <div>
                          <p className="text-[13.5px] font-medium text-ink">{item.name}</p>
                          <p className="mt-0.5 font-mono text-[11px] text-faint">{item.sku}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-[12.5px] text-muted">{item.category}</td>
                    <td className="px-4 py-4">
                      <p
                        className={cn(
                          "text-[13.5px] font-semibold tabular",
                          low ? "text-warning" : "text-ink"
                        )}
                      >
                        {item.stock}{" "}
                        <span className="text-[11.5px] font-normal text-muted">{item.unit}</span>
                      </p>
                      <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-surface3">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            critical ? "bg-danger" : low ? "bg-warning" : "bg-positive"
                          )}
                          style={{
                            width: `${Math.min(100, (item.stock / (item.reorderAt * 2)) * 100)}%`,
                          }}
                        />
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-faint">
                        Reorder at {item.reorderAt}
                      </p>
                    </td>
                    <td className="px-4 py-4 text-[13px] tabular text-muted">
                      {inr(item.purchaseRate)}
                    </td>
                    <td className="px-4 py-4">
                      <span className="text-[13.5px] font-semibold tabular text-ink">
                        {inr(item.saleRate)}
                      </span>
                      <span className="mt-0.5 block font-mono text-[10.5px] text-positive">
                        {marginPct}% margin
                      </span>
                    </td>
                    <td className="max-w-44 truncate px-4 py-4 text-[12.5px] text-muted">
                      {item.supplier}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Badge
                        tone={low ? (critical ? "red" : "amber") : "green"}
                        dot
                      >
                        {low ? (critical ? "Critical" : "Reorder") : "Healthy"}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title="Product & stock movement"
        width="max-w-xl"
      >
        {selected && (
          <div className="p-5 sm:p-6">
            <div className="flex items-start gap-3.5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-lime/25 bg-lime/12 text-lime">
                <Package size={20} />
              </span>
              <div>
                <h3 className="display-type text-[16px] font-semibold text-ink">
                  {selected.name}
                </h3>
                <p className="mt-1 font-mono text-[11.5px] text-muted">
                  {selected.sku} · {selected.category}
                </p>
              </div>
            </div>

            <div className="os-well mt-5 grid grid-cols-3 rounded-xl p-4">
              <div>
                <p className="font-mono text-[10.5px] uppercase text-faint">Available</p>
                <p className="display-type mt-1 text-[18px] font-semibold tabular text-ink">
                  {selected.stock}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10.5px] uppercase text-faint">Purchase rate</p>
                <p className="display-type mt-1 text-[18px] font-semibold tabular text-ink">
                  {inr(selected.purchaseRate)}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10.5px] uppercase text-faint">Sale rate</p>
                <p className="display-type mt-1 text-[18px] font-semibold tabular text-ink">
                  {inr(selected.saleRate)}
                </p>
              </div>
            </div>

            <h4 className="mb-2.5 mt-5 font-mono text-[10.5px] font-medium uppercase tracking-[0.1em] text-faint">
              Recent stock movements
            </h4>
            <div className="os-well divide-y divide-linesoft overflow-hidden rounded-xl">
              {[
                { title: "Sale · POS-1048", qty: "−2", time: "Today, 11:32" },
                { title: "Purchase · KTC/0879", qty: "+20", time: "18 Jun 2026" },
                { title: "Cycle count", qty: "0", time: "15 Jun 2026" },
              ].map((entry) => (
                <div key={entry.title} className="flex items-center px-4 py-3 text-[12.5px]">
                  <div className="flex-1">
                    <p className="font-medium text-ink">{entry.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-faint">{entry.time}</p>
                  </div>
                  <span
                    className={cn(
                      "font-mono text-[13px] font-semibold tabular",
                      entry.qty.startsWith("+")
                        ? "text-positive"
                        : entry.qty.startsWith("−")
                          ? "text-danger"
                          : "text-muted"
                    )}
                  >
                    {entry.qty}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <Button variant="ghost" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setAdjustProduct(selected.id);
                  setSelected(null);
                  setAdjustOpen(true);
                }}
              >
                Add stock movement
                <ArrowRight size={13} />
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Record stock movement"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <label className="block">
            <span className="mb-2 block text-[12px] font-medium text-muted">Product</span>
            <select
              value={adjustProduct}
              onChange={(event) => setAdjustProduct(event.target.value)}
              className="os-well h-10.5 w-full rounded-xl px-3 text-[13px] text-ink outline-none focus:border-lime"
            >
              {allScoped.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.stock} available
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3.5">
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Movement type</span>
              <select
                value={movement}
                onChange={(event) => setMovement(event.target.value as typeof movement)}
                className="os-well h-10.5 w-full rounded-xl px-3 text-[13px] text-ink outline-none focus:border-lime"
              >
                <option value="received">Stock received</option>
                <option value="damaged">Damaged / removed</option>
                <option value="count">Set cycle count</option>
              </select>
            </label>
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Quantity</span>
              <input
                type="number"
                min="1"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                className="os-well h-10.5 w-full rounded-xl px-3 text-[13.5px] font-semibold tabular text-ink outline-none focus:border-lime"
              />
            </label>
          </div>

          <p className="os-well rounded-xl p-3.5 text-[11.5px] leading-relaxed text-muted">
            This adjustment only updates local prototype stock. It does not create a real purchase, accounting entry, or supplier notification.
          </p>

          <div className="flex justify-end gap-2.5 pt-1">
            <Button variant="ghost" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!Number(quantity)}
              onClick={submitAdjustment}
            >
              Save prototype movement
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}

export { InvoiceReview } from "@/components/invoice-review";

export function PurchaseOrderDraft({ onReviewInvoice }: { onReviewInvoice?: () => void }) {
  const {
    activeBusiness,
    pushToast,
    scopedBusinesses,
    setActiveBusinessId,
    setScope,
  } = useVyavora();
  const inScope = scopedBusinesses.length === 1 && scopedBusinesses[0].id === "sharma";

  const initial = [
    {
      name: "Aashirvaad Atta · 10 kg",
      sku: "FMCG-ATT-010",
      qty: 40,
      rate: 425,
      unit: "bags",
    },
    {
      name: "Fortune Sunflower Oil · 1 L",
      sku: "FMCG-OIL-015",
      qty: 48,
      rate: 122,
      unit: "pouches",
    },
    {
      name: "Surf Excel Easy Wash · 1 kg",
      sku: "HPC-SRF-001",
      qty: 24,
      rate: 112,
      unit: "packs",
    },
  ];

  const [items, setItems] = useState(initial);
  const [supplier, setSupplier] = useState("Krishna Trading Co.");
  const [delivery, setDelivery] = useState("24 Jun 2026");
  const [saved, setSaved] = useState(false);

  const subtotal = items.reduce((sum, item) => sum + item.qty * item.rate, 0);
  const tax = Math.round(subtotal * 0.06);
  const total = subtotal + tax;

  const updateQty = (index: number, qty: number) => {
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, qty: Math.max(0, qty) } : item
      )
    );
    setSaved(false);
  };

  if (!inScope) {
    return (
      <EmptyState
        icon={<FileText size={20} />}
        title="Choose one business for this PO draft"
        detail="This guided purchase draft belongs to Sharma General Store. Consolidated and other business books are kept separate."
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
              Purchase order draft
            </h2>
            <Badge tone={saved ? "green" : "neutral"}>
              {saved ? "Draft saved locally" : "Editable draft"}
            </Badge>
          </div>
          <p className="mt-1 font-mono text-[11.5px] text-muted">
            PO-SGS-0026 · Composed by Vyavora Procurement Agent
          </p>
        </div>

        <div className="flex gap-2.5">
          {onReviewInvoice && (
            <Button size="sm" variant="secondary" onClick={onReviewInvoice}>
              Review invoice
              <ArrowRight size={13} />
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setSaved(true);
              pushToast(
                "Purchase order draft saved",
                "Stored in local prototype state only; nothing was sent to the supplier.",
                "success"
              );
            }}
          >
            <FileCheck2 size={14} />
            Save PO draft
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-5xl p-5 sm:p-6">
        <div className="os-panel grid gap-4 rounded-xl p-5 sm:grid-cols-3">
          <div>
            <span className="mb-2 block font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
              Buying entity
            </span>
            <div className="os-well flex h-10.5 items-center rounded-xl px-3.5 text-[13px] font-medium text-ink">
              {activeBusiness.name}
            </div>
          </div>

          <label>
            <span className="mb-2 block font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
              Supplier
            </span>
            <select
              value={supplier}
              onChange={(event) => {
                setSupplier(event.target.value);
                setSaved(false);
              }}
              className="os-well h-10.5 w-full rounded-xl px-3.5 text-[13px] text-ink outline-none focus:border-lime"
            >
              <option>Krishna Trading Co.</option>
              <option>North Star FMCG</option>
              <option>Punjab Grain House</option>
            </select>
          </label>

          <label>
            <span className="mb-2 block font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
              Expected delivery
            </span>
            <input
              value={delivery}
              onChange={(event) => {
                setDelivery(event.target.value);
                setSaved(false);
              }}
              className="os-well h-10.5 w-full rounded-xl px-3.5 text-[13px] text-ink outline-none focus:border-lime"
            />
          </label>
        </div>

        <div className="os-panel mt-5 overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-linesoft bg-surface2/55 px-5 py-3.5">
            <h3 className="display-type text-[14px] font-semibold text-ink">
              Recommended restock lines
            </h3>
            <span className="text-[12px] text-muted">
              Grounded in reorder thresholds &amp; 30-day velocity
            </span>
          </div>

          <div className="divide-y divide-linesoft">
            {items.map((item, index) => (
              <div
                key={item.sku}
                className="grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-4 sm:grid-cols-[1fr_130px_90px_120px]"
              >
                <div>
                  <p className="text-[13.5px] font-medium text-ink">{item.name}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    {item.sku} · {inr(item.rate)} / {item.unit.slice(0, -1)}
                  </p>
                </div>

                <label className="hidden text-[11px] text-muted sm:block">
                  Quantity
                  <input
                    type="number"
                    min="0"
                    value={item.qty}
                    onChange={(event) => updateQty(index, Number(event.target.value))}
                    className="os-well mt-1 h-9 w-full rounded-lg px-2.5 text-[13.5px] font-semibold tabular text-ink outline-none focus:border-lime"
                  />
                </label>

                <span className="hidden text-[12.5px] text-muted sm:block">{item.unit}</span>

                <div className="text-right">
                  <p className="display-type text-[15px] font-semibold tabular text-ink">
                    {inr(item.qty * item.rate)}
                  </p>
                  <input
                    aria-label={`Quantity for ${item.name}`}
                    type="number"
                    min="0"
                    value={item.qty}
                    onChange={(event) => updateQty(index, Number(event.target.value))}
                    className="os-well mt-1.5 h-8 w-20 rounded-lg px-2 text-right text-[12px] font-semibold tabular text-ink sm:hidden"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-[1fr_320px]">
          <div className="ai-surface rounded-xl p-5">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-lime">
              <Truck size={16} />
              Why Vyavora prepared this draft
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              Aashirvaad Atta and Surf Excel are below reorder thresholds. Suggested quantities cover ~30 days of demand at recent store velocity. Edit any line before saving.
            </p>
          </div>

          <div className="os-panel space-y-2.5 rounded-xl p-5 text-[13px]">
            <div className="flex justify-between text-muted">
              <span>Subtotal</span>
              <span className="font-medium tabular text-ink">{inr(subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted">
              <span>Estimated GST</span>
              <span className="font-medium tabular text-ink">{inr(tax)}</span>
            </div>
            <div className="flex justify-between border-t border-linesoft pt-3 text-[15px] font-semibold text-ink">
              <span>Draft total</span>
              <span className="display-type text-[18px] tabular text-lime">{inr(total)}</span>
            </div>
          </div>
        </div>

        <p className="mt-5 flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
          <CircleAlert size={13} className="mt-0.5 shrink-0 text-faint" />
          <span>
            Saving stores this draft locally only. It does not transmit an order, reserve stock, or create a financial commitment.
          </span>
        </p>
      </div>
    </section>
  );
}

export { SupplierProfile } from "@/components/supplier-profile";
