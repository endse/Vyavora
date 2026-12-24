import type { ReactElement } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { VoiceState } from '../native/voice-engine';
import { palette } from '../theme';

export interface VoiceOverlayProps {
  visible: boolean;
  voiceState: VoiceState;
  nativeBacked: boolean;
  transcript: string;
  response: string;
  onClose: () => void;
  onCycleVoice: () => void;
  onQuickPrompt: (prompt: string) => void;
}

export function VoiceOverlay({
  visible,
  voiceState,
  nativeBacked,
  transcript,
  response,
  onClose,
  onCycleVoice,
  onQuickPrompt,
}: VoiceOverlayProps): ReactElement {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Vyavora Voice</Text>
              <Text style={styles.subtitle}>
                {nativeBacked ? 'Kotlin Full-Duplex Engine' : 'JS State Machine'} • {voiceState}
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Done</Text>
            </Pressable>
          </View>

          <Pressable style={styles.orbWrap} onPress={onCycleVoice}>
            <View style={styles.orbOuter}>
              <View style={styles.orbInner}>
                <Text style={styles.orbLabel}>{voiceState === 'LISTENING' ? 'LIVE' : 'MIC'}</Text>
              </View>
            </View>
            <Text style={styles.hint}>Tap orb to test Kotlin barge-in cycle</Text>
          </Pressable>

          <View style={styles.bubble}>
            <Text style={styles.bubbleRole}>YOU</Text>
            <Text style={styles.bubbleText}>{transcript || 'Ask about sales, stock, receivables, or approvals...'}</Text>
          </View>

          <View style={[styles.bubble, styles.bubbleAgent]}>
            <Text style={styles.bubbleRoleAgent}>VYAVORA</Text>
            <Text style={styles.bubbleText}>
              {response || 'Ready. Every action validates through NestJS + PostgreSQL RLS before posting.'}
            </Text>
          </View>

          <View style={styles.promptRow}>
            {["Today's sales", 'Stock value', 'Pending approvals'].map((p) => (
              <Pressable key={p} style={styles.promptChip} onPress={() => onQuickPrompt(p)}>
                <Text style={styles.promptChipText}>{p}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: palette.bgSubtle,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.line,
    padding: 20,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: palette.text, fontSize: 20, fontWeight: '700' },
  subtitle: { color: palette.lime, fontSize: 12, marginTop: 2 },
  closeBtn: {
    backgroundColor: palette.surface2,
    borderColor: palette.line,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  closeText: { color: palette.text, fontWeight: '600', fontSize: 12 },
  orbWrap: { alignItems: 'center', paddingVertical: 14 },
  orbOuter: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: palette.limeSoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.lime,
  },
  orbInner: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: palette.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbLabel: { color: palette.limeInk, fontWeight: '800', fontSize: 16 },
  hint: { color: palette.muted, fontSize: 11, marginTop: 10 },
  bubble: {
    backgroundColor: palette.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    gap: 4,
  },
  bubbleAgent: { borderColor: palette.lime },
  bubbleRole: { color: palette.muted, fontSize: 10, fontWeight: '700' },
  bubbleRoleAgent: { color: palette.lime, fontSize: 10, fontWeight: '700' },
  bubbleText: { color: palette.text, fontSize: 13 },
  promptRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  promptChip: {
    backgroundColor: palette.surface2,
    borderColor: palette.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  promptChipText: { color: palette.text, fontSize: 12, fontWeight: '600' },
});
