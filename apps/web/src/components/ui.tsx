"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AudioLines, Building2, Check, CheckCheck, ChevronDown, Command, Info, LayoutDashboard, Moon, ShieldCheck, Sun, X } from "lucide-react";
import { cn, compactInr } from "@/lib/utils";
import { useVyavora } from "@/components/vyavora-provider";
import type { BusinessScope, Concept } from "@/types";

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("group flex items-center gap-2.5 select-none", className)}>
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-limefill shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_color-mix(in_srgb,var(--lime)_22%,transparent)] transition-transform duration-200 group-hover:scale-[1.03]">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M2.6 4.2L7.1 16H10.5L15 4.2H11.9L9.1 12.1L6.4 4.2H2.6Z" fill="var(--lime-ink)" />
          <path d="M13.6 4.2L15.9 10.6L18.2 4.2H13.6Z" fill="var(--lime-ink)" opacity=".76" />
        </svg>
      </span>
      {!compact && (
        <span className="display-type text-[19px] font-semibold tracking-[-0.04em] text-ink">
          vyavora<span className="text-lime">.</span>
        </span>
      )}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "icon";
  children: ReactNode;
};

export function Button({ variant = "secondary", size = "md", className, children, ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "focus-ring inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium tracking-[-0.01em] transition-all duration-200 active:scale-[0.985]",
        size === "sm" && "h-8.5 px-3.5 text-[12.5px]",
        size === "md" && "h-10 px-4 text-[13.5px]",
        size === "icon" && "h-9 w-9",
        variant === "primary" &&
          "bg-limefill text-limeink font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_1px_2px_rgba(0,0,0,0.24),0_6px_18px_color-mix(in_srgb,var(--lime)_16%,transparent)] hover:brightness-[1.04]",
        variant === "secondary" &&
          "border border-line bg-surface2 text-ink shadow-[inset_0_1px_0_var(--specular)] hover:border-faint/70 hover:bg-surface3",
        variant === "ghost" &&
          "text-muted hover:bg-surface2/80 hover:text-ink",
        variant === "danger" &&
          "border border-danger/30 bg-danger/10 text-danger shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:bg-danger/16",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label,
  children,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cn(
        "focus-ring inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition-all duration-150 hover:bg-surface2 hover:text-ink active:scale-[0.96]",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = "neutral",
  dot = false,
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "lime" | "green" | "amber" | "red" | "blue";
  dot?: boolean;
  className?: string;
}) {
  const tones = {
    neutral: "border-line bg-surface2/90 text-muted",
    lime: "border-lime/25 bg-lime/[0.11] text-lime",
    green: "border-positive/25 bg-positive/[0.11] text-positive",
    amber: "border-warning/25 bg-warning/[0.11] text-warning",
    red: "border-danger/25 bg-danger/[0.11] text-danger",
    blue: "border-info/25 bg-info/[0.11] text-info",
  };
  const dots = {
    neutral: "bg-muted",
    lime: "bg-limefill",
    green: "bg-positive",
    amber: "bg-warning",
    red: "bg-danger",
    blue: "bg-info",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] font-medium leading-none tracking-[-0.005em]",
        tones[tone],
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", dots[tone])} />}
      {children}
    </span>
  );
}

export function ThemeToggle() {
  const { theme, toggleTheme } = useVyavora();
  return (
    <IconButton
      label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
      onClick={toggleTheme}
    >
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
    </IconButton>
  );
}

export function ConceptSwitcher({
  current,
  compact = false,
}: {
  current: Concept;
  compact?: boolean;
}) {
  const items: { id: Concept; label: string; short: string; href: string; icon: typeof Command }[] = [
    { id: "command", label: "Command Center", short: "Command", href: "/command", icon: LayoutDashboard },
    { id: "agent", label: "Agent Workspace", short: "Workspace", href: "/workspace", icon: Command },
    { id: "voice", label: "Voice Assistant", short: "Voice", href: "/voice", icon: AudioLines },
  ];

  return (
    <nav
      aria-label="Design exploration switcher"
      className="os-well inline-flex items-center gap-0.5 rounded-lg p-1"
    >
      {items.map((item) => {
        const active = item.id === current;
        return (
          <Link
            key={item.id}
            href={item.href}
            className={cn(
              "focus-ring inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-all duration-200",
              active
                ? "bg-surface2 text-ink shadow-[inset_0_1px_0_var(--specular),0_1px_3px_rgba(0,0,0,0.2)]"
                : "text-muted hover:text-ink"
            )}
          >
            <item.icon size={13} className={active ? "text-lime" : "text-faint"} />
            <span>{compact ? item.short : item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-0 backdrop-blur-[4px] sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "os-elevated animate-slide-up max-h-[92vh] w-full overflow-auto rounded-t-2xl sm:rounded-xl",
          width
        )}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-linesoft bg-surface/95 px-5 py-4 backdrop-blur-md">
          <h2 className="display-type text-[15px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
          <IconButton label="Close dialog" onClick={onClose}>
            <X size={17} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

export function BusinessScopeSelector({ align = "left" }: { align?: "left" | "right" }) {
  const {
    businesses,
    activeBusinessId,
    setActiveBusinessId,
    activeBusiness,
    scope,
    setScope,
    selectedBusinessIds,
    setSelectedBusinessIds,
    pushToast,
  } = useVyavora();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const scopeLabel =
    scope === "all"
      ? "All businesses"
      : scope === "selected"
        ? `${selectedBusinessIds.length} businesses selected`
        : activeBusiness.name;

  const scopeSubtitle =
    scope === "current"
      ? activeBusiness.kind
      : scope === "selected"
        ? "Filtered multi-book scope"
        : "Consolidated across 3 books";

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="focus-ring flex h-10 min-w-0 items-center gap-2.5 rounded-lg border border-line bg-surface2/70 px-3 text-left shadow-[inset_0_1px_0_var(--specular)] transition-all duration-150 hover:border-faint/60 hover:bg-surface2"
      >
        <span className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md border border-lime/20 bg-lime/10 text-lime">
          <Building2 size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block max-w-[195px] truncate text-[12.5px] font-medium leading-tight text-ink">
            {scopeLabel}
          </span>
          <span className="mt-0.5 block truncate text-[10.5px] leading-tight text-muted">
            {scopeSubtitle}
          </span>
        </span>
        <ChevronDown
          size={14}
          className={cn("text-muted transition-transform duration-200", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          className={cn(
            "os-elevated animate-slide-up absolute top-[calc(100%+8px)] z-50 w-[356px] max-w-[calc(100vw-24px)] rounded-xl p-2",
            align === "right" ? "right-0" : "left-0"
          )}
        >
          <div className="flex items-center justify-between px-3 pb-1.5 pt-2">
            <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">
              Operating Scope
            </span>
            <Badge tone="lime" className="px-2 py-0.5 text-[10px]">
              Books isolated
            </Badge>
          </div>

          {(["current", "selected", "all"] as BusinessScope[]).map((item) => (
            <button
              key={item}
              onClick={() => setScope(item)}
              className={cn(
                "flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
                scope === item ? "bg-surface2/90" : "hover:bg-surface2/60"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                  scope === item ? "border-lime bg-limefill text-limeink" : "border-line"
                )}
              >
                {scope === item && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
              </span>
              <span className="flex-1">
                <span className="block text-[12.5px] font-medium text-ink">
                  {item === "current"
                    ? "Current business"
                    : item === "selected"
                      ? "Selected businesses"
                      : "All businesses"}
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">
                  {item === "current"
                    ? "Operate inside one isolated accounting book"
                    : item === "selected"
                      ? "Compare metrics across chosen entities"
                      : "Consolidated intelligence across all 3 books"}
                </span>
              </span>
            </button>
          ))}

          {scope === "selected" && (
            <div className="os-well mx-2 my-2 space-y-1 rounded-lg p-2">
              {businesses.map((business) => {
                const checked = selectedBusinessIds.includes(business.id);
                return (
                  <button
                    key={business.id}
                    disabled={checked && selectedBusinessIds.length === 1}
                    onClick={() =>
                      setSelectedBusinessIds(
                        checked
                          ? selectedBusinessIds.filter((id) => id !== business.id)
                          : [...selectedBusinessIds, business.id]
                      )
                    }
                    className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-surface2"
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded border",
                        checked ? "border-lime bg-limefill text-limeink" : "border-line"
                      )}
                    >
                      {checked && <Check size={11} strokeWidth={2.5} />}
                    </span>
                    <span className="flex-1 text-[12.5px] text-ink">{business.name}</span>
                    <span className="font-mono text-[11px] tabular text-muted">
                      {compactInr(business.monthlySales)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="my-2 h-px bg-linesoft" />
          <div className="px-3 pb-1.5 pt-1 font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">
            Active Accounting Book
          </div>
          {businesses.map((business) => {
            const isCurrent = activeBusinessId === business.id;
            return (
              <button
                key={business.id}
                onClick={() => {
                  setActiveBusinessId(business.id);
                  if (scope === "current") setScope("current");
                  setOpen(false);
                  pushToast(`Switched to ${business.name}`, "Its accounting book remains separate.");
                }}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
                  isCurrent ? "bg-lime/[0.08]" : "hover:bg-surface2"
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    isCurrent ? "bg-limefill shadow-[0_0_8px_var(--lime)]" : "bg-line"
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-ink">
                    {business.name}
                  </span>
                  <span className="block text-[11px] text-muted">
                    {business.kind} · {business.location}
                  </span>
                </span>
                {isCurrent && <CheckCheck size={15} className="shrink-0 text-lime" />}
              </button>
            );
          })}

          <div className="mt-2 flex items-start gap-2.5 rounded-lg border border-linesoft bg-surface2/60 p-3 text-[11px] leading-relaxed text-muted">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-lime" />
            <span>
              Consolidated mode combines analytics only. Ledger postings and GST records remain strictly isolated per book.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  detail,
  action,
}: {
  icon?: ReactNode;
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-60 flex-col items-center justify-center px-6 py-12 text-center">
      <div className="os-panel mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl text-muted">
        {icon ?? <Info size={20} />}
      </div>
      <h3 className="display-type text-[15px] font-semibold tracking-[-0.015em] text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted">{detail}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useVyavora();
  return (
    <div className="pointer-events-none fixed bottom-20 right-4 z-[120] flex w-[calc(100%-32px)] max-w-sm flex-col gap-2.5 md:bottom-5 md:right-5">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="os-elevated pointer-events-auto animate-slide-up rounded-xl p-4"
        >
          <div className="flex items-start gap-3">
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
              <p className="text-[13px] font-semibold text-ink">{toast.title}</p>
              {toast.detail && (
                <p className="mt-1 text-[12px] leading-relaxed text-muted">{toast.detail}</p>
              )}
            </div>
            <button
              onClick={() => dismissToast(toast.id)}
              className="rounded-md p-1 text-muted transition-colors hover:bg-surface2 hover:text-ink"
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
