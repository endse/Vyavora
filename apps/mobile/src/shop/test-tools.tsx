import { useEffect, useState, type ReactElement } from 'react';
import { Text } from 'react-native';
import { fetchApiHealth, runLiveApiSmokeFlow } from '../api/live-e2e-flow';
import { PHASE2_ACTION_COUNT, runLivePhase2CommerceFlow } from '../api/phase2-e2e-flow';
import { getRuntimeBridges } from '../native/runtime-bridges';
import { Btn, Card, Notice, styles as ui } from './ui';
import { errorText, useShop } from './use-shop';

/** Buttons for scripts/android-e2e.mjs. The shop's app leaves them out. */
export function TestTools(): ReactElement {
  const { apiBaseUrl, businessId } = useShop();
  const [bridges] = useState(getRuntimeBridges);
  const [health, setHealth] = useState('API: CHECKING...');
  const [device, setDevice] = useState('Detecting...');
  const [voice, setVoice] = useState(`Voice: ${bridges.voiceEngine.getState()}`);
  const [pending, setPending] = useState(() => bridges.offlineStore.listPending().length);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Array<{ ok: boolean; text: string }>>([]);

  useEffect(() => {
    fetchApiHealth(apiBaseUrl)
      .then((h) => setHealth(`API: ${h.status.toUpperCase()} | DB: ${h.db.toUpperCase()} | REDIS: ${h.redis.toUpperCase()}`))
      .catch((e: unknown) => setHealth(`API: ERROR (${errorText(e)})`));
    void bridges.biometrics.isAvailable().then((info) => setDevice(`${info.deviceModel ?? '?'} • Android ${info.androidVersion ?? '?'} • Biometrics: ${info.available ? 'READY' : info.reason}`));
  }, [apiBaseUrl, bridges]);

  const testVoice = () => {
    const engine = bridges.voiceEngine;
    try {
      if (['ERROR', 'ENDED'].includes(engine.getState())) engine.transition('RESET');
      if (engine.getState() === 'STANDBY') {
        engine.transition('WAKE');
        engine.transition('SESSION_START');
      }
      engine.transition('SPEECH_END');
      engine.transition('RESPONSE_START');
      setVoice(`Voice: ${engine.transition('BARGE_IN')} (${bridges.nativeBacked ? 'Kotlin OK' : 'JS OK'})`);
    } catch (e) {
      setVoice(`Voice Error: ${errorText(e)}`);
    }
  };
  const queueOffline = () => {
    const seq = pending + 1;
    bridges.offlineStore.enqueue({
      commandId: `cmd-offline-${seq}`,
      idempotencyKey: `idem-offline-${seq}`,
      deviceSequence: seq,
      businessId,
      commandType: 'JOURNAL_DRAFT',
      payload: { totalPaise: 118000, currency: 'INR' },
    });
    setPending(bridges.offlineStore.listPending().length);
  };
  const run = async (name: string, test: () => Promise<string>) => {
    setRunning(true);
    try {
      const text = await test();
      setResults((all) => [...all, { ok: true, text: `${name} PASS: ${text}` }]);
    } catch (e) {
      setResults((all) => [...all, { ok: false, text: `${name} FAIL: ${errorText(e)}` }]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <Card title={`Bridge: ${bridges.nativeBacked ? 'KOTLIN NATIVE' : 'JS FALLBACK'}`}>
        <Text style={ui.muted} testID="api-health-status">{health}</Text>
        <Text style={ui.muted} testID="device-info">{device}</Text>
        <Text style={ui.muted} testID="voice-state">{voice}</Text>
        <Text style={ui.muted} testID="offline-pending-count">Pending Offline: {pending}</Text>
        <Btn label="Test Voice Kotlin" accessibilityLabel="btn-test-voice" onPress={testVoice} />
        <Btn label="Queue Offline Kotlin" accessibilityLabel="btn-queue-offline" onPress={queueOffline} />
      </Card>
      <Btn
        label={running ? 'Running…' : 'Run Live Phase 1 E2E'}
        accessibilityLabel="btn-run-e2e"
        disabled={running}
        onPress={() => void run('E2E', async () => {
          const r = await runLiveApiSmokeFlow(apiBaseUrl);
          return `CoA=${r.coaCount} | ${r.entryNumber} | TB Balanced ${r.totalDebitsPaise}p (${r.elapsedMs}ms)`;
        })}
      />
      <Btn
        label={running ? 'Running…' : `Run Live Phase 2 E2E (${PHASE2_ACTION_COUNT} Actions)`}
        accessibilityLabel="btn-run-phase2-e2e"
        disabled={running}
        onPress={() => void run('PHASE 2', async () => {
          const r = await runLivePhase2CommerceFlow(apiBaseUrl);
          return `${r.passedActions}/${r.totalActions} | GRNI=${r.grniBalancePaise}p | GL1200=${r.inventoryGlPaise}p=${r.finalValuationPaise}p | TB=OK | BS=OK (${r.elapsedMs}ms)`;
        })}
      />
      {results.map((r, i) => <Notice key={i} look={r.ok ? 'good' : 'problem'}>{r.text}</Notice>)}
    </>
  );
}
