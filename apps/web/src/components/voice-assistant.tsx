"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AudioLines,
  Building2,
  Camera,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileText,
  Languages,
  Mic,
  MicOff,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  UserRound,
  UsersRound,
  Volume2,
  X,
} from "lucide-react";
import {
  AgentComposer,
  VoiceOrb,
  VoiceWaveform,
  type VoiceState,
} from "@/components/agent-components";
import { SalesChart } from "@/components/charts";
import { AIInsightCard, BusinessKPI } from "@/components/business-components";
import {
  CustomerLedger,
  CustomerProfile,
  PaymentConfirmation,
} from "@/components/customers";
import {
  InventoryTable,
  InvoiceReview,
  PurchaseOrderDraft,
} from "@/components/inventory-purchases";
import {
  Badge,
  BusinessScopeSelector,
  Button,
  ConceptSwitcher,
  IconButton,
  Logo,
  Modal,
  ThemeToggle,
  Toasts,
} from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { cn, compactInr, inr } from "@/lib/utils";
import type { ChatMessage, Customer } from "@/types";

type PanelType = "briefing" | "receivables" | "invoice" | "inventory" | "po";
type HistoryItem = {
  id: string;
  title: string;
  preview: string;
  time: string;
  panel: PanelType;
};

const historySeed: HistoryItem[] = [
  {
    id: "h1",
    title: "Morning business briefing",
    preview: "Sales, dues and today’s priorities",
    time: "09:41",
    panel: "briefing",
  },
  {
    id: "h2",
    title: "Customer receivables",
    preview: "Accounts above ₹5,000",
    time: "Yesterday",
    panel: "receivables",
  },
  {
    id: "h3",
    title: "Supplier invoice review",
    preview: "Krishna Trading Co. · KTC/0884",
    time: "18 Jun",
    panel: "invoice",
  },
  {
    id: "h4",
    title: "Inventory health",
    preview: "Low-stock items and reorder levels",
    time: "17 Jun",
    panel: "inventory",
  },
];

const panelNames: Record<PanelType, string> = {
  briefing: "Daily business briefing",
  receivables: "Customer receivables",
  invoice: "Supplier invoice review",
  inventory: "Inventory management",
  po: "Purchase order draft",
};

export function VoiceAssistant() {
  const router = useRouter();
  const {
    activeBusiness,
    scopedBusinesses,
    visibleCustomers,
    pushToast,
    setActiveInvoiceId,
    addInvoiceFiles,
    askAssistant,
  } = useVyavora();
  const [voiceState, setVoiceState] = useState<VoiceState>("listening");
  const [muted, setMuted] = useState(false);
  const [fullDuplex, setFullDuplex] = useState(true);
  const [language, setLanguage] = useState("English (India)");
  const [languageOpen, setLanguageOpen] = useState(false);
  const [transcript, setTranscript] = useState("What needs my attention today?");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "v0",
      role: "agent",
      text: `Ready to help with ${activeBusiness.name}. Ask about sales, receivables, stock, or bills in English or Hinglish.`,
      time: "Live",
    },
  ]);
  const [history, setHistory] = useState(historySeed);
  const [historyQuery, setHistoryQuery] = useState("");
  const [panel, setPanel] = useState<PanelType>("briefing");
  const [interfaceOpen, setInterfaceOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attachment, setAttachment] = useState<string | null>(null);
  const [voiceCustomer, setVoiceCustomer] = useState<Customer | null>(null);
  const [voicePayment, setVoicePayment] = useState<Customer | null>(null);

  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
    }),
    { sales: 0, profit: 0, receivables: 0 }
  );

  const statusLabel = muted
    ? "Microphone muted"
    : voiceState === "listening"
      ? fullDuplex
        ? "Listening · interrupt naturally anytime"
        : "Listening · push to talk"
      : voiceState === "processing"
        ? "Understanding your request…"
        : voiceState === "speaking"
          ? "Vyavora is responding · simulated audio"
          : voiceState === "interrupted"
            ? "Interrupted · standing by"
            : "Voice session paused";

  const addMessage = (role: "owner" | "agent", text: string) =>
    setMessages((current) => [
      ...current,
      { id: `${role}-${Date.now()}-${Math.random()}`, role, text, time: "Now" },
    ]);

  const startListening = () => {
    if (busy) return;
    setMuted(false);
    setVoiceState("listening");
    setTranscript("");
    window.setTimeout(() => setTranscript("What would you like to review?"), 500);
  };

  const interrupt = () => {
    setVoiceState("interrupted");
    setBusy(false);
    setTranscript("Interrupted. I’m still here—continue speaking or choose an action below.");
    addMessage(
      "agent",
      "Interrupted. No further action was taken; your place in the conversation is preserved."
    );
  };

  const toggleOrb = () => {
    if (
      voiceState === "listening" ||
      voiceState === "speaking" ||
      voiceState === "processing"
    ) {
      interrupt();
    } else {
      startListening();
    }
  };

  const stopTurn = () => {
    setVoiceState("idle");
    setBusy(false);
    setTranscript(
      "Voice turn stopped. Your conversation and business context remain available."
    );
  };

  const toggleMute = () => {
    setMuted((current) => !current);
    if (!muted) {
      setVoiceState("interrupted");
      setTranscript("Microphone muted. Your conversation is preserved.");
    } else {
      setVoiceState("listening");
      setTranscript("Microphone active. I’m listening.");
    }
  };

  const openPanelForRequest = (request: string) => {
    const lower = request.toLowerCase();
    if (lower.includes("invoice") || lower.includes("attachment")) {
      setActiveInvoiceId("inv-krishna-88");
      return {
        panel: "invoice" as PanelType,
        response:
          "I’ve mounted KTC/0884 with three bill files. You can switch between the bill photo, delivery challan, and source PDF while we keep talking.",
      };
    }
    if (
      lower.includes("customer") ||
      lower.includes("owe") ||
      lower.includes("due") ||
      lower.includes("receivable")
    ) {
      const count = visibleCustomers.filter((customer) => customer.outstanding > 5000).length;
      return {
        panel: "receivables" as PanelType,
        response: `I found ${count} visible customer accounts above ₹5,000 and opened the receivables ledger without ending our voice session.`,
      };
    }
    if (lower.includes("stock") || lower.includes("inventory")) {
      return {
        panel: "inventory" as PanelType,
        response:
          "I’ve opened inventory alongside our conversation. Low-stock items are highlighted and ready for a PO draft.",
      };
    }
    return {
      panel: "briefing" as PanelType,
      response: `June sales are ${compactInr(totals.sales)} with ${compactInr(totals.profit)} net profit. ${visibleCustomers.filter((customer) => customer.overdue > 0).length} visible customer accounts are overdue. Your briefing is open—we can keep talking.`,
    };
  };

  const handleRequest = (request: string) => {
    const clean = request.trim();
    if (!clean || busy) return;
    addMessage("owner", clean);
    setBusy(true);
    setVoiceState("processing");
    setTranscript(clean);
    setAttachment(null);

    const fallback = openPanelForRequest(clean);
    void askAssistant(clean, "VOICE")
      .then((res) => {
        const comp = res.componentId.toLowerCase();
        const nextPanel: PanelType = comp.includes("customer")
          ? "receivables"
          : comp.includes("inventory")
            ? "inventory"
            : comp.includes("invoice")
              ? "invoice"
              : fallback.panel;
        setPanel(nextPanel);
        setVoiceState("speaking");
        setTranscript(res.reply);
        addMessage("agent", res.reply);
        setInterfaceOpen(true);
        setHistory((current) =>
          [
            {
              id: `h-${Date.now()}`,
              title: panelNames[nextPanel],
              preview: clean.slice(0, 48),
              time: "Now",
              panel: nextPanel,
            },
            ...current.filter((item) => item.title !== panelNames[nextPanel]),
          ].slice(0, 8)
        );
      })
      .catch(() => {
        setPanel(fallback.panel);
        setVoiceState("speaking");
        setTranscript(fallback.response);
        addMessage("agent", fallback.response);
        setInterfaceOpen(true);
      })
      .finally(() => setBusy(false));
  };

  const handleAttachment = (fileName: string, file?: File) => {
    const invoiceId = "inv-krishna-88";
    setAttachment(fileName);
    setActiveInvoiceId(invoiceId);
    if (file) addInvoiceFiles(invoiceId, [file]);
    setPanel("invoice");
    addMessage(
      "owner",
      `[Attached: ${fileName}]${file ? "\nStaged on KTC/26-27/0884 for local review." : ""}`
    );
    pushToast(
      file ? "Bill file attached in prototype" : "Attachment staged locally",
      `${fileName} ${file ? "is attached to KTC/0884" : "was selected"}. The file was not uploaded or shared.`,
      "success"
    );
  };

  const restoreHistory = (item: HistoryItem) => {
    setPanel(item.panel);
    setVoiceState("idle");
    setTranscript(item.preview);
    setInterfaceOpen(true);
    addMessage(
      "agent",
      `Restored “${item.title}” from local prototype history. Voice state is paused; your current session remains intact.`
    );
  };

  const contextualContent = (
    <div className="p-4">
      {panel === "briefing" && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              ["Sales", compactInr(totals.sales)],
              ["Profit", compactInr(totals.profit)],
              ["Dues", compactInr(totals.receivables)],
            ].map((item) => (
              <div key={item[0]} className="os-well rounded-lg p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-faint">
                  {item[0]}
                </p>
                <p className="display-type mt-1.5 text-[14.5px] font-semibold tabular text-ink">
                  {item[1]}
                </p>
              </div>
            ))}
          </div>
          <div className="ai-surface mt-3 rounded-xl p-3.5">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-lime">
              <Sparkles size={13} />
              Today’s priority
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
              Review overdue balances and resolve the supplier invoice rate discrepancy.
            </p>
          </div>
        </>
      )}

      {panel === "receivables" && (
        <div className="space-y-2">
          {visibleCustomers
            .filter((customer) => customer.outstanding > 5000)
            .slice(0, 3)
            .map((customer) => (
              <button
                key={customer.id}
                onClick={() => {
                  setVoiceCustomer(customer);
                  setInterfaceOpen(true);
                }}
                className="os-well flex w-full items-center gap-2.5 rounded-xl p-3 text-left transition-colors hover:border-line"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface2 font-mono text-[10.5px] text-muted">
                  {customer.initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-ink">
                    {customer.name}
                  </span>
                  {customer.overdue > 0 && (
                    <span className="mt-0.5 block font-mono text-[10.5px] text-warning">
                      Overdue
                    </span>
                  )}
                </span>
                <span className="text-[12.5px] font-semibold tabular text-ink">
                  {inr(customer.outstanding)}
                </span>
              </button>
            ))}
        </div>
      )}

      {panel === "invoice" && (
        <div className="rounded-xl border border-warning/30 bg-warning/[0.06] p-4">
          <FileText size={19} className="text-warning" />
          <p className="mt-2.5 text-[13px] font-semibold text-ink">KTC/26-27/0884</p>
          <p className="mt-0.5 text-[12px] text-muted">
            Krishna Trading Co. · <span className="tabular text-ink">{inr(18342)}</span>
          </p>
          <div className="mt-3 flex items-start gap-2 text-[11.5px] leading-relaxed text-warning">
            <CircleAlert size={13} className="mt-0.5 shrink-0" />
            <span>Atta billed at ₹438 vs expected ₹425</span>
          </div>
        </div>
      )}

      {panel === "inventory" && (
        <div className="space-y-2">
          {[
            ["Aashirvaad Atta", "8 bags left"],
            ["Fortune Sunflower Oil", "14 pouches left"],
            ["Surf Excel", "6 packs left"],
          ].map((item) => (
            <div key={item[0]} className="os-well flex items-center gap-2.5 rounded-xl p-3">
              <Package size={15} className="text-warning" />
              <span className="flex-1 text-[12.5px] text-ink">{item[0]}</span>
              <span className="font-mono text-[11px] text-warning">{item[1]}</span>
            </div>
          ))}
        </div>
      )}

      {panel === "po" && (
        <div className="os-well rounded-xl p-4">
          <FileText size={18} className="text-lime" />
          <p className="mt-2.5 text-[13px] font-semibold text-ink">PO-SGS-0026</p>
          <p className="mt-0.5 text-[12px] text-muted">3 items · Krishna Trading Co.</p>
          <Badge tone="blue" className="mt-3">
            Editable draft
          </Badge>
        </div>
      )}

      <Button
        size="sm"
        variant="primary"
        className="mt-4 w-full"
        onClick={() => setInterfaceOpen(true)}
      >
        Expand business surface
        <ChevronRight size={14} />
      </Button>
      <p className="mt-2 text-center font-mono text-[10.5px] text-faint">
        Opens over active voice session
      </p>
    </div>
  );

  return (
    <main className="flex h-dvh min-h-[600px] flex-col overflow-hidden bg-canvas text-ink">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-linesoft bg-surface/95 px-4 backdrop-blur-md md:px-5">
        <Link href="/">
          <Logo />
        </Link>
        <div className="hidden lg:block">
          <ConceptSwitcher current="voice" compact />
        </div>
        <div className="flex-1" />
        <div className="hidden md:block">
          <BusinessScopeSelector align="right" />
        </div>
        <button
          onClick={() => setContextOpen(true)}
          className="os-well flex h-9 items-center gap-2 rounded-lg px-3 text-[12px] text-muted md:hidden"
        >
          <Building2 size={14} className="text-lime" />
          <span className="max-w-26 truncate text-ink">{activeBusiness.shortName}</span>
        </button>
        <ThemeToggle />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => router.push("/workspace")}
          className="hidden sm:inline-flex"
        >
          Workspace
          <X size={13} />
        </Button>
        <IconButton
          label="Exit voice"
          className="sm:hidden"
          onClick={() => router.push("/workspace")}
        >
          <X size={17} />
        </IconButton>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[276px_minmax(0,1fr)] xl:grid-cols-[284px_minmax(0,1fr)_328px]">
        {/* Left: Conversation History */}
        <aside className="hidden min-h-0 flex-col border-r border-linesoft bg-surface lg:flex">
          <div className="flex h-13 items-center justify-between border-b border-linesoft px-4">
            <div>
              <p className="display-type text-[13.5px] font-semibold text-ink">Voice Sessions</p>
              <p className="font-mono text-[10.5px] text-faint">Local prototype memory</p>
            </div>
            <IconButton
              label="New voice conversation"
              onClick={() => {
                setMessages([]);
                setHistory([]);
                setVoiceState("idle");
                setTranscript("New conversation ready. Tap the orb or type below.");
              }}
            >
              <Plus size={15} />
            </IconButton>
          </div>

          <div className="p-3">
            <label className="relative block">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={historyQuery}
                onChange={(event) => setHistoryQuery(event.target.value)}
                placeholder="Search sessions…"
                className="os-well h-9 w-full rounded-lg pl-9 pr-3 text-[12px] text-ink outline-none focus:border-lime/55"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3">
            {history
              .filter((item) =>
                `${item.title} ${item.preview}`
                  .toLowerCase()
                  .includes(historyQuery.toLowerCase())
              )
              .map((item) => {
                const active = panel === item.panel;
                return (
                  <button
                    key={item.id}
                    onClick={() => restoreHistory(item)}
                    className={cn(
                      "w-full rounded-xl border p-3 text-left transition-all",
                      active
                        ? "border-lime/30 bg-lime/[0.08]"
                        : "border-transparent hover:bg-surface2/70"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className={active ? "text-lime" : "text-muted"}>
                        <MessageIcon panel={item.panel} />
                      </span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[12.5px] font-medium",
                          active ? "text-ink" : "text-ink/90"
                        )}
                      >
                        {item.title}
                      </span>
                      <span className="font-mono text-[10px] text-faint">{item.time}</span>
                    </div>
                    <p className="ml-5.5 mt-1 truncate text-[11.5px] text-muted">{item.preview}</p>
                  </button>
                );
              })}

            {history.length === 0 && (
              <div className="px-4 py-12 text-center">
                <Clock3 size={20} className="mx-auto text-faint" />
                <p className="mt-3 text-[13px] font-medium text-ink">No saved sessions</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                  Simulated voice turns will appear here.
                </p>
              </div>
            )}
          </div>

          <div className="os-well m-3 rounded-xl p-3.5">
            <div className="flex items-center gap-2 text-[12px] font-medium text-ink">
              <ShieldCheck size={14} className="text-positive" />
              Private by design
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              Browser prototype simulates speech states locally. No microphone audio is recorded or transmitted.
            </p>
          </div>
        </aside>

        {/* Center: Acoustic Stage */}
        <section className="relative flex min-h-0 min-w-0 flex-col bg-canvas">
          <div
            className="pointer-events-none absolute inset-0 dot-grid opacity-45 [mask-image:radial-gradient(ellipse_at_center,black_25%,transparent_75%)]"
          />
          <div
            className="pointer-events-none absolute inset-x-0 top-12 mx-auto h-80 w-80 rounded-full opacity-45 blur-3xl"
            style={{
              background:
                "radial-gradient(circle, color-mix(in srgb, var(--lime) 14%, transparent) 0%, transparent 70%)",
            }}
          />

          <div className="relative z-10 flex h-12 shrink-0 items-center gap-2.5 border-b border-linesoft bg-surface/50 px-4 backdrop-blur-sm">
            <Badge tone={voiceState === "interrupted" || muted ? "amber" : "green"} dot>
              {voiceState === "processing"
                ? "Processing"
                : muted
                  ? "Muted"
                  : voiceState === "idle"
                    ? "Paused"
                    : voiceState === "interrupted"
                      ? "Interrupted"
                      : "Full-duplex live"}
            </Badge>
            <span className="hidden font-mono text-[11px] text-muted sm:inline">
              Concept 03 · Voice OS
            </span>
            <div className="flex-1" />
            <button
              onClick={() => setLanguageOpen(true)}
              className="os-well focus-ring flex h-8 items-center gap-2 rounded-lg px-3 text-[12px] text-muted transition-colors hover:border-line hover:text-ink"
            >
              <Languages size={14} className="text-lime" />
              <span className="max-w-32 truncate">{language}</span>
            </button>
          </div>

          <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-5">
            <div className="text-center">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-lime">
                Vyavora Acoustic Interface
              </p>
              <p
                className={cn(
                  "mt-1.5 text-[13px] font-medium",
                  voiceState === "interrupted" || muted ? "text-warning" : "text-muted"
                )}
              >
                {statusLabel}
              </p>
            </div>

            <div className="my-3 sm:my-4">
              <VoiceOrb state={muted ? "interrupted" : voiceState} onClick={toggleOrb} />
            </div>

            <VoiceWaveform state={muted ? "idle" : voiceState} bars={36} />

            <div className="mt-3 min-h-[88px] w-full max-w-2xl text-center">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
                {voiceState === "speaking"
                  ? "Vyavora · simulated response"
                  : "Live transcript · simulated"}
              </p>
              <p
                className={cn(
                  "display-type mx-auto mt-2 max-w-xl text-balance text-[17px] font-medium leading-[1.52] tracking-[-0.02em] sm:text-[20px]",
                  voiceState === "processing" ? "animate-pulse-soft text-muted" : "text-ink"
                )}
              >
                {transcript || "Go ahead, I’m listening…"}
              </p>
            </div>

            {/* Studio Duplex Control Deck */}
            <div className="os-panel mt-3 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-xl p-1.5">
              <Button
                size="sm"
                variant={muted ? "primary" : "secondary"}
                onClick={toggleMute}
              >
                {muted ? <MicOff size={14} /> : <Mic size={14} />}
                {muted ? "Unmute" : "Mute"}
              </Button>
              <Button size="sm" variant="ghost" onClick={stopTurn}>
                <Square size={12} />
                Stop turn
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setFullDuplex(!fullDuplex)}
              >
                <Volume2 size={14} className={fullDuplex ? "text-lime" : "text-muted"} />
                {fullDuplex ? "Full-duplex on" : "Push-to-talk"}
              </Button>
            </div>

            <button
              onClick={() => setInterfaceOpen(true)}
              className="ai-surface mt-4 flex w-full max-w-md items-center gap-3 rounded-xl p-3.5 text-left xl:hidden"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime">
                <MessageIcon panel={panel} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-ink">
                  {panelNames[panel]}
                </span>
                <span className="mt-0.5 block text-[11.5px] text-muted">
                  Business surface ready · voice stays active
                </span>
              </span>
              <ChevronRight size={15} className="text-lime" />
            </button>

            <div className="no-scrollbar mt-4 flex w-full max-w-2xl justify-start gap-2 overflow-x-auto pb-1 sm:justify-center">
              {[
                "What needs my attention?",
                "Customers who owe ₹5,000+",
                "Review supplier invoice",
                "Check low stock items",
              ].map((prompt) => (
                <button
                  key={prompt}
                  disabled={busy}
                  onClick={() => handleRequest(prompt)}
                  className="os-panel-interactive shrink-0 rounded-full px-3.5 py-2 text-[12px] font-medium text-muted hover:border-lime/40 hover:text-lime"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <div className="relative z-10 shrink-0 border-t border-linesoft bg-surface/90 p-3.5 backdrop-blur-md">
            <div className="mx-auto max-w-2xl">
              {attachment && (
                <div className="os-well mb-2 flex items-center gap-2 rounded-lg px-3 py-2 text-[12px] text-ink">
                  <Camera size={14} className="text-lime" />
                  <span className="truncate font-mono text-[11.5px]">{attachment}</span>
                  <button
                    onClick={() => setAttachment(null)}
                    className="ml-auto text-faint hover:text-ink"
                    aria-label="Remove attachment"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              <AgentComposer
                onSubmit={handleRequest}
                onVoice={startListening}
                onAttach={handleAttachment}
                busy={busy}
                onStop={stopTurn}
                placeholder="Speak naturally or type a follow-up…"
              />
            </div>
          </div>
        </section>

        {/* Right: Contextual Business Surface */}
        <aside className="hidden min-h-0 flex-col border-l border-linesoft bg-surface xl:flex">
          <div className="flex h-13 items-center justify-between border-b border-linesoft px-4">
            <div>
              <p className="display-type text-[13.5px] font-semibold text-ink">
                Live Business Context
              </p>
              <p className="font-mono text-[10.5px] text-faint">Synchronized with voice</p>
            </div>
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute h-full w-full animate-ping rounded-full bg-positive opacity-35" />
              <span className="relative h-2.5 w-2.5 rounded-full bg-positive" />
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="border-b border-linesoft p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-lime/25 bg-lime/12 text-lime">
                  <Building2 size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">
                    {scopedBusinesses.length === 1
                      ? activeBusiness.name
                      : `${scopedBusinesses.length} businesses`}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-muted">
                    {scopedBusinesses.length === 1
                      ? activeBusiness.kind
                      : "Consolidated report scope"}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div className="os-well rounded-xl p-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-faint">
                    June sales
                  </p>
                  <p className="display-type mt-1 text-[15px] font-semibold tabular text-ink">
                    {compactInr(totals.sales)}
                  </p>
                </div>
                <div className="os-well rounded-xl p-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-faint">
                    Receivables
                  </p>
                  <p className="display-type mt-1 text-[15px] font-semibold tabular text-warning">
                    {compactInr(totals.receivables)}
                  </p>
                </div>
              </div>
            </div>

            <div className="border-b border-linesoft px-4 py-3">
              <p className="mb-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-faint">
                Mounted alongside voice
              </p>
              <p className="flex items-center gap-2 text-[13px] font-semibold text-lime">
                <MessageIcon panel={panel} />
                {panelNames[panel]}
              </p>
            </div>

            <div className="border-b border-linesoft">{contextualContent}</div>

            <div className="p-4">
              <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-faint">
                Recent dialogue
              </p>
              <div className="mt-3 max-h-48 space-y-3 overflow-y-auto">
                {messages.slice(-3).map((message) => (
                  <div key={message.id} className="flex gap-2.5">
                    <span
                      className={cn(
                        "mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-md border",
                        message.role === "agent"
                          ? "border-lime/25 bg-lime/12 text-lime"
                          : "border-linesoft bg-surface2 text-muted"
                      )}
                    >
                      {message.role === "agent" ? (
                        <Sparkles size={11} />
                      ) : (
                        <UserRound size={11} />
                      )}
                    </span>
                    <p className="line-clamp-3 text-[12px] leading-relaxed text-muted">
                      {message.text}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="border-t border-linesoft p-3.5">
            <div className="os-well flex items-center justify-between rounded-xl px-3.5 py-2.5">
              <div>
                <p className="text-[12.5px] font-medium text-ink">Full-duplex mode</p>
                <p className="text-[11px] text-muted">Interrupt naturally mid-sentence</p>
              </div>
              <button
                role="switch"
                aria-checked={fullDuplex}
                onClick={() => setFullDuplex(!fullDuplex)}
                className={cn(
                  "relative h-5.5 w-10 rounded-full transition-colors",
                  fullDuplex ? "bg-limefill" : "bg-surface3"
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                    fullDuplex ? "translate-x-5" : "translate-x-0.5"
                  )}
                />
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Language Picker */}
      <Modal
        open={languageOpen}
        onClose={() => setLanguageOpen(false)}
        title="Conversation language"
      >
        <div className="p-3 sm:p-4">
          {[
            "English (India)",
            "हिन्दी (Hindi)",
            "ਪੰਜਾਬੀ (Punjabi)",
            "தமிழ் (Tamil)",
            "বাংলা (Bengali)",
          ].map((item) => (
            <button
              key={item}
              onClick={() => {
                setLanguage(item);
                setLanguageOpen(false);
                pushToast(
                  "Language preference updated",
                  "Speech and translation are simulated in this frontend prototype."
                );
              }}
              className="flex w-full items-center gap-3 rounded-lg px-3.5 py-3 text-left transition-colors hover:bg-surface2"
            >
              <Languages size={16} className="text-muted" />
              <span className="flex-1 text-[13.5px] font-medium text-ink">{item}</span>
              {language === item && <Check size={15} className="text-lime" />}
            </button>
          ))}
          <p className="os-well m-2 mt-3 rounded-xl p-3.5 text-[11.5px] leading-relaxed text-muted">
            Language selection demonstrates the intended multilingual experience. No real speech recognition or translation service is connected.
          </p>
        </div>
      </Modal>

      {/* Mobile Context Sheet */}
      <Modal
        open={contextOpen}
        onClose={() => setContextOpen(false)}
        title="Voice business context"
      >
        <div className="p-4 sm:p-5">
          <div className="mb-4 flex justify-center">
            <ConceptSwitcher current="voice" compact />
          </div>
          <div className="os-well flex items-center gap-3 rounded-xl p-4">
            <Building2 size={20} className="text-lime" />
            <div>
              <p className="text-[13.5px] font-semibold text-ink">{activeBusiness.name}</p>
              <p className="mt-0.5 text-[12px] text-muted">
                {activeBusiness.kind} · {activeBusiness.location}
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {[
              ["Sales", compactInr(totals.sales)],
              ["Profit", compactInr(totals.profit)],
              ["Dues", compactInr(totals.receivables)],
            ].map((item) => (
              <div key={item[0]} className="os-well rounded-xl p-3">
                <p className="font-mono text-[10px] uppercase text-faint">{item[0]}</p>
                <p className="display-type mt-1 text-[14.5px] font-semibold tabular text-ink">
                  {item[1]}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <BusinessScopeSelector />
          </div>
          <Button
            variant="primary"
            className="mt-4 w-full"
            onClick={() => {
              setContextOpen(false);
              setInterfaceOpen(true);
            }}
          >
            Open {panelNames[panel]}
            <ChevronRight size={14} />
          </Button>
        </div>
      </Modal>

      {/* Full Business Interface Overlaid on Active Voice */}
      <Modal
        open={interfaceOpen}
        onClose={() => setInterfaceOpen(false)}
        title={`${panelNames[panel]} · Voice session active`}
        width="max-w-6xl"
      >
        <div className="ai-surface flex flex-col gap-3 border-x-0 border-t-0 p-3.5 sm:flex-row sm:items-center sm:px-5">
          <VoiceOrb
            state={muted ? "interrupted" : voiceState}
            onClick={toggleOrb}
            size="small"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={voiceState === "interrupted" ? "amber" : "green"} dot>
                {voiceState === "speaking"
                  ? "Responding"
                  : voiceState === "processing"
                    ? "Processing"
                    : voiceState === "interrupted"
                      ? "Interrupted"
                      : "Voice active"}
              </Badge>
              <span className="text-[12px] text-muted">
                Mounted alongside voice · conversation continues uninterrupted
              </span>
            </div>
            <p className="mt-1.5 line-clamp-1 text-[13px] font-medium text-ink">{transcript}</p>
          </div>
          <div className="hidden w-40 sm:block">
            <VoiceWaveform state={voiceState} bars={18} />
          </div>
          <Button size="sm" variant="secondary" onClick={stopTurn}>
            <Square size={11} />
            Stop turn
          </Button>
        </div>

        <div className="h-[68vh] min-h-96 overflow-auto bg-canvas">
          {panel === "receivables" && (
            <CustomerLedger
              onSelect={setVoiceCustomer}
              onPayment={setVoicePayment}
              initialMinOutstanding={5000}
            />
          )}
          {panel === "invoice" && <InvoiceReview onOpenPO={() => setPanel("po")} />}
          {panel === "inventory" && <InventoryTable onCreatePO={() => setPanel("po")} />}
          {panel === "po" && <PurchaseOrderDraft onReviewInvoice={() => setPanel("invoice")} />}
          {panel === "briefing" && (
            <div className="p-5 sm:p-6">
              <div className="os-panel grid grid-cols-2 overflow-hidden rounded-xl lg:grid-cols-3">
                <BusinessKPI label="June sales" value={compactInr(totals.sales)} delta="12.4%" spark />
                <BusinessKPI label="Net profit" value={compactInr(totals.profit)} delta="8.2%" spark />
                <BusinessKPI label="Receivables" value={compactInr(totals.receivables)} />
              </div>
              <div className="mt-4">
                <AIInsightCard title="Briefing synchronized with voice session">
                  Sales, profitability, and customer balances remain live in context. Any ledger posting or supplier instruction still requires explicit confirmation.
                </AIInsightCard>
              </div>
              <section className="os-panel mt-4 rounded-xl p-4">
                <SalesChart compact />
              </section>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={!!voiceCustomer}
        onClose={() => setVoiceCustomer(null)}
        title="Customer profile · Voice context retained"
        width="max-w-5xl"
      >
        {voiceCustomer && (
          <div className="h-[70vh]">
            <CustomerProfile
              customer={voiceCustomer}
              onClose={() => setVoiceCustomer(null)}
              onPayment={(customer) => {
                setVoiceCustomer(null);
                setVoicePayment(customer);
              }}
            />
          </div>
        )}
      </Modal>

      <PaymentConfirmation
        customer={voicePayment}
        open={!!voicePayment}
        onClose={() => setVoicePayment(null)}
        onViewLedger={setVoiceCustomer}
      />
      <Toasts />
    </main>
  );
}

function MessageIcon({ panel }: { panel: PanelType }) {
  if (panel === "receivables") return <UsersRound size={14} />;
  if (panel === "invoice" || panel === "po") return <FileText size={14} />;
  if (panel === "inventory") return <Package size={14} />;
  return <Sparkles size={14} />;
}
