export type Concept = "command" | "agent" | "voice";
export type Theme = "dark" | "light";
export type BusinessScope = "current" | "selected" | "all";
export type ModuleId = "overview" | "workspace" | "sales" | "customers" | "inventory" | "purchases" | "suppliers" | "expenses" | "accounting" | "analytics" | "approvals" | "settings";

export interface Business {
  id: string;
  name: string;
  shortName: string;
  kind: string;
  location: string;
  owner: string;
  gstin: string;
  monthlySales: number;
  salesDelta: number;
  profit: number;
  profitMargin: number;
  receivables: number;
  payables: number;
  lowStock: number;
  pendingApprovals: number;
  cash: number;
}

export interface LedgerEntry {
  id: string;
  date: string;
  description: string;
  type: "invoice" | "payment" | "credit";
  debit: number;
  credit: number;
  balance: number;
  reference?: string;
}

export interface Customer {
  id: string;
  /** Human-friendly customer ID used in search and on saved sales. */
  code?: string;
  businessId: string;
  name: string;
  initials: string;
  phone: string;
  email: string;
  gstin?: string;
  outstanding: number;
  overdue: number;
  dueDate: string;
  lastPayment: string;
  creditLimit: number;
  since: string;
  purchases: { id: string; date: string; items: number; amount: number; status: string }[];
  ledger: LedgerEntry[];
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  category: string;
  stock: number;
  unit: string;
  reorderAt: number;
  purchaseRate: number;
  saleRate: number;
  supplier: string;
  updated: string;
}

export interface SaleCustomerSnapshot {
  id: string;
  code: string;
  businessId: string;
  name: string;
  phone: string;
}

export interface SaleLineItem {
  id: string;
  productId: string;
  businessId: string;
  sku: string;
  productName: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
}

export interface SaleAttachment {
  id: string;
  name: string;
  kind: "image" | "pdf" | "document";
  mimeType: string;
  sizeLabel: string;
  addedAt: string;
  src?: string;
  local?: boolean;
  /** Chosen on this device and not uploaded yet. */
  file?: File;
}

export interface SaleRecord {
  id: string;
  number: string;
  businessId: string;
  customer: SaleCustomerSnapshot;
  items: SaleLineItem[];
  total: number;
  description: string;
  attachments: SaleAttachment[];
  status: "draft" | "unpaid" | "part-paid" | "paid" | "overdue";
  /** Items, notes and files have been loaded; the sales list does not carry them. */
  detailed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  name: string;
  quantity: number;
  unit: string;
  rate: number;
  expectedRate: number;
  amount: number;
}

export interface InvoiceAttachment {
  id: string;
  invoiceId: string;
  name: string;
  kind: "image" | "pdf" | "document";
  mimeType: string;
  sizeLabel: string;
  addedAt: string;
  src?: string;
  preview?: "invoice" | "challan" | "receipt";
  local?: boolean;
}

export interface Invoice {
  id: string;
  businessId: string;
  number: string;
  supplier: string;
  date: string;
  dueDate: string;
  items: InvoiceItem[];
  subtotal: number;
  tax: number;
  total: number;
  status: "review" | "approved" | "correction";
  attachments?: InvoiceAttachment[];
}

export interface Approval {
  id: string;
  businessId: string;
  type: string;
  title: string;
  entity: string;
  amount: number;
  requestedBy: string;
  time: string;
  detail: string;
  status: "pending" | "approved" | "rejected";
  invoiceId?: string;
}

export interface Activity {
  id: string;
  title: string;
  detail: string;
  status: "done" | "active" | "waiting";
  time: string;
}

export interface ChatMessage {
  id: string;
  role: "owner" | "agent";
  text: string;
  time: string;
  component?: string;
  /** A prepared action to show under this reply. */
  actionId?: string;
}
