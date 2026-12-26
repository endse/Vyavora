"use client";

import { useState } from "react";
import {
  AudioLines,
  Captions,
  ChevronDown,
  Languages,
  Layers3,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { VoiceOrb, VoiceWaveform } from "@/components/agent-components";
import { AndroidButton, AndroidIconButton } from "@/components/android/android-primitives";
import type { AndroidSheetRequest, AndroidVoicePhase, AndroidVoiceSession } from "@/components/android/types";
import { Badge } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { cn } from "@/lib/utils";

const prompts = [
  "What needs my attention?",
  "Who owes more than ₹5,000?",
  "Review this supplier invoice",
  "How did we do this month?",
];

export function AndroidVoice({
  voice,
  onPhaseChange,
  onMutedChange,
  onFullDuplexChange,
  onMinimize,
  onEnd,
  onAsk,
  onStreamTranscript,
  onOpenSheet,
}: {
  voice: AndroidVoiceSession;
  onPhaseChange: (phase: AndroidVoicePhase) => void;
  onMutedChange: (muted: boolean) => void;
  onFullDuplexChange: (fullDuplex: boolean) => void;
  onMinimize: () => void;
  onEnd: () => void;
  onAsk: (prompt: string) => void;
  onStreamTranscript: () => void;
  onOpenSheet: (request: AndroidSheetRequest) => void;
}) {
  const { activeBusiness, isConsolidated, scopedBusinesses } = useVyavora();
  const [composerOpen, setComposerOpen] = useState(false);
  const [input, setInput] = useState("");

  const active = voice.phase === "listening" || voice.phase === "speaking";
  const status =
    voice.muted
      ? "Input visualization muted · no audio captured"
      : voice.phase === "listening"
        ? voice.fullDuplex
          ? "Listening visualization · tap the orb to interrupt"
          : "Push-to-talk visualization · tap the orb to stop"
        : voice.phase === "processing"
          ? "Understanding your business request"
          : voice.phase === "speaking"
            ? "Response playback visualization · interrupt anytime"
            : voice.phase === "interrupted"
              ? "Interrupted · your turn"
              : "Input idle · tap the orb to start visualization";

  const toggleOrb = () => {
    if (voice.phase === "listening" && !voice.fullDuplex) {
      onPhaseChange("idle");
      return;
    }
    if (active || voice.phase === "processing") onPhaseChange("interrupted");
    else {
      onMutedChange(false);
      onPhaseChange("listening");
    }
  };

  const submit = () => {
    if (!input.trim()) return;
    onAsk(input.trim());
    setInput("");
    setComposerOpen(false);
  };

  return (
    <div className="absolute inset-0 z-50 flex flex-col overflow-hidden bg-canvas">
      <div className="pointer-events-none absolute inset-0 dot-grid opacity-40 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_76%)]" />
      <div
        className="pointer-events-none absolute left-1/2 top-32 h-72 w-72 -translate-x-1/2 rounded-full opacity-60 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, color-mix(in srgb, var(--lime) 18%, transparent) 0%, transparent 70%)",
        }}
      />

      <header className="relative z-10 flex h-17 shrink-0 items-center gap-1 px-2">
        <AndroidIconButton label="Minimize voice session" onClick={onMinimize}>
          <ChevronDown size={24} />
        </AndroidIconButton>
        <button
          onClick={() => onOpenSheet({ type: "business" })}
          className="android-press flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl px-2"
        >
          <span className="h-2 w-2 rounded-full bg-positive" />
          <span className="truncate text-[12.5px] font-medium text-ink">
            {isConsolidated ? `${scopedBusinesses.length} business scope` : activeBusiness.name}
          </span>
          <ChevronDown size={14} className="text-muted" />
        </button>
        <AndroidIconButton label="Voice session settings" onClick={() => onOpenSheet({ type: "session" })}>
          <Layers3 size={21} />
        </AndroidIconButton>
      </header>

      <div className="android-scroll relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
        <div className="flex flex-col items-center pt-1">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Badge tone={active ? "green" : voice.phase === "interrupted" ? "amber" : "neutral"} dot>
              {voice.phase === "listening"
                ? "Listening"
                : voice.phase === "processing"
                  ? "Processing"
                  : voice.phase === "speaking"
                    ? "Speaking"
                    : voice.phase === "interrupted"
                      ? "Your turn"
                      : "Docked"}
            </Badge>
            <Badge tone="lime">
              <AudioLines size={10} />
              {voice.fullDuplex ? "Full-duplex UI" : "Push-to-talk UI"}
            </Badge>
          </div>

          <p className="mt-3 text-center text-[13px] font-medium text-muted">{status}</p>

          <div className="my-2 scale-[0.86] sm:scale-95">
            <VoiceOrb state={voice.muted ? "interrupted" : voice.phase} onClick={toggleOrb} />
          </div>

          <VoiceWaveform state={voice.muted ? "idle" : voice.phase} bars={32} />

          <section className="mt-4 w-full rounded-3xl border border-linesoft bg-surface/90 p-4 shadow-[inset_0_1px_0_var(--specular)] backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  {voice.phase === "listening" && (
                    <span className="absolute h-full w-full animate-ping rounded-full bg-limefill opacity-35" />
                  )}
                  <span className={cn("relative h-2 w-2 rounded-full", voice.phase === "listening" ? "bg-limefill" : "bg-line")} />
                </span>
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
                  Live transcription · simulated
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={onStreamTranscript}
                  className="android-touch android-press flex items-center gap-1.5 rounded-xl px-2 text-[11px] font-semibold text-lime"
                >
                  <Captions size={15} />
                  Preview stream
                </button>
                <Badge tone="neutral" className="hidden font-mono text-[9.5px] min-[390px]:inline-flex">
                  {Math.floor(voice.elapsed / 60).toString().padStart(2, "0")}:{(voice.elapsed % 60).toString().padStart(2, "0")}
                </Badge>
              </div>
            </div>

            <div className="mt-3 space-y-3">
              <div className="flex gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-surface2 font-mono text-[9px] font-semibold text-muted">
                  YOU
                </span>
                <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-linesoft bg-surface2/60 px-3.5 py-2.5">
                  <p aria-live="polite" className="text-[14px] leading-[1.55] text-ink">
                    {voice.transcript || "Choose “Preview stream” or a prompt below…"}
                  </p>
                </div>
              </div>

              {voice.response && (
                <div className="flex gap-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-lime/25 bg-lime/12 text-lime">
                    <Sparkles size={13} />
                  </span>
                  <div className="ai-surface min-w-0 flex-1 rounded-2xl rounded-tl-md px-3.5 py-2.5">
                    <p className="text-[13.5px] leading-[1.6] text-ink/90">{voice.response}</p>
                  </div>
                </div>
              )}

              {voice.phase === "speaking" && (
                <button
                  onClick={() => onPhaseChange("interrupted")}
                  className="android-touch android-press ml-9 flex items-center gap-2 rounded-xl border border-warning/25 bg-warning/[0.07] px-3 text-[11.5px] font-semibold text-warning"
                >
                  <Square size={12} fill="currentColor" />
                  Stop response
                </button>
              )}

              {voice.phase === "processing" && (
                <div className="flex items-center gap-2 pl-9 text-[12px] text-muted">
                  <span className="flex gap-1">
                    <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-limefill" />
                    <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-limefill [animation-delay:.2s]" />
                    <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-limefill [animation-delay:.4s]" />
                  </span>
                  Consulting scoped business components…
                </div>
              )}
            </div>
          </section>

          <div className="no-scrollbar -mx-5 mt-4 flex w-[calc(100%+40px)] gap-2 overflow-x-auto px-5 py-1">
            {prompts.map((prompt) => (
              <button
                key={prompt}
                onClick={() => onAsk(prompt)}
                className="android-press min-h-11 shrink-0 rounded-full border border-line bg-surface px-4 text-[12.5px] font-medium text-muted"
              >
                {prompt}
              </button>
            ))}
          </div>

          <button
            onClick={() => onOpenSheet({ type: "session" })}
            className="android-press mt-3 flex min-h-12 w-full items-center gap-3 rounded-2xl border border-linesoft bg-surface2/45 px-4 text-left"
          >
            <Layers3 size={19} className="text-lime" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-ink">Background session controls</span>
              <span className="mt-0.5 block text-[11px] text-muted">Minimize to dock · preserve transcript context</span>
            </span>
            <ChevronDown size={17} className="-rotate-90 text-faint" />
          </button>

          <div className="mt-3 flex w-full items-center justify-between rounded-2xl border border-linesoft px-4 py-2.5">
            <div className="flex items-center gap-2 text-[12px] text-muted">
              <Languages size={17} className="text-lime" />
              {voice.language}
            </div>
            <button
              onClick={() => onOpenSheet({ type: "language" })}
              className="android-touch android-press flex items-center rounded-xl px-2 text-[12px] font-medium text-lime"
            >
              Change
            </button>
          </div>
        </div>
      </div>

      <div className="relative z-10 shrink-0 border-t border-linesoft bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-md">
        {composerOpen && (
          <div className="mb-3 flex items-center gap-2 rounded-2xl border border-line bg-surface2 p-2">
            <input
              autoFocus
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submit();
              }}
              placeholder="Type a follow-up…"
              className="h-11 min-w-0 flex-1 bg-transparent px-2 text-[14px] text-ink outline-none placeholder:text-faint"
            />
            <button
              onClick={submit}
              disabled={!input.trim()}
              aria-label="Send message"
              className="android-touch android-press flex h-11 w-11 items-center justify-center rounded-full bg-limefill text-limeink disabled:opacity-40"
            >
              <Send size={18} />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            onClick={() => onMutedChange(!voice.muted)}
            className={cn(
              "android-touch android-press flex h-13 flex-1 flex-col items-center justify-center rounded-2xl border text-[11px] font-medium",
              voice.muted ? "border-warning/30 bg-warning/10 text-warning" : "border-linesoft bg-surface2 text-ink"
            )}
          >
            {voice.muted ? <MicOff size={20} /> : <Mic size={20} />}
            <span className="mt-0.5">{voice.muted ? "Unmute" : "Mute"}</span>
          </button>

          <button
            onClick={() => setComposerOpen(!composerOpen)}
            className="android-touch android-press flex h-13 flex-1 flex-col items-center justify-center rounded-2xl border border-linesoft bg-surface2 text-[11px] font-medium text-ink"
          >
            <span className="font-mono text-[16px] leading-5">⌨</span>
            Keyboard
          </button>

          <button
            onClick={() => onFullDuplexChange(!voice.fullDuplex)}
            className={cn(
              "android-touch android-press flex h-13 flex-1 flex-col items-center justify-center rounded-2xl border text-[11px] font-medium",
              voice.fullDuplex ? "border-lime/30 bg-lime/10 text-lime" : "border-linesoft bg-surface2 text-muted"
            )}
          >
            <AudioLines size={20} />
            <span className="mt-0.5">{voice.fullDuplex ? "Duplex on" : "Push-talk"}</span>
          </button>

          <button
            onClick={onEnd}
            className="android-touch android-press flex h-13 flex-1 flex-col items-center justify-center rounded-2xl border border-danger/30 bg-danger/10 text-[11px] font-medium text-danger"
          >
            <Square size={17} fill="currentColor" />
            <span className="mt-0.5">End</span>
          </button>
        </div>

        <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[10px] text-faint">
          <ShieldCheck size={12} className="text-positive" />
          Visual simulation · no Android microphone permission or wake word
        </div>
      </div>
    </div>
  );
}
