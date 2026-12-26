"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import {
  AudioLines,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  LoaderCircle,
  Mic,
  Paperclip,
  Send,
  Sparkles,
  Square,
  UserRound,
  X,
} from "lucide-react";
import { Badge, Button, IconButton } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Activity, ChatMessage } from "@/types";

export type VoiceState = "idle" | "listening" | "processing" | "speaking" | "interrupted";

export function AgentActivityTimeline({
  activities,
  defaultExpanded = false,
}: {
  activities: Activity[];
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const doneCount = activities.filter((item) => item.status === "done").length;

  return (
    <div className="os-well overflow-hidden rounded-xl">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-surface2/40"
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute h-full w-full animate-ping rounded-full bg-limefill opacity-35" />
          <span className="relative h-2 w-2 rounded-full bg-limefill" />
        </span>
        <span className="flex-1 text-[12px] font-medium text-ink">Execution trace</span>
        <span className="rounded bg-surface2 px-1.5 py-0.5 font-mono text-[10.5px] tabular text-muted">
          {doneCount}/{activities.length} steps
        </span>
        {expanded ? (
          <ChevronUp size={14} className="text-muted" />
        ) : (
          <ChevronDown size={14} className="text-muted" />
        )}
      </button>

      {expanded && (
        <div className="animate-slide-up border-t border-linesoft px-3.5 py-3.5">
          {activities.map((activity, index) => (
            <div key={activity.id} className="relative flex gap-3 pb-4 last:pb-0">
              {index < activities.length - 1 && (
                <span className="absolute bottom-0 left-[9.5px] top-5 w-px bg-line" />
              )}
              <span
                className={cn(
                  "relative z-10 mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border bg-surface",
                  activity.status === "done"
                    ? "border-positive/35 text-positive"
                    : activity.status === "active"
                      ? "border-lime/45 text-lime shadow-[0_0_10px_color-mix(in_srgb,var(--lime)_25%,transparent)]"
                      : "border-line text-faint"
                )}
              >
                {activity.status === "done" ? (
                  <Check size={11} strokeWidth={2.4} />
                ) : activity.status === "active" ? (
                  <LoaderCircle size={11} className="animate-spin-slow" />
                ) : (
                  <Circle size={7} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p
                    className={cn(
                      "text-[12px] font-medium leading-snug",
                      activity.status === "waiting" ? "text-muted" : "text-ink"
                    )}
                  >
                    {activity.title}
                  </p>
                  <span className="shrink-0 font-mono text-[10px] tabular text-faint">
                    {activity.time}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">{activity.detail}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AgentComposer({
  onSubmit,
  onVoice,
  onAttach,
  busy = false,
  onStop,
  placeholder = "Ask Vyavora to inspect, draft, or explain…",
  autoFocus = false,
}: {
  onSubmit: (message: string) => void;
  onVoice?: () => void;
  onAttach?: (fileName: string, file?: File) => void;
  busy?: boolean;
  onStop?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState("");
  const [attachment, setAttachment] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const submit = () => {
    const message = value.trim();
    if (!message || busy) return;
    onSubmit(attachment ? `${message}\n[Attached: ${attachment}]` : message);
    setValue("");
    setAttachment(null);
  };

  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const fileChosen = (file?: File) => {
    if (file) {
      setAttachment(file.name);
      onAttach?.(file.name, file);
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface2/85 p-2 shadow-[inset_0_1px_0_var(--specular),0_4px_16px_rgba(0,0,0,0.16)] transition-all duration-200 focus-within:border-lime/55 focus-within:shadow-[inset_0_1px_0_var(--specular),0_0_0_3px_color-mix(in_srgb,var(--lime)_10%,transparent)]">
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        onChange={(event) => fileChosen(event.target.files?.[0])}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => fileChosen(event.target.files?.[0])}
      />

      {attachment && (
        <div className="os-well mb-2 flex items-center gap-2 rounded-lg px-3 py-2">
          <Paperclip size={13} className="text-lime" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink">
            {attachment}
          </span>
          <button
            onClick={() => setAttachment(null)}
            aria-label="Remove attachment"
            className="rounded p-0.5 text-faint transition-colors hover:text-ink"
          >
            <X size={13} />
          </button>
        </div>
      )}

      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={keyDown}
        autoFocus={autoFocus}
        rows={2}
        placeholder={placeholder}
        className="max-h-32 min-h-[48px] w-full resize-none bg-transparent px-2.5 py-1.5 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint"
      />

      <div className="flex items-center gap-1 border-t border-linesoft px-1 pt-2">
        <IconButton
          label="Attach a file"
          className="h-8 w-8"
          onClick={() => fileRef.current?.click()}
        >
          <Paperclip size={15} />
        </IconButton>
        <IconButton
          label="Use camera"
          className="h-8 w-8"
          onClick={() => cameraRef.current?.click()}
        >
          <Camera size={15} />
        </IconButton>
        <span className="mx-1.5 hidden items-center gap-1 text-[11px] text-faint sm:inline-flex">
          <kbd className="os-kbd">↵</kbd>
          <span>send</span>
        </span>
        <div className="flex-1" />
        {busy && onStop ? (
          <IconButton
            label="Stop agent"
            onClick={onStop}
            className="h-8 w-8 border border-danger/25 bg-danger/10 text-danger hover:bg-danger/20"
          >
            <Square size={12} fill="currentColor" />
          </IconButton>
        ) : (
          <IconButton
            label="Start voice conversation"
            onClick={onVoice}
            className="h-8 w-8 hover:text-lime"
          >
            <Mic size={16} />
          </IconButton>
        )}
        <Button
          size="icon"
          variant="primary"
          className="ml-1 h-8 w-8 rounded-lg"
          disabled={!value.trim() || busy}
          onClick={submit}
          aria-label="Send message"
        >
          {busy ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Send size={14} />}
        </Button>
      </div>
    </div>
  );
}

export function ChatBubble({ message }: { message: ChatMessage }) {
  const owner = message.role === "owner";
  return (
    <div className={cn("animate-os-enter flex gap-2.5", owner && "flex-row-reverse")}>
      <span
        className={cn(
          "mt-0.5 flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md border",
          owner
            ? "border-line bg-surface2 text-muted"
            : "border-lime/25 bg-lime/12 text-lime shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
        )}
      >
        {owner ? <UserRound size={12} /> : <Sparkles size={12} />}
      </span>
      <div className={cn("max-w-[87%]", owner && "text-right")}>
        <div
          className={cn(
            "inline-block rounded-xl px-3.5 py-2.5 text-left text-[12.5px] leading-[1.62]",
            owner
              ? "rounded-tr-sm border border-line bg-surface3 text-ink shadow-[inset_0_1px_0_var(--specular)]"
              : "os-well rounded-tl-sm text-ink/90"
          )}
        >
          {message.text.split("\n").map((line, index) => (
            <p
              key={index}
              className={cn(
                index > 0 && "mt-1.5",
                line.startsWith("[Attached:") && "font-mono text-[11px] text-lime"
              )}
            >
              {line}
            </p>
          ))}
        </div>
        <p className="mt-1 px-1 font-mono text-[10px] text-faint">
          {owner ? "You" : "Vyavora"} · {message.time}
        </p>
      </div>
    </div>
  );
}

export function SpecialistAgent({
  name,
  task,
  status = "working",
}: {
  name: string;
  task: string;
  status?: "working" | "done" | "waiting";
}) {
  return (
    <div className="os-well flex items-center gap-3 rounded-xl px-3.5 py-2.5">
      <span
        className={cn(
          "flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg border",
          status === "done"
            ? "border-positive/25 bg-positive/10 text-positive"
            : status === "waiting"
              ? "border-line bg-surface2 text-faint"
              : "border-info/25 bg-info/10 text-info"
        )}
      >
        {status === "done" ? (
          <CheckCircle2 size={14} />
        ) : status === "waiting" ? (
          <Bot size={14} />
        ) : (
          <LoaderCircle size={14} className="animate-spin-slow" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-ink">{name}</p>
        <p className="mt-0.5 truncate text-[11px] text-muted">{task}</p>
      </div>
      <Badge tone={status === "done" ? "green" : status === "waiting" ? "neutral" : "blue"}>
        {status === "done" ? "Done" : status === "waiting" ? "Queued" : "Active"}
      </Badge>
    </div>
  );
}

export function VoiceOrb({
  state,
  onClick,
  size = "large",
}: {
  state: VoiceState;
  onClick?: () => void;
  size?: "large" | "small";
}) {
  const active = state === "listening" || state === "speaking";
  const label =
    state === "listening"
      ? "Listening — tap to interrupt"
      : state === "processing"
        ? "Processing request"
        : state === "speaking"
          ? "Vyavora is speaking — tap to interrupt"
          : state === "interrupted"
            ? "Interrupted — tap to resume"
            : "Start voice conversation";

  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={cn(
        "focus-ring group relative flex items-center justify-center rounded-full",
        size === "large" ? "h-48 w-48 sm:h-56 sm:w-56" : "h-16 w-16"
      )}
    >
      <span
        className={cn(
          "pointer-events-none absolute inset-1 rounded-full border border-linesoft transition-opacity duration-500",
          active ? "opacity-100" : "opacity-60"
        )}
      />
      {active && (
        <>
          <span className="voice-ring absolute inset-0 rounded-full border border-lime/45 bg-lime/[0.05]" />
          <span className="voice-ring absolute inset-4 rounded-full border border-lime/30 [animation-delay:.55s]" />
          {size === "large" && (
            <span className="voice-ring absolute -inset-4 rounded-full border border-lime/15 [animation-delay:1.1s]" />
          )}
        </>
      )}
      <span
        className={cn(
          "relative flex items-center justify-center rounded-full border transition-all duration-500 group-hover:scale-[1.03] group-active:scale-[0.97]",
          size === "large" ? "h-34 w-34 sm:h-38 sm:w-38" : "h-12 w-12",
          state === "processing"
            ? "border-info/45 bg-info/12 text-info shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_40px_color-mix(in_srgb,var(--blue)_15%,transparent)]"
            : state === "interrupted"
              ? "border-warning/45 bg-warning/12 text-warning shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
              : active
                ? "border-lime bg-limefill text-limeink shadow-[inset_0_2px_3px_rgba(255,255,255,0.45),0_12px_48px_color-mix(in_srgb,var(--lime)_24%,transparent)]"
                : "border-line bg-surface2 text-lime shadow-[inset_0_1px_0_var(--specular),var(--shadow-panel)]"
        )}
      >
        {state === "processing" ? (
          <LoaderCircle size={size === "large" ? 38 : 19} className="animate-spin-slow" />
        ) : state === "speaking" ? (
          <AudioLines size={size === "large" ? 40 : 20} />
        ) : state === "interrupted" ? (
          <Square size={size === "large" ? 28 : 15} />
        ) : (
          <Mic size={size === "large" ? 38 : 19} />
        )}
      </span>
    </button>
  );
}

export function VoiceWaveform({
  state,
  bars = 36,
}: {
  state: VoiceState;
  bars?: number;
}) {
  const active = state === "listening" || state === "speaking";
  const mid = (bars - 1) / 2;

  return (
    <div
      className="flex h-12 items-center justify-center gap-[3.5px]"
      aria-label={`${state} audio waveform`}
    >
      {Array.from({ length: bars }).map((_, index) => {
        const dist = Math.abs(index - mid) / Math.max(1, mid);
        const envelope = Math.max(0.25, 1 - dist * 0.72);
        const rawHeight = Math.round((8 + ((index * 19) % 28)) * envelope);
        return (
          <span
            key={index}
            className={cn(
              "w-[3px] rounded-full transition-all duration-300",
              active
                ? "wave-bar bg-limefill"
                : state === "processing"
                  ? "animate-pulse-soft bg-info"
                  : "bg-line"
            )}
            style={{
              height: active ? Math.max(6, rawHeight) : Math.max(4, Math.round(rawHeight * 0.28)),
              animationDelay: `${index * 42}ms`,
              animationDuration: `${680 + (index % 5) * 95}ms`,
            }}
          />
        );
      })}
    </div>
  );
}
