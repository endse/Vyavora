# 08 — Native Android and Real-Time Voice Specification

## 1. Product requirement

Native Android is a first-class Vyavora client. It must support normal business operations and a voice-first interface with streaming speech, interruption, optional background conversation and optional system-assistant/wake-word integration where Android/device policy allows.

## 2. Android technology

- React Native with Expo Prebuild (custom development builds) sharing TypeScript schemas and domain contracts from `@vyavora/contracts`.
- Native Kotlin Expo Modules for OS- and latency-critical surfaces:
  - `vyavora-voice-engine`: Android audio APIs for capture/playback, AEC/NS/VAD, state machine, and device capability checks.
  - `vyavora-offline-store`: encrypted local SQLite/Room queue for offline records and WorkManager-backed deferrable sync.
  - `vyavora-biometrics`: `BiometricPrompt`/device credential integration for step-up authentication.
- Navigation and lifecycle-aware state holders wired through Expo/React Native shell with native foreground service support only for user-visible ongoing microphone sessions where permitted.
- Native notification, widget, quick-settings tile and shortcuts exposed through Android native integration.
- A separate `VoiceInteractionService` integration only if approved/implemented as default system assistant.

## 3. Android modules (proposed)

- `app-shell`: application lifecycle, navigation and deep links.
- `design-system`: tokens, Compose primitives and accessibility.
- `auth`: sign-in, MFA, session and business switch.
- `business-core`: API/domain client models.
- `workspace`: AG-UI client/state and native component registry.
- `voice-engine`: audio capture/playback, VAD, AEC/NS, barge-in and session coordinator.
- `voice-service`: active conversation foreground service and notification controls.
- `wakeword`: local detection and optional VoiceInteractionService integration.
- `offline-store`: encrypted local queue and sync engine.
- `camera-docs`: image capture/upload and local preprocessing.
- `observability`: privacy-filtered logs and metrics.

## 4. Two voice invocation modes

### 4.1 Explicit active conversation (MVP priority)
- User opens app and taps/starts voice.
- App starts an active audio session while foregrounded.
- If the user backgrounds/locks the device, the app may continue only using a compliant microphone foreground service with visible persistent notification and user stop control.
- OS/device restrictions, call interruptions and audio-route changes must be handled.
- Stop/mute control always available.

### 4.2 Optional system assistant/hotword (later, capability-gated)
- User may select Vyavora as default assistant where supported.
- A lightweight local hotword detector may be implemented using appropriate Android voice-interaction APIs.
- Default phrase “Hey Vyavora”; custom phrase only if model supports reliable training/detection.
- The selected `VoiceInteractionService` must remain lightweight; heavy UI/agent session is separate.
- If user does not select Vyavora as system assistant, app widget, launcher shortcut, quick-settings tile and in-app mic remain fallback invocation methods.
- Do not promise universal OEM/lock-screen availability.

## 5. Full-duplex voice pipeline

```mermaid
flowchart LR
  MIC[Microphone] --> PRE[Audio preprocessing\nAEC / noise suppression / VAD]
  PRE --> MEDIA[Real-time audio transport]
  MEDIA --> ASR[Streaming ASR]
  ASR --> ORCH[Agent coordinator / local LLM]
  ORCH --> TTS[Streaming TTS]
  TTS --> MEDIA
  MEDIA --> OUT[Audio playback]
  OUT --> AEC[Reference signal to AEC]
  AEC -. echo cancellation .-> PRE
  ASR --> TRANSCRIPT[Partial + final transcript]
  ORCH --> AGUI[AG-UI message/tool/activity events]
```

### Device responsibilities
- Capture/playback, audio route, hardware AEC where supported, VAD/endpointing support, playback cancellation and privacy UI.
- Detect local wake word when feature enabled.

### Server responsibilities (initial self-hosted design)
- Streaming ASR, language detection, text normalization.
- Agent orchestration/LLM and tool generation.
- Streaming TTS and multilingual voices where licensed/validated.
- Store opt-in audio/transcripts only under defined retention/consent policy.

## 6. Media transport decision

**Open engineering spike:** evaluate WebRTC vs secure binary WebSocket.

Criteria:
- Full-duplex low-latency audio.
- Mobile network handoff and reconnect.
- Server-side media processing integration.
- Echo/reference handling and audio frame support.
- Authentication and short-lived session credentials.
- Backpressure and interruption/cancel semantics.
- Self-hosting and deployment burden.
- Background service compatibility.

AG-UI remains separate and carries text, task and workspace events. Do not push continuous PCM frames through AG-UI HTTP/SSE.

## 7. Barge-in and turn handling

- User speech onset during TTS stops/cancels current playback quickly.
- Agent generation/tool action must be cancellation-aware; already committed domain transaction is not undone by audio interruption.
- Distinguish barge-in from echo/false-positive activation using AEC and VAD.
- Streaming transcripts show interim text and final segments.
- User may hide live transcript, inspect/edit recognized text before submit when safe.
- A transcript edit after execution cannot rewrite original command/result; corrections create a new audited action.

## 8. Language plan

Target business languages: English, Hindi, Haryanvi, Punjabi, Gujarati, Marathi and Bengali. This is a target, not a quality guarantee. Each language/dialect needs:
- Test corpus of real shop/supplier speech with consent.
- WER/CER and entity/amount/quantity accuracy.
- Code-switching accuracy.
- Product/brand/trade vocabulary evaluation.
- Streaming first-partial and finalization latency.
- Native speaker listening/quality review for TTS.

Research note: currently reviewed Piper voice list surfaced some Hindi, Gujarati, Marathi and Bengali variants but did not confirm suitable Haryanvi or Punjabi voices. The design must keep TTS provider/model adapter replaceable; validate model/voice licence and quality before selecting. Do not claim all seven languages are production-quality until they pass acceptance.

## 9. Voice state machine

`STANDBY → WAKE_DETECTED/SESSION_STARTING → LISTENING → PROCESSING → SPEAKING → LISTENING`

Other transitions: `MUTED`, `PAUSED`, `RECONNECTING`, `ERROR`, `ENDED`. Inactivity policy: initial 20 seconds, adaptively up to 60 seconds, user configurable; do not time out during active speech, tool execution requiring a response or pending confirmation.

## 10. Privacy and security

- Wake detection local; no continuous cloud audio streaming while idle.
- Clear permission/active microphone indicators.
- Active session persistent notification and stop control.
- Lock-screen sensitive values redacted by default.
- Headphone/private audio output option.
- Voice is not identity proof; sensitive actions require biometric/device credential and approval policy.
- Audio recording/transcription for supplier calls (future) only after required notice/consent and applicable provider/regulatory approval.
- Raw voice storage retention separate from transcript and agent audit metadata.

## 11. Offline fallback

- Wake-word may work locally if enabled and supported.
- Basic local commands only if a tested lightweight model is installed.
- Queue eligible requests with stable IDs and show Pending; no false success.
- On reconnect, revalidate business scope and current record versions.
- Payment/payout/provider operations require online verification.

## 12. Android compatibility and policy

- Capability-based support across supported Android versions/devices.
- Background microphone use must follow current Android foreground-service and while-in-use restrictions.
- Default-assistant/hotword use requires user choice and proper VoiceInteractionService integration.
- Google Play submission must declare correct foreground-service type/use and comply with current policy.
- Android 17 changes specifically require a fresh compatibility review for background audio interactions; do not assume older OS behaviour remains valid.

## 13. Performance measurement

Measure on low-, mid- and high-end devices and real cellular/Wi-Fi conditions:
- wake detection precision/recall and false wake/hour.
- time to first ASR partial, end-of-turn and first TTS audio.
- barge-in stop latency.
- round-trip reconnect time.
- battery per active session and standby.
- memory/thermal impact.
- WER/entity accuracy per language.

Targets are set after prototype benchmarks, not guessed from another product's latency.
