"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Command,
  FileText,
  GripVertical,
  IndianRupee,
  LayoutGrid,
  LoaderCircle,
  Maximize2,
  MessageSquareText,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { AppShell, moduleItems } from "@/layouts/app-shell";
import { AgentActionCard } from "@/components/agent-actions";
import { AgentOverview } from "@/components/agent-overview";
import {
  AgentActivityTimeline,
  AgentComposer,
  ChatBubble,
  SpecialistAgent,
} from "@/components/agent-components";
import { CustomerProfile, PaymentConfirmation } from "@/components/customers";
import { ModuleView } from "@/components/module-view";
import { Badge, Button, IconButton, Modal } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { componentRegistry } from "@/components/registry";
import { cn, compactInr, inr } from "@/lib/utils";
import type { Activity, ChatMessage, Customer, ModuleId } from "@/types";

type Demo = "receivables" | "payment" | "invoice" | "performance";
type LayoutMode = "single" | "split" | "tasks";
type WorkspaceTab = {
  id: string;
  label: string;
  module: ModuleId;
  kind?: "receivables" | "invoice" | "po" | "analytics";
  minimum?: number;
  invoiceId?: string;
};

const starterTabs: WorkspaceTab[] = [
  { id: "overview", label: "Overview", module: "overview" },
  { id: "customers", label: "Receivables", module: "customers", kind: "receivables" },
  { id: "purchases-invoice", label: "Invoice review", module: "purchases", kind: "invoice" },
];

const starterMessages: ChatMessage[] = [
  {
    id: "welcome",
    role: "agent",
    text: "Good morning, Arjun. I’ve composed your business overview and checked what needs attention. Ask me to inspect a ledger, prepare a draft, or explain this month’s numbers.",
    time: "09:41",
  },
];

const quickPrompts: {
  demo: Demo;
  label: string;
  hint: string;
  icon: typeof UsersRound;
  prompt: string;
}[] = [
  {
    demo: "receivables",
    label: "Customer dues",
    hint: "> ₹5,000 filter",
    icon: UsersRound,
    prompt: "Show me all customers who owe more than ₹5,000.",
  },
  {
    demo: "payment",
    label: "Record payment",
    hint: "₹2,500 UPI draft",
    icon: IndianRupee,
    prompt: "Record a ₹2,500 payment from Ramesh through UPI.",
  },
  {
    demo: "invoice",
    label: "Review invoice",
    hint: "Check discrepancy",
    icon: FileText,
    prompt: "Review this supplier invoice.",
  },
  {
    demo: "performance",
    label: "Performance",
    hint: "June P&L brief",
    icon: BarChart3,
    prompt: "How is my business performing this month?",
  },
];

export function AgentWorkspace() {
  const router = useRouter();
  const {
    activeBusiness,
    activeBusinessId,
    setActiveBusinessId,
    scope,
    setScope,
    scopedBusinesses,
    visibleCustomers,
    customers,
    pushToast,
    defaultActivities,
    askAssistant,
    resetAssistantThread,
    session,
    setActiveInvoiceId,
  } = useVyavora();

  const [tabs, setTabs] = useState<WorkspaceTab[]>(starterTabs);
  const [activeTabId, setActiveTabId] = useState("overview");
  const [layout, setLayout] = useState<LayoutMode>("split");
  const [layoutMenu, setLayoutMenu] = useState(false);
  const [agentSide, setAgentSide] = useState<"left" | "right">("right");
  const [agentWidth, setAgentWidth] = useState(364);
  const [mobileAgentOpen, setMobileAgentOpen] = useState(false);
  const [addTabOpen, setAddTabOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(starterMessages);
  const [busy, setBusy] = useState(false);
  const [activities, setActivities] = useState<Activity[]>(defaultActivities);
  const [showActivity, setShowActivity] = useState(false);
  const [currentDemo, setCurrentDemo] = useState<Demo | null>(null);
  const [composing, setComposing] = useState<string | null>(null);
  const [lastComponent, setLastComponent] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [paymentCustomer, setPaymentCustomer] = useState<Customer | null>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const demoTimerRef = useRef<number | null>(null);
  const [canvasVersion, setCanvasVersion] = useState(0);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];

  useEffect(() => {
    conversationRef.current?.scrollTo({
      top: conversationRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, busy, showActivity]);

  useEffect(
    () => () => {
      if (demoTimerRef.current) window.clearTimeout(demoTimerRef.current);
    },
    []
  );

  const openTab = (module: ModuleId, kind?: WorkspaceTab["kind"], minimum?: number) => {
    const id = module === "purchases" ? `purchases-${kind ?? "invoice"}` : module;
    const moduleLabel = moduleItems.find((item) => item.id === module)?.label ?? "Workspace";
    const label =
      kind === "receivables"
        ? "Receivables"
        : kind === "invoice"
          ? "Invoice review"
          : kind === "po"
            ? "PO draft"
            : kind === "analytics"
              ? "Performance"
              : moduleLabel;

    setTabs((current) => {
      const exists = current.some((tab) => tab.id === id);
      if (exists) {
        return current.map((tab) => (tab.id === id ? { ...tab, kind, minimum, label } : tab));
      }
      return [...current, { id, label, module, kind, minimum }];
    });
    setActiveTabId(id);
  };

  const navigate = (module: ModuleId) => {
    if (module === "overview" || module === "workspace") {
      setActiveTabId("overview");
      return;
    }
    openTab(
      module,
      module === "purchases"
        ? "invoice"
        : module === "customers"
          ? "receivables"
          : module === "analytics"
            ? "analytics"
            : undefined,
      module === "customers" ? 0 : undefined
    );
  };

  const openInvoice = (invoiceId: string) => {
    setActiveInvoiceId(invoiceId);
    setTabs((current) => {
      const id = "purchases-invoice";
      const existing = current.find((tab) => tab.id === id);
      if (existing) {
        return current.map((tab) =>
          tab.id === id ? { ...tab, module: "purchases", kind: "invoice", invoiceId } : tab
        );
      }
      return [
        ...current,
        {
          id,
          label: "Invoice review",
          module: "purchases",
          kind: "invoice",
          invoiceId,
        },
      ];
    });
    setActiveTabId("purchases-invoice");
    setCanvasVersion((version) => version + 1);
  };

  const closeTab = (id: string) => {
    if (id === "overview") return;
    setTabs((current) => {
      const index = current.findIndex((tab) => tab.id === id);
      const next = current.filter((tab) => tab.id !== id);
      if (activeTabId === id) {
        setActiveTabId(next[Math.max(0, index - 1)]?.id ?? "overview");
      }
      return next.length ? next : starterTabs.slice(0, 1);
    });
  };

  const ensureSharmaForDemo = () => {
    if (activeBusinessId !== "sharma" || scope !== "current") {
      setActiveBusinessId("sharma");
      setScope("current");
      pushToast(
        "Guided demo context: Sharma General Store",
        "Switched to the Sharma book explicitly so Ramesh’s ledger and the supplier invoice stay in the correct business.",
        "warning"
      );
    }
  };

  const runDemo = (demo: Demo, customPrompt?: string) => {
    if (busy) return;
    const prompt =
      customPrompt ??
      quickPrompts.find((item) => item.demo === demo)?.prompt ??
      "Help me with my business.";
    const component =
      demo === "receivables" || demo === "payment"
        ? "CustomerLedger"
        : demo === "invoice"
          ? "InvoiceReview"
          : "SalesChart";

    if (demo === "payment" || demo === "invoice") ensureSharmaForDemo();

    setBusy(true);
    setCurrentDemo(demo);
    setComposing(component);
    setShowActivity(true);
    setLastComponent(null);
    setCanvasVersion((version) => version + 1);

    if (demoTimerRef.current) window.clearTimeout(demoTimerRef.current);

    setActivities(
      demo === "invoice"
        ? [
            {
              id: "i1",
              title: "Located source document",
              detail: "Invoice KTC/26-27/0884 · Sharma General Store",
              status: "done",
              time: "0.3s",
            },
            {
              id: "i2",
              title: "Document Agent extracted line items",
              detail: "3 items, quantities, rates, GST and totals",
              status: "done",
              time: "1.1s",
            },
            {
              id: "i3",
              title: "Checked rates against purchase records",
              detail: "Found 1 discrepancy · estimated ₹260 difference",
              status: "active",
              time: "Now",
            },
            {
              id: "i4",
              title: "Composed InvoiceReview",
              detail: "Source, extracted fields and approval controls",
              status: "waiting",
              time: "Next",
            },
          ]
        : demo === "payment"
          ? [
              {
                id: "p1",
                title: "Identified Ramesh Kumar",
                detail: "Matched phone and customer account in Sharma General Store",
                status: "done",
                time: "0.4s",
              },
              {
                id: "p2",
                title: "Prepared ₹2,500 UPI draft",
                detail: "Allocated to oldest outstanding invoice",
                status: "done",
                time: "0.9s",
              },
              {
                id: "p3",
                title: "Waiting for your confirmation",
                detail: "No payment will be initiated by this prototype",
                status: "active",
                time: "Now",
              },
            ]
          : demo === "performance"
            ? [
                {
                  id: "b1",
                  title: "Scoped business performance",
                  detail: `${scopedBusinesses.map((business) => business.shortName).join(", ")} · June 2026`,
                  status: "done",
                  time: "0.3s",
                },
                {
                  id: "b2",
                  title: "Calculated sales and profit trends",
                  detail: "Metrics, margins, receivables and payables inspected",
                  status: "done",
                  time: "0.8s",
                },
                {
                  id: "b3",
                  title: "Composed analytics workspace",
                  detail: "SalesChart + BusinessKPI + AIInsightCard",
                  status: "active",
                  time: "Now",
                },
              ]
            : defaultActivities
    );

    setMessages((current) => [
      ...current,
      { id: `owner-${Date.now()}`, role: "owner", text: prompt, time: "Now" },
      {
        id: `working-${Date.now()}`,
        role: "agent",
        text:
          demo === "payment"
            ? "I found Ramesh’s account. Preparing the ₹2,500 UPI payment allocation for your review."
            : demo === "invoice"
              ? "Extracting the supplier invoice and checking rates against your purchase records."
              : demo === "performance"
                ? "Compiling sales, net profit, and cash-position telemetry for this scope."
                : "Inspecting customer ledgers and isolating accounts above ₹5,000.",
        time: "Now",
      },
    ]);

    demoTimerRef.current = window.setTimeout(() => {
      const time = "Now";
      if (demo === "receivables") {
        const matching = visibleCustomers.filter((customer) => customer.outstanding > 5000);
        const total = matching.reduce((sum, customer) => sum + customer.outstanding, 0);
        openTab("customers", "receivables", 5000);
        setMessages((current) => [
          ...current,
          {
            id: `result-${Date.now()}`,
            role: "agent",
            text: `I found ${matching.length} visible accounts above ₹5,000, totaling ${inr(total)}. Overdue accounts are highlighted. You can search, filter, and sort the composed ledger.`,
            time,
          },
        ]);
        setLastComponent("CustomerLedger");
      } else if (demo === "payment") {
        const ramesh = customers.find((customer) => customer.id === "ramesh");
        openTab("customers", "receivables", 0);
        if (ramesh) setPaymentCustomer(ramesh);
        setMessages((current) => [
          ...current,
          {
            id: `result-${Date.now()}`,
            role: "agent",
            text: "I’ve prepared a ₹2,500 UPI payment draft for Ramesh Kumar, allocated to his oldest open invoice. Review the confirmation card. This demo updates only the local ledger—no money moves.",
            time,
          },
        ]);
        setLastComponent("PaymentConfirmation");
      } else if (demo === "invoice") {
        openInvoice("inv-krishna-88");
        setMessages((current) => [
          ...current,
          {
            id: `result-${Date.now()}`,
            role: "agent",
            text: "Extracted 3 line items and flagged one discrepancy: Aashirvaad Atta is billed at ₹438 vs the expected ₹425 (₹260 difference). Compare the source PDF, draft a correction, or approve.",
            time,
          },
        ]);
        setLastComponent("InvoiceReview");
      } else {
        const sales = scopedBusinesses.reduce((sum, business) => sum + business.monthlySales, 0);
        const profit = scopedBusinesses.reduce((sum, business) => sum + business.profit, 0);
        openTab("analytics", "analytics");
        setMessages((current) => [
          ...current,
          {
            id: `result-${Date.now()}`,
            role: "agent",
            text: `Scoped June sales are ${compactInr(sales)} with ${compactInr(profit)} net profit (${sales ? ((profit / sales) * 100).toFixed(1) : "0"}% margin). I’ve mounted the trend and profitability workspace with a narrative breakdown.`,
            time,
          },
        ]);
        setLastComponent("SalesChart");
      }
      setComposing(null);
      setBusy(false);
      setCurrentDemo(null);
      setShowActivity(false);
    }, 1550);
  };

  const handleSubmit = (message: string) => {
    // Signed in, every typed question goes to the server; the scripted demos are for signed-out visitors.
    const lower = session ? "" : message.toLowerCase();
    if (
      lower.includes("owe") ||
      lower.includes("outstanding") ||
      lower.includes("receivable") ||
      lower.includes("customer dues")
    ) {
      return runDemo("receivables", message);
    }
    if (lower.includes("payment") || lower.includes("ramesh") || lower.includes("upi")) {
      return runDemo("payment", message);
    }
    if (lower.includes("invoice") || lower.includes("supplier bill")) {
      return runDemo("invoice", message);
    }
    if (
      lower.includes("perform") ||
      lower.includes("profit") ||
      lower.includes("this month") ||
      lower.includes("sales")
    ) {
      return runDemo("performance", message);
    }
    if (lower.includes("stock") || lower.includes("inventory")) {
      navigate("inventory");
      setMessages((current) => [
        ...current,
        { id: `o-${Date.now()}`, role: "owner", text: message, time: "Now" },
        {
          id: `a-${Date.now()}`,
          role: "agent",
          text: "I’ve mounted the scoped InventoryTable. You can filter low stock, inspect SKUs, or record a prototype stock movement.",
          time: "Now",
        },
      ]);
      setLastComponent("InventoryTable");
      return;
    }

    setMessages((current) => [
      ...current,
      { id: `o-${Date.now()}`, role: "owner", text: message, time: "Now" },
    ]);
    setBusy(true);
    void askAssistant(message, "WEB")
      .then((res) => {
        setMessages((current) => [
          ...current,
          {
            id: `a-${Date.now()}`,
            role: "agent",
            text: res.reply,
            time: "Now",
            actionId: res.actionId,
          },
        ]);
        if (res.activitySteps.length > 0) setActivities(res.activitySteps);
        setLastComponent(res.componentId);
      })
      .catch((err) => {
        setMessages((current) => [
          ...current,
          {
            id: `err-${Date.now()}`,
            role: "agent",
            text: err instanceof Error ? err.message : String(err),
            time: "Now",
          },
        ]);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = agentWidth;
    const move = (moveEvent: PointerEvent) => {
      const delta =
        agentSide === "right" ? startX - moveEvent.clientX : moveEvent.clientX - startX;
      setAgentWidth(Math.min(480, Math.max(305, startWidth + delta)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const openLastComponent = () => {
    if (lastComponent === "CustomerLedger") openTab("customers", "receivables", 5000);
    else if (lastComponent === "PaymentConfirmation") {
      const ramesh = customers.find((customer) => customer.id === "ramesh");
      if (ramesh) setPaymentCustomer(ramesh);
    } else if (lastComponent === "InvoiceReview") openInvoice("inv-krishna-88");
    else if (lastComponent === "SalesChart") openTab("analytics", "analytics");
    else if (lastComponent === "InventoryTable") navigate("inventory");
  };

  const agentPanel = (mobile = false) => (
    <aside
      className={cn(
        "relative h-full flex-col bg-surface",
        mobile
          ? "flex w-full"
          : cn(
              "hidden xl:flex",
              agentSide === "right" ? "border-l border-linesoft" : "border-r border-linesoft"
            )
      )}
      style={!mobile ? { width: agentWidth } : undefined}
    >
      {!mobile && (
        <div
          role="separator"
          aria-label="Resize agent panel"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") setAgentWidth((width) => Math.min(480, width + 20));
            if (event.key === "ArrowRight") setAgentWidth((width) => Math.max(305, width - 20));
          }}
          onPointerDown={startResize}
          className={cn(
            "group absolute top-0 z-20 hidden h-full w-3 cursor-col-resize items-center justify-center xl:flex",
            agentSide === "right" ? "-left-1.5" : "-right-1.5"
          )}
        >
          <span className="flex h-10 w-3 items-center justify-center rounded-full border border-transparent text-transparent transition-all group-hover:border-line group-hover:bg-surface2 group-hover:text-muted">
            <GripVertical size={11} />
          </span>
        </div>
      )}

      <div className="flex h-13 shrink-0 items-center gap-3 border-b border-linesoft px-4">
        <span className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
          <Sparkles size={15} />
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-positive" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="display-type text-[13.5px] font-semibold tracking-[-0.015em] text-ink">
            Vyavora Copilot
          </p>
          <p className="font-mono text-[10.5px] text-muted">AG-UI stream · ready</p>
        </div>
        <IconButton
          label={`Dock agent to ${agentSide === "right" ? "left" : "right"}`}
          className="hidden h-8 w-8 xl:inline-flex"
          onClick={() => setAgentSide((side) => (side === "right" ? "left" : "right"))}
        >
          <ArrowLeftRight size={14} />
        </IconButton>
        <IconButton
          label="Reset conversation"
          className="h-8 w-8"
          onClick={() => {
            resetAssistantThread();
            setMessages(starterMessages);
            setShowActivity(false);
            setLastComponent(null);
            pushToast(
              "Conversation reset",
              "Business data and prototype ledger entries were not changed."
            );
          }}
        >
          <RotateCcw size={13} />
        </IconButton>
        {mobile && (
          <IconButton label="Close agent" onClick={() => setMobileAgentOpen(false)}>
            <X size={17} />
          </IconButton>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b border-linesoft bg-surface2/35 px-4 py-2">
        <Bot size={13} className="shrink-0 text-lime" />
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
          Context:{" "}
          <strong className="font-medium text-ink">
            {scope === "all"
              ? "All 3 businesses"
              : scope === "selected"
                ? `${scopedBusinesses.length} selected books`
                : activeBusiness.name}
          </strong>
        </span>
        <Badge tone="blue" className="px-2 py-0.5 text-[10px]">
          Scoped
        </Badge>
      </div>

      <div
        ref={conversationRef}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
      >
        {messages.map((message) => (
          <div key={message.id} className="space-y-2">
            <ChatBubble message={message} />
            {message.actionId && <AgentActionCard actionId={message.actionId} />}
          </div>
        ))}

        {showActivity && (
          <div className="animate-slide-up space-y-2.5">
            <AgentActivityTimeline activities={activities} defaultExpanded />
            {currentDemo === "invoice" && (
              <SpecialistAgent
                name="Document Specialist"
                task="Extracting & validating invoice line items"
              />
            )}
            {currentDemo === "payment" && (
              <SpecialistAgent
                name="Accounting Specialist"
                task="Preparing allocation · owner approval required"
                status="waiting"
              />
            )}
          </div>
        )}

        {busy && !showActivity && (
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <LoaderCircle size={14} className="animate-spin-slow text-lime" />
            <span>Vyavora is inspecting context…</span>
          </div>
        )}

        {lastComponent && !busy && (
          <button
            onClick={openLastComponent}
            className="ai-surface group flex w-full items-center gap-3 rounded-xl p-3 text-left transition-all duration-200 hover:border-lime/45"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime">
              <LayoutGrid size={14} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[11.5px] font-semibold text-lime">
                {lastComponent}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">
                Mounted in canvas · v{componentRegistry[lastComponent]?.version ?? "1.0"}
              </span>
            </span>
            <ChevronRight
              size={14}
              className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-lime"
            />
          </button>
        )}
      </div>

      <div className="shrink-0 border-t border-linesoft bg-surface/90 p-3.5">
        <div className="mb-2.5 grid grid-cols-2 gap-1.5">
          {quickPrompts.map((item) => (
            <button
              key={item.demo}
              disabled={busy}
              onClick={() => runDemo(item.demo)}
              className="os-well group flex items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-all duration-150 hover:border-lime/40 hover:bg-surface2 disabled:opacity-40"
            >
              <item.icon
                size={13}
                className="shrink-0 text-muted transition-colors group-hover:text-lime"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] font-medium text-ink">
                  {item.label}
                </span>
                <span className="block truncate font-mono text-[9.5px] text-faint">
                  {item.hint}
                </span>
              </span>
            </button>
          ))}
        </div>

        <AgentComposer
          onSubmit={handleSubmit}
          onVoice={() => router.push("/voice")}
          onAttach={(fileName) =>
            pushToast(
              "Attachment added to draft",
              `${fileName} stays in this browser demo; it was not uploaded.`
            )
          }
          busy={busy}
          onStop={() => {
            if (demoTimerRef.current) window.clearTimeout(demoTimerRef.current);
            demoTimerRef.current = null;
            setBusy(false);
            setComposing(null);
            setShowActivity(false);
            setMessages((current) => [
              ...current,
              {
                id: `stop-${Date.now()}`,
                role: "agent",
                text: "Execution stopped. No changes were applied to your books.",
                time: "Now",
              },
            ]);
          }}
        />

        <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-faint">
          <ShieldCheck size={12} className="text-positive" />
          <span>AI inspects &amp; drafts · Owner authorizes every posting</span>
        </div>
      </div>
    </aside>
  );

  return (
    <AppShell
      activeModule={activeTab.module}
      onModuleChange={navigate}
      onVoice={() => setMobileAgentOpen(true)}
      agentOpen={mobileAgentOpen}
    >
      <div className="relative flex min-h-0 flex-1">
        {layout === "tasks" && (
          <aside className="hidden w-58 shrink-0 flex-col border-r border-linesoft bg-surface md:flex">
            <div className="flex h-13 items-center justify-between border-b border-linesoft px-4">
              <div>
                <p className="display-type text-[13px] font-semibold text-ink">Task Workspaces</p>
                <p className="font-mono text-[10.5px] text-faint">{tabs.length} active contexts</p>
              </div>
              <PanelsTopLeft size={15} className="text-faint" />
            </div>
            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {tabs.map((tab) => {
                const active = activeTabId === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTabId(tab.id)}
                    className={cn(
                      "w-full rounded-xl border p-3 text-left transition-all",
                      active
                        ? "border-lime/35 bg-lime/[0.08] shadow-[inset_0_1px_0_var(--specular)]"
                        : "border-transparent hover:bg-surface2/70"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full",
                          active ? "bg-lime" : "bg-line"
                        )}
                      />
                      <span
                        className={cn(
                          "flex-1 truncate text-[12.5px] font-medium",
                          active ? "text-ink" : "text-muted"
                        )}
                      >
                        {tab.label}
                      </span>
                    </div>
                    <p className="ml-4 mt-1 truncate font-mono text-[10.5px] capitalize text-faint">
                      {tab.module} · isolated state
                    </p>
                  </button>
                );
              })}
            </div>
            <div className="border-t border-linesoft p-3">
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={() => setAddTabOpen(true)}
              >
                <Plus size={13} />
                New task workspace
              </Button>
            </div>
          </aside>
        )}

        {layout === "split" && agentSide === "left" && (
          <div className="relative hidden h-full xl:block">{agentPanel()}</div>
        )}

        <section className="flex min-w-0 flex-1 flex-col bg-canvas">
          {/* OS Workspace Tab Bar */}
          <div className="flex h-13 shrink-0 items-center border-b border-linesoft bg-surface px-2.5">
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
              {tabs.map((tab) => {
                const active = activeTabId === tab.id;
                const Icon = tab.kind
                  ? Sparkles
                  : (moduleItems.find((item) => item.id === tab.module)?.icon ?? Command);
                return (
                  <div
                    key={tab.id}
                    className={cn(
                      "group relative flex h-8.5 shrink-0 items-center rounded-lg border text-[12px] font-medium transition-all duration-150",
                      active
                        ? "border-line bg-surface2 text-ink shadow-[inset_0_1px_0_var(--specular)]"
                        : "border-transparent text-muted hover:bg-surface2/60 hover:text-ink"
                    )}
                  >
                    {active && (
                      <span className="absolute inset-x-2.5 top-0 h-[1.5px] rounded-full bg-lime" />
                    )}
                    <button
                      onClick={() => setActiveTabId(tab.id)}
                      className="flex h-full items-center gap-2 pl-3 pr-1.5"
                    >
                      <Icon
                        size={13}
                        className={cn(
                          tab.kind ? "text-lime" : active ? "text-ink" : "text-faint"
                        )}
                      />
                      <span className="max-w-36 truncate">{tab.label}</span>
                      {tab.minimum ? (
                        <span className="rounded bg-lime/15 px-1.5 py-0.5 font-mono text-[9.5px] text-lime">
                          ≥5K
                        </span>
                      ) : null}
                    </button>
                    {tab.id !== "overview" && (
                      <button
                        onClick={() => closeTab(tab.id)}
                        aria-label={`Close ${tab.label} tab`}
                        className="mr-1 flex h-6 w-6 items-center justify-center rounded-md text-faint opacity-65 transition-colors hover:bg-surface3 hover:text-ink group-hover:opacity-100"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                );
              })}

              <IconButton
                label="Add workspace tab"
                className="h-8.5 w-8.5 shrink-0"
                onClick={() => setAddTabOpen(true)}
              >
                <Plus size={15} />
              </IconButton>
            </div>

            <div className="relative ml-2 shrink-0 border-l border-linesoft pl-2.5">
              <Button
                size="sm"
                variant="ghost"
                className="h-8.5 px-2.5 text-[12px]"
                onClick={() => setLayoutMenu(!layoutMenu)}
              >
                <PanelsTopLeft size={14} className="text-lime" />
                <span className="hidden capitalize sm:inline">{layout}</span>
                <ChevronDown size={12} className="text-faint" />
              </Button>

              {layoutMenu && (
                <div className="os-elevated animate-slide-up absolute right-0 top-11 z-50 w-76 rounded-xl p-2">
                  <p className="px-3 pb-2 pt-2 font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">
                    Workspace Architecture
                  </p>
                  {(
                    [
                      {
                        id: "single",
                        label: "Single focused canvas",
                        detail: "Maximize the active business surface without sidebars",
                        icon: Maximize2,
                      },
                      {
                        id: "split",
                        label: "Multiple resizable panels",
                        detail: "Dynamic canvas paired with persistent Vyavora Copilot",
                        icon: LayoutGrid,
                      },
                      {
                        id: "tasks",
                        label: "Independent task workspaces",
                        detail: "Dedicated task rail with isolated component states",
                        icon: PanelsTopLeft,
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setLayout(item.id);
                        setLayoutMenu(false);
                      }}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-lg p-3 text-left transition-colors",
                        layout === item.id ? "bg-lime/[0.09]" : "hover:bg-surface2"
                      )}
                    >
                      <item.icon
                        size={16}
                        className={layout === item.id ? "mt-0.5 text-lime" : "mt-0.5 text-muted"}
                      />
                      <span className="flex-1">
                        <span
                          className={cn(
                            "block text-[12.5px] font-semibold",
                            layout === item.id ? "text-lime" : "text-ink"
                          )}
                        >
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">
                          {item.detail}
                        </span>
                      </span>
                      {layout === item.id && <Check size={14} className="mt-0.5 text-lime" />}
                    </button>
                  ))}
                  <div className="my-1.5 h-px bg-linesoft" />
                  <button
                    onClick={() => {
                      setAgentSide((side) => (side === "right" ? "left" : "right"));
                      setLayout("split");
                      setLayoutMenu(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[12px] text-muted transition-colors hover:bg-surface2 hover:text-ink"
                  >
                    <ArrowLeftRight size={14} />
                    Dock Copilot to {agentSide === "right" ? "left" : "right"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {layout === "tasks" && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-linesoft bg-surface p-2 md:hidden">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-[11.5px] font-medium",
                    activeTabId === tab.id ? "bg-lime/12 text-lime" : "text-muted"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <div className="relative flex min-h-0 flex-1 flex-col">
            {activeTab.module === "overview" || activeTab.module === "workspace" ? (
              <AgentOverview onNavigate={navigate} onRunDemo={runDemo} />
            ) : (
              <ModuleView
                key={`${activeTab.id}-${canvasVersion}`}
                module={activeTab.module}
                onModuleChange={navigate}
                onCustomerSelect={setSelectedCustomer}
                onPayment={setPaymentCustomer}
                receivablesMinimum={activeTab.minimum}
                initialPurchaseTab={activeTab.kind === "po" ? "po" : "invoice"}
                initialInvoiceId={activeTab.invoiceId}
                onAsk={() => runDemo("performance")}
              />
            )}

            {composing && (
              <div className="animate-os-enter absolute inset-0 z-30 flex items-center justify-center bg-canvas/85 p-5 backdrop-blur-[3px]">
                <div className="os-elevated w-full max-w-md rounded-2xl p-6">
                  <div className="flex items-center gap-3.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-lime/30 bg-lime/12 text-lime">
                      <LoaderCircle size={19} className="animate-spin-slow" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="display-type text-[14.5px] font-semibold text-ink">
                          Mounting {composing}
                        </p>
                        <span className="rounded bg-surface2 px-1.5 py-0.5 font-mono text-[10px] text-lime">
                          v{componentRegistry[composing]?.version ?? "1.0"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-muted">
                        Binding scoped business state to typed registry interface
                      </p>
                    </div>
                  </div>

                  <div className="os-well mt-5 space-y-2.5 rounded-xl p-4">
                    <div className="shimmer-bar h-2.5 w-3/4 rounded-full bg-surface3" />
                    <div className="shimmer-bar h-2.5 w-full rounded-full bg-surface3" />
                    <div className="shimmer-bar h-2.5 w-5/6 rounded-full bg-surface3" />
                  </div>

                  <div className="mt-4 flex items-center gap-2 font-mono text-[10.5px] text-muted">
                    <ShieldCheck size={13} className="text-positive" />
                    <span>Registry-verified React component · zero arbitrary code</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {layout === "split" && agentSide === "right" && (
          <div className="relative hidden h-full xl:block">{agentPanel()}</div>
        )}
      </div>

      {!mobileAgentOpen && (
        <button
          onClick={() => setMobileAgentOpen(true)}
          className="os-elevated fixed bottom-22 right-4 z-40 flex h-11 items-center gap-2 rounded-xl border-lime/35 px-4 text-[12.5px] font-semibold text-lime xl:hidden"
        >
          <MessageSquareText size={16} />
          Copilot
        </button>
      )}

      {mobileAgentOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-[2px] xl:hidden"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMobileAgentOpen(false);
          }}
        >
          <div className="animate-slide-in absolute inset-y-0 right-0 w-[min(400px,calc(100vw-16px))]">
            {agentPanel(true)}
          </div>
        </div>
      )}

      <Modal
        open={addTabOpen}
        onClose={() => setAddTabOpen(false)}
        title="Open workspace module"
      >
        <div className="grid gap-2.5 p-4 sm:grid-cols-2 sm:p-5">
          {moduleItems
            .filter((item) => item.id !== "overview" && item.id !== "workspace")
            .map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  navigate(item.id);
                  setAddTabOpen(false);
                }}
                className="os-panel-interactive flex items-center gap-3 rounded-xl p-3.5 text-left"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted">
                  <item.icon size={16} />
                </span>
                <span className="flex-1 text-[13px] font-medium text-ink">{item.label}</span>
                <Plus size={14} className="text-faint" />
              </button>
            ))}
        </div>
      </Modal>

      <Modal
        open={!!selectedCustomer}
        onClose={() => setSelectedCustomer(null)}
        title="Customer profile & ledger"
        width="max-w-5xl"
      >
        {selectedCustomer && (
          <div className="h-[75vh]">
            <CustomerProfile
              customer={selectedCustomer}
              onClose={() => setSelectedCustomer(null)}
              onPayment={(customer) => {
                setSelectedCustomer(null);
                setPaymentCustomer(customer);
              }}
            />
          </div>
        )}
      </Modal>

      <PaymentConfirmation
        customer={paymentCustomer}
        open={!!paymentCustomer}
        onClose={() => setPaymentCustomer(null)}
        onViewLedger={(customer) => {
          setSelectedCustomer(customer);
          openTab("customers", "receivables", 0);
        }}
      />
    </AppShell>
  );
}
