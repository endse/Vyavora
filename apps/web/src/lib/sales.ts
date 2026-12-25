import { inr } from "@/lib/utils";
import type { Customer, Product, SaleAttachment, SaleCustomerSnapshot } from "@/types";

export const getCustomerCode = (customer: Customer) =>
  customer.code ?? customer.id.toUpperCase();

export const normalizeSaleSearch = (value: string) =>
  value.trim().toLowerCase().replace(/\s+/g, " ");

export const normalizePhoneSearch = (value: string) => value.replace(/\D/g, "");

export function customerMatchesSearch(customer: Customer, query: string) {
  const normalized = normalizeSaleSearch(query);
  const digits = normalizePhoneSearch(query);
  if (!normalized) return false;
  const haystack = normalizeSaleSearch(
    `${customer.name} ${getCustomerCode(customer)} ${customer.id} ${customer.phone}`
  );
  return (
    haystack.includes(normalized) ||
    (digits.length > 0 && normalizePhoneSearch(customer.phone).includes(digits))
  );
}

export function productMatchesSearch(product: Product, query: string) {
  const normalized = normalizeSaleSearch(query);
  if (!normalized) return false;
  return normalizeSaleSearch(`${product.name} ${product.sku} ${product.id}`).includes(
    normalized
  );
}

export function snapshotCustomer(customer: Customer): SaleCustomerSnapshot {
  return {
    id: customer.id,
    code: getCustomerCode(customer),
    businessId: customer.businessId,
    name: customer.name,
    phone: customer.phone,
  };
}

export function formatSaleFileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function filesToSaleAttachments(
  files: File[] | FileList,
  idPrefix = "pending-sale-file"
): SaleAttachment[] {
  return Array.from(files).map((file, index) => {
    const isImage = file.type.startsWith("image/");
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    return {
      id: `${idPrefix}-${Date.now()}-${index}`,
      name: file.name,
      kind: isImage ? "image" : isPdf ? "pdf" : "document",
      mimeType: file.type || (isPdf ? "application/pdf" : "application/octet-stream"),
      sizeLabel: formatSaleFileSize(file.size),
      addedAt: "Just now",
      src: URL.createObjectURL(file),
      local: true,
      file,
    };
  });
}

export function saleInr(value: number, decimals?: number) {
  return inr(value, decimals ?? (Number.isInteger(value) ? 0 : 2));
}
