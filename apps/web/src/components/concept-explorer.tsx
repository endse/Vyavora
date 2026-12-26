"use client";

import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  Boxes,
  Check,
  Command,
  LayoutDashboard,
  Monitor,
  Moon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Tablet,
} from "lucide-react";
import { Badge, Button, Logo, ThemeToggle } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";

function CommandPreview() {
  return (
    <div className="os-well relative h-[236px] overflow-hidden rounded-xl p-3.5 text-left">
      <div className="flex items-center justify-between border-b border-linesoft pb-2.5">
        <div className="flex items-center gap-2">
          <span className="h-4 w-4 rounded-[5px] bg-limefill shadow-[0_0_10px_color-mix(in_srgb,var(--lime)_30%,transparent)]" />
          <span className="font-mono text-[9.5px] font-medium text-ink">Sharma General Store</span>
        </div>
        <span className="rounded-full border border-positive/25 bg-positive/10 px-2 py-0.5 font-mono text-[8.5px] text-positive">
          ● Synced
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          ["Net Sales", "₹4.82L", "+12.4%"],
          ["Net Profit", "₹86.4K", "+8.2%"],
          ["Receivables", "₹1.28L", "3 overdue"],
        ].map((kpi, idx) => (
          <div
            key={kpi[0]}
            className="rounded-lg border border-linesoft bg-surface p-2.5 shadow-[inset_0_1px_0_var(--specular)]"
          >
            <p className="text-[9px] text-muted">{kpi[0]}</p>
            <p className="display-type mt-1 text-[13px] font-semibold tabular text-ink">{kpi[1]}</p>
            <p className={`mt-1 font-mono text-[8.5px] ${idx === 2 ? "text-warning" : "text-positive"}`}>
              {kpi[2]}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-2.5 grid grid-cols-[1.35fr_1fr] gap-2">
        <div className="rounded-lg border border-linesoft bg-surface p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] font-medium text-ink">Momentum</span>
            <span className="font-mono text-[8.5px] text-faint">7D · INR</span>
          </div>
          <div className="mt-3 flex h-14 items-end gap-1.5">
            {[36, 50, 44, 68, 58, 82, 96].map((height, index) => (
              <span
                key={index}
                className="flex-1 rounded-t-[3px] bg-limefill transition-all duration-300 group-hover:brightness-110"
                style={{ height: `${height}%`, opacity: 0.35 + index * 0.09 }}
              />
            ))}
          </div>
        </div>

        <div className="ai-surface relative overflow-hidden rounded-lg p-2.5">
          <span className="absolute bottom-0 left-0 top-0 w-[2px] bg-limefill" />
          <div className="flex items-center gap-1.5">
            <Sparkles size={10} className="text-lime" />
            <span className="font-mono text-[8.5px] font-medium text-lime">BRIEFING</span>
          </div>
          <p className="mt-1.5 text-[9.5px] font-medium leading-snug text-ink">
            Sales up 12.4%. Review 3 overdue accounts.
          </p>
          <div className="mt-2.5 inline-flex items-center gap-1 rounded bg-limefill px-2 py-0.5 text-[8.5px] font-semibold text-limeink">
            Inspect dues →
          </div>
        </div>
      </div>
    </div>
  );
}

function AgentPreview() {
  return (
    <div className="os-well relative flex h-[236px] overflow-hidden rounded-xl border-lime/25 text-left">
      <div className="w-[21%] border-r border-linesoft bg-surface p-2.5">
        <div className="mb-3 flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-[4px] bg-limefill" />
          <span className="h-1.5 w-11 rounded-full bg-surface3" />
        </div>
        {["Overview", "Sales", "Customers", "Inventory", "Purchases"].map((item, idx) => (
          <div
            key={item}
            className={`mb-1 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[8px] ${
              idx === 2 ? "bg-lime/12 font-medium text-lime" : "text-muted"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${idx === 2 ? "bg-limefill" : "bg-faint/60"}`} />
            <span className="truncate">{item}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-1 flex-col bg-canvas p-2.5">
        <div className="flex items-center gap-1 border-b border-linesoft pb-2">
          <span className="rounded-md border border-line bg-surface2 px-2 py-0.5 text-[8.5px] font-medium text-ink">
            ✦ Receivables
          </span>
          <span className="rounded-md px-2 py-0.5 text-[8.5px] text-muted">Invoice review</span>
        </div>

        <div className="mt-2.5 flex items-center justify-between">
          <span className="text-[9.5px] font-semibold text-ink">Accounts &gt; ₹5,000</span>
          <span className="rounded border border-lime/25 bg-lime/10 px-1.5 py-0.5 font-mono text-[8px] text-lime">
            CustomerLedger
          </span>
        </div>

        <div className="mt-2 overflow-hidden rounded-lg border border-linesoft bg-surface">
          {[
            ["Gupta & Sons", "₹28,600", true],
            ["Mehta Provision", "₹16,300", false],
            ["Ramesh Kumar", "₹12,500", true],
          ].map(([name, amt, overdue]) => (
            <div
              key={String(name)}
              className="flex items-center border-b border-linesoft px-2.5 py-2 last:border-0"
            >
              <span className="mr-2 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-surface2 font-mono text-[7.5px] text-muted">
                {String(name)[0]}
              </span>
              <span className="flex-1 truncate text-[9px] font-medium text-ink">{String(name)}</span>
              {overdue && <span className="mr-2 h-1.5 w-1.5 rounded-full bg-warning" />}
              <span className="font-mono text-[9px] font-semibold tabular text-ink">
                {String(amt)}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-auto flex items-center gap-1.5 pt-2 font-mono text-[8px] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-positive" />
          Safe typed component · 0 arbitrary scripts
        </div>
      </div>

      <div className="flex w-[31%] flex-col border-l border-linesoft bg-surface p-2.5">
        <div className="flex items-center gap-1.5 border-b border-linesoft pb-2">
          <Sparkles size={10} className="text-lime" />
          <span className="text-[9px] font-semibold text-ink">Vyavora Agent</span>
        </div>
        <div className="mt-2.5 rounded-lg rounded-tr-xs bg-surface3 px-2 py-1.5 text-[8px] leading-snug text-ink">
          Show customers who owe ₹5,000+
        </div>
        <div className="mt-2 space-y-1 rounded-md border border-linesoft bg-canvas p-1.5">
          <div className="flex items-center gap-1 text-[7.5px] text-positive">
            <Check size={8} />
            <span>Queried Sharma ledger</span>
          </div>
          <div className="flex items-center gap-1 text-[7.5px] text-lime">
            <Check size={8} />
            <span>Composed 4 accounts</span>
          </div>
        </div>
        <div className="mt-auto flex h-7 items-center rounded-md border border-line bg-canvas px-2">
          <span className="text-[8px] text-faint">Ask Vyavora…</span>
          <AudioLines size={10} className="ml-auto text-lime" />
        </div>
      </div>
    </div>
  );
}

function VoicePreview() {
  return (
    <div className="os-well relative flex h-[236px] flex-col items-center justify-between overflow-hidden rounded-xl dot-grid p-3.5 text-left">
      <div className="flex w-full items-center justify-between">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-positive/25 bg-surface/90 px-2.5 py-1 font-mono text-[8.5px] text-positive">
          <span className="h-1.5 w-1.5 rounded-full bg-positive" />
          Full-duplex · EN-IN
        </span>
        <span className="rounded-md border border-linesoft bg-surface/90 px-2 py-1 font-mono text-[8.5px] text-muted">
          Sharma Store
        </span>
      </div>

      <div className="relative my-1 flex h-24 w-24 items-center justify-center">
        <span className="voice-ring absolute inset-0 rounded-full border border-lime/50 bg-lime/10" />
        <span className="voice-ring absolute inset-2.5 rounded-full border border-lime/35 [animation-delay:.45s]" />
        <span className="flex h-15 w-15 items-center justify-center rounded-full bg-limefill text-limeink shadow-[inset_0_2px_2px_rgba(255,255,255,0.45),0_8px_32px_color-mix(in_srgb,var(--lime)_25%,transparent)] transition-transform duration-300 group-hover:scale-105">
          <AudioLines size={24} />
        </span>
      </div>

      <div className="flex flex-col items-center">
        <div className="flex h-5 items-center gap-[3px]">
          {[7, 13, 10, 19, 14, 21, 12, 18, 11, 19, 9, 15, 10, 16, 7].map((height, index) => (
            <span
              key={index}
              className="wave-bar w-[2.5px] rounded-full bg-limefill"
              style={{ height, animationDelay: `${index * 65}ms` }}
            />
          ))}
        </div>
        <p className="mt-2 text-[10px] font-medium text-ink">
          “Review this supplier invoice while we talk”
        </p>
      </div>
    </div>
  );
}

const concepts = [
  {
    id: "command",
    number: "01",
    title: "Adaptive Command Center",
    short: "Command Center",
    description:
      "Executive telemetry and a proactive AI morning briefing that surfaces receivables, stock risks, and pending approvals at a glance.",
    href: "/command",
    icon: LayoutDashboard,
    preview: <CommandPreview />,
    tags: ["Executive briefing", "Customizable telemetry", "Multi-book scope"],
  },
  {
    id: "agent",
    number: "02",
    title: "Agent-First Dynamic Workspace",
    short: "Agent Workspace",
    description:
      "Operate through natural conversation, specialist agent traces, and dynamically composed business interfaces across resizable workspace panels.",
    href: "/workspace",
    icon: Command,
    preview: <AgentPreview />,
    tags: ["Dynamic component canvas", "Resizable copilot", "3 workspace layouts"],
    primary: true,
  },
  {
    id: "voice",
    number: "03",
    title: "Voice-First Business Assistant",
    short: "Voice Assistant",
    description:
      "A studio-grade full-duplex voice experience that opens live ledgers, invoices, and inventory views without interrupting the conversation.",
    href: "/voice",
    icon: AudioLines,
    preview: <VoicePreview />,
    tags: ["Full-duplex audio", "Contextual overlays", "Multilingual ready"],
  },
];

export function ConceptExplorer() {
  const { theme } = useVyavora();

  return (
    <main className="relative min-h-screen overflow-hidden bg-canvas">
      {/* Subtle architectural radial top glow */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60"
        style={{
          background:
            "radial-gradient(65% 55% at 50% 0%, color-mix(in srgb, var(--lime) 7%, transparent), transparent 75%)",
        }}
      />

      <header className="relative z-10 border-b border-linesoft bg-surface/65 backdrop-blur-md">
        <div className="mx-auto flex h-18 max-w-[1480px] items-center justify-between px-5 md:px-10">
          <Link href="/" aria-label="Vyavora home">
            <Logo />
          </Link>

          <div className="hidden items-center gap-3 font-mono text-[11px] uppercase tracking-[0.14em] text-muted lg:flex">
            <span className="h-px w-8 bg-line" />
            <span>AI-Native Business OS · Design System</span>
            <span className="h-px w-8 bg-line" />
          </div>

          <div className="flex items-center gap-2.5">
            <Badge dot tone="green" className="hidden xl:inline-flex">
              Interactive prototype
            </Badge>
            <Link href="/android" className="hidden sm:block">
              <Button variant="secondary" size="sm" className="h-9.5">
                <Smartphone size={14} className="text-lime" />
                Android app
              </Button>
            </Link>
            <ThemeToggle />
            <Link href="/workspace">
              <Button variant="primary" size="sm" className="ml-1 h-9.5 px-4">
                Enter Workspace
                <ArrowRight size={14} />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto max-w-[1480px] px-5 pb-12 pt-10 md:px-10 md:pt-14">
        <section className="animate-os-enter grid items-end gap-8 lg:grid-cols-[1fr_420px]">
          <div>
            <div className="mb-5 inline-flex items-center gap-2.5 rounded-full border border-lime/25 bg-lime/[0.08] px-3.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-lime">
              <Sparkles size={12} />
              <span>Built for Indian Retail, Wholesale & Distribution</span>
            </div>

            <h1 className="display-type max-w-3xl text-balance text-[40px] font-semibold leading-[1.04] tracking-[-0.046em] text-ink sm:text-[54px] lg:text-[62px]">
              One intelligent OS.
              <br />
              <span className="text-muted">Three ways to operate it.</span>
            </h1>
          </div>

          <div className="lg:pb-1.5">
            <p className="text-[14.5px] leading-[1.72] text-muted">
              Vyavora replaces fragmented accounting screens with an AI agent that inspects books, prepares drafts, requests authorization, and composes typed business interfaces on demand.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Boxes size={14} className="text-lime" />
                18 typed registry components
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-positive" />
                Isolated multi-business books
              </span>
            </div>
          </div>
        </section>

        <section
          className="mt-11 grid gap-5 lg:grid-cols-3"
          aria-label="Choose a design exploration"
        >
          {concepts.map((concept, index) => (
            <Link
              href={concept.href}
              key={concept.id}
              className={`animate-os-enter stagger-${index + 1} group relative flex flex-col rounded-2xl border bg-surface p-3.5 shadow-[inset_0_1px_0_var(--specular),var(--shadow-panel)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow)] ${
                concept.primary
                  ? "border-lime/40 ring-1 ring-lime/15 hover:border-lime/70"
                  : "border-line hover:border-faint/80"
              }`}
            >
              {concept.primary && (
                <div className="absolute -top-3 right-5 z-10">
                  <Badge
                    tone="lime"
                    className="bg-canvas px-2.5 py-1 font-mono text-[10px] tracking-[0.08em] shadow-sm"
                  >
                    <Sparkles size={10} />
                    PRIMARY DIRECTION
                  </Badge>
                </div>
              )}

              <div className="relative">
                {concept.preview}
                <span className="absolute bottom-3 left-3 rounded-md border border-line bg-surface/90 px-2 py-0.5 font-mono text-[10.5px] font-medium tabular text-muted backdrop-blur-sm">
                  CONCEPT {concept.number}
                </span>
              </div>

              <div className="flex flex-1 flex-col px-2 pb-2 pt-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="display-type text-[18px] font-semibold tracking-[-0.025em] text-ink">
                      {concept.title}
                    </h2>
                    <p className="mt-2 text-[13px] leading-[1.65] text-muted">
                      {concept.description}
                    </p>
                  </div>

                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-200 ${
                      concept.primary
                        ? "border-lime bg-limefill text-limeink shadow-[0_4px_14px_color-mix(in_srgb,var(--lime)_25%,transparent)]"
                        : "border-line bg-surface2 text-muted group-hover:border-lime group-hover:bg-lime/10 group-hover:text-lime"
                    }`}
                  >
                    <ArrowRight
                      size={15}
                      className="transition-transform duration-200 group-hover:translate-x-0.5"
                    />
                  </span>
                </div>

                <div className="mt-5 flex flex-wrap gap-1.5 border-t border-linesoft pt-4">
                  {concept.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-linesoft bg-surface2/75 px-2.5 py-1 text-[11px] font-medium text-muted"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </Link>
          ))}
        </section>

        <Link
          href="/android"
          className="group os-panel-interactive mt-6 flex flex-col gap-5 rounded-2xl p-5 sm:p-6 md:flex-row md:items-center"
        >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-lime/30 bg-lime/12 text-lime">
            <Smartphone size={26} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="display-type text-[18px] font-semibold tracking-[-0.025em] text-ink">
                Android-native experience
              </span>
              <Badge tone="lime">React Native + Kotlin target</Badge>
            </span>
            <span className="mt-1.5 block max-w-3xl text-[13px] leading-relaxed text-muted">
              A thumb-first adaptive dashboard, immersive full-duplex voice, compact docked session, live transcription, multi-file invoice review, and Android-style bottom sheets at 390–412dp.
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2 text-[13px] font-semibold text-lime">
            Open Android prototype
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
          </span>
        </Link>

        <footer className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-linesoft pt-6 text-[12px] text-muted sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <Monitor size={14} className="text-faint" />
              Desktop 1440px
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Tablet size={14} className="text-faint" />
              Tablet 1024px
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Smartphone size={14} className="text-faint" />
              Mobile 390px
            </span>
            <span className="hidden h-3.5 w-px bg-line sm:block" />
            <span className="inline-flex items-center gap-1.5">
              {theme === "dark" ? (
                <Moon size={13} className="text-lime" />
              ) : (
                <Sun size={13} className="text-lime" />
              )}
              Graphite &amp; light themes
            </span>
          </div>
          <span className="font-mono text-[11px] text-faint">
            Fictional Indian business data · Local prototype state · Zero external transactions
          </span>
        </footer>
      </div>
    </main>
  );
}
