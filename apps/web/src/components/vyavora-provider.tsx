"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  apiRequest,
  ApiClientError,
  fileToBase64,
  loadWebSession,
  onSessionChange,
  saveWebSession,
  type WebAuthSession,
} from "@/lib/api-client";
import { todayIst } from "@/lib/dates";
import { formatSaleFileSize } from "@/lib/sales";
import type {
  Activity,
  Approval,
  Business,
  BusinessScope,
  Customer,
  Invoice,
  InvoiceAttachment,
  Product,
  SaleAttachment,
  SaleLineItem,
  SaleRecord,
  Theme,
} from "@/types";

export interface TrendPoint {
  label: string;
  sales: number;
  purchases: number;
  profit: number;
}

export interface ExpenseSlice {
  name: string;
  value: number;
  color: string;
}

export interface LiveExpenseRow {
  id: string;
  expenseNumber: string;
  description: string;
  expenseDate: string;
  totalPaise: number;
  paymentStatus: string;
}

export interface LiveAccountRow {
  id: string;
  code: string;
  name: string;
  accountType: string;
  normalBalance: string;
}

type Toast = {
  id: number;
  title: string;
  detail?: string;
  tone?: "default" | "success" | "warning";
};

const EMPTY_BUSINESS: Business = {
  id: "",
  name: "Sign in to load business",
  shortName: "VY",
  kind: "Retail",
  location: "India",
  owner: "Owner",
  gstin: "—",
  monthlySales: 0,
  salesDelta: 0,
  profit: 0,
  profitMargin: 0,
  receivables: 0,
  payables: 0,
  lowStock: 0,
  pendingApprovals: 0,
  cash: 0,
};

const EMPTY_INVOICE: Invoice = {
  id: "",
  businessId: "",
  number: "—",
  supplier: "—",
  date: "—",
  dueDate: "—",
  items: [],
  subtotal: 0,
  tax: 0,
  total: 0,
  status: "review",
  attachments: [],
};

const EXPENSE_COLORS = ["#a3e635", "#60a5fa", "#fbbf24", "#f87171", "#4ade80"];

interface VyavoraContextValue {
  theme: Theme;
  toggleTheme: () => void;
  session: WebAuthSession | null;
  setSession: (session: WebAuthSession | null) => void;
  refreshLiveData: () => Promise<void>;
  businesses: Business[];
  products: Product[];
  salesTrend: TrendPoint[];
  monthlyTrend: TrendPoint[];
  expenseData: ExpenseSlice[];
  defaultActivities: Activity[];
  liveExpenses: LiveExpenseRow[];
  liveAccounts: LiveAccountRow[];
  trialBalance: { isBalanced: boolean; totalDebitsPaise: number; totalCreditsPaise: number } | null;
  balanceSheet: { isBalanced: boolean } | null;
  activeBusinessId: string;
  setActiveBusinessId: (id: string) => void;
  activeBusiness: Business;
  scope: BusinessScope;
  setScope: (scope: BusinessScope) => void;
  selectedBusinessIds: string[];
  setSelectedBusinessIds: (ids: string[]) => void;
  scopedBusinesses: Business[];
  isConsolidated: boolean;
  customers: Customer[];
  visibleCustomers: Customer[];
  sales: SaleRecord[];
  visibleSales: SaleRecord[];
  /** Posts the sale and resolves with what the server saved. Rejects if nothing was posted. */
  saveSale: (draft: SaleDraft) => Promise<PostedSale>;
  /** Loads a sale's items, notes and files, which the sales list does not carry. */
  loadSale: (saleId: string) => Promise<void>;
  saveSaleNotes: (saleId: string, description: string) => Promise<void>;
  addSaleFiles: (saleId: string, files: File[] | FileList) => void;
  removeSaleAttachment: (saleId: string, attachmentId: string) => void;
  invoices: Invoice[];
  activeInvoiceId: string;
  setActiveInvoiceId: (id: string) => void;
  invoice: Invoice;
  setInvoice: (invoice: Invoice) => void;
  addInvoiceFiles: (invoiceId: string, files: File[] | FileList) => void;
  removeInvoiceAttachment: (invoiceId: string, attachmentId: string) => void;
  approvals: Approval[];
  visibleApprovals: Approval[];
  resolveApproval: (id: string, status: "approved" | "rejected") => void;
  recordPayment: (customerId: string, amount: number, method: string) => void;
  askAssistant: (text: string, channel?: "WEB" | "VOICE") => Promise<{
    reply: string;
    componentId: string;
    activitySteps: Activity[];
    actionId?: string;
  }>;
  /** Starts the next question in a new conversation. */
  resetAssistantThread: () => void;
  toasts: Toast[];
  pushToast: (title: string, detail?: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
}

export interface SaleDraft {
  /** Stays the same for every retry of one sale, so it can only be posted once. */
  idempotencyKey: string;
  customerId?: string;
  description: string;
  items: SaleLineItem[];
  files: File[];
}

export interface PostedSale {
  id: string;
  invoiceNumber: string;
  totalPaise: number;
}

const THEME_KEY = "vyavora_theme";

function savedTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

const VyavoraContext = createContext<VyavoraContextValue | null>(null);

export function VyavoraProvider({
  children,
  initialSession,
  loadAll = true,
}: {
  children: ReactNode;
  initialSession?: WebAuthSession | null;
  /** The earlier screens share one big load of everything; the shop screens load what they show. */
  loadAll?: boolean;
}) {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const [session, setSessionState] = useState<WebAuthSession | null>(() =>
    initialSession !== undefined
      ? initialSession
      : typeof window !== "undefined"
        ? loadWebSession()
        : null,
  );
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [salesTrend, setSalesTrend] = useState<TrendPoint[]>([]);
  const [monthlyTrend, setMonthlyTrend] = useState<TrendPoint[]>([]);
  const [expenseData, setExpenseData] = useState<ExpenseSlice[]>([]);
  const [defaultActivities, setDefaultActivities] = useState<Activity[]>([]);
  const [liveExpenses, setLiveExpenses] = useState<LiveExpenseRow[]>([]);
  const [liveAccounts, setLiveAccounts] = useState<LiveAccountRow[]>([]);
  const [trialBalance, setTrialBalance] = useState<{
    isBalanced: boolean;
    totalDebitsPaise: number;
    totalCreditsPaise: number;
  } | null>(null);
  const [balanceSheet, setBalanceSheet] = useState<{ isBalanced: boolean } | null>(null);

  const [activeBusinessId, setActiveBusinessId] = useState("");
  const [scope, setScope] = useState<BusinessScope>("current");
  const [selectedBusinessIds, setSelectedBusinessIds] = useState<string[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [activeInvoiceId, setActiveInvoiceId] = useState("");
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const dismissToast = useCallback(
    (id: number) => setToasts((items) => items.filter((item) => item.id !== id)),
    [],
  );

  const pushToast = useCallback(
    (title: string, detail?: string, tone: Toast["tone"] = "default") => {
      const id = Date.now() + Math.random();
      setToasts((items) => [...items.slice(-2), { id, title, detail, tone }]);
      window.setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast],
  );

  const setSession = useCallback((next: WebAuthSession | null) => {
    saveWebSession(next);
    setSessionState(next);
    if (!next) {
      setBusinesses([]);
      setCustomers([]);
      setProducts([]);
      setSales([]);
      setInvoices([]);
      setApprovals([]);
      setSalesTrend([]);
      setMonthlyTrend([]);
      setExpenseData([]);
      setDefaultActivities([]);
      setLiveExpenses([]);
      setLiveAccounts([]);
      setTrialBalance(null);
      setBalanceSheet(null);
      setActiveBusinessId("");
    }
  }, []);

  useEffect(() => onSessionChange(setSession), [setSession]);

  const refreshLiveData = useCallback(async () => {
    if (!session || !loadAll) return;
    const token = session.accessToken;
    const bizId = activeBusinessId || session.businessId;
    const opts = { token, businessId: bizId };
    const today = todayIst();

    try {
      const [
        bizRes,
        dashRes,
        custRes,
        supRes,
        prodRes,
        salesRes,
        billRes,
        apprRes,
        valRes,
        expRes,
        accRes,
        tbRes,
        bsRes,
      ] = await Promise.all([
        apiRequest<{ businesses: Array<{ id: string; displayName: string; legalName: string }> }>(
          "/api/v1/businesses",
          { token },
        ),
        apiRequest<{
          kpis: {
            salesPaise: number;
            profitPaise: number;
            receivablesPaise: number;
            payablesPaise: number;
            inventoryValuePaise: number;
            openShortageCount: number;
            pendingStocktakeCount: number;
          };
          dailyTrend: Array<{ date: string; salesPaise: number; expensesPaise: number; profitPaise: number }>;
        }>("/api/v1/commerce/dashboard", opts),
        apiRequest<{
          customers: Array<{
            id: string;
            displayName: string;
            phone?: string | null;
            email?: string | null;
            gstin?: string | null;
            creditLimitPaise: number;
            createdAt: string;
          }>;
        }>("/api/v1/commerce/customers", opts),
        apiRequest<{ suppliers: Array<{ id: string; displayName: string }> }>(
          "/api/v1/commerce/suppliers",
          opts,
        ),
        apiRequest<{
          products: Array<{
            id: string;
            name: string;
            reorderLevel?: string;
            variants?: Array<{
              id: string;
              sku: string;
              sellingPricePaise: number;
              purchasePricePaise: number;
            }>;
          }>;
        }>("/api/v1/commerce/products", opts),
        apiRequest<{
          sales: Array<{
            id: string;
            invoiceNumber: string;
            customerId?: string | null;
            saleDate: string;
            totalPaise: number;
            paidPaise: number;
            creditPaise: number;
            status: string;
          }>;
        }>("/api/v1/commerce/sales", opts),
        apiRequest<{
          bills: Array<{
            id: string;
            billNumber: string;
            supplierInvoiceNumber: string;
            supplierId: string;
            billDate: string;
            dueDate?: string | null;
            subtotalPaise: number;
            cgstPaise: number;
            sgstPaise: number;
            igstPaise: number;
            totalPaise: number;
            reviewStatus?: string;
          }>;
        }>("/api/v1/commerce/supplier-bills", opts),
        apiRequest<{
          approvals: Array<{
            id: string;
            kind: string;
            entityId: string;
            title: string;
            detail: string;
            status: string;
            date: string;
            amountPaise: number;
          }>;
        }>("/api/v1/commerce/approvals", opts),
        apiRequest<{
          positions: Array<{ variantId: string; quantityOnHand: string; valuePaise: number }>;
        }>("/api/v1/commerce/inventory/valuation", opts),
        apiRequest<{ expenses: LiveExpenseRow[] }>("/api/v1/commerce/expenses", opts),
        apiRequest<LiveAccountRow[] | { accounts?: LiveAccountRow[] }>("/api/v1/accounting/accounts", opts),
        apiRequest<{ isBalanced: boolean; totalDebitsPaise: number; totalCreditsPaise: number }>(
          `/api/v1/reports/trial-balance?asOf=${today}`,
          opts,
        ),
        apiRequest<{ isBalanced: boolean }>(`/api/v1/reports/balance-sheet?asOf=${today}`, opts),
      ]);

      const posMap = new Map(valRes.data.positions.map((p) => [p.variantId, Number(p.quantityOnHand)]));
      const supMap = new Map(supRes.data.suppliers.map((s) => [s.id, s.displayName]));
      const k = dashRes.data.kpis;

      const mappedTrend: TrendPoint[] = dashRes.data.dailyTrend.map((pt) => ({
        label: pt.date.slice(5),
        sales: Math.round(pt.salesPaise / 100),
        purchases: Math.round(pt.expensesPaise / 100),
        profit: Math.round(pt.profitPaise / 100),
      }));
      setSalesTrend(mappedTrend);
      setMonthlyTrend(mappedTrend);

      setLiveExpenses(expRes.data.expenses);
      setExpenseData(
        expRes.data.expenses.slice(0, 5).map((e, i) => ({
          name: e.description.slice(0, 20),
          value: Math.round(e.totalPaise / 100),
          color: EXPENSE_COLORS[i % EXPENSE_COLORS.length],
        })),
      );
      const accList = Array.isArray(accRes.data)
        ? accRes.data
        : Array.isArray(accRes.data?.accounts)
          ? accRes.data.accounts
          : [];
      setLiveAccounts(accList);
      setTrialBalance(tbRes.data);
      setBalanceSheet(bsRes.data);

      const mappedBusinesses: Business[] = bizRes.data.businesses.map((b) => {
        const isCurrent = b.id === bizId;
        return {
          id: b.id,
          name: b.displayName,
          shortName: b.displayName.slice(0, 2).toUpperCase(),
          kind: "Retail / Wholesale",
          location: "India (IST)",
          owner: session.userName,
          gstin: "—",
          monthlySales: isCurrent ? Math.round(k.salesPaise / 100) : 0,
          salesDelta: 0,
          profit: isCurrent ? Math.round(k.profitPaise / 100) : 0,
          profitMargin:
            isCurrent && k.salesPaise > 0
              ? Math.round((k.profitPaise / k.salesPaise) * 1000) / 10
              : 0,
          receivables: isCurrent ? Math.round(k.receivablesPaise / 100) : 0,
          payables: isCurrent ? Math.round(k.payablesPaise / 100) : 0,
          lowStock: isCurrent ? k.openShortageCount : 0,
          pendingApprovals: isCurrent
            ? apprRes.data.approvals.filter((a) => a.status === "pending").length
            : 0,
          cash: isCurrent ? Math.round((k.salesPaise - k.receivablesPaise) / 100) : 0,
        };
      });

      const mappedCustomers: Customer[] = custRes.data.customers.map((c) => ({
        id: c.id,
        code: c.id.slice(0, 6).toUpperCase(),
        businessId: bizId,
        name: c.displayName,
        initials: c.displayName
          .split(" ")
          .map((w) => w[0])
          .slice(0, 2)
          .join("")
          .toUpperCase(),
        phone: c.phone ?? "—",
        email: c.email ?? "—",
        gstin: c.gstin ?? undefined,
        outstanding: 0,
        overdue: 0,
        dueDate: "—",
        lastPayment: "—",
        creditLimit: Math.round(c.creditLimitPaise / 100),
        since: (c.createdAt ?? "").slice(0, 10),
        purchases: [],
        ledger: [],
      }));

      const mappedProducts: Product[] = prodRes.data.products.flatMap((p) =>
        (p.variants ?? []).map((v) => ({
          id: v.id,
          businessId: bizId,
          name: p.name,
          sku: v.sku,
          category: "Catalogue",
          stock: posMap.get(v.id) ?? 0,
          unit: "PCS",
          reorderAt: Number(p.reorderLevel ?? 5),
          purchaseRate: v.purchasePricePaise / 100,
          saleRate: v.sellingPricePaise / 100,
          supplier: "Primary Supplier",
          updated: "Live",
        })),
      );

      const mappedSales: SaleRecord[] = salesRes.data.sales.map((s) => ({
        id: s.id,
        number: s.invoiceNumber,
        businessId: bizId,
        customer: {
          id: s.customerId ?? "walk-in",
          code: s.customerId ? s.customerId.slice(0, 6).toUpperCase() : "WALK",
          businessId: bizId,
          name: mappedCustomers.find((c) => c.id === s.customerId)?.name ?? "Walk-in Customer",
          phone: "—",
        },
        items: [],
        total: s.totalPaise / 100,
        description: "",
        attachments: [],
        status: s.creditPaise > 0 ? (s.paidPaise > 0 ? "part-paid" : "unpaid") : "paid",
        createdAt: s.saleDate,
        updatedAt: s.saleDate,
      }));

      const mappedInvoices: Invoice[] = billRes.data.bills.map((b) => ({
        id: b.id,
        businessId: bizId,
        number: b.supplierInvoiceNumber || b.billNumber,
        supplier: supMap.get(b.supplierId) ?? "Supplier",
        date: b.billDate,
        dueDate: b.dueDate ?? b.billDate,
        items: [],
        subtotal: b.subtotalPaise / 100,
        tax: (b.cgstPaise + b.sgstPaise + b.igstPaise) / 100,
        total: b.totalPaise / 100,
        status:
          b.reviewStatus === "APPROVED"
            ? "approved"
            : b.reviewStatus === "CORRECTION"
              ? "correction"
              : "review",
        attachments: [],
      }));

      const mappedApprovals: Approval[] = apprRes.data.approvals.map((a) => ({
        id: a.id,
        businessId: bizId,
        type: a.kind,
        title: a.title,
        entity: a.kind,
        amount: Math.round(a.amountPaise / 100),
        requestedBy: "System",
        time: a.date,
        detail: a.detail,
        status: a.status as Approval["status"],
      }));

      setDefaultActivities([
        {
          id: "act-rls",
          title: "Synced live PostgreSQL 17",
          detail: `${mappedSales.length} sales • ${mappedProducts.length} variants • FORCE RLS`,
          status: "done",
          time: "Live",
        },
        {
          id: "act-tb",
          title: `Trial Balance ${tbRes.data.isBalanced ? "balanced" : "attention"}`,
          detail: `${accList.length} CoA accounts verified`,
          status: "done",
          time: "Live",
        },
        {
          id: "act-appr",
          title: "Approval queue checked",
          detail: `${mappedApprovals.filter((a) => a.status === "pending").length} pending`,
          status: mappedApprovals.some((a) => a.status === "pending") ? "waiting" : "done",
          time: "Live",
        },
      ]);

      setBusinesses(mappedBusinesses);
      setActiveBusinessId(bizId);
      setSelectedBusinessIds(mappedBusinesses.map((b) => b.id));
      setCustomers(mappedCustomers);
      setProducts(mappedProducts);
      // Keep details already opened: the list does not carry items, notes or files.
      setSales((current) =>
        mappedSales.map((sale) => {
          const known = current.find((item) => item.id === sale.id);
          return known?.detailed
            ? { ...sale, items: known.items, description: known.description, attachments: known.attachments, detailed: true }
            : sale;
        }),
      );
      setInvoices(mappedInvoices);
      if (mappedInvoices[0] && !activeInvoiceId) setActiveInvoiceId(mappedInvoices[0].id);
      setApprovals(mappedApprovals);
    } catch (err) {
      pushToast("Live sync issue", err instanceof Error ? err.message : "Failed to load", "warning");
    }
  }, [session, loadAll, activeBusinessId, activeInvoiceId, pushToast]);

  useEffect(() => {
    if (session) void refreshLiveData();
  }, [session, refreshLiveData]);

  const activeBusiness =
    businesses.find((b) => b.id === activeBusinessId) ?? businesses[0] ?? EMPTY_BUSINESS;

  const scopedBusinesses = useMemo(
    () =>
      scope === "all"
        ? businesses
        : scope === "selected"
          ? businesses.filter((b) => selectedBusinessIds.includes(b.id))
          : activeBusiness.id
            ? [activeBusiness]
            : [],
    [scope, selectedBusinessIds, businesses, activeBusiness],
  );

  const isConsolidated = scopedBusinesses.length > 1;
  const invoice = invoices.find((i) => i.id === activeInvoiceId) ?? invoices[0] ?? EMPTY_INVOICE;

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // The choice then lasts until the page is closed.
      }
      if (session) {
        void apiRequest("/api/v1/commerce/preferences", {
          method: "PUT",
          token: session.accessToken,
          businessId: activeBusinessId || session.businessId,
          body: { theme: next },
        }).catch(() => {});
      }
      return next;
    });
  }, [session, activeBusinessId]);

  const setInvoice = useCallback(
    (nextInvoice: Invoice) => {
      setInvoices((items) => items.map((i) => (i.id === nextInvoice.id ? nextInvoice : i)));
      setActiveInvoiceId(nextInvoice.id);
      if (session && nextInvoice.id) {
        const reviewStatus =
          nextInvoice.status === "approved"
            ? "APPROVED"
            : nextInvoice.status === "correction"
              ? "CORRECTION"
              : "REVIEW";
        void apiRequest(`/api/v1/commerce/supplier-bills/${nextInvoice.id}/review-status`, {
          method: "PATCH",
          token: session.accessToken,
          businessId: activeBusinessId || session.businessId,
          body: { reviewStatus },
        }).catch((e) => pushToast("Update failed", String(e), "warning"));
      }
    },
    [session, activeBusinessId, pushToast],
  );

  const addInvoiceFiles = useCallback(
    (invoiceId: string, fileInput: File[] | FileList) => {
      const files = Array.from(fileInput);
      if (!files.length || !session) return;
      void Promise.all(
        files.map(async (file) => {
          const contentBase64 = await fileToBase64(file);
          const res = await apiRequest<{
            id: string;
            fileName: string;
            mimeType: string;
            kind: "image" | "pdf" | "document";
            sizeBytes: number;
            downloadUrl: string;
          }>("/api/v1/attachments", {
            method: "POST",
            token: session.accessToken,
            businessId: activeBusinessId || session.businessId,
            body: {
              entityType: "SUPPLIER_BILL",
              entityId: invoiceId,
              fileName: file.name,
              mimeType: file.type || "application/octet-stream",
              contentBase64,
            },
          });
          return {
            id: res.data.id,
            invoiceId,
            name: res.data.fileName,
            kind: res.data.kind,
            mimeType: res.data.mimeType,
            sizeLabel: `${Math.max(1, Math.round(res.data.sizeBytes / 1024))} KB`,
            addedAt: "Just now",
            src: res.data.downloadUrl,
          } satisfies InvoiceAttachment;
        }),
      )
        .then((uploaded) => {
          setInvoices((items) =>
            items.map((item) =>
              item.id === invoiceId
                ? { ...item, attachments: [...(item.attachments ?? []), ...uploaded] }
                : item,
            ),
          );
          pushToast("Uploaded to RustFS S3", `${uploaded.length} file(s)`, "success");
        })
        .catch((e) => pushToast("Upload failed", String(e), "warning"));
    },
    [session, activeBusinessId, pushToast],
  );

  const removeInvoiceAttachment = useCallback(
    (invoiceId: string, attachmentId: string) => {
      if (session) {
        void apiRequest(`/api/v1/attachments/${attachmentId}`, {
          method: "DELETE",
          token: session.accessToken,
          businessId: activeBusinessId || session.businessId,
        }).catch(() => {});
      }
      setInvoices((items) =>
        items.map((item) =>
          item.id === invoiceId
            ? { ...item, attachments: (item.attachments ?? []).filter((a) => a.id !== attachmentId) }
            : item,
        ),
      );
    },
    [session, activeBusinessId],
  );

  const uploadSaleFiles = useCallback(
    async (saleId: string, files: File[]) => {
      if (!session) return;
      for (const file of files) {
        await apiRequest("/api/v1/attachments", {
          method: "POST",
          token: session.accessToken,
          businessId: activeBusinessId || session.businessId,
          body: {
            entityType: "SALE",
            entityId: saleId,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64: await fileToBase64(file),
          },
        });
      }
    },
    [session, activeBusinessId],
  );

  const saveSale = useCallback(
    async (draft: SaleDraft): Promise<PostedSale> => {
      if (!session) throw new Error("Sign in to save a sale.");
      const auth = { token: session.accessToken, businessId: activeBusinessId || session.businessId };
      const body = {
        customerId: draft.customerId,
        saleDate: todayIst(),
        description: draft.description || undefined,
        lines: draft.items.map((i) => ({
          variantId: i.productId,
          quantity: i.quantity.toFixed(6),
          unitPricePaise: Math.round(i.rate * 100),
          discountPaise: 0,
        })),
      };
      let posted: PostedSale;
      try {
        // The server knows each item's tax rate, so it works out what the customer pays.
        const quote = await apiRequest<{ totalPaise: number }>("/api/v1/commerce/sales/quote", {
          method: "POST",
          ...auth,
          body,
        });
        posted = (
          await apiRequest<PostedSale>("/api/v1/commerce/sales", {
            method: "POST",
            ...auth,
            idempotencyKey: draft.idempotencyKey,
            body: { ...body, tenders: [{ tenderType: "CASH", amountPaise: quote.data.totalPaise }] },
          })
        ).data;
      } catch (e) {
        if (e instanceof ApiClientError && e.error.code === "IDEMPOTENCY_CONFLICT") {
          throw new Error("An earlier try of this sale was already saved. Check the sales list before entering it again.");
        }
        throw e;
      }
      // The sale is saved from here on, so a failed upload must not look like a failed sale.
      await uploadSaleFiles(posted.id, draft.files).catch((e) =>
        pushToast(`${posted.invoiceNumber} is saved, but its bill photos are not`, String(e), "warning"),
      );
      await refreshLiveData();
      return posted;
    },
    [session, activeBusinessId, pushToast, refreshLiveData, uploadSaleFiles],
  );

  const loadSale = useCallback(
    async (saleId: string) => {
      if (!session) return;
      const { data } = await apiRequest<{
        description: string | null;
        lines: Array<{ id: string; variantId: string; quantity: string; unitPricePaise: number; lineTotalPaise: number }>;
        attachments: Array<{ id: string; fileName: string; mimeType: string; kind: SaleAttachment["kind"]; sizeBytes: number; createdAt: string }>;
      }>(`/api/v1/commerce/sales/${saleId}`, {
        token: session.accessToken,
        businessId: activeBusinessId || session.businessId,
      });
      setSales((items) =>
        items.map((sale) =>
          sale.id !== saleId
            ? sale
            : {
                ...sale,
                detailed: true,
                description: data.description ?? "",
                items: data.lines.map((line) => {
                  const product = products.find((p) => p.id === line.variantId);
                  return {
                    id: line.id,
                    productId: line.variantId,
                    businessId: sale.businessId,
                    sku: product?.sku ?? "",
                    productName: product?.name ?? "Item no longer in the list",
                    quantity: Number(line.quantity),
                    unit: product?.unit ?? "",
                    rate: line.unitPricePaise / 100,
                    amount: line.lineTotalPaise / 100,
                  };
                }),
                attachments: data.attachments.map((a) => ({
                  id: a.id,
                  name: a.fileName,
                  kind: a.kind,
                  mimeType: a.mimeType,
                  sizeLabel: formatSaleFileSize(a.sizeBytes),
                  addedAt: a.createdAt.slice(0, 10),
                })),
              },
        ),
      );
    },
    [session, activeBusinessId, products],
  );

  const saveSaleNotes = useCallback(
    async (saleId: string, description: string) => {
      if (!session) throw new Error("Sign in to save notes.");
      await apiRequest(`/api/v1/commerce/sales/${saleId}/notes`, {
        method: "PATCH",
        token: session.accessToken,
        businessId: activeBusinessId || session.businessId,
        body: { description },
      });
      setSales((items) => items.map((sale) => (sale.id === saleId ? { ...sale, description } : sale)));
    },
    [session, activeBusinessId],
  );

  const addSaleFiles = useCallback(
    (saleId: string, fileInput: File[] | FileList) => {
      const files = Array.from(fileInput);
      if (!session || !files.length) return;
      void Promise.all(
        files.map(async (file) => {
          const contentBase64 = await fileToBase64(file);
          const res = await apiRequest<{
            id: string;
            fileName: string;
            mimeType: string;
            kind: "image" | "pdf" | "document";
            sizeBytes: number;
            downloadUrl: string;
          }>("/api/v1/attachments", {
            method: "POST",
            token: session.accessToken,
            businessId: activeBusinessId || session.businessId,
            body: {
              entityType: "SALE",
              entityId: saleId,
              fileName: file.name,
              mimeType: file.type || "application/octet-stream",
              contentBase64,
            },
          });
          return {
            id: res.data.id,
            name: res.data.fileName,
            kind: res.data.kind,
            mimeType: res.data.mimeType,
            sizeLabel: `${Math.max(1, Math.round(res.data.sizeBytes / 1024))} KB`,
            addedAt: "Just now",
            src: res.data.downloadUrl,
          } satisfies SaleAttachment;
        }),
      )
        .then((uploaded) => {
          setSales((items) =>
            items.map((item) =>
              item.id === saleId ? { ...item, attachments: [...item.attachments, ...uploaded] } : item,
            ),
          );
          pushToast("Uploaded to RustFS S3", `${uploaded.length} file(s)`, "success");
        })
        .catch((e) => pushToast("Upload failed", String(e), "warning"));
    },
    [session, activeBusinessId, pushToast],
  );

  const removeSaleAttachment = useCallback(
    (saleId: string, attachmentId: string) => {
      if (session) {
        void apiRequest(`/api/v1/attachments/${attachmentId}`, {
          method: "DELETE",
          token: session.accessToken,
          businessId: activeBusinessId || session.businessId,
        }).catch(() => {});
      }
      setSales((items) =>
        items.map((item) =>
          item.id === saleId
            ? { ...item, attachments: item.attachments.filter((a) => a.id !== attachmentId) }
            : item,
        ),
      );
    },
    [session, activeBusinessId],
  );

  const resolveApproval = useCallback(
    (id: string, status: "approved" | "rejected") => {
      const [kind, entityId] = id.includes(":") ? id.split(":") : ["STOCKTAKE", id];
      if (session && entityId) {
        void apiRequest(`/api/v1/commerce/approvals/${kind}/${entityId}/resolve`, {
          method: "POST",
          token: session.accessToken,
          businessId: activeBusinessId || session.businessId,
          body: { decision: status === "approved" ? "APPROVE" : "REJECT" },
        })
          .then(() => {
            pushToast(`Approval ${status}`, id, "success");
            void refreshLiveData();
          })
          .catch((e) => pushToast("Approval failed", String(e), "warning"));
      }
      setApprovals((items) => items.map((a) => (a.id === id ? { ...a, status } : a)));
    },
    [session, activeBusinessId, pushToast, refreshLiveData],
  );

  const recordPayment = useCallback(
    (customerId: string, amount: number, method: string) => {
      if (!session) {
        pushToast("Sign in required", "Connect live backend to post receipt", "warning");
        return;
      }
      const bizId = activeBusinessId || session.businessId;
      const opts = { token: session.accessToken, businessId: bizId };
      void (async () => {
        // Resolve or auto-register a real cash/bank account so RecordReceiptSchema always receives a valid UUID.
        const cbRes = await apiRequest<{ cashBankAccounts?: Array<{ id: string }>; accounts?: Array<{ id: string }> }>(
          "/api/v1/accounting/cash-bank-accounts",
          opts,
        );
        const list = cbRes.data.cashBankAccounts ?? cbRes.data.accounts ?? [];
        let cashBankAccountId = list[0]?.id;
        if (!cashBankAccountId) {
          const cashGl = liveAccounts.find((a) => a.code === "1010") ?? liveAccounts.find((a) => a.code === "1020");
          if (!cashGl) throw new Error("No cash/bank GL account (1010/1020) found");
          const created = await apiRequest<{ id: string }>("/api/v1/accounting/cash-bank-accounts", {
            ...opts,
            method: "POST",
            body: { name: "Main Cash Till", kind: "CASH", accountId: cashGl.id },
          });
          cashBankAccountId = created.data.id;
        }
        await apiRequest("/api/v1/accounting/subledger/receipts", {
          ...opts,
          method: "POST",
          idempotencyKey: `web-rcpt-${Date.now()}`,
          body: {
            customerId,
            cashBankAccountId,
            receiptDate: todayIst(),
            amountPaise: Math.round(amount * 100),
            allocationStrategy: "OLDEST_FIRST",
            reference: method,
          },
        });
        pushToast("Receipt posted to PostgreSQL", `₹${amount} via ${method}`, "success");
        await refreshLiveData();
      })().catch((e) => pushToast("Receipt failed", String(e), "warning"));
    },
    [session, activeBusinessId, liveAccounts, pushToast, refreshLiveData],
  );

  const assistantThread = useRef<{ businessId: string; threadId: string } | null>(null);
  const resetAssistantThread = useCallback(() => {
    assistantThread.current = null;
  }, []);

  const askAssistant = useCallback(
    async (text: string, channel: "WEB" | "VOICE" = "WEB") => {
      if (!session) {
        return {
          reply: "Sign in or click Quick Demo Store to query your live PostgreSQL business data.",
          componentId: "BusinessKPI",
          activitySteps: [],
        };
      }
      const businessId = activeBusinessId || session.businessId;
      const previous = assistantThread.current;
      const res = await apiRequest<{
        threadId: string;
        message: {
          text: string;
          componentId: string;
          componentPayload?: { action?: { id: string } };
          activitySteps: Array<{ id: string; title: string; detail: string; status: "done" | "active" | "waiting" }>;
        };
      }>("/api/v1/assistant/messages", {
        method: "POST",
        token: session.accessToken,
        businessId,
        body: { text, channel, ...(previous?.businessId === businessId ? { threadId: previous.threadId } : {}) },
      });
      assistantThread.current = { businessId, threadId: res.data.threadId };
      return {
        actionId: res.data.message.componentPayload?.action?.id,
        reply: res.data.message.text,
        componentId: res.data.message.componentId,
        activitySteps: (res.data.message.activitySteps ?? []).map((s) => ({
          id: s.id,
          title: s.title,
          detail: s.detail,
          status: s.status,
          time: "Live",
        })),
      };
    },
    [session, activeBusinessId],
  );

  const value = useMemo<VyavoraContextValue>(
    () => ({
      theme,
      toggleTheme,
      session,
      setSession,
      refreshLiveData,
      businesses,
      products,
      salesTrend,
      monthlyTrend,
      expenseData,
      defaultActivities,
      liveExpenses,
      liveAccounts,
      trialBalance,
      balanceSheet,
      activeBusinessId,
      setActiveBusinessId,
      activeBusiness,
      scope,
      setScope,
      selectedBusinessIds,
      setSelectedBusinessIds,
      scopedBusinesses,
      isConsolidated,
      customers,
      visibleCustomers: customers,
      sales,
      visibleSales: sales,
      saveSale,
      loadSale,
      saveSaleNotes,
      addSaleFiles,
      removeSaleAttachment,
      invoices,
      activeInvoiceId,
      setActiveInvoiceId,
      invoice,
      setInvoice,
      addInvoiceFiles,
      removeInvoiceAttachment,
      approvals,
      visibleApprovals: approvals,
      resolveApproval,
      recordPayment,
      askAssistant,
      resetAssistantThread,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      theme,
      toggleTheme,
      session,
      setSession,
      refreshLiveData,
      businesses,
      products,
      salesTrend,
      monthlyTrend,
      expenseData,
      defaultActivities,
      liveExpenses,
      liveAccounts,
      trialBalance,
      balanceSheet,
      activeBusinessId,
      activeBusiness,
      scope,
      selectedBusinessIds,
      scopedBusinesses,
      isConsolidated,
      customers,
      sales,
      saveSale,
      loadSale,
      saveSaleNotes,
      addSaleFiles,
      removeSaleAttachment,
      invoices,
      activeInvoiceId,
      invoice,
      setInvoice,
      addInvoiceFiles,
      removeInvoiceAttachment,
      approvals,
      resolveApproval,
      recordPayment,
      askAssistant,
      toasts,
      pushToast,
      dismissToast,
    ],
  );

  return <VyavoraContext.Provider value={value}>{children}</VyavoraContext.Provider>;
}

export function useVyavora() {
  const ctx = useContext(VyavoraContext);
  if (!ctx) {
    throw new Error("useVyavora must be used inside VyavoraProvider");
  }
  return ctx;
}
