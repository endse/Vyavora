"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  BarChart3,
  Bell,
  BookOpenText,
  Boxes,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  ExternalLink,
  FileText,
  Home,
  Layers3,
  LayoutGrid,
  Menu,
  Mic,
  Package,
  Pause,
  ReceiptText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Sparkles,
  TrendingUp,
  Truck,
  UsersRound,
  Volume2,
  WalletCards,
  X,
} from "lucide-react";
import { AndroidDashboard } from "@/components/android/android-dashboard";
import { AndroidIconButton, AndroidSectionTitle } from "@/components/android/android-primitives";
import { AndroidSheetHost } from "@/components/android/android-sheets";
import { AndroidVoice } from "@/components/android/android-voice";
import type {
  AndroidDashboardMode,
  AndroidSheetRequest,
  AndroidTab,
  AndroidVoicePhase,
  AndroidVoiceSession,
} from "@/components/android/types";
import { Badge, Logo } from "@/components/ui";
import { SalesChart } from "@/components/charts";
import { useVyavora } from "@/components/vyavora-provider";
import { cn, compactInr, inr } from "@/lib/utils";

const initialVoice: AndroidVoiceSession = {
  active: false,
  expanded: false,
  phase: "idle",
  muted: false,
  fullDuplex: true,
  language: "English (India)",
  transcript: "",
  response: "",
  elapsed: 0,
  keepContext: true,
  showBackgroundCard: true,
};

function AndroidStatusBar() {
  return (
    <div className="hidden h-8 shrink-0 items-center justify-between bg-canvas px-5 font-mono text-[10px] font-medium text-muted md:flex">
      <span>09:41</span>
      <div className="flex items-center gap-2">
        <span className="text-[9px]">5G</span>
        <span className="h-2.5 w-4 rounded-[3px] border border-muted p-[1px]">
          <span className="block h-full w-3/4 rounded-[1px] bg-muted" />
        </span>
      </div>
    </div>
  );
}

function AndroidSystemNav({ onBack }: { onBack: () => void }) {
  return (
    <div className="relative z-[120] flex h-12 shrink-0 items-center justify-center border-t border-linesoft/60 bg-canvas">
      <button
        onClick={onBack}
        aria-label="Visual Android back gesture"
        title="Back: close sheet, minimize voice, or return Home"
        className="android-touch android-press flex h-12 w-40 items-center justify-center rounded-full"
      >
        <span className="h-1.5 w-28 rounded-full bg-muted/55 transition-colors active:bg-limefill" />
      </button>
    </div>
  );
}

function AndroidBottomNav({
  tab,
  onChange,
  onVoice,
  pending,
  sessionActive,
}: {
  tab: AndroidTab;
  onChange: (tab: AndroidTab) => void;
  onVoice: () => void;
  pending: number;
  sessionActive: boolean;
}) {
  const items: { id: AndroidTab; label: string; icon: typeof Home }[] = [
    { id: "home", label: "Home", icon: Home },
    { id: "insights", label: "Insights", icon: BarChart3 },
    { id: "approvals", label: "Approvals", icon: CheckCheck },
    { id: "more", label: "More", icon: Menu },
  ];

  return (
    <nav className="relative z-40 flex h-[78px] shrink-0 items-start border-t border-line bg-surface/95 px-2 pb-[max(env(safe-area-inset-bottom),6px)] pt-2 backdrop-blur-md">
      {items.slice(0, 2).map((item) => (
        <NavButton key={item.id} item={item} active={tab === item.id} onClick={() => onChange(item.id)} />
      ))}

      <div className="relative flex w-[74px] shrink-0 justify-center">
        <button
          onClick={onVoice}
          aria-label={sessionActive ? "Resume Vyavora voice session" : "Start Vyavora voice assistant"}
          className="android-press absolute -top-7 flex h-16 w-16 flex-col items-center justify-center rounded-full border-4 border-canvas bg-limefill text-limeink shadow-[inset_0_2px_2px_rgba(255,255,255,0.45),0_8px_24px_rgba(0,0,0,0.36)]"
        >
          {sessionActive ? <AudioLines size={25} /> : <Mic size={25} />}
          {sessionActive && <span className="absolute right-0 top-0 h-3.5 w-3.5 rounded-full border-2 border-canvas bg-positive" />}
        </button>
        <span className="mt-[52px] text-[10px] font-medium text-lime">Vyavora</span>
      </div>

      {items.slice(2).map((item) => (
        <NavButton
          key={item.id}
          item={item}
          active={tab === item.id}
          badge={item.id === "approvals" ? pending : undefined}
          onClick={() => onChange(item.id)}
        />
      ))}
    </nav>
  );
}

function NavButton({
  item,
  active,
  badge,
  onClick,
}: {
  item: { id: AndroidTab; label: string; icon: typeof Home };
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="android-touch android-press relative flex h-[58px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl"
    >
      <span
        className={cn(
          "flex h-8 min-w-12 items-center justify-center rounded-full transition-colors",
          active ? "bg-lime/12 text-lime" : "text-muted"
        )}
      >
        <item.icon size={21} />
      </span>
      <span className={cn("text-[10.5px] font-medium", active ? "text-lime" : "text-muted")}>
        {item.label}
      </span>
      {!!badge && (
        <span className="absolute right-[18%] top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1 font-mono text-[9px] font-semibold text-canvas">
          {badge}
        </span>
      )}
    </button>
  );
}

function CompactVoiceDock({
  voice,
  onResume,
  onEnd,
  onOpenSettings,
}: {
  voice: AndroidVoiceSession;
  onResume: () => void;
  onEnd: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div className="absolute inset-x-3 bottom-3 z-30 animate-slide-up">
      <div className="ai-surface flex min-h-[72px] items-center gap-2.5 rounded-3xl p-2.5">
        <button
          onClick={onResume}
          className="android-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-lime/35 bg-lime/12 text-lime"
          aria-label="Expand voice session"
        >
          <AudioLines size={21} className={voice.muted ? "text-warning" : "text-lime"} />
        </button>
        <button onClick={onResume} className="android-touch min-w-0 flex-1 text-left">
          <span className="flex items-center gap-2">
            <span className="text-[12.5px] font-semibold text-ink">
              {voice.muted ? "Voice docked · input muted" : "Voice docked · input off"}
            </span>
            <span className="rounded bg-surface2 px-1.5 py-0.5 font-mono text-[9px] text-muted">
              {Math.floor(voice.elapsed / 60).toString().padStart(2, "0")}:{(voice.elapsed % 60).toString().padStart(2, "0")}
            </span>
          </span>
          <span className="mt-1 block truncate text-[11.5px] text-muted">
            {voice.keepContext
              ? voice.transcript || voice.response || "Context preserved · microphone visualization off"
              : "Context cleared · microphone visualization off"}
          </span>
        </button>
        <div className="hidden h-8 items-center gap-0.5 min-[420px]:flex">
          {[6, 12, 8, 15, 10].map((height, index) => (
            <span key={index} className="w-0.5 rounded-full bg-lime/45" style={{ height }} />
          ))}
        </div>
        <button
          onClick={onOpenSettings}
          aria-label="Open background session controls"
          className="android-touch android-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface2 active:text-ink"
        >
          <Layers3 size={18} />
        </button>
        <button
          onClick={onEnd}
          aria-label="End docked voice session"
          className="android-touch android-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-danger/10 active:text-danger"
        >
          <X size={19} />
        </button>
      </div>
    </div>
  );
}

function AndroidInsights({ onOpenSheet }: { onOpenSheet: (request: AndroidSheetRequest) => void }) {
  const { scopedBusinesses, activeBusiness, isConsolidated } = useVyavora();
  const totals = scopedBusinesses.reduce(
    (acc, business) => ({
      sales: acc.sales + business.monthlySales,
      profit: acc.profit + business.profit,
      receivables: acc.receivables + business.receivables,
      payables: acc.payables + business.payables,
    }),
    { sales: 0, profit: 0, receivables: 0, payables: 0 }
  );
  const margin = totals.sales ? (totals.profit / totals.sales) * 100 : 0;
  const scale = totals.sales / 482650;
  const trend = [
    { label: "14", sales: 42000, purchases: 25000, profit: 7200 },
    { label: "15", sales: 51000, purchases: 31000, profit: 9100 },
    { label: "16", sales: 46000, purchases: 22000, profit: 8400 },
    { label: "17", sales: 68000, purchases: 38000, profit: 12600 },
    { label: "18", sales: 59000, purchases: 29000, profit: 10800 },
    { label: "19", sales: 74000, purchases: 41000, profit: 13900 },
    { label: "20", sales: 82500, purchases: 36000, profit: 15200 },
  ].map((item) => ({ ...item, sales: Math.round(item.sales * scale), purchases: Math.round(item.purchases * scale), profit: Math.round(item.profit * scale) }));

  return (
    <div className="android-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
      <header className="flex h-16 items-center justify-between">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-lime">Adaptive analytics</p>
          <h1 className="display-type text-[22px] font-semibold tracking-[-0.03em] text-ink">Business insights</h1>
        </div>
        <Badge tone="blue">{isConsolidated ? "Consolidated" : activeBusiness.shortName}</Badge>
      </header>

      <section className="ai-surface mt-2 rounded-3xl p-5">
        <div className="flex items-center gap-2 text-lime">
          <Sparkles size={17} />
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em]">Vyavora synthesis</span>
        </div>
        <p className="mt-3 text-[14px] leading-[1.65] text-muted">
          June net margin is <strong className="font-semibold text-ink">{margin.toFixed(1)}%</strong>. Sales are outpacing purchase outflow, while{" "}
          <span className="font-medium tabular text-ink">{inr(totals.receivables - totals.payables)}</span> is the current receivables-less-payables position.
        </p>
        <button
          onClick={() => onOpenSheet({ type: "module", module: "accounting" })}
          className="android-touch android-press mt-3 flex items-center gap-1 text-[12.5px] font-semibold text-lime"
        >
          Inspect book position
          <ArrowRight size={15} />
        </button>
      </section>

      <section className="mt-4 grid grid-cols-2 gap-3">
        {[
          ["Net sales", compactInr(totals.sales), CircleDollarSign, "text-lime"],
          ["Net profit", compactInr(totals.profit), TrendingUp, "text-lime"],
          ["Receivables", compactInr(totals.receivables), WalletCards, "text-warning"],
          ["Net margin", `${margin.toFixed(1)}%`, BarChart3, "text-positive"],
        ].map(([label, value, Icon, tone]) => {
          const IconComponent = Icon as typeof CircleDollarSign;
          return (
            <div key={String(label)} className="rounded-2xl border border-linesoft bg-surface p-4">
              <IconComponent size={18} className={String(tone)} />
              <p className="mt-3 text-[11.5px] text-muted">{String(label)}</p>
              <p className="display-type mt-1 text-[21px] font-semibold tabular text-ink">{String(value)}</p>
            </div>
          );
        })}
      </section>

      <section className="mt-5 overflow-hidden rounded-3xl border border-linesoft bg-surface">
        <div className="px-4 pt-4">
          <h2 className="display-type text-[16px] font-semibold text-ink">Revenue momentum</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">Sales vs purchases · last 7 days</p>
        </div>
        <div className="px-2 pb-2">
          <SalesChart data={trend} compact />
        </div>
      </section>

      <section className="mt-5">
        <AndroidSectionTitle title="Entity position" subtitle="Reports only; books remain isolated" />
        <div className="overflow-hidden rounded-3xl border border-linesoft bg-surface">
          {scopedBusinesses.map((business) => (
            <div key={business.id} className="border-b border-linesoft p-4 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13.5px] font-semibold text-ink">{business.name}</p>
                  <p className="mt-0.5 text-[11.5px] text-muted">{business.kind}</p>
                </div>
                <Badge tone={business.salesDelta >= 0 ? "green" : "red"}>
                  {business.salesDelta >= 0 ? "+" : ""}{business.salesDelta}%
                </Badge>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                <div><p className="text-muted">Sales</p><p className="mt-1 font-semibold tabular text-ink">{compactInr(business.monthlySales)}</p></div>
                <div><p className="text-muted">Profit</p><p className="mt-1 font-semibold tabular text-ink">{compactInr(business.profit)}</p></div>
                <div><p className="text-muted">Margin</p><p className="mt-1 font-semibold tabular text-positive">{business.profitMargin}%</p></div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function AndroidApprovals({ onOpenSheet }: { onOpenSheet: (request: AndroidSheetRequest) => void }) {
  const { visibleApprovals, resolveApproval } = useVyavora();
  const [filter, setFilter] = useState<"pending" | "resolved">("pending");
  const items = visibleApprovals.filter((approval) =>
    filter === "pending" ? approval.status === "pending" : approval.status !== "pending"
  );

  return (
    <div className="android-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
      <header className="flex h-16 items-center justify-between">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-lime">Owner authorization</p>
          <h1 className="display-type text-[22px] font-semibold tracking-[-0.03em] text-ink">Approvals</h1>
        </div>
        <Badge tone="amber">{visibleApprovals.filter((item) => item.status === "pending").length} pending</Badge>
      </header>

      <div className="os-well mt-2 flex rounded-2xl p-1">
        {(["pending", "resolved"] as const).map((item) => (
          <button
            key={item}
            onClick={() => setFilter(item)}
            className={cn(
              "android-touch min-h-11 flex-1 rounded-xl text-[13px] font-semibold capitalize",
              filter === item ? "bg-surface2 text-ink shadow-xs" : "text-muted"
            )}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-3">
        {items.map((approval) => (
          <article key={approval.id} className="rounded-3xl border border-linesoft bg-surface p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-warning/25 bg-warning/10 text-warning">
                <CheckCheck size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <Badge tone="neutral">{approval.type}</Badge>
                <h2 className="mt-2 text-[14px] font-semibold leading-snug text-ink">{approval.title}</h2>
                <p className="mt-1 text-[12px] text-muted">{approval.entity}</p>
              </div>
              <p className="display-type text-[15px] font-semibold tabular text-ink">{compactInr(approval.amount)}</p>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{approval.detail}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {approval.invoiceId && (
                <button
                  onClick={() => onOpenSheet({ type: "invoice", invoiceId: approval.invoiceId! })}
                  className="android-touch android-press flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-line bg-surface2 px-3 text-[12.5px] font-semibold text-ink"
                >
                  <FileText size={16} />
                  Open invoice
                </button>
              )}
              {approval.status === "pending" && (
                <>
                  <button
                    onClick={() => resolveApproval(approval.id, "rejected")}
                    className="android-touch android-press min-h-11 flex-1 rounded-2xl border border-danger/25 bg-danger/10 text-[12.5px] font-semibold text-danger"
                  >
                    Reject
                  </button>
                  <button
                    onClick={() => resolveApproval(approval.id, "approved")}
                    className="android-touch android-press min-h-11 flex-1 rounded-2xl bg-limefill text-[12.5px] font-semibold text-limeink"
                  >
                    Approve
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
        {items.length === 0 && (
          <div className="flex flex-col items-center py-16 text-center">
            <CheckCheck size={28} className="text-positive" />
            <p className="mt-3 text-[15px] font-semibold text-ink">Nothing in this queue</p>
            <p className="mt-1 text-[12.5px] text-muted">Resolved prototype approvals appear here.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function AndroidMore({
  onOpenSheet,
  onInsights,
}: {
  onOpenSheet: (request: AndroidSheetRequest) => void;
  onInsights: () => void;
}) {
  const modules: { id: string; label: string; icon: typeof Package; request: AndroidSheetRequest }[] = [
    { id: "sales", label: "Sales & POS", icon: CircleDollarSign, request: { type: "sales" } },
    { id: "customers", label: "Customers", icon: UsersRound, request: { type: "module", module: "customers" } },
    { id: "inventory", label: "Inventory", icon: Package, request: { type: "stock" } },
    { id: "purchases", label: "Purchases", icon: ShoppingCart, request: { type: "purchase" } },
    { id: "suppliers", label: "Suppliers", icon: Truck, request: { type: "supplier" } },
    { id: "expenses", label: "Expenses", icon: WalletCards, request: { type: "expense" } },
    { id: "accounting", label: "Accounting", icon: BookOpenText, request: { type: "accounting" } },
    { id: "settings", label: "Settings", icon: Settings, request: { type: "settings" } },
  ];

  return (
    <div className="android-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
      <header className="flex h-16 items-center justify-between">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-lime">Android workspace</p>
          <h1 className="display-type text-[22px] font-semibold tracking-[-0.03em] text-ink">Your business OS</h1>
        </div>
        <button onClick={() => onOpenSheet({ type: "settings" })} className="android-touch android-press flex h-12 w-12 items-center justify-center rounded-full bg-[#d7c5a5] text-[12px] font-semibold text-[#282319]">AS</button>
      </header>

      <button
        onClick={() => onOpenSheet({ type: "module", module: "workspace" })}
        className="ai-surface mt-2 flex min-h-[84px] w-full items-center gap-3 rounded-3xl p-4 text-left"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-limefill text-limeink">
          <LayoutGrid size={22} />
        </span>
        <span className="flex-1">
          <span className="block text-[14.5px] font-semibold text-ink">Dynamic workspace launcher</span>
          <span className="mt-1 block text-[12px] text-muted">Compose contextual interfaces with Vyavora</span>
        </span>
        <ChevronRight size={19} className="text-lime" />
      </button>

      <section className="mt-6">
        <AndroidSectionTitle title="Modules" subtitle="Native-style touch navigation" />
        <div className="grid grid-cols-2 gap-3">
          {modules.map((module) => (
            <button
              key={module.id}
              onClick={() => onOpenSheet(module.request)}
              className="android-press flex min-h-[104px] flex-col items-start justify-between rounded-3xl border border-linesoft bg-surface p-4 text-left"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-linesoft bg-surface2 text-lime">
                <module.icon size={19} />
              </span>
              <span className="flex w-full items-center justify-between">
                <span className="text-[13.5px] font-semibold text-ink">{module.label}</span>
                <ChevronRight size={15} className="text-faint" />
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="mt-6 overflow-hidden rounded-3xl border border-linesoft bg-surface">
        <button onClick={onInsights} className="android-press flex min-h-[64px] w-full items-center gap-3 border-b border-linesoft px-4 text-left">
          <BarChart3 size={20} className="text-lime" />
          <span className="flex-1 text-[14px] font-medium text-ink">Business analytics</span>
          <ChevronRight size={17} className="text-faint" />
        </button>
        <Link href="/" className="android-press flex min-h-[64px] w-full items-center gap-3 border-b border-linesoft px-4 text-left">
          <ExternalLink size={19} className="text-lime" />
          <span className="flex-1 text-[14px] font-medium text-ink">Web design explorations</span>
          <ChevronRight size={17} className="text-faint" />
        </Link>
        <button onClick={() => onOpenSheet({ type: "session" })} className="android-press flex min-h-[64px] w-full items-center gap-3 px-4 text-left">
          <Layers3 size={20} className="text-lime" />
          <span className="flex-1 text-[14px] font-medium text-ink">Background session controls</span>
          <ChevronRight size={17} className="text-faint" />
        </button>
      </section>

      <p className="mt-6 text-center font-mono text-[10px] leading-relaxed text-faint">
        Android visual reference for React Native + Kotlin
        <br />
        No native service or permissions are active
      </p>
    </div>
  );
}


function AndroidToastHost() {
  const { toasts, dismissToast } = useVyavora();
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none absolute inset-x-3 top-10 z-[140] flex flex-col gap-2 md:top-12">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="os-elevated pointer-events-auto animate-slide-up flex items-start gap-3 rounded-2xl p-3.5"
        >
          <span
            className={cn(
              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
              toast.tone === "success"
                ? "bg-positive"
                : toast.tone === "warning"
                  ? "bg-warning"
                  : "bg-limefill"
            )}
          />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold text-ink">{toast.title}</p>
            {toast.detail && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{toast.detail}</p>
            )}
          </div>
          <button
            onClick={() => dismissToast(toast.id)}
            className="android-touch flex h-11 w-11 items-center justify-center rounded-full text-muted"
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

function AndroidDesktopAction({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: typeof Smartphone;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="android-press flex min-h-[50px] w-full items-center gap-3 rounded-xl px-3 text-left"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface2 text-lime">
        <Icon size={16} />
      </span>
      <span className="flex-1 text-[13px] font-medium text-ink">{label}</span>
      <ChevronRight size={15} className="text-faint" />
    </button>
  );
}

export function AndroidPrototype() {
  const { visibleApprovals, pushToast } = useVyavora();
  const [tab, setTab] = useState<AndroidTab>("home");
  const [sheet, setSheet] = useState<AndroidSheetRequest | null>(null);
  const [voice, setVoice] = useState<AndroidVoiceSession>(initialVoice);
  const [dashboardMode, setDashboardMode] = useState<AndroidDashboardMode>("priority");
  const [previewWidth, setPreviewWidth] = useState(412);
  const responseTimer = useRef<number | null>(null);
  const transcriptTimer = useRef<number | null>(null);

  const pending = visibleApprovals.filter((approval) => approval.status === "pending").length;
  const dockVisible = voice.active && !voice.expanded && voice.showBackgroundCard;

  const clearVoiceTimers = () => {
    if (responseTimer.current) window.clearTimeout(responseTimer.current);
    if (transcriptTimer.current) window.clearInterval(transcriptTimer.current);
    responseTimer.current = null;
    transcriptTimer.current = null;
  };

  useEffect(() => {
    if (!voice.active) return;
    const interval = window.setInterval(() => {
      setVoice((current) => ({ ...current, elapsed: current.elapsed + 1 }));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [voice.active]);

  useEffect(() => () => clearVoiceTimers(), []);

  const responseFor = (prompt: string) => {
    const lower = prompt.toLowerCase();
    if (lower.includes("owe") || lower.includes("customer") || lower.includes("due") || lower.includes("thousand")) {
      return "Four visible accounts are above ₹5,000. I’ve prioritized Gupta & Sons and Ramesh Kumar for follow-up; open Customers to review their ledgers.";
    }
    if (lower.includes("invoice") || lower.includes("supplier") || lower.includes("bill")) {
      return "KTC/0884 has three bill files and one rate discrepancy: Aashirvaad Atta is billed at ₹438 against ₹425. Open Purchases to inspect each attachment.";
    }
    if (lower.includes("month") || lower.includes("sales") || lower.includes("profit") || lower.includes("how did")) {
      return "June sales are ₹4.82L with ₹86.4K net profit, a 17.9% margin. Collections and two stock reorders are today’s highest-impact actions.";
    }
    if (lower.includes("attention") || lower.includes("today")) {
      return "Three things need you: ₹1.28L in receivables, three pending approvals, and six low-stock items. I can open the highest-priority queue next.";
    }
    return "I’ve checked your business context. Sales, receivables, stock, and approvals are ready to inspect.";
  };

  const scheduleResponse = (prompt: string, delay = 950) => {
    if (responseTimer.current) window.clearTimeout(responseTimer.current);
    responseTimer.current = window.setTimeout(() => {
      responseTimer.current = null;
      setVoice((current) => ({
        ...current,
        phase: "speaking",
        response: responseFor(prompt),
      }));
    }, delay);
  };

  const streamTranscript = () => {
    clearVoiceTimers();
    const words = "Show me customers who owe more than five thousand rupees".split(" ");
    const fullTranscript = words.join(" ");
    let index = 0;
    setSheet(null);
    setVoice((current) => ({
      ...current,
      active: true,
      expanded: true,
      muted: false,
      phase: "listening",
      transcript: "",
      response: "",
    }));

    transcriptTimer.current = window.setInterval(() => {
      index += 1;
      const partial = words.slice(0, index).join(" ");
      if (index >= words.length) {
        if (transcriptTimer.current) window.clearInterval(transcriptTimer.current);
        transcriptTimer.current = null;
        setVoice((current) => ({
          ...current,
          phase: "processing",
          transcript: fullTranscript,
        }));
        scheduleResponse(fullTranscript, 700);
        return;
      }
      setVoice((current) => ({ ...current, transcript: partial }));
    }, 190);
  };

  const beginVoice = (withTranscript: boolean) => {
    if (withTranscript) {
      streamTranscript();
      return;
    }
    clearVoiceTimers();
    setSheet(null);
    setVoice((current) => ({
      ...current,
      active: true,
      expanded: true,
      phase: current.muted ? "idle" : "listening",
      elapsed: current.active ? current.elapsed : 0,
      transcript: current.active ? current.transcript : "",
      response: current.active ? current.response : "",
    }));
  };

  const startVoice = () => beginVoice(false);

  const resumeVoice = () => {
    clearVoiceTimers();
    setSheet(null);
    setVoice((current) => ({
      ...current,
      active: true,
      expanded: true,
      phase: current.muted ? "idle" : "listening",
    }));
  };

  const minimizeVoice = () => {
    clearVoiceTimers();
    setSheet(null);
    setVoice((current) => ({
      ...current,
      expanded: false,
      phase: "idle",
      transcript: current.keepContext ? current.transcript : "",
      response: current.keepContext ? current.response : "",
    }));
  };

  const endVoice = () => {
    clearVoiceTimers();
    setSheet(null);
    setVoice({
      ...initialVoice,
      keepContext: voice.keepContext,
      showBackgroundCard: voice.showBackgroundCard,
    });
  };

  const changeVoicePhase = (phase: AndroidVoicePhase) => {
    if (phase === "interrupted" || phase === "idle") clearVoiceTimers();
    setVoice((current) => ({ ...current, phase }));
  };

  const changeVoiceMuted = (muted: boolean) => {
    clearVoiceTimers();
    setVoice((current) => ({
      ...current,
      muted,
      phase: muted ? "idle" : "listening",
    }));
  };

  const askVoice = (prompt: string) => {
    clearVoiceTimers();
    setSheet(null);
    setVoice((current) => ({
      ...current,
      active: true,
      expanded: true,
      phase: "processing",
      transcript: prompt,
      response: "",
    }));
    scheduleResponse(prompt);
  };

  const openSheet = (request: AndroidSheetRequest) => setSheet(request);
  const navigateSheet = (request: AndroidSheetRequest) => setSheet(request);

  const handleAndroidBack = () => {
    if (sheet) {
      setSheet(null);
      return;
    }
    if (voice.expanded) {
      minimizeVoice();
      return;
    }
    if (tab !== "home") {
      setTab("home");
      return;
    }
    pushToast("You’re on the adaptive home", "Use the Vyavora button for voice or the bottom pill to navigate back through the prototype.");
  };

  const shell = (
    <div
      id="vyavora-android-device"
      className="android-native relative flex h-dvh w-full flex-col overflow-hidden bg-canvas md:h-[min(900px,calc(100dvh-64px))] md:min-h-[720px] md:rounded-[32px] md:border md:border-line md:shadow-[0_28px_90px_rgba(0,0,0,0.52)]"
      style={{ maxWidth: `${previewWidth}px` }}
    >
      <AndroidStatusBar />
      <div className="relative flex min-h-0 flex-1 flex-col" style={{ paddingBottom: dockVisible ? 78 : 0 }}>
        <div key={tab} className="android-voice-enter flex min-h-0 flex-1 flex-col">
          {tab === "home" && (
            <AndroidDashboard
              onOpenSheet={openSheet}
              onOpenTab={(next) => setTab(next)}
              onStartVoice={startVoice}
              mode={dashboardMode}
              onModeChange={setDashboardMode}
            />
          )}
          {tab === "insights" && <AndroidInsights onOpenSheet={openSheet} />}
          {tab === "approvals" && <AndroidApprovals onOpenSheet={openSheet} />}
          {tab === "more" && (
            <AndroidMore onOpenSheet={openSheet} onInsights={() => setTab("insights")} />
          )}
        </div>
        {dockVisible && (
          <CompactVoiceDock
            voice={voice}
            onResume={resumeVoice}
            onEnd={endVoice}
            onOpenSettings={() => setSheet({ type: "session" })}
          />
        )}
      </div>

      <AndroidBottomNav
        tab={tab}
        onChange={setTab}
        onVoice={() => (voice.active ? resumeVoice() : startVoice())}
        pending={pending}
        sessionActive={voice.active}
      />

      {voice.expanded && (
        <div className="android-voice-enter absolute inset-x-0 bottom-12 top-0 z-50">
          <AndroidVoice
            voice={voice}
            onPhaseChange={changeVoicePhase}
            onMutedChange={changeVoiceMuted}
            onFullDuplexChange={(fullDuplex) => setVoice((current) => ({ ...current, fullDuplex }))}
            onMinimize={minimizeVoice}
            onEnd={endVoice}
            onAsk={askVoice}
            onStreamTranscript={streamTranscript}
            onOpenSheet={openSheet}
          />
        </div>
      )}

      <AndroidSystemNav onBack={handleAndroidBack} />

      <AndroidToastHost />

      <AndroidSheetHost
        request={sheet}
        onNavigate={navigateSheet}
        onClose={() => setSheet(null)}
        voice={voice}
        onMinimizeVoice={minimizeVoice}
        onEndVoice={endVoice}
        onToggleKeepContext={(keepContext) => setVoice((current) => ({ ...current, keepContext }))}
        onToggleBackgroundCard={(showBackgroundCard) => setVoice((current) => ({ ...current, showBackgroundCard }))}
        onSetVoiceLanguage={(language) => setVoice((current) => ({ ...current, language }))}
        dashboardMode={dashboardMode}
        onDashboardMode={setDashboardMode}
      />
    </div>
  );

  return (
    <main className="min-h-dvh bg-canvas md:flex md:items-center md:justify-center md:gap-8 md:bg-[#0b0f13] md:p-8">
      {shell}

      <aside className="hidden w-[340px] shrink-0 lg:block">
        <div className="mb-6 flex items-center gap-3">
          <Logo />
          <Badge tone="lime">Android track</Badge>
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-lime">Native interaction prototype</p>
        <h1 className="display-type mt-3 text-[30px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink">
          Vyavora, built for the thumb.
        </h1>
        <p className="mt-4 text-[13.5px] leading-[1.7] text-muted">
          A 390–412dp Android design reference for React Native and Kotlin: adaptive dashboard, immersive voice, compact docked session, live transcript, bottom sheets, and native-style navigation.
        </p>

        <div className="os-panel mt-6 rounded-2xl p-2">
          <AndroidDesktopAction
            label="Adaptive dashboard"
            icon={Smartphone}
            onClick={() => {
              setTab("home");
              setSheet(null);
            }}
          />
          <AndroidDesktopAction label="Immersive full-duplex voice" icon={AudioLines} onClick={startVoice} />
          <AndroidDesktopAction
            label="Preview live transcription"
            icon={Mic}
            onClick={() => beginVoice(true)}
          />
          <AndroidDesktopAction
            label="Background session controls"
            icon={Layers3}
            onClick={() => {
              if (!voice.active) startVoice();
              setSheet({ type: "session" });
            }}
          />
          <AndroidDesktopAction
            label="Invoice bill files"
            icon={FileText}
            onClick={() => setSheet({ type: "invoice", invoiceId: "inv-krishna-88" })}
          />
        </div>

        <div className="mt-5 rounded-2xl border border-linesoft bg-surface2/40 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">Preview width</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[390, 412].map((width) => (
              <button
                key={width}
                onClick={() => setPreviewWidth(width)}
                className={cn(
                  "android-touch min-h-11 rounded-xl border text-[12px] font-medium",
                  previewWidth === width ? "border-lime/40 bg-lime/12 text-lime" : "border-linesoft bg-surface2 text-muted"
                )}
              >
                {width} dp
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning/[0.06] p-4">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-warning" />
          <p className="text-[12px] leading-relaxed text-muted">
            Visual only. No Android microphone permission, background audio capture, foreground service, or wake-word execution is simulated.
          </p>
        </div>

        <div className="mt-5 flex items-center justify-between text-[11.5px] text-muted">
          <span>React Native + Kotlin target</span>
          <Link href="/workspace" className="flex items-center gap-1 font-medium text-lime">
            Web workspace
            <ArrowLeft size={12} className="rotate-180" />
          </Link>
        </div>
      </aside>
    </main>
  );
}
