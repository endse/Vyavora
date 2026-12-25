"use client";

import { useState } from "react";
import {
  ArrowRight,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Download,
  Plus,
  ReceiptText,
  Search,
  Sparkles,
} from "lucide-react";
import { AnalyticsDashboard, useScopedTrend } from "@/components/analytics-dashboard";
import { SalesChart } from "@/components/charts";
import { SalesView } from "@/components/sales/sales-view";
import {
  ApprovalCard,
  BusinessKPI,
  ExpenseSummary,
  SectionHeader,
} from "@/components/business-components";
import {
  CustomerLedger,
  CustomerProfile,
  PaymentConfirmation,
} from "@/components/customers";
import {
  InventoryTable,
  InvoiceReview,
  PurchaseOrderDraft,
  SupplierProfile,
} from "@/components/inventory-purchases";
import { InvoiceRegister } from "@/components/invoice-register";
import { Badge, Button, EmptyState, Modal, ThemeToggle } from "@/components/ui";
import { AgentActionList } from "@/components/agent-actions";
import { useVyavora } from "@/components/vyavora-provider";
import { registryList } from "@/components/registry";
import { apiRequest } from "@/lib/api-client";
import { cn, compactInr, inr } from "@/lib/utils";
import type { Customer, Invoice, ModuleId } from "@/types";

interface ModuleViewProps {
  module: ModuleId;
  onModuleChange: (module: ModuleId) => void;
  onCustomerSelect?: (customer: Customer) => void;
  onPayment?: (customer: Customer) => void;
  receivablesMinimum?: number;
  initialPurchaseTab?: "invoice" | "po";
  initialInvoiceId?: string;
  onAsk?: () => void;
}

export function ModuleView(props: ModuleViewProps) {
  const [localCustomer, setLocalCustomer] = useState<Customer | null>(null);
  const [localPayment, setLocalPayment] = useState<Customer | null>(null);

  const selectCustomer = (customer: Customer) =>
    props.onCustomerSelect ? props.onCustomerSelect(customer) : setLocalCustomer(customer);
  const selectPayment = (customer: Customer) =>
    props.onPayment ? props.onPayment(customer) : setLocalPayment(customer);

  return (
    <>
      {props.module === "customers" && (
        <CustomerLedger
          onSelect={selectCustomer}
          onPayment={selectPayment}
          initialMinOutstanding={props.receivablesMinimum}
        />
      )}
      {props.module === "inventory" && (
        <InventoryTable onCreatePO={() => props.onModuleChange("purchases")} />
      )}
      {props.module === "purchases" && (
        <PurchasesView
          initialTab={props.initialPurchaseTab}
          initialInvoiceId={props.initialInvoiceId}
          onModuleChange={props.onModuleChange}
        />
      )}
      {props.module === "suppliers" && (
        <SupplierProfile onReviewInvoice={() => props.onModuleChange("purchases")} />
      )}
      {props.module === "sales" && <SalesView />}
      {props.module === "analytics" && <AnalyticsDashboard onAsk={props.onAsk} />}
      {props.module === "expenses" && <ExpensesView />}
      {props.module === "accounting" && <AccountingView />}
      {props.module === "approvals" && <ApprovalsView />}
      {props.module === "settings" && <SettingsView />}
      {(props.module === "overview" || props.module === "workspace") && (
        <EmptyState
          icon={<Sparkles size={20} />}
          title="Choose a business workspace"
          detail="Use the navigation or ask Vyavora to compose a view."
        />
      )}

      <Modal
        open={!!localCustomer}
        onClose={() => setLocalCustomer(null)}
        title="Customer profile & ledger"
        width="max-w-5xl"
      >
        {localCustomer && (
          <div className="h-[75vh]">
            <CustomerProfile
              customer={localCustomer}
              onClose={() => setLocalCustomer(null)}
              onPayment={(customer) => {
                setLocalCustomer(null);
                selectPayment(customer);
              }}
            />
          </div>
        )}
      </Modal>

      <PaymentConfirmation
        customer={localPayment}
        open={!!localPayment}
        onClose={() => setLocalPayment(null)}
        onViewLedger={(customer) => setLocalCustomer(customer)}
      />
    </>
  );
}

function useScopeTotals() {
  const { scopedBusinesses } = useVyavora();
  return scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
      payables: acc.payables + business.payables,
      cash: acc.cash + business.cash,
    }),
    { sales: 0, profit: 0, receivables: 0, payables: 0, cash: 0 }
  );
}

function PurchasesView({
  initialTab = "invoice",
  initialInvoiceId,
  onModuleChange,
}: {
  initialTab?: "invoice" | "po";
  initialInvoiceId?: string;
  onModuleChange: (module: ModuleId) => void;
}) {
  const { invoices, activeInvoiceId, setActiveInvoiceId } = useVyavora();
  const [tab, setTab] = useState<"register" | "invoice" | "po">(initialTab);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(
    initialInvoiceId ?? activeInvoiceId
  );

  const selectedInvoice =
    invoices.find((item) => item.id === selectedInvoiceId) ?? invoices[0];

  const openInvoice = (invoice: Invoice) => {
    setSelectedInvoiceId(invoice.id);
    setActiveInvoiceId(invoice.id);
    setTab("invoice");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <div className="flex h-12.5 shrink-0 items-center justify-between gap-3 border-b border-linesoft bg-surface px-5 sm:px-6">
        <div className="os-well no-scrollbar flex gap-1 overflow-x-auto rounded-lg p-1">
          <button
            onClick={() => setTab("register")}
            className={cn(
              "whitespace-nowrap rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              tab === "register"
                ? "bg-surface2 text-ink shadow-xs"
                : "text-muted hover:text-ink"
            )}
          >
            All invoices
          </button>
          <button
            onClick={() => setTab("invoice")}
            className={cn(
              "whitespace-nowrap rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              tab === "invoice"
                ? "bg-surface2 text-ink shadow-xs"
                : "text-muted hover:text-ink"
            )}
          >
            Invoice review
          </button>
          <button
            onClick={() => setTab("po")}
            className={cn(
              "whitespace-nowrap rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              tab === "po" ? "bg-surface2 text-ink shadow-xs" : "text-muted hover:text-ink"
            )}
          >
            Purchase order draft
          </button>
        </div>

        <button
          onClick={() => onModuleChange("suppliers")}
          className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-muted transition-colors hover:text-lime"
        >
          Supplier profile
          <ChevronRight size={14} />
        </button>
      </div>

      {tab === "register" && <InvoiceRegister onOpenInvoice={openInvoice} />}
      {tab === "invoice" && (
        <InvoiceReview invoice={selectedInvoice} onOpenPO={() => setTab("po")} />
      )}
      {tab === "po" && (
        <PurchaseOrderDraft
          onReviewInvoice={() => {
            setTab("invoice");
          }}
        />
      )}
    </div>
  );
}

function ExpensesView() {
  const { session, activeBusinessId, liveExpenses, refreshLiveData, pushToast } = useVyavora();
  const [open, setOpen] = useState(false);
  const [vendor, setVendor] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<"CASH" | "BANK" | "UPI">("CASH");
  const [saving, setSaving] = useState(false);

  const rows = liveExpenses.map((e) => ({
    id: e.id,
    vendor: e.description,
    category: e.paymentStatus,
    date: e.expenseDate,
    number: e.expenseNumber,
    amount: e.totalPaise / 100,
  }));
  const total = rows.reduce((sum, item) => sum + item.amount, 0);

  const save = () => {
    const rupees = Number(amount);
    if (!vendor.trim() || !rupees || rupees <= 0) return;
    if (!session) {
      pushToast("Sign in required", "Connect live PostgreSQL store to post an expense.", "warning");
      return;
    }
    const bizId = activeBusinessId || session.businessId;
    setSaving(true);
    void (async () => {
      const catRes = await apiRequest<{ categories?: Array<{ id: string; name: string }> }>(
        "/api/v1/commerce/expense-categories",
        { token: session.accessToken, businessId: bizId },
      );
      let categoryId = catRes.data.categories?.[0]?.id;
      if (!categoryId) {
        const created = await apiRequest<{ id: string }>("/api/v1/commerce/expense-categories", {
          method: "POST",
          token: session.accessToken,
          businessId: bizId,
          body: { code: "GEN", name: "General Overhead" },
        });
        categoryId = created.data.id;
      }
      await apiRequest("/api/v1/commerce/expenses", {
        method: "POST",
        token: session.accessToken,
        businessId: bizId,
        idempotencyKey: `web-exp-${Date.now()}`,
        body: {
          expenseDate: new Date().toISOString().slice(0, 10),
          categoryId,
          description: vendor.trim(),
          taxMode: "EXEMPT",
          subtotalPaise: Math.round(rupees * 100),
          taxPaise: 0,
          paymentStatus: "PAID",
          paymentMode,
        },
      });
      await refreshLiveData();
      setOpen(false);
      setVendor("");
      setAmount("");
      pushToast("Expense posted to PostgreSQL", `${vendor.trim()} · ${inr(rupees)}`, "success");
    })()
      .catch((e) => pushToast("Expense failed", String(e), "warning"))
      .finally(() => setSaving(false));
  };

  return (
    <div className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="flex items-center justify-between border-b border-linesoft bg-surface px-5 py-4.5 sm:px-6">
        <div>
          <h1 className="display-type text-[19px] font-semibold tracking-[-0.025em] text-ink">
            Expenses &amp; overheads
          </h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Categorized operating spend posted live to PostgreSQL 17.
          </p>
        </div>
        <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
          <Plus size={14} />
          Add expense
        </Button>
      </div>

      <div className="mx-auto max-w-[1440px] p-5 sm:p-6">
        <div className="grid gap-5 lg:grid-cols-[1fr_1.35fr]">
          <section className="os-panel overflow-hidden rounded-xl">
            <ExpenseSummary />
          </section>

          <section className="os-panel rounded-xl p-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
              Scoped expense total
            </p>
            <p className="display-type mt-2 text-[32px] font-semibold tracking-[-0.04em] tabular text-ink">
              {inr(total)}
            </p>
            <Badge tone="green" className="mt-3">
              PostgreSQL 17 · Live ledger
            </Badge>

            <div className="mt-6 space-y-4">
              {["PAID", "UNPAID"].map((item) => {
                const value = rows
                  .filter((row) => row.category === item)
                  .reduce((sum, row) => sum + row.amount, 0);
                return (
                  <div key={item}>
                    <div className="flex justify-between text-[12.5px]">
                      <span className="font-medium text-muted">{item}</span>
                      <span className="font-semibold tabular text-ink">{inr(value)}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2">
                      <div
                        className="h-full rounded-full bg-lime"
                        style={{ width: `${total ? (value / total) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <section className="os-panel mt-5 overflow-hidden rounded-xl">
          <SectionHeader
            title="Expense activity"
            subtitle={`${rows.length} entries in the current scope`}
          />
          <div className="divide-y divide-linesoft">
            {rows.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-3.5 px-6 py-4 transition-colors hover:bg-surface2/45"
              >
                <span className="flex h-9.5 w-9.5 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted">
                  <ReceiptText size={16} />
                </span>
                <div className="flex-1">
                  <p className="text-[13.5px] font-medium text-ink">{row.vendor}</p>
                  <p className="mt-0.5 text-[12px] text-muted">{row.number} · {row.date}</p>
                </div>
                <Badge tone={row.category === "PAID" ? "green" : "amber"}>{row.category}</Badge>
                <span className="w-26 text-right text-[14px] font-semibold tabular text-ink">
                  {inr(row.amount)}
                </span>
              </div>
            ))}
            {rows.length === 0 && (
              <div className="px-6 py-10 text-center text-[13px] text-muted">
                No expenses posted yet. Click &ldquo;Add expense&rdquo; to post a real GL entry.
              </div>
            )}
          </div>
        </section>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Record live expense">
        <div className="space-y-4 p-5 sm:p-6">
          <label className="block">
            <span className="mb-2 block text-[12px] font-medium text-muted">
              Vendor / description
            </span>
            <input
              value={vendor}
              onChange={(event) => setVendor(event.target.value)}
              placeholder="e.g. Shop electricity bill"
              className="os-well h-10.5 w-full rounded-xl px-3.5 text-[13px] text-ink outline-none focus:border-lime"
            />
          </label>
          <div className="grid grid-cols-2 gap-3.5">
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Amount (₹)</span>
              <input
                type="number"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="₹0"
                className="os-well h-10.5 w-full rounded-xl px-3.5 text-[13.5px] font-semibold tabular text-ink outline-none focus:border-lime"
              />
            </label>
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Payment mode</span>
              <select
                value={paymentMode}
                onChange={(event) => setPaymentMode(event.target.value as "CASH" | "BANK" | "UPI")}
                className="os-well h-10.5 w-full rounded-xl px-3 text-[13px] text-ink outline-none focus:border-lime"
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK">Bank Transfer</option>
              </select>
            </label>
          </div>
          <p className="text-[11.5px] leading-relaxed text-muted">
            Posts a real balanced journal entry in PostgreSQL 17 with strict RLS isolation.
          </p>
          <div className="flex justify-end gap-2.5">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={saving || !vendor.trim() || !Number(amount)}
              onClick={save}
            >
              {saving ? "Posting…" : "Post expense"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function AccountingView() {
  const {
    businesses,
    visibleCustomers,
    scopedBusinesses,
    liveAccounts,
    trialBalance,
    balanceSheet,
    pushToast,
  } = useVyavora();
  const totals = useScopeTotals();
  const [tab, setTab] = useState<"ledger" | "coa" | "gst">("ledger");

  const entries = visibleCustomers
    .flatMap((customer) =>
      customer.ledger.slice(0, 2).map((entry) => ({
        ...entry,
        customer: customer.name,
        businessId: customer.businessId,
      }))
    )
    .slice(0, 8);

  const exportLedger = () => {
    const csv = [
      "Date,Description,Customer,Debit,Credit,Balance",
      ...entries.map(
        (entry) =>
          `${entry.date},"${entry.description}","${entry.customer}",${entry.debit},${entry.credit},${entry.balance}`
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "vyavora-ledger-prototype.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    pushToast("Ledger exported", "Fictional prototype entries only.");
  };

  return (
    <div className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linesoft bg-surface px-5 py-4.5 sm:px-6">
        <div>
          <h1 className="display-type text-[19px] font-semibold tracking-[-0.025em] text-ink">
            Accounting &amp; GST books
          </h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Reviewable journal entries, balances, and GST outward summaries per book.
          </p>
        </div>
        <div className="flex gap-2.5">
          <Button size="sm" variant="secondary" onClick={exportLedger}>
            <Download size={13} />
            Export
          </Button>
          <Badge tone={trialBalance?.isBalanced ? "green" : "amber"} dot>
            {trialBalance
              ? trialBalance.isBalanced
                ? `TB Balanced · BS ${balanceSheet?.isBalanced ? "OK" : "CHECK"}`
                : "TB Unbalanced"
              : "Connect store"}
          </Badge>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] p-5 sm:p-6">
        <div className="os-panel grid grid-cols-2 overflow-hidden rounded-xl lg:grid-cols-4">
          <BusinessKPI label="Cash & bank" value={compactInr(totals.cash)} spark />
          <BusinessKPI label="Receivables" value={compactInr(totals.receivables)} />
          <BusinessKPI label="Payables" value={compactInr(totals.payables)} />
          <BusinessKPI
            label="Net position"
            value={compactInr(totals.cash + totals.receivables - totals.payables)}
            spark
          />
        </div>

        <div className="mt-5">
          <div className="os-well inline-flex gap-1 rounded-lg p-1">
            <button
              onClick={() => setTab("ledger")}
              className={cn(
                "rounded-md px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
                tab === "ledger"
                  ? "bg-surface2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              )}
            >
              Ledger entries
            </button>
            <button
              onClick={() => setTab("coa")}
              className={cn(
                "rounded-md px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
                tab === "coa"
                  ? "bg-surface2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              )}
            >
              Chart of accounts ({liveAccounts.length})
            </button>
            <button
              onClick={() => setTab("gst")}
              className={cn(
                "rounded-md px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
                tab === "gst"
                  ? "bg-surface2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              )}
            >
              GST summary
            </button>
          </div>
        </div>

        {tab === "coa" ? (
          <section className="os-panel mt-3.5 overflow-hidden rounded-xl">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead className="border-b border-linesoft bg-surface2/60 font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  <tr>
                    <th className="px-6 py-3.5 font-medium">Code</th>
                    <th className="px-4 py-3.5 font-medium">Account name</th>
                    <th className="px-4 py-3.5 font-medium">Type</th>
                    <th className="px-6 py-3.5 text-right font-medium">Normal balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linesoft">
                  {liveAccounts.map((acc) => (
                    <tr key={acc.id} className="transition-colors hover:bg-surface2/45">
                      <td className="px-6 py-3.5 font-mono text-[12.5px] font-semibold text-lime">{acc.code}</td>
                      <td className="px-4 py-3.5 text-[13.5px] font-medium text-ink">{acc.name}</td>
                      <td className="px-4 py-3.5"><Badge>{acc.accountType}</Badge></td>
                      <td className="px-6 py-3.5 text-right font-mono text-[12px] text-muted">{acc.normalBalance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : tab === "ledger" ? (
          <section className="os-panel mt-3.5 overflow-hidden rounded-xl">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead className="border-b border-linesoft bg-surface2/60 font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
                  <tr>
                    <th className="px-6 py-3.5 font-medium">Date</th>
                    <th className="px-4 py-3.5 font-medium">Description</th>
                    <th className="px-4 py-3.5 font-medium">Account / book</th>
                    <th className="px-4 py-3.5 text-right font-medium">Debit</th>
                    <th className="px-4 py-3.5 text-right font-medium">Credit</th>
                    <th className="px-6 py-3.5 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linesoft">
                  {entries.map((entry, index) => (
                    <tr key={`${entry.id}-${index}`} className="transition-colors hover:bg-surface2/45">
                      <td className="px-6 py-4 font-mono text-[12px] text-muted">{entry.date}</td>
                      <td className="px-4 py-4 text-[13.5px] font-medium text-ink">
                        {entry.description}
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-[13px] text-ink">{entry.customer}</span>
                        <span className="mt-0.5 block font-mono text-[10.5px] text-faint">
                          {businesses.find((business) => business.id === entry.businessId)
                            ?.shortName}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right text-[13px] tabular text-muted">
                        {entry.debit ? inr(entry.debit) : "—"}
                      </td>
                      <td className="px-4 py-4 text-right text-[13px] font-medium tabular text-positive">
                        {entry.credit ? inr(entry.credit) : "—"}
                      </td>
                      <td className="px-6 py-4 text-right text-[13.5px] font-semibold tabular text-ink">
                        {inr(entry.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="mt-3.5 grid gap-5 md:grid-cols-3">
            {scopedBusinesses.map((business) => (
              <div key={business.id} className="os-panel rounded-xl p-5">
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime">
                    <BookOpenText size={16} />
                  </span>
                  <Badge tone="blue">GSTR-1 draft</Badge>
                </div>
                <h3 className="display-type mt-4 text-[15px] font-semibold text-ink">
                  {business.name}
                </h3>
                <p className="mt-1 font-mono text-[11.5px] text-muted">{business.gstin}</p>
                <dl className="os-well mt-4 space-y-2.5 rounded-xl p-3.5 text-[12.5px]">
                  <div className="flex justify-between">
                    <span className="text-muted">Outward supplies</span>
                    <span className="font-medium tabular text-ink">
                      {inr(business.monthlySales)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Estimated output GST</span>
                    <span className="font-semibold tabular text-lime">
                      {inr(Math.round(business.monthlySales * 0.06))}
                    </span>
                  </div>
                </dl>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-4 w-full"
                  onClick={() =>
                    pushToast(
                      "GST draft inspected",
                      "This is fictional data; no GST return was prepared or filed."
                    )
                  }
                >
                  Inspect draft
                  <ArrowRight size={13} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ApprovalsView() {
  const { visibleApprovals } = useVyavora();
  const [filter, setFilter] = useState<"pending" | "resolved" | "all">("pending");
  const filtered = visibleApprovals.filter(
    (item) =>
      filter === "all" ||
      (filter === "pending" ? item.status === "pending" : item.status !== "pending")
  );

  return (
    <div className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="flex flex-col gap-4 border-b border-linesoft bg-surface px-5 py-4.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h1 className="display-type text-[19px] font-semibold tracking-[-0.025em] text-ink">
            Authorization &amp; approval centre
          </h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Nothing sensitive moves forward without explicit owner review.
          </p>
        </div>

        <div className="os-well flex self-start rounded-lg p-1 sm:self-auto">
          {(["pending", "resolved", "all"] as const).map((item) => (
            <button
              key={item}
              onClick={() => setFilter(item)}
              className={cn(
                "rounded-md px-3.5 py-1.5 text-[12px] font-medium capitalize transition-colors",
                filter === item
                  ? "bg-surface2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              )}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-4xl p-5 sm:p-6">
        <div className="ai-surface mb-5 flex items-center gap-3 rounded-xl p-4 text-[13px] leading-relaxed text-muted">
          <Sparkles size={16} className="shrink-0 text-lime" />
          <span>
            Vyavora prepares context, extracts line items, and stages drafts—you remain the final authorization boundary for every posting.
          </span>
        </div>

        <AgentActionList />

        <section className="os-panel overflow-hidden rounded-xl">
          {filtered.map((approval) => (
            <ApprovalCard key={approval.id} approval={approval} />
          ))}
          {filtered.length === 0 && (
            <EmptyState
              icon={<CheckCircle2 size={22} />}
              title={filter === "pending" ? "You’re all caught up" : "No resolved items yet"}
              detail={
                filter === "pending"
                  ? "There are no pending approvals in this business scope."
                  : "Approved and rejected prototype items will appear here."
              }
              action={
                filter !== "all" ? (
                  <Button size="sm" onClick={() => setFilter("all")}>
                    View all activity
                  </Button>
                ) : undefined
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}

function SettingsView() {
  const { session, activeBusiness, activeBusinessId, refreshLiveData, pushToast } = useVyavora();
  const [name, setName] = useState(activeBusiness.name);
  const [saving, setSaving] = useState(false);
  const [registryQuery, setRegistryQuery] = useState("");
  const [preferences, setPreferences] = useState({
    briefing: true,
    stock: true,
    approvals: true,
    sounds: false,
  });

  const filteredRegistry = registryList.filter((item) =>
    `${item.id} ${item.category} ${item.description}`
      .toLowerCase()
      .includes(registryQuery.toLowerCase())
  );

  return (
    <div className="animate-os-enter min-h-0 flex-1 overflow-auto bg-canvas">
      <div className="border-b border-linesoft bg-surface px-5 py-4.5 sm:px-6">
        <h1 className="display-type text-[19px] font-semibold tracking-[-0.025em] text-ink">
          System settings &amp; AG-UI registry
        </h1>
        <p className="mt-1 text-[12.5px] text-muted">
          Entity preferences and the typed React component registry powering Vyavora.
        </p>
      </div>

      <div className="mx-auto max-w-5xl space-y-5 p-5 sm:p-6">
        <section className="os-panel overflow-hidden rounded-xl">
          <SectionHeader
            title="Business profile"
            subtitle="Changes apply to local prototype state only"
          />
          <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">Display name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="os-well h-10.5 w-full rounded-xl px-3.5 text-[13.5px] text-ink outline-none focus:border-lime"
              />
            </label>
            <label>
              <span className="mb-2 block text-[12px] font-medium text-muted">GSTIN</span>
              <input
                value={activeBusiness.gstin}
                readOnly
                className="h-10.5 w-full rounded-xl border border-linesoft bg-surface2/70 px-3.5 font-mono text-[13px] text-muted"
              />
            </label>
            <div>
              <span className="mb-2 block text-[12px] font-medium text-muted">Appearance</span>
              <div className="os-well flex h-10.5 items-center justify-between rounded-xl px-3.5">
                <span className="text-[13px] text-ink">Graphite dark / daylight theme</span>
                <ThemeToggle />
              </div>
            </div>
            <div className="flex items-end">
              <Button
                variant="primary"
                size="sm"
                disabled={saving || !name.trim()}
                onClick={() => {
                  if (!session) {
                    pushToast("Sign in required", "Connect live PostgreSQL store to save.", "warning");
                    return;
                  }
                  const bizId = activeBusinessId || session.businessId;
                  setSaving(true);
                  void apiRequest(`/api/v1/businesses/${bizId}`, {
                    method: "PATCH",
                    token: session.accessToken,
                    businessId: bizId,
                    body: { displayName: name.trim() },
                  })
                    .then(() => refreshLiveData())
                    .then(() =>
                      pushToast("Business profile saved", `Updated to ${name.trim()} in PostgreSQL 17.`, "success")
                    )
                    .catch((e) => pushToast("Save failed", String(e), "warning"))
                    .finally(() => setSaving(false));
                }}
              >
                {saving ? "Saving…" : "Save preferences"}
              </Button>
            </div>
          </div>
        </section>

        <section className="os-panel overflow-hidden rounded-xl">
          <SectionHeader
            title="Intelligence preferences"
            subtitle="Configure proactive signals surfaced by Vyavora"
          />
          <div className="divide-y divide-linesoft px-5 sm:px-6">
            {(
              [
                {
                  key: "briefing",
                  label: "Daily AI briefing",
                  detail: "Synthesize morning anomalies, collections, and priorities",
                },
                {
                  key: "stock",
                  label: "Inventory reorder warnings",
                  detail: "Alert when fast-moving SKUs cross reorder thresholds",
                },
                {
                  key: "approvals",
                  label: "Authorization reminders",
                  detail: "Keep staged invoices and payments visible until reviewed",
                },
                {
                  key: "sounds",
                  label: "Acoustic cues",
                  detail: "Subtle feedback during full-duplex voice transitions",
                },
              ] as const
            ).map((item) => (
              <div key={item.key} className="flex items-center gap-4 py-4">
                <div className="flex-1">
                  <p className="text-[13.5px] font-medium text-ink">{item.label}</p>
                  <p className="mt-0.5 text-[12px] text-muted">{item.detail}</p>
                </div>
                <button
                  role="switch"
                  aria-checked={preferences[item.key]}
                  onClick={() =>
                    setPreferences((current) => ({
                      ...current,
                      [item.key]: !current[item.key],
                    }))
                  }
                  className={cn(
                    "relative h-5.5 w-10 rounded-full transition-colors",
                    preferences[item.key] ? "bg-lime" : "bg-surface3"
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                      preferences[item.key] ? "translate-x-5" : "translate-x-0.5"
                    )}
                  />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="os-panel overflow-hidden rounded-xl">
          <SectionHeader
            title="Component registry"
            subtitle={`${registryList.length} predefined React components · Zero arbitrary HTML or JavaScript`}
            action={<Badge tone="lime">AG-UI ready</Badge>}
          />
          <div className="border-b border-linesoft bg-surface2/35 p-4 sm:px-6">
            <label className="relative block max-w-sm">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={registryQuery}
                onChange={(event) => setRegistryQuery(event.target.value)}
                placeholder="Filter registry components…"
                className="os-well h-9 w-full rounded-lg pl-9 pr-3 text-[13px] text-ink outline-none focus:border-lime"
              />
            </label>
          </div>

          <div className="grid gap-px bg-linesoft md:grid-cols-2">
            {filteredRegistry.map((item) => (
              <div
                key={item.id}
                className="bg-surface p-5 transition-colors hover:bg-surface2/35"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-[13px] font-semibold text-lime">{item.id}</p>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-surface2 px-2 py-0.5 font-mono text-[10px] capitalize text-muted">
                      {item.category}
                    </span>
                    <span className="font-mono text-[10.5px] text-faint">v{item.version}</span>
                  </div>
                </div>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{item.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {item.states.map((state) => (
                    <span
                      key={state}
                      className="rounded-md border border-linesoft bg-surface2/75 px-2 py-0.5 font-mono text-[10px] text-muted"
                    >
                      {state}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <p className="flex items-start gap-2 pb-4 text-[11.5px] leading-relaxed text-muted">
          <CircleAlert size={13} className="mt-0.5 shrink-0 text-faint" />
          <span>
            Vyavora is an interactive frontend prototype. The registry defines the strict UI boundary for a future AG-UI client; this demo uses a simulated event provider and local mock state.
          </span>
        </p>
      </div>
    </div>
  );
}
