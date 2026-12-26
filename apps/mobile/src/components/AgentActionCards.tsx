import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  decideAgentActionMobile,
  listAgentActionsMobile,
  type MobileAgentAction,
  type MobileSession,
} from '../api/mobile-store';
import { palette, themed } from '../theme';

/** Actions the assistant prepared. Every detail is on the card before it can be approved. */
export function AgentActionCards({
  apiBaseUrl,
  session,
  onChanged,
}: {
  apiBaseUrl: string;
  session: MobileSession;
  onChanged: () => void;
}): ReactElement | null {
  const [actions, setActions] = useState<MobileAgentAction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      listAgentActionsMobile(apiBaseUrl, session)
        .then((res) => setActions(res.actions.filter((a) => a.status === 'PENDING_APPROVAL')))
        .catch(() => setActions([])),
    [apiBaseUrl, session],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const decide = (action: MobileAgentAction, decision: 'approve' | 'reject') => {
    setBusy(true);
    setError(null);
    void decideAgentActionMobile(apiBaseUrl, session, action, decision)
      .then(onChanged)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .then(load)
      .finally(() => setBusy(false));
  };

  if (actions.length === 0 && !error) return null;
  return (
    <View>
      {error && <Text style={styles.error}>{error}</Text>}
      {actions.map((action) => (
        <View key={action.id} style={styles.card}>
          <Text style={styles.title}>{action.preview.title}</Text>
          {action.preview.rows.map((row, index) => (
            <View key={index} style={styles.row}>
              <Text style={styles.label}>{row.label}</Text>
              <Text style={styles.value}>{row.value}</Text>
            </View>
          ))}
          {action.preview.warnings.map((warning) => (
            <Text key={warning} style={styles.warning}>{warning}</Text>
          ))}
          {action.needsSecondApprover && (
            <Text style={styles.warning}>Above the approval limit: another member may have to approve it.</Text>
          )}
          <View style={styles.row}>
            <Pressable disabled={busy} onPress={() => decide(action, 'reject')} style={styles.button}>
              <Text style={styles.label}>Reject</Text>
            </Pressable>
            <Pressable disabled={busy} onPress={() => decide(action, 'approve')} style={[styles.button, styles.primary]}>
              <Text style={styles.primaryText}>Approve</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { borderWidth: 1, borderColor: palette.muted, borderRadius: 16, padding: 14, marginBottom: 12 },
  title: { color: palette.text, fontSize: 15, fontWeight: '700', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 6 },
  label: { color: palette.muted, fontSize: 12 },
  value: { color: palette.text, fontSize: 12, flexShrink: 1, textAlign: 'right' },
  warning: { color: palette.amber, fontSize: 11, marginTop: 8 },
  error: { color: palette.red, fontSize: 12, marginBottom: 8 },
  button: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: palette.muted },
  primary: { backgroundColor: palette.limeFill, borderColor: palette.limeFill },
  primaryText: { color: '#10140a', fontSize: 13, fontWeight: '700' },
}));
