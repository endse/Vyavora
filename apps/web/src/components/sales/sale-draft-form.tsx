/* eslint-disable @next/next/no-img-element */
"use client";

import { useRef, useState } from "react";
import {
  Camera,
  Check,
  FileImage,
  ImagePlus,
  Info,
  PackagePlus,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { SearchCombobox } from "@/components/sales/sales-search";
import { Badge, Button } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { products } from "@/data/mock";
import {
  customerMatchesSearch,
  filesToSaleAttachments,
  getCustomerCode,
  productMatchesSearch,
  snapshotCustomer,
  saleInr,
} from "@/lib/sales";
import { cn } from "@/lib/utils";
import type { Customer, Product, SaleAttachment, SaleLineItem, SaleRecord } from "@/types";

export function SaleDraftForm({
  variant = "web",
  onSaved,
  onCancel,
}: {
  variant?: "web" | "android";
  onSaved: (sale: SaleRecord) => void;
  onCancel?: () => void;
}) {
  const {
    visibleCustomers,
    scopedBusinesses,
    sales,
    saveSale,
    pushToast,
  } = useVyavora();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [items, setItems] = useState<SaleLineItem[]>([]);
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [rate, setRate] = useState("");
  const [description, setDescription] = useState("");
  const [attachments, setAttachments] = useState<SaleAttachment[]>([]);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const availableProducts = products.filter((item) =>
    customer
      ? item.businessId === customer.businessId
      : scopedBusinesses.some((business) => business.id === item.businessId)
  );
  const numericQuantity = Math.max(0, Number(quantity) || 0);
  const numericRate = Math.max(0, Number(rate) || 0);
  const currentAmount = Math.round(numericQuantity * numericRate * 100) / 100;
  const currentLineValid = !!product && numericQuantity > 0 && numericRate > 0;
  const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0);
  const displayedTotal = itemsTotal + (currentLineValid ? currentAmount : 0);
  const android = variant === "android";

  const changeCustomer = (next: Customer | null) => {
    if (!next && items.length > 0) {
      pushToast(
        "Remove line items before changing customer",
        "This keeps every product in the same accounting book as the customer.",
        "warning"
      );
      return;
    }
    setCustomer(next);
    setProduct(null);
    setRate("");
    setQuantity("1");
    setError("");
  };

  const selectProduct = (next: Product | null) => {
    setProduct(next);
    setRate(next ? String(next.saleRate) : "");
    setQuantity("1");
    setError("");
  };

  const makeCurrentLine = (): SaleLineItem | null => {
    if (!product || !customer || numericQuantity <= 0 || numericRate <= 0) return null;
    return {
      id: `line-${Date.now()}-${items.length}`,
      productId: product.id,
      businessId: product.businessId,
      sku: product.sku,
      productName: product.name,
      quantity: numericQuantity,
      unit: product.unit,
      rate: numericRate,
      amount: currentAmount,
    };
  };

  const addCurrentItem = () => {
    const line = makeCurrentLine();
    if (!line) {
      setError("Search and select a product, then enter a valid quantity and rate.");
      return;
    }
    setItems((current) => [...current, line]);
    setProduct(null);
    setRate("");
    setQuantity("1");
    setError("");
  };

  const updateLine = (id: string, field: "quantity" | "rate", value: string) => {
    const numeric = Math.max(0, Number(value) || 0);
    setItems((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const nextQuantity = field === "quantity" ? numeric : item.quantity;
        const nextRate = field === "rate" ? numeric : item.rate;
        return {
          ...item,
          quantity: nextQuantity,
          rate: nextRate,
          amount: Math.round(nextQuantity * nextRate * 100) / 100,
        };
      })
    );
  };

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (!imageFiles.length) {
      setError("Choose image files for the physical bill photos.");
      return;
    }
    setAttachments((current) => [
      ...current,
      ...filesToSaleAttachments(imageFiles, "draft-bill"),
    ]);
    setError("");
  };

  const save = () => {
    if (!customer) {
      setError("Search and select a customer before saving.");
      return;
    }
    const currentLine = makeCurrentLine();
    if (product && !currentLine) {
      setError("Enter a quantity and rate greater than zero for the selected product.");
      return;
    }
    const finalItems = currentLine ? [...items, currentLine] : items;
    if (!finalItems.length) {
      setError("Add at least one product to this sale.");
      return;
    }
    const total = Math.round(finalItems.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
    if (total <= 0) {
      setError("The sale total must be greater than zero.");
      return;
    }

    const id = `sale-${Date.now()}`;
    const draftNumber = sales.filter(
      (sale) => sale.businessId === customer.businessId && sale.status === "draft"
    ).length;
    const sale: SaleRecord = {
      id,
      number: `DRAFT-${String(draftNumber + 27).padStart(3, "0")}`,
      businessId: customer.businessId,
      customer: snapshotCustomer(customer),
      items: finalItems,
      total,
      description: description.trim(),
      attachments: attachments.map((file, index) => ({
        ...file,
        id: `${id}-bill-${index + 1}`,
      })),
      status: "draft",
      createdAt: "Just now",
      updatedAt: "Just now",
    };

    saveSale(sale);
    pushToast(
      `${sale.number} saved with all details`,
      `${finalItems.length} line ${finalItems.length === 1 ? "item" : "items"} and ${sale.attachments.length} bill ${sale.attachments.length === 1 ? "image" : "images"} preserved with the sale in local prototype state. No invoice, stock change, or payment occurred.`,
      "success"
    );
    onSaved(sale);
  };

  return (
    <div className={cn("space-y-6", android ? "pb-2" : "p-5 sm:p-6")}>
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

      <section>
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime/12 font-mono text-[11px] font-semibold text-lime">01</span>
          <div>
            <h3 className="display-type text-[15px] font-semibold text-ink">Customer</h3>
            <p className="text-[11.5px] text-muted">Required · results appear as you type</p>
          </div>
        </div>
        <SearchCombobox
          label="Search customer"
          hint="Name, customer ID, or mobile number"
          placeholder="e.g. Ramesh, CUST-1001, or 98110 42318"
          items={visibleCustomers}
          value={customer}
          onChange={changeCustomer}
          getId={(item) => item.id}
          getPrimary={(item) => item.name}
          getSecondary={(item) => `${getCustomerCode(item)} · ${item.phone}`}
          getMeta={(item) => (
            <span className={item.overdue > 0 ? "text-warning" : "text-muted"}>
              {item.overdue > 0 ? `${saleInr(item.overdue)} overdue` : "Current"}
            </span>
          )}
          matches={customerMatchesSearch}
          emptyMessage="Try a full/partial name, CUST ID, or mobile digits."
          inputClassName={android ? "text-[14px]" : undefined}
        />
        {customer && (
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
            <Info size={12} className="text-lime" />
            Products are limited to the customer’s book: {customer.businessId === "sharma" ? "Sharma General Store" : customer.businessId === "northstar" ? "Northstar Wholesale" : "City Retail Traders"}.
          </p>
        )}
      </section>

      <section className="border-t border-linesoft pt-5">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime/12 font-mono text-[11px] font-semibold text-lime">02</span>
          <div>
            <h3 className="display-type text-[15px] font-semibold text-ink">Products</h3>
            <p className="text-[11.5px] text-muted">Search by product name or SKU/code</p>
          </div>
        </div>

        <SearchCombobox
          key={customer?.id ?? "no-customer"}
          label="Search product"
          hint="Both name and code are searchable in the results"
          placeholder={customer ? "e.g. Atta or FMCG-ATT-010" : "Select a customer first"}
          items={availableProducts}
          value={product}
          onChange={selectProduct}
          getId={(item) => item.id}
          getPrimary={(item) => item.name}
          getSecondary={(item) => item.sku}
          getMeta={(item) => (
            <span>
              <span className="block font-semibold tabular text-ink">{saleInr(item.saleRate)}</span>
              <span className={cn("mt-0.5 block font-mono text-[10px]", item.stock <= item.reorderAt ? "text-warning" : "text-muted")}>
                {item.stock} in stock
              </span>
            </span>
          )}
          matches={productMatchesSearch}
          emptyMessage="Try a product name, full SKU, or part of a code."
          disabled={!customer}
          disabledReason="Select a customer to search products in the same book"
          inputClassName={android ? "text-[14px]" : undefined}
        />

        {product && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label>
              <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Quantity</span>
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                className="h-12 w-full rounded-2xl border border-line bg-canvas px-3 text-[15px] font-semibold tabular text-ink outline-none focus:border-lime"
              />
              <span className="mt-1 block text-[10.5px] text-faint">{product.unit}</span>
            </label>
            <label>
              <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Rate (INR)</span>
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                className="h-12 w-full rounded-2xl border border-line bg-canvas px-3 text-[15px] font-semibold tabular text-ink outline-none focus:border-lime"
              />
              <span className="mt-1 block text-[10.5px] text-faint">Editable for this sale</span>
            </label>
          </div>
        )}

        {product && numericQuantity > product.stock && (
          <p className="mt-2 rounded-xl border border-warning/25 bg-warning/[0.06] px-3 py-2 text-[11.5px] text-warning">
            Quantity exceeds the {product.stock} units currently shown. This draft will not change stock.
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-linesoft bg-surface2/45 p-3.5">
          <div>
            <p className="text-[12px] text-muted">Current line total</p>
            <p className="display-type mt-0.5 text-[19px] font-semibold tabular text-ink">
              {saleInr(currentLineValid ? currentAmount : 0)}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!currentLineValid}
            onClick={addCurrentItem}
            className="android-press min-h-11 rounded-xl"
          >
            <Plus size={14} />
            Add item
          </Button>
        </div>

        {items.length > 0 && (
          <div className="mt-3 overflow-hidden rounded-2xl border border-linesoft">
            <div className="flex items-center justify-between border-b border-linesoft bg-surface2/55 px-3.5 py-2.5">
              <span className="text-[12px] font-semibold text-ink">Added line items</span>
              <Badge>{items.length}</Badge>
            </div>
            <div className="divide-y divide-linesoft">
              {items.map((item) => (
                <div key={item.id} className="p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface2 text-muted">
                      <PackagePlus size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-ink">{item.productName}</p>
                      <p className="mt-0.5 font-mono text-[10.5px] text-muted">{item.sku}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${item.productName}`}
                      onClick={() => setItems((current) => current.filter((line) => line.id !== item.id))}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                    <label>
                      <span className="mb-1 block text-[10px] text-faint">Qty</span>
                      <input
                        aria-label={`Quantity for ${item.productName}`}
                        type="number"
                        min="0"
                        step="any"
                        value={item.quantity}
                        onChange={(event) => updateLine(item.id, "quantity", event.target.value)}
                        className="h-10 w-full rounded-xl border border-line bg-canvas px-2 text-[12.5px] font-semibold tabular text-ink outline-none focus:border-lime"
                      />
                    </label>
                    <label>
                      <span className="mb-1 block text-[10px] text-faint">Rate</span>
                      <input
                        aria-label={`Rate for ${item.productName}`}
                        type="number"
                        min="0"
                        step="any"
                        value={item.rate}
                        onChange={(event) => updateLine(item.id, "rate", event.target.value)}
                        className="h-10 w-full rounded-xl border border-line bg-canvas px-2 text-[12.5px] font-semibold tabular text-ink outline-none focus:border-lime"
                      />
                    </label>
                    <span className="pb-2 text-right text-[13px] font-semibold tabular text-ink">
                      {saleInr(item.amount)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="border-t border-linesoft pt-5">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime/12 font-mono text-[11px] font-semibold text-lime">03</span>
          <div>
            <h3 className="display-type text-[15px] font-semibold text-ink">Notes &amp; physical bill</h3>
            <p className="text-[11.5px] text-muted">Additional information preserved with this sale</p>
          </div>
        </div>

        <label className="block">
          <span className="mb-2 block text-[12px] font-semibold text-ink">
            Description <span className="font-normal text-muted">(optional notes)</span>
          </span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={android ? 4 : 3}
            maxLength={1000}
            placeholder="e.g. Counter delivery, carry bag included, customer requested a printed copy…"
            className="w-full resize-none rounded-2xl border border-line bg-canvas p-3.5 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-lime"
          />
          <span className="mt-1 block text-right font-mono text-[10px] text-faint">{description.length}/1000</span>
        </label>

        <div className="mt-3 rounded-2xl border border-dashed border-line bg-surface2/30 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-lime/25 bg-lime/10 text-lime">
              <ImagePlus size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink">Physical bill images</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                Upload one or more photos of the handwritten or printed bill. Images stay local to this prototype.
              </p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()} className="android-press min-h-11 rounded-xl">
              <FileImage size={14} />
              Upload images
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => cameraRef.current?.click()} className="android-press min-h-11 rounded-xl border border-linesoft">
              <Camera size={14} />
              Take photo
            </Button>
          </div>

          {attachments.length > 0 && (
            <div className={cn("mt-3 grid gap-2.5", android ? "grid-cols-2" : "grid-cols-3")}>
              {attachments.map((file) => (
                <div key={file.id} className="group relative overflow-hidden rounded-xl border border-linesoft bg-canvas">
                  {file.src ? (
                    <img src={file.src} alt={file.name} className="h-24 w-full object-cover" />
                  ) : (
                    <div className="flex h-24 items-center justify-center text-muted"><FileImage size={22} /></div>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => {
                      if (file.local && file.src) URL.revokeObjectURL(file.src);
                      setAttachments((current) => current.filter((item) => item.id !== file.id));
                    }}
                    className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm hover:bg-danger"
                  >
                    <X size={14} />
                  </button>
                  <div className="p-2">
                    <p className="truncate text-[10.5px] font-medium text-ink">{file.name}</p>
                    <p className="mt-0.5 font-mono text-[9.5px] text-faint">{file.sizeLabel}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {error && (
        <p role="alert" className="rounded-2xl border border-danger/25 bg-danger/[0.07] p-3 text-[12px] leading-relaxed text-danger">
          {error}
        </p>
      )}

      <div className="rounded-2xl border border-lime/25 bg-lime/[0.06] p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[12px] text-muted">Sale total</p>
            <p className="mt-0.5 text-[11px] text-faint">
              {items.length + (currentLineValid ? 1 : 0)} line {(items.length + (currentLineValid ? 1 : 0)) === 1 ? "item" : "items"} · {attachments.length} bill {(attachments.length === 1 ? "image" : "images")}
            </p>
          </div>
          <p className="display-type text-[25px] font-semibold tracking-[-0.035em] tabular text-lime">
            {saleInr(displayedTotal)}
          </p>
        </div>
      </div>

      <p className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
        <Info size={13} className="mt-0.5 shrink-0 text-faint" />
        Saving preserves this exact draft locally. It does not issue an invoice, reduce stock, collect payment, or upload bill images.
      </p>

      <div className="flex gap-2.5">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} className={cn("android-press min-h-12 rounded-2xl", android && "flex-1")}>
            Cancel
          </Button>
        )}
        <Button
          type="button"
          variant="primary"
          disabled={!customer || displayedTotal <= 0 || (!items.length && !currentLineValid)}
          onClick={save}
          className={cn("android-press min-h-12 flex-1 rounded-2xl", !android && "ml-auto flex-none px-5")}
        >
          {customer && displayedTotal > 0 ? <Check size={16} /> : <Save size={15} />}
          Save &amp; open sale
        </Button>
      </div>
    </div>
  );
}
