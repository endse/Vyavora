import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AudioLines,
  ChevronDown,
  ChevronRight,
  Keyboard,
  Languages,
  Layers3,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react-native';
import type { VoiceState } from '../native/voice-engine';
import { palette, themed } from '../theme';

export interface VoiceOverlayProps {
  visible: boolean;
  voiceState: VoiceState;
  nativeBacked: boolean;
  businessName: string;
  voiceLanguage: string;
  transcript: string;
  response: string;
  elapsedSec: number;
  onMinimize: () => void;
  onEnd: () => void;
  onCycleVoice: () => void;
  onQuickPrompt: (prompt: string) => void;
  onOpenBusiness: () => void;
  onOpenLanguage: () => void;
  onOpenSession: () => void;
}

const PROMPTS = [
  'What needs my attention?',
  'Who owes more than ₹5,000?',
  'Review supplier bills',
  'How did we do this month?',
];

const WAVE_HEIGHTS = [10, 18, 28, 16, 34, 22, 40, 26, 18, 32, 24, 14, 28, 38, 20, 12, 26, 34, 16, 10];

export function VoiceOverlay({
  visible,
  voiceState,
  nativeBacked,
  businessName,
  voiceLanguage,
  transcript,
  response,
  elapsedSec,
  onMinimize,
  onEnd,
  onCycleVoice,
  onQuickPrompt,
  onOpenBusiness,
  onOpenLanguage,
  onOpenSession,
}: VoiceOverlayProps): ReactElement {
  const [muted, setMuted] = useState(false);
  const [fullDuplex, setFullDuplex] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [input, setInput] = useState('');

  const pulse = useRef(new Animated.Value(0)).current;
  const active = voiceState === 'LISTENING' || voiceState === 'SPEAKING';

  useEffect(() => {
    if (!visible) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [visible, pulse]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.42, 0.08] });

  const formatElapsed = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const submit = () => {
    const clean = input.trim();
    if (!clean) return;
    onQuickPrompt(clean);
    setInput('');
    setComposerOpen(false);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onMinimize}>
      <View style={styles.root}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable style={styles.iconBtn} onPress={onMinimize} accessibilityLabel="Minimize voice session">
            <ChevronDown size={24} color={palette.text} />
          </Pressable>
          <Pressable style={styles.bizBtn} onPress={onOpenBusiness}>
            <View style={styles.bizDot} />
            <Text style={styles.bizText} numberOfLines={1}>
              {businessName}
            </Text>
            <ChevronDown size={14} color={palette.muted} />
          </Pressable>
          <Pressable style={styles.iconBtn} onPress={onOpenSession} accessibilityLabel="Voice session controls">
            <Layers3 size={20} color={palette.text} />
          </Pressable>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody}>
          {/* Status Pills */}
          <View style={styles.badgeRow}>
            <View style={[styles.badge, active && !muted ? styles.badgeGreen : styles.badgeNeutral]}>
              <View style={[styles.badgeDot, { backgroundColor: active && !muted ? palette.green : palette.amber }]} />
              <Text style={[styles.badgeText, active && !muted ? styles.textGreen : styles.textMuted]}>
                {muted ? 'Muted' : voiceState}
              </Text>
            </View>
            <View style={styles.badgeLime}>
              <AudioLines size={11} color={palette.lime} />
              <Text style={styles.textLime}>
                {fullDuplex ? 'Full-duplex' : 'Push-to-talk'} · {nativeBacked ? 'Kotlin' : 'JS'}
              </Text>
            </View>
          </View>

          <Text style={styles.statusCopy}>
            {muted
              ? 'Microphone muted · session preserved'
              : active
                ? 'Listening · tap the orb to test barge-in'
                : 'Tap the orb to start acoustic turn'}
          </Text>

          {/* Animated Orb */}
          <Pressable style={styles.orbWrap} onPress={onCycleVoice}>
            <Animated.View
              style={[
                styles.orbRing,
                {
                  transform: [{ scale: ringScale }],
                  opacity: muted ? 0.12 : ringOpacity,
                },
              ]}
            />
            <View style={[styles.orbOuter, muted && styles.orbOuterMuted]}>
              <View style={[styles.orbInner, muted && styles.orbInnerMuted]}>
                {active && !muted ? (
                  <AudioLines size={34} color={palette.limeInk} />
                ) : muted ? (
                  <MicOff size={32} color={palette.amber} />
                ) : (
                  <Mic size={34} color={palette.limeInk} />
                )}
              </View>
            </View>
          </Pressable>

          {/* Waveform */}
          <View style={styles.waveRow}>
            {WAVE_HEIGHTS.map((h, i) => (
              <View
                key={i}
                style={[
                  styles.waveBar,
                  {
                    height: muted ? 4 : active ? h : Math.max(6, Math.round(h * 0.35)),
                    backgroundColor: muted ? palette.line : active ? palette.lime : palette.faint,
                  },
                ]}
              />
            ))}
          </View>

          {/* Live Transcription Card */}
          <View style={styles.transcriptCard}>
            <View style={styles.transcriptHead}>
              <View style={styles.transcriptHeadLeft}>
                <View style={[styles.liveDot, { backgroundColor: active ? palette.lime : palette.line }]} />
                <Text style={styles.monoCap}>LIVE TRANSCRIPTION</Text>
              </View>
              <Text style={styles.timer}>{formatElapsed(elapsedSec)}</Text>
            </View>

            <View style={styles.msgRow}>
              <View style={styles.youAvatar}>
                <Text style={styles.youAvatarText}>YOU</Text>
              </View>
              <View style={styles.youBubble}>
                <Text style={styles.msgText}>
                  {transcript || 'Ask about sales, stock, receivables, or choose a prompt below…'}
                </Text>
              </View>
            </View>

            {Boolean(response) && (
              <View style={styles.msgRow}>
                <View style={styles.aiAvatar}>
                  <Sparkles size={13} color={palette.lime} />
                </View>
                <View style={styles.aiBubble}>
                  <Text style={styles.msgText}>{response}</Text>
                </View>
              </View>
            )}
          </View>

          {/* Quick Prompt Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promptScroll}>
            {PROMPTS.map((p) => (
              <Pressable key={p} style={styles.promptChip} onPress={() => onQuickPrompt(p)}>
                <Text style={styles.promptText}>{p}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* Background Session Row */}
          <Pressable style={styles.metaRow} onPress={onOpenSession}>
            <Layers3 size={18} color={palette.lime} />
            <View style={styles.metaCopy}>
              <Text style={styles.metaTitle}>Background session controls</Text>
              <Text style={styles.metaSub}>Minimize to dock · preserve transcript context</Text>
            </View>
            <ChevronRight size={17} color={palette.faint} />
          </Pressable>

          {/* Language Row */}
          <View style={styles.langRow}>
            <View style={styles.langLeft}>
              <Languages size={17} color={palette.lime} />
              <Text style={styles.langText}>{voiceLanguage}</Text>
            </View>
            <Pressable onPress={onOpenLanguage} style={styles.changeBtn}>
              <Text style={styles.changeText}>Change</Text>
            </Pressable>
          </View>
        </ScrollView>

        {/* Bottom Duplex Control Deck */}
        <View style={styles.deck}>
          {composerOpen && (
            <View style={styles.composer}>
              <TextInput
                autoFocus
                style={styles.composerInput}
                value={input}
                onChangeText={setInput}
                onSubmitEditing={submit}
                placeholder="Type a business question (English / Hinglish)…"
                placeholderTextColor={palette.faint}
                returnKeyType="send"
              />
              <Pressable
                style={[styles.sendBtn, !input.trim() && styles.sendBtnDisabled]}
                disabled={!input.trim()}
                onPress={submit}
              >
                <Send size={17} color={palette.limeInk} />
              </Pressable>
            </View>
          )}

          <View style={styles.deckRow}>
            <Pressable
              style={[styles.deckBtn, muted && styles.deckBtnWarn]}
              onPress={() => setMuted((m) => !m)}
            >
              {muted ? <MicOff size={19} color={palette.amber} /> : <Mic size={19} color={palette.text} />}
              <Text style={[styles.deckLabel, muted && { color: palette.amber }]}>
                {muted ? 'Unmute' : 'Mute'}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.deckBtn, composerOpen && styles.deckBtnLime]}
              onPress={() => setComposerOpen((o) => !o)}
            >
              <Keyboard size={19} color={composerOpen ? palette.lime : palette.text} />
              <Text style={[styles.deckLabel, composerOpen && { color: palette.lime }]}>Keyboard</Text>
            </Pressable>

            <Pressable
              style={[styles.deckBtn, fullDuplex && styles.deckBtnLime]}
              onPress={() => setFullDuplex((d) => !d)}
            >
              <AudioLines size={19} color={fullDuplex ? palette.lime : palette.muted} />
              <Text style={[styles.deckLabel, fullDuplex && { color: palette.lime }]}>
                {fullDuplex ? 'Duplex on' : 'Push-talk'}
              </Text>
            </Pressable>

            <Pressable style={[styles.deckBtn, styles.deckBtnDanger]} onPress={onEnd}>
              <Square size={16} color={palette.red} fill={palette.red} />
              <Text style={[styles.deckLabel, { color: palette.red }]}>End</Text>
            </Pressable>
          </View>

          <View style={styles.privacyRow}>
            <ShieldCheck size={12} color={palette.green} />
            <Text style={styles.privacyText}>
              Live assistant queries read-only PostgreSQL 17 · INR only
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) + 8 : 14,
    paddingBottom: 8,
  },
  iconBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bizBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 8,
    height: 44,
  },
  bizDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.green },
  bizText: { color: palette.text, fontSize: 13, fontWeight: '600', maxWidth: 200 },
  scroll: { flex: 1 },
  scrollBody: { paddingHorizontal: 18, paddingBottom: 20, alignItems: 'center' },
  badgeRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeGreen: { backgroundColor: palette.greenSoft, borderColor: 'rgba(74,222,128,0.3)' },
  badgeNeutral: { backgroundColor: palette.surface2, borderColor: palette.line },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  textGreen: { color: palette.green },
  textMuted: { color: palette.muted },
  badgeLime: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
  },
  textLime: { color: palette.lime, fontSize: 11, fontWeight: '600' },
  statusCopy: { color: palette.muted, fontSize: 13, marginTop: 12, textAlign: 'center' },
  orbWrap: {
    width: 156,
    height: 156,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 14,
  },
  orbRing: {
    position: 'absolute',
    width: 148,
    height: 148,
    borderRadius: 74,
    backgroundColor: palette.limeFill,
  },
  orbOuter: {
    width: 118,
    height: 118,
    borderRadius: 59,
    backgroundColor: palette.limeSoft,
    borderWidth: 1.5,
    borderColor: palette.limeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbOuterMuted: { backgroundColor: palette.amberSoft, borderColor: palette.amberBorder },
  orbInner: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: palette.limeFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbInnerMuted: { backgroundColor: palette.surface2 },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 44,
    marginBottom: 14,
  },
  waveBar: { width: 3, borderRadius: 2 },
  transcriptCard: {
    width: '100%',
    backgroundColor: palette.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 16,
    gap: 12,
  },
  transcriptHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  transcriptHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  monoCap: { color: palette.muted, fontSize: 10, fontWeight: '600', letterSpacing: 1 },
  timer: { color: palette.faint, fontSize: 10.5, fontVariant: ['tabular-nums'] },
  msgRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  youAvatar: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  youAvatarText: { color: palette.muted, fontSize: 8.5, fontWeight: '700' },
  youBubble: {
    flex: 1,
    backgroundColor: palette.surface2,
    borderRadius: 16,
    borderTopLeftRadius: 6,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  aiAvatar: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiBubble: {
    flex: 1,
    backgroundColor: palette.aiSurface,
    borderRadius: 16,
    borderTopLeftRadius: 6,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  msgText: { color: palette.text, fontSize: 13.5, lineHeight: 20 },
  promptScroll: { gap: 8, paddingVertical: 14 },
  promptChip: {
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.line,
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  promptText: { color: palette.muted, fontSize: 12.5, fontWeight: '500' },
  metaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  metaCopy: { flex: 1 },
  metaTitle: { color: palette.text, fontSize: 13, fontWeight: '600' },
  metaSub: { color: palette.muted, fontSize: 11, marginTop: 2 },
  langRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingHorizontal: 15,
    paddingVertical: 10,
    marginTop: 10,
  },
  langLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  langText: { color: palette.muted, fontSize: 12.5 },
  changeBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  changeText: { color: palette.lime, fontSize: 12.5, fontWeight: '600' },
  deck: {
    borderTopWidth: 1,
    borderTopColor: palette.lineSoft,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'android' ? 18 : 24,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.line,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 10,
  },
  composerInput: { flex: 1, color: palette.text, fontSize: 14, height: 42 },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.limeFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.4 },
  deckRow: { flexDirection: 'row', gap: 8 },
  deckBtn: {
    flex: 1,
    height: 54,
    borderRadius: 16,
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  deckBtnLime: { backgroundColor: palette.limeSoft, borderColor: palette.limeBorder },
  deckBtnWarn: { backgroundColor: palette.amberSoft, borderColor: palette.amberBorder },
  deckBtnDanger: { backgroundColor: palette.redSoft, borderColor: palette.redBorder },
  deckLabel: { color: palette.text, fontSize: 11, fontWeight: '600' },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
  },
  privacyText: { color: palette.faint, fontSize: 10.5 },
}));
