import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  fetchApiHealth,
  runLiveApiSmokeFlow,
  type HealthSnapshot,
  type LiveE2eResult,
} from './api/live-e2e-flow';
import {
  getRuntimeBridges,
  type ExtendedBiometricsAvailability,
} from './native/runtime-bridges';
import type { VoiceState } from './native/voice-engine';

const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:3000';

export interface MobileAppShellProps {
  apiBaseUrl?: string;
}

export function App({
  apiBaseUrl = DEFAULT_API_BASE_URL,
}: MobileAppShellProps = {}): ReactElement {
  const bridges = useMemo(() => getRuntimeBridges(), []);

  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [bioInfo, setBioInfo] = useState<ExtendedBiometricsAvailability | null>(null);

  const [voiceState, setVoiceState] = useState<VoiceState>(() => bridges.voiceEngine.getState());
  const [voiceLabel, setVoiceLabel] = useState<string>(() => `Voice: ${bridges.voiceEngine.getState()}`);
  const [pendingCount, setPendingCount] = useState<number>(() => bridges.offlineStore.listPending().length);

  const [e2eRunning, setE2eRunning] = useState<boolean>(false);
  const [e2eResult, setE2eResult] = useState<LiveE2eResult | null>(null);
  const [e2eError, setE2eError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchApiHealth(apiBaseUrl)
      .then((snap) => {
        if (active) {
          setHealth(snap);
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setHealthError(err instanceof Error ? err.message : String(err));
        }
      });

    void bridges.biometrics.isAvailable().then((info) => {
      if (active) {
        setBioInfo(info);
      }
    });

    return () => {
      active = false;
    };
  }, [apiBaseUrl, bridges]);

  const handleTestVoice = () => {
    try {
      // Cycle full canonical voice path including barge-in on Kotlin VoiceStateMachine
      let state = bridges.voiceEngine.getState();
      if (state === 'ERROR' || state === 'ENDED') {
        state = bridges.voiceEngine.transition('RESET');
      }
      if (state === 'STANDBY') {
        bridges.voiceEngine.transition('WAKE');
        bridges.voiceEngine.transition('SESSION_START');
      }
      bridges.voiceEngine.transition('SPEECH_END');
      bridges.voiceEngine.transition('RESPONSE_START');
      const finalState = bridges.voiceEngine.transition('BARGE_IN');
      setVoiceState(finalState);
      setVoiceLabel(
        `Voice: ${finalState} (${bridges.nativeBacked ? 'Kotlin OK' : 'JS OK'})`,
      );
    } catch (err) {
      setVoiceLabel(`Voice Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleQueueOffline = () => {
    const seq = pendingCount + 1;
    bridges.offlineStore.enqueue({
      commandId: `cmd-offline-${seq}`,
      idempotencyKey: `idem-offline-${seq}`,
      deviceSequence: seq,
      businessId: '11111111-1111-4111-8111-111111111111',
      commandType: 'JOURNAL_DRAFT',
      payload: { totalPaise: 118000, currency: 'INR' },
    });
    setPendingCount(bridges.offlineStore.listPending().length);
  };

  const handleRunLiveE2e = async () => {
    setE2eRunning(true);
    setE2eError(null);
    setE2eResult(null);
    try {
      const result = await runLiveApiSmokeFlow(apiBaseUrl);
      setE2eResult(result);
    } catch (err) {
      setE2eError(err instanceof Error ? err.message : String(err));
    } finally {
      setE2eRunning(false);
    }
  };

  const apiBadgeText = health
    ? `API: ${health.status.toUpperCase()} | DB: ${health.db.toUpperCase()} | REDIS: ${health.redis.toUpperCase()}`
    : healthError
      ? `API: ERROR (${healthError})`
      : 'API: CHECKING...';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title} testID="vyavora-title">
            Vyavora Mobile
          </Text>
          <View style={styles.currencyPill}>
            <Text style={styles.currencyText}>INR Only</Text>
          </View>
        </View>

        <Text style={styles.subtitle}>
          Phase 1 • Expo Prebuild + Native Kotlin Modules
        </Text>

        <View
          style={[
            styles.statusPill,
            health?.status === 'ok' ? styles.statusOk : healthError ? styles.statusErr : styles.statusPending,
          ]}
        >
          <Text style={styles.statusText} testID="api-health-status">
            {apiBadgeText}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Native Kotlin Modules</Text>
          <Text style={styles.rowText} testID="bridge-mode">
            Bridge: {bridges.nativeBacked ? 'KOTLIN NATIVE' : 'JS FALLBACK'}
          </Text>
          <Text style={styles.rowText} testID="device-info">
            Device: {bioInfo?.deviceModel ?? 'Detecting...'} • Android{' '}
            {bioInfo?.androidVersion ?? '?'}
          </Text>
          <Text style={styles.rowText} testID="biometrics-status">
            Biometrics: {bioInfo?.available ? 'READY' : (bioInfo?.reason ?? 'CHECKING')}
          </Text>
          <Text style={styles.highlightText} testID="voice-state">
            {voiceLabel}
          </Text>
          <Text style={styles.rowMuted} testID="offline-pending-count">
            Pending Offline: {pendingCount} (PENDING)
          </Text>

          <View style={styles.buttonRow}>
            <Pressable
              accessibilityLabel="btn-test-voice"
              testID="btn-test-voice"
              style={styles.secondaryButton}
              onPress={handleTestVoice}
            >
              <Text style={styles.secondaryButtonText}>Test Voice Kotlin</Text>
            </Pressable>

            <Pressable
              accessibilityLabel="btn-queue-offline"
              testID="btn-queue-offline"
              style={styles.secondaryButton}
              onPress={handleQueueOffline}
            >
              <Text style={styles.secondaryButtonText}>Queue Offline Kotlin</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Live Phase 1 Accounting E2E</Text>
          <Text style={styles.rowMuted}>Target: {apiBaseUrl}</Text>
          <Text style={styles.rowMuted}>
            Health → Register → Business → CoA(21) → Journal(₹1,180) → Balanced TB
          </Text>

          <Pressable
            accessibilityLabel="btn-run-e2e"
            testID="btn-run-e2e"
            style={[styles.primaryButton, e2eRunning && styles.buttonDisabled]}
            onPress={() => {
              void handleRunLiveE2e();
            }}
            disabled={e2eRunning}
          >
            <Text style={styles.primaryButtonText}>
              {e2eRunning ? 'Running E2E...' : 'Run Live Phase 1 E2E'}
            </Text>
          </Pressable>

          {e2eResult && (
            <View style={styles.resultBoxOk}>
              <Text style={styles.resultTextOk} testID="e2e-result">
                {`E2E PASS: CoA=${e2eResult.coaCount} | ${e2eResult.entryNumber} | TB Balanced ${e2eResult.totalDebitsPaise}p (${e2eResult.elapsedMs}ms)`}
              </Text>
            </View>
          )}

          {e2eError && (
            <View style={styles.resultBoxErr}>
              <Text style={styles.resultTextErr} testID="e2e-error">
                {`E2E FAIL: ${e2eError}`}
              </Text>
            </View>
          )}
        </View>

        <Text style={styles.footerText}>
          Current voice state: {voiceState} • Strictly non-authoritative offline queue
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#15191D',
  },
  container: {
    padding: 20,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  title: {
    color: '#F3F6F8',
    fontSize: 26,
    fontWeight: '700',
  },
  subtitle: {
    color: '#9AA4AE',
    fontSize: 13,
    marginTop: -8,
  },
  currencyPill: {
    backgroundColor: '#222830',
    borderColor: '#A3E635',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  currencyText: {
    color: '#A3E635',
    fontSize: 12,
    fontWeight: '700',
  },
  statusPill: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  statusOk: {
    backgroundColor: '#1B2A18',
    borderColor: '#A3E635',
  },
  statusErr: {
    backgroundColor: '#2F1919',
    borderColor: '#EF4444',
  },
  statusPending: {
    backgroundColor: '#1E242B',
    borderColor: '#3A444F',
  },
  statusText: {
    color: '#F3F6F8',
    fontSize: 12,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#1C2228',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2C343D',
    padding: 16,
    gap: 8,
  },
  cardTitle: {
    color: '#F3F6F8',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  rowText: {
    color: '#DCE3EA',
    fontSize: 13,
  },
  highlightText: {
    color: '#A3E635',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
  },
  rowMuted: {
    color: '#9AA4AE',
    fontSize: 12,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#262F38',
    borderColor: '#41505F',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#F3F6F8',
    fontSize: 12,
    fontWeight: '600',
  },
  primaryButton: {
    backgroundColor: '#A3E635',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  primaryButtonText: {
    color: '#111518',
    fontSize: 14,
    fontWeight: '700',
  },
  resultBoxOk: {
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#1B2A18',
    borderWidth: 1,
    borderColor: '#A3E635',
  },
  resultTextOk: {
    color: '#C7F574',
    fontSize: 12,
    fontWeight: '600',
  },
  resultBoxErr: {
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#2F1919',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  resultTextErr: {
    color: '#FCA5A5',
    fontSize: 12,
  },
  footerText: {
    color: '#6C7680',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
  },
});
