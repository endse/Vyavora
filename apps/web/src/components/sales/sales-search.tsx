"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronRight, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface SearchComboboxProps<T> {
  label: string;
  hint: string;
  placeholder: string;
  items: T[];
  value: T | null;
  onChange: (value: T | null) => void;
  getId: (item: T) => string;
  getPrimary: (item: T) => string;
  getSecondary: (item: T) => string;
  getMeta?: (item: T) => ReactNode;
  matches: (item: T, query: string) => boolean;
  emptyMessage: string;
  disabled?: boolean;
  disabledReason?: string;
  inputClassName?: string;
}

export function SearchCombobox<T>({
  label,
  hint,
  placeholder,
  items,
  value,
  onChange,
  getId,
  getPrimary,
  getSecondary,
  getMeta,
  matches,
  emptyMessage,
  disabled = false,
  disabledReason,
  inputClassName,
}: SearchComboboxProps<T>) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = query.trim()
    ? items.filter((item) => matches(item, query)).slice(0, 7)
    : [];
  const showResults = open && query.trim().length > 0 && !value && !disabled;

  const select = (item: T) => {
    onChange(item);
    setQuery("");
    setOpen(false);
    setActiveIndex(0);
  };

  const clearSelection = () => {
    onChange(null);
    setQuery("");
    setOpen(false);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (query.trim()) setOpen(true);
      setActiveIndex((current) => Math.min(current + 1, Math.max(0, results.length - 1)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter" && showResults && results[activeIndex]) {
      event.preventDefault();
      select(results[activeIndex]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <label className="block text-[12px] font-semibold text-ink">{label}</label>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{hint}</p>
        </div>
        {value && <span className="mt-0.5 rounded bg-positive/10 px-2 py-1 font-mono text-[10px] text-positive">Selected</span>}
      </div>

      {value ? (
        <div className="flex min-h-14 items-center gap-3 rounded-2xl border border-lime/30 bg-lime/[0.06] p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lime/15 text-lime">
            <Check size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-semibold text-ink">{getPrimary(value)}</p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{getSecondary(value)}</p>
            {getMeta && <div className="mt-1 text-[11px] text-muted">{getMeta(value)}</div>}
          </div>
          <button
            type="button"
            onClick={clearSelection}
            className="android-touch flex h-11 min-w-11 items-center justify-center gap-1 rounded-xl px-2 text-[11.5px] font-semibold text-lime hover:bg-lime/10"
          >
            Change
            <X size={13} />
          </button>
        </div>
      ) : (
        <>
          <div
            className={cn(
              "flex h-12 items-center gap-2.5 rounded-2xl border bg-canvas px-3.5 transition-colors focus-within:border-lime/60",
              disabled ? "border-linesoft opacity-55" : "border-line"
            )}
          >
            <Search size={17} className="shrink-0 text-faint" />
            <input
              ref={inputRef}
              value={query}
              disabled={disabled}
              onChange={(event) => {
                setQuery(event.target.value);
                setOpen(true);
                setActiveIndex(0);
              }}
              onFocus={() => {
                if (query.trim()) setOpen(true);
              }}
              onKeyDown={onKeyDown}
              placeholder={disabled && disabledReason ? disabledReason : placeholder}
              role="combobox"
              aria-label={label}
              aria-haspopup="listbox"
              aria-expanded={showResults}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                showResults && results[activeIndex]
                  ? `${listId}-${getId(results[activeIndex])}`
                  : undefined
              }
              className={cn(
                "h-full min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-faint",
                inputClassName
              )}
            />
            {query && (
              <button
                type="button"
                aria-label={`Clear ${label} search`}
                onClick={() => {
                  setQuery("");
                  setOpen(false);
                  inputRef.current?.focus();
                }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-faint hover:bg-surface2 hover:text-ink"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {showResults && (
            <div
              id={listId}
              role="listbox"
              aria-label={`${label} search results`}
              className="os-elevated animate-slide-up mt-2 max-h-72 overflow-y-auto rounded-2xl p-1.5"
            >
              {results.map((item, index) => (
                <button
                  id={`${listId}-${getId(item)}`}
                  key={getId(item)}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(item)}
                  className={cn(
                    "flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                    index === activeIndex ? "bg-lime/[0.09]" : "hover:bg-surface2"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-ink">
                      {getPrimary(item)}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-muted">
                      {getSecondary(item)}
                    </span>
                  </span>
                  {getMeta && <span className="shrink-0 text-right text-[11px] text-muted">{getMeta(item)}</span>}
                  <ChevronRight size={14} className={index === activeIndex ? "text-lime" : "text-faint"} />
                </button>
              ))}
              {results.length === 0 && (
                <div className="px-4 py-5 text-center">
                  <p className="text-[12.5px] font-medium text-ink">No matches found</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{emptyMessage}</p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
