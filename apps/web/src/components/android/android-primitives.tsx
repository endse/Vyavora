"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function AndroidSheet({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  maxHeight = "88%",
  zClass = "z-[90]",
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxHeight?: string;
  zClass?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startY = useRef(0);
  const delta = useRef(0);
  const draggingRef = useRef(false);
  const sheetRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    const focusTimer = window.setTimeout(() => sheetRef.current?.focus(), 40);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const startDrag = (clientY: number) => {
    startY.current = clientY;
    delta.current = 0;
    draggingRef.current = true;
    setDragging(true);
    setOffset(0);
  };

  const moveDrag = (clientY: number) => {
    if (!draggingRef.current) return;
    delta.current = Math.max(0, clientY - startY.current);
    setOffset(delta.current);
  };

  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    const sheetHeight = sheetRef.current?.offsetHeight ?? 600;
    if (delta.current > Math.min(140, sheetHeight * 0.22)) onClose();
    setOffset(0);
    delta.current = 0;
  };

  return createPortal(
    <div className={cn("absolute inset-0", zClass)} role="presentation">
      <button
        aria-label="Dismiss bottom sheet"
        tabIndex={-1}
        className="absolute inset-0 h-full w-full bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? "Android bottom sheet"}
        tabIndex={-1}
        className="android-sheet-enter absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-[28px] border-t border-line bg-surface shadow-[0_-24px_70px_rgba(0,0,0,0.48)] outline-none"
        style={{
          maxHeight,
          transform: `translateY(${offset}px)`,
          transition: dragging ? "none" : "transform 240ms cubic-bezier(0.16,1,0.3,1)",
          paddingBottom: "max(env(safe-area-inset-bottom), 0px)",
        }}
      >
        <div
          className="flex h-7 shrink-0 cursor-grab touch-none select-none items-start justify-center pt-2.5 active:cursor-grabbing"
          role="separator"
          aria-label="Drag down to dismiss sheet"
          aria-orientation="horizontal"
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            startDrag(event.clientY);
          }}
          onPointerMove={(event) => moveDrag(event.clientY)}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <span
            className={cn(
              "h-1.5 rounded-full transition-all",
              dragging ? "w-16 bg-limefill" : "w-10 bg-surface3"
            )}
          />
        </div>

        {(title || eyebrow) && (
          <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-1">
            <div className="min-w-0">
              {eyebrow && (
                <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-lime">
                  {eyebrow}
                </p>
              )}
              {title && (
                <h2 className="display-type mt-1 text-[18px] font-semibold tracking-[-0.025em] text-ink">
                  {title}
                </h2>
              )}
            </div>
            <button
              onClick={onClose}
              aria-label="Close sheet"
              className="android-touch android-press -mr-2 -mt-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface2 text-muted"
            >
              <X size={19} />
            </button>
          </div>
        )}

        <div className="android-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-linesoft bg-surface px-5 py-3 pb-[max(env(safe-area-inset-bottom),12px)]">
            {footer}
          </div>
        )}
      </section>
    </div>,
    document.getElementById("vyavora-android-device") ?? document.body
  );
}

export function AndroidButton({
  children,
  variant = "secondary",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  return (
    <button
      className={cn(
        "android-touch android-press flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold tracking-[-0.01em] transition-colors disabled:opacity-45",
        variant === "primary" &&
          "bg-limefill text-limeink shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_6px_18px_color-mix(in_srgb,var(--lime)_16%,transparent)]",
        variant === "secondary" &&
          "border border-line bg-surface2 text-ink shadow-[inset_0_1px_0_var(--specular)]",
        variant === "ghost" && "bg-transparent text-muted hover:bg-surface2 hover:text-ink",
        variant === "danger" && "border border-danger/30 bg-danger/10 text-danger",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function AndroidIconButton({
  label,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      aria-label={label}
      className={cn(
        "android-touch android-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ink transition-colors active:bg-surface2",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function AndroidSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "android-touch flex h-12 w-[60px] shrink-0 items-center rounded-full px-1 transition-colors",
        checked ? "bg-limefill" : "bg-surface3"
      )}
    >
      <span
        className={cn(
          "h-7 w-7 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.25)] transition-transform duration-200",
          checked ? "translate-x-6" : "translate-x-0"
        )}
      />
    </button>
  );
}

export function AndroidSectionTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="display-type text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[12px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
