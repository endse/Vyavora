import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar as RNStatusBar,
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
  approveQuickStocktake,
  askMobileAssistant,
  bootstrapLiveMobileStore,
  createQuickCustomer,
  createQuickExpense,
  createQuickGrn,
  createQuickSale,
  fetchMobileSnapshot,
  loginLiveMobileStore,
  updateMobilePreferences,
  type MobileSession,
  type MobileSnapshot,
} from './api/mobile-store';
import {
  PHASE2_ACTION_COUNT,
  runLivePhase2CommerceFlow,
  type Phase2ActionResult,
  type Phase2E2eResult,
} from './api/phase2-e2e-flow';
import { ActionSheetModal, type QuickSheetKind } from './components/ActionSheetModal';
import { ModuleSheets, type ModuleSheetKind } from './components/ModuleSheets';
import { VoiceOverlay } from './components/VoiceOverlay';
import {
  getRuntimeBridges,
  type ExtendedBiometricsAvailability,
} from './native/runtime-bridges';
import type { VoiceState } from './native/voice-engine';
import { compactInrFromPaise, formatInrFromPaise, palette } from './theme';

const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:3000';

type AndroidTab = 'home' | 'insights' | 'approvals' | 'more';
type DashboardMode = 'priority' | 'performance' | 'operations';

export interface MobileAppShellProps {
  apiBaseUrl?: string;
}

export function App({
  apiBaseUrl = DEFAULT_API_BASE_URL,
}: MobileAppShellProps = {}): ReactElement {
  const bridges = useMemo(() => getRuntimeBridges(), []);

  const [tab, setTab] = useState<AndroidTab>('home');
  const [mode, setMode] = useState<DashboardMode>('priority');
  const [sheetKind, setSheetKind] = useState<QuickSheetKind>(null);
  const [moduleSheet, setModuleSheet] = useState<ModuleSheetKind>(null);
  const [moduleSheetSelectedId, setModuleSheetSelectedId] = useState<string | null>(null);
  const [voiceLanguage, setVoiceLanguage] = useState<string>('English (India)');
  const [sheetBusy, setSheetBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [bioInfo, setBioInfo] = useState<ExtendedBiometricsAvailability | null>(null);

  const [session, setSession] = useState<MobileSession | null>(null);
  const [snapshot, setSnapshot] = useState<MobileSnapshot | null>(null);
  const [storeLoading, setStoreLoading] = useState(false);

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>(() => bridges.voiceEngine.getState());
  const [voiceLabel, setVoiceLabel] = useState<string>(() => `Voice: ${bridges.voiceEngine.getState()}`);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceResponse, setVoiceResponse] = useState('');
  const [pendingCount, setPendingCount] = useState<number>(() => bridges.offlineStore.listPending().length);

  const [e2eRunning, setE2eRunning] = useState(false);
  const [e2eResult, setE2eResult] = useState<LiveE2eResult | null>(null);
  const [e2eError, setE2eError] = useState<string | null>(null);

  const [p2Running, setP2Running] = useState(false);
  const [p2Actions, setP2Actions] = useState<Phase2ActionResult[]>([]);
  const [p2Result, setP2Result] = useState<Phase2E2eResult | null>(null);
  const [p2Error, setP2Error] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3500);
  }, []);

  const refreshSnapshot = useCallback(
    async (activeSession: MobileSession) => {
      const snap = await fetchMobileSnapshot(apiBaseUrl, activeSession);
      setSnapshot(snap);
    },
    [apiBaseUrl],
  );

  const handleConnectLiveStore = useCallback(async () => {
    setStoreLoading(true);
    try {
      const next = await bootstrapLiveMobileStore(apiBaseUrl);
      setSession(next);
      await refreshSnapshot(next);
      showToast('Live PostgreSQL store connected');
    } catch (err) {
      showToast(`Connect error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setStoreLoading(false);
    }
  }, [apiBaseUrl, refreshSnapshot, showToast]);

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
      if (active) setBioInfo(info);
    });

    return () => {
      active = false;
    };
  }, [apiBaseUrl, bridges]);

  const handleTestVoice = () => {
    try {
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
      setVoiceLabel(`Voice: ${finalState} (${bridges.nativeBacked ? 'Kotlin OK' : 'JS OK'})`);
    } catch (err) {
      setVoiceLabel(`Voice Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleVoicePrompt = (prompt: string) => {
    setVoiceTranscript(prompt);
    handleTestVoice();
    if (!session) {
      setVoiceResponse('Connect your live PostgreSQL store on Home to query real INR figures.');
      return;
    }
    setVoiceResponse('Querying live PostgreSQL via Vyavora Assistant...');
    void askMobileAssistant(apiBaseUrl, session, prompt, voiceLanguage)
      .then((res) => {
        setVoiceResponse(`[${res.message.componentId}] ${res.message.text}`);
      })
      .catch((err) => {
        setVoiceResponse(`Assistant error: ${err instanceof Error ? err.message : String(err)}`);
      });
  };

  const handleQueueOffline = () => {
    const seq = pendingCount + 1;
    bridges.offlineStore.enqueue({
      commandId: `cmd-offline-${seq}`,
      idempotencyKey: `idem-offline-${seq}`,
      deviceSequence: seq,
      businessId: session?.businessId ?? '11111111-1111-4111-8111-111111111111',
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

  const handleRunPhase2E2e = async () => {
    setP2Running(true);
    setP2Actions([]);
    setP2Result(null);
    setP2Error(null);
    try {
      const result = await runLivePhase2CommerceFlow(apiBaseUrl, fetch, (action) => {
        setP2Actions((prev) => [...prev, action]);
      });
      setP2Result(result);
    } catch (err) {
      setP2Error(err instanceof Error ? err.message : String(err));
    } finally {
      setP2Running(false);
    }
  };

  const ensureSession = async (): Promise<MobileSession> => {
    if (session) return session;
    const next = await bootstrapLiveMobileStore(apiBaseUrl);
    setSession(next);
    return next;
  };

  const openModuleSheet = useCallback((kind: ModuleSheetKind, id?: string) => {
    setModuleSheetSelectedId(id ?? null);
    setModuleSheet(kind);
  }, []);

  const handleSelectMode = useCallback(
    (nextMode: DashboardMode) => {
      setMode(nextMode);
      if (session) {
        void updateMobilePreferences(apiBaseUrl, session, { dashboardMode: nextMode }).catch(() => {});
      }
      showToast(`Layout: ${nextMode[0]!.toUpperCase() + nextMode.slice(1)}`);
    },
    [apiBaseUrl, session, showToast],
  );

  const pendingApprovals = snapshot?.approvals.filter((a) => a.status === 'pending') ?? [];
  const apiBadgeText = health
    ? `API: ${health.status.toUpperCase()} | DB: ${health.db.toUpperCase()} | REDIS: ${health.redis.toUpperCase()}`
    : healthError
      ? `API: ERROR (${healthError})`
      : 'API: CHECKING...';

  const maxTrend = Math.max(1, ...(snapshot?.dailyTrend.map((d) => d.salesPaise) ?? [1]));

  const homeSectionOrder: Array<'kpis' | 'actions' | 'pulse' | 'sales'> =
    mode === 'performance'
      ? ['pulse', 'kpis', 'sales', 'actions']
      : mode === 'operations'
        ? ['actions', 'sales', 'kpis', 'pulse']
        : ['kpis', 'actions', 'pulse', 'sales'];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />

      {/* Top OS Header */}
      <View style={styles.topHeader}>
        <Pressable
          accessibilityLabel="btn-switch-business"
          testID="btn-switch-business"
          style={styles.brandRow}
          onPress={() => openModuleSheet('business')}
        >
          <View style={styles.logoDot}>
            <Text style={styles.logoText}>V</Text>
          </View>
          <View>
            <Text style={styles.title} testID="vyavora-title">
              Vyavora Mobile
            </Text>
            <Text style={styles.subtitle}>
              {session ? `${session.businessName} ▾` : 'AI Business OS • INR Only'}
            </Text>
          </View>
        </Pressable>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityLabel="btn-notifications"
            testID="btn-notifications"
            style={styles.alertPill}
            onPress={() => openModuleSheet('notifications')}
          >
            <Text style={styles.alertText}>
              {pendingApprovals.length > 0 ? `Alerts (${pendingApprovals.length})` : 'Alerts'}
            </Text>
          </Pressable>
          <View style={styles.currencyPill}>
            <Text style={styles.currencyText}>INR</Text>
          </View>
        </View>
      </View>

      {/* Live API Status Banner */}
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

      {toast && (
        <View style={styles.toastBox}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {/* HOME TAB */}
        {tab === 'home' && (
          <>
            <View style={styles.modeRow}>
              {(['priority', 'performance', 'operations'] as DashboardMode[]).map((m) => (
                <Pressable
                  key={m}
                  style={[styles.modePill, mode === m && styles.modePillActive]}
                  onPress={() => handleSelectMode(m)}
                >
                  <Text style={[styles.modePillText, mode === m && styles.modePillTextActive]}>
                    {m[0]!.toUpperCase() + m.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            {!session && (
              <View style={styles.heroCard}>
                <Text style={styles.heroEyebrow}>LIVE POSTGRESQL 17 WORKSPACE</Text>
                <Text style={styles.heroTitle}>Connect your store to load real sales, stock & ledgers</Text>
                <Pressable
                  accessibilityLabel="btn-connect-store"
                  testID="btn-connect-store"
                  style={[styles.primaryButton, storeLoading && styles.buttonDisabled]}
                  disabled={storeLoading}
                  onPress={() => {
                    void handleConnectLiveStore();
                  }}
                >
                  <Text style={styles.primaryButtonText}>
                    {storeLoading ? 'Seeding Live Store...' : 'Launch Live Store'}
                  </Text>
                </Pressable>
              </View>
            )}

            {homeSectionOrder.map((sectionKey) => {
              if (sectionKey === 'kpis') {
                return (
                  <View key="kpis" style={styles.kpiGrid}>
                    <Pressable style={styles.kpiCard} onPress={() => openModuleSheet('sales')}>
                      <Text style={styles.kpiLabel}>Net Sales</Text>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.salesPaise) : '—'}
                      </Text>
                      <Text style={styles.kpiMetaPos}>
                        {snapshot ? `${snapshot.kpis.salesCount} invoices` : 'Connect store'}
                      </Text>
                    </Pressable>
                    <Pressable style={styles.kpiCard} onPress={() => openModuleSheet('accounting')}>
                      <Text style={styles.kpiLabel}>Est. Profit</Text>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.profitPaise) : '—'}
                      </Text>
                      <Text style={styles.kpiMetaPos}>
                        {snapshot?.trialBalanceBalanced ? 'TB Balanced' : 'Live ledger'}
                      </Text>
                    </Pressable>
                    <Pressable style={styles.kpiCard} onPress={() => openModuleSheet('customers')}>
                      <Text style={styles.kpiLabel}>Receivables</Text>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.receivablesPaise) : '—'}
                      </Text>
                      <Text style={styles.kpiMetaWarn}>
                        {snapshot ? `${snapshot.kpis.customerCount} customers` : 'AR derived'}
                      </Text>
                    </Pressable>
                    <Pressable style={styles.kpiCard} onPress={() => openModuleSheet('products')}>
                      <Text style={styles.kpiLabel}>FIFO Stock</Text>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.inventoryValuePaise) : '—'}
                      </Text>
                      <Text style={styles.kpiMetaInfo}>
                        {snapshot ? `${snapshot.kpis.productCount} products` : 'GL 1200'}
                      </Text>
                    </Pressable>
                  </View>
                );
              }
              if (sectionKey === 'actions') {
                return (
                  <View key="actions" style={styles.card}>
                    <Text style={styles.cardTitle}>Quick Actions</Text>
                    <View style={styles.quickGrid}>
                      {[
                        { id: 'sale' as const, label: 'New Sale', tint: palette.lime },
                        { id: 'stock' as const, label: 'Stock In', tint: palette.blue },
                        { id: 'expense' as const, label: 'Expense', tint: palette.red },
                        { id: 'customer' as const, label: 'Customer', tint: palette.amber },
                      ].map((qa) => (
                        <Pressable
                          key={qa.id}
                          style={styles.quickTile}
                          onPress={() => setSheetKind(qa.id)}
                        >
                          <View style={[styles.quickDot, { backgroundColor: qa.tint }]} />
                          <Text style={styles.quickLabel}>{qa.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              }
              if (sectionKey === 'pulse') {
                return (
                  <View key="pulse" style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardTitle}>7-Day Sales Momentum</Text>
                      <Text style={styles.rowMuted}>INR • Live</Text>
                    </View>
                    <View style={styles.barRow}>
                      {(snapshot?.dailyTrend ?? Array.from({ length: 7 }, (_, i) => ({ date: `D${i + 1}`, salesPaise: 0, expensesPaise: 0, profitPaise: 0 }))).map((pt) => {
                        const pct = snapshot ? Math.max(8, Math.round((pt.salesPaise / maxTrend) * 100)) : 12;
                        return (
                          <View key={pt.date} style={styles.barCol}>
                            <View style={styles.barTrack}>
                              <View style={[styles.barFill, { height: `${pct}%` }]} />
                            </View>
                            <Text style={styles.barLabel}>{pt.date.slice(-2)}</Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                );
              }
              if (snapshot && snapshot.sales.length > 0) {
                return (
                  <View key="sales" style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardTitle}>Recent Sales</Text>
                      <Pressable onPress={() => openModuleSheet('sales')}>
                        <Text style={styles.highlightText}>View all</Text>
                      </Pressable>
                    </View>
                    {snapshot.sales.slice(0, 4).map((s) => (
                      <Pressable
                        key={s.id}
                        style={styles.listRow}
                        onPress={() => openModuleSheet('sale-detail', s.id)}
                      >
                        <View>
                          <Text style={styles.rowText}>{s.invoiceNumber}</Text>
                          <Text style={styles.rowMuted}>{s.saleDate} • {s.status}</Text>
                        </View>
                        <Text style={styles.amountPos}>{formatInrFromPaise(s.totalPaise)}</Text>
                      </Pressable>
                    ))}
                  </View>
                );
              }
              return null;
            })}
          </>
        )}

        {/* INSIGHTS TAB */}
        {tab === 'insights' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Financial Health & Reconciliation</Text>
              <Text style={styles.rowText}>
                Trial Balance: {snapshot ? (snapshot.trialBalanceBalanced ? 'BALANCED' : 'UNBALANCED') : 'Connect store'}
              </Text>
              <Text style={styles.rowText}>
                Balance Sheet: {snapshot ? (snapshot.balanceSheetBalanced ? 'BALANCED' : 'UNBALANCED') : 'Connect store'}
              </Text>
              <Text style={styles.rowText}>
                Ledger Debits: {snapshot ? formatInrFromPaise(snapshot.totalDebitsPaise) : '—'}
              </Text>
              <Text style={styles.rowText}>
                FIFO Valuation: {snapshot ? formatInrFromPaise(snapshot.kpis.inventoryValuePaise) : '—'}
              </Text>
              <Text style={styles.rowText}>
                Total Payables: {snapshot ? formatInrFromPaise(snapshot.kpis.payablesPaise) : '—'}
              </Text>
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Expenses Summary</Text>
              {snapshot && snapshot.expenses.length > 0 ? (
                snapshot.expenses.slice(0, 6).map((e) => (
                  <View key={e.id} style={styles.listRow}>
                    <View>
                      <Text style={styles.rowText}>{e.description}</Text>
                      <Text style={styles.rowMuted}>{e.expenseNumber} • {e.paymentStatus}</Text>
                    </View>
                    <Text style={styles.amountNeg}>{formatInrFromPaise(e.totalPaise)}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.rowMuted}>No expenses recorded yet. Use Quick Actions on Home.</Text>
              )}
            </View>
          </>
        )}

        {/* APPROVALS TAB */}
        {tab === 'approvals' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Approvals Queue ({pendingApprovals.length} pending)</Text>
            {snapshot && snapshot.approvals.length > 0 ? (
              snapshot.approvals.map((a) => (
                <View key={a.id} style={styles.approvalItem}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.rowText}>{a.title}</Text>
                    <Text style={a.status === 'pending' ? styles.badgeWarn : styles.badgeOk}>
                      {a.status.toUpperCase()}
                    </Text>
                  </View>
                  <Text style={styles.rowMuted}>{a.detail}</Text>
                  {a.kind === 'STOCKTAKE' && a.status === 'pending' && session && (
                    <Pressable
                      style={styles.secondaryButton}
                      onPress={() => {
                        void approveQuickStocktake(apiBaseUrl, session, a.entityId).then(() =>
                          refreshSnapshot(session),
                        );
                      }}
                    >
                      <Text style={styles.secondaryButtonText}>Approve Variance</Text>
                    </Pressable>
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.rowMuted}>
                All clear. Stocktake variances and inventory shortages appear here automatically.
              </Text>
            )}
          </View>
        )}

        {/* MORE / DIAGNOSTICS & E2E TAB */}
        {tab === 'more' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Business Modules</Text>
              <View style={styles.quickGrid}>
                {(
                  [
                    { id: 'customers' as const, label: `Customers (${snapshot?.kpis.customerCount ?? 0})` },
                    { id: 'suppliers' as const, label: `Suppliers (${snapshot?.kpis.supplierCount ?? 0})` },
                    { id: 'products' as const, label: `Stock (${snapshot?.kpis.productCount ?? 0})` },
                    { id: 'sales' as const, label: `Sales (${snapshot?.kpis.salesCount ?? 0})` },
                  ] as const
                ).map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityLabel={`mod-${item.id}`}
                    testID={`mod-${item.id}`}
                    style={styles.quickTile}
                    onPress={() => openModuleSheet(item.id)}
                  >
                    <Text style={styles.quickLabel}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.quickGrid}>
                {(
                  [
                    { id: 'purchase' as const, label: 'Purchases' },
                    { id: 'invoice' as const, label: 'Invoices' },
                    { id: 'accounting' as const, label: 'Accounting' },
                    { id: 'session' as const, label: 'Sessions' },
                  ] as const
                ).map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityLabel={`mod-${item.id}`}
                    testID={`mod-${item.id}`}
                    style={styles.quickTile}
                    onPress={() => openModuleSheet(item.id)}
                  >
                    <Text style={styles.quickLabel}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.buttonRow}>
                <Pressable style={styles.secondaryButton} onPress={() => openModuleSheet('dashboard')}>
                  <Text style={styles.secondaryButtonText}>Layout</Text>
                </Pressable>
                <Pressable style={styles.secondaryButton} onPress={() => openModuleSheet('language')}>
                  <Text style={styles.secondaryButtonText}>Voice Lang</Text>
                </Pressable>
                <Pressable style={styles.secondaryButton} onPress={() => openModuleSheet('settings')}>
                  <Text style={styles.secondaryButtonText}>Settings</Text>
                </Pressable>
                <Pressable style={styles.secondaryButton} onPress={() => openModuleSheet('auth')}>
                  <Text style={styles.secondaryButtonText}>Account</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Native Kotlin Modules</Text>
              <Text style={styles.rowText} testID="bridge-mode">
                Bridge: {bridges.nativeBacked ? 'KOTLIN NATIVE' : 'JS FALLBACK'}
              </Text>
              <Text style={styles.rowText} testID="device-info">
                Device: {bioInfo?.deviceModel ?? 'Detecting...'} • Android {bioInfo?.androidVersion ?? '?'}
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
              <Pressable
                accessibilityLabel="btn-run-e2e"
                testID="btn-run-e2e"
                style={[styles.primaryButton, e2eRunning && styles.buttonDisabled]}
                disabled={e2eRunning}
                onPress={() => {
                  void handleRunLiveE2e();
                }}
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

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{`Live Phase 2 Commerce E2E (${PHASE2_ACTION_COUNT} Actions)`}</Text>
              <Pressable
                accessibilityLabel="btn-run-phase2-e2e"
                testID="btn-run-phase2-e2e"
                style={[styles.primaryButton, p2Running && styles.buttonDisabled]}
                disabled={p2Running}
                onPress={() => {
                  void handleRunPhase2E2e();
                }}
              >
                <Text style={styles.primaryButtonText}>
                  {p2Running
                    ? `Running ${p2Actions.length}/${PHASE2_ACTION_COUNT}...`
                    : `Run Live Phase 2 E2E (${PHASE2_ACTION_COUNT} Actions)`}
                </Text>
              </Pressable>
              {p2Result && (
                <View style={styles.resultBoxOk}>
                  <Text style={styles.resultTextOk} testID="phase2-e2e-result">
                    {`PHASE 2 PASS: ${p2Result.passedActions}/${p2Result.totalActions} | GRNI=${p2Result.grniBalancePaise}p | GL1200=${p2Result.inventoryGlPaise}p=${p2Result.finalValuationPaise}p | TB=OK | BS=OK (${p2Result.elapsedMs}ms)`}
                  </Text>
                </View>
              )}
              {p2Error && (
                <View style={styles.resultBoxErr}>
                  <Text style={styles.resultTextErr} testID="phase2-e2e-error">
                    {`PHASE 2 FAIL: ${p2Error}`}
                  </Text>
                </View>
              )}
              {p2Actions.length > 0 && (
                <View style={styles.actionList}>
                  {p2Actions.map((a) => (
                    <Text key={`${a.index}-${a.label}`} style={a.ok ? styles.actionOk : styles.actionFail}>
                      {`${a.ok ? 'PASS' : 'FAIL'} ${a.index}. ${a.label} (${a.detail})`}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Bottom OS Nav + Floating Voice Orb */}
      <View style={styles.bottomNav}>
        <Pressable
          accessibilityLabel="tab-home"
          testID="tab-home"
          style={styles.navItem}
          onPress={() => setTab('home')}
        >
          <Text style={[styles.navText, tab === 'home' && styles.navTextActive]}>Home</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="tab-insights"
          testID="tab-insights"
          style={styles.navItem}
          onPress={() => setTab('insights')}
        >
          <Text style={[styles.navText, tab === 'insights' && styles.navTextActive]}>Insights</Text>
        </Pressable>

        <View style={styles.orbSlot}>
          <Pressable
            accessibilityLabel="btn-voice-orb"
            testID="btn-voice-orb"
            style={styles.voiceOrb}
            onPress={() => {
              handleTestVoice();
              setVoiceOpen(true);
            }}
          >
            <Text style={styles.voiceOrbText}>MIC</Text>
          </Pressable>
          <Text style={styles.voiceOrbLabel}>Vyavora</Text>
        </View>

        <Pressable
          accessibilityLabel="tab-approvals"
          testID="tab-approvals"
          style={styles.navItem}
          onPress={() => setTab('approvals')}
        >
          <Text style={[styles.navText, tab === 'approvals' && styles.navTextActive]}>
            {pendingApprovals.length > 0 ? `Appr (${pendingApprovals.length})` : 'Approvals'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="tab-more"
          testID="tab-more"
          style={styles.navItem}
          onPress={() => setTab('more')}
        >
          <Text style={[styles.navText, tab === 'more' && styles.navTextActive]}>More</Text>
        </Pressable>
      </View>

      <VoiceOverlay
        visible={voiceOpen}
        voiceState={voiceState}
        nativeBacked={bridges.nativeBacked}
        transcript={voiceTranscript}
        response={voiceResponse}
        onClose={() => setVoiceOpen(false)}
        onCycleVoice={handleTestVoice}
        onQuickPrompt={handleVoicePrompt}
      />

      <ModuleSheets
        apiBaseUrl={apiBaseUrl}
        session={session}
        kind={moduleSheet}
        selectedId={moduleSheetSelectedId}
        snapshot={snapshot}
        voiceLanguage={voiceLanguage}
        dashboardMode={mode}
        onClose={() => {
          setModuleSheet(null);
          setModuleSheetSelectedId(null);
        }}
        onNavigateSheet={(next, id) => openModuleSheet(next, id)}
        onSwitchBusiness={async (nextBiz) => {
          if (!session) return;
          const next: MobileSession = {
            ...session,
            businessId: nextBiz.id,
            businessName: nextBiz.displayName,
          };
          setSession(next);
          await refreshSnapshot(next);
          showToast(`Switched to ${nextBiz.displayName}`);
        }}
        onSelectLanguage={(lang) => {
          setVoiceLanguage(lang);
          if (session) {
            void updateMobilePreferences(apiBaseUrl, session, { voiceLanguage: lang }).catch(() => {});
          }
          showToast(`Voice language: ${lang}`);
        }}
        onSelectMode={handleSelectMode}
        onLogin={async (email, password) => {
          const next = await loginLiveMobileStore(apiBaseUrl, email, password);
          setSession(next);
          await refreshSnapshot(next);
          showToast(`Signed in: ${next.businessName}`);
        }}
        onQuickDemo={handleConnectLiveStore}
        onSignOut={() => {
          setSession(null);
          setSnapshot(null);
          showToast('Signed out');
        }}
        onOpenQuickAction={(action) => setSheetKind(action)}
        onRefresh={async () => {
          if (session) await refreshSnapshot(session);
        }}
        onToast={showToast}
      />

      <ActionSheetModal
        kind={sheetKind}
        busy={sheetBusy}
        onClose={() => setSheetKind(null)}
        onSubmitSale={async (qty, unitPricePaise) => {
          setSheetBusy(true);
          try {
            const s = await ensureSession();
            const res = await createQuickSale(apiBaseUrl, s, qty, unitPricePaise);
            await refreshSnapshot(s);
            showToast(`Sale posted: ${res.invoiceNumber}`);
          } finally {
            setSheetBusy(false);
          }
        }}
        onSubmitStock={async (qty, unitCostPaise) => {
          setSheetBusy(true);
          try {
            const s = await ensureSession();
            const res = await createQuickGrn(apiBaseUrl, s, qty, unitCostPaise);
            await refreshSnapshot(s);
            showToast(`Stock received: ${res.grnNumber}`);
          } finally {
            setSheetBusy(false);
          }
        }}
        onSubmitExpense={async (description, amountPaise) => {
          setSheetBusy(true);
          try {
            const s = await ensureSession();
            const res = await createQuickExpense(apiBaseUrl, s, description, amountPaise);
            await refreshSnapshot(s);
            showToast(`Expense posted: ${res.expenseNumber}`);
          } finally {
            setSheetBusy(false);
          }
        }}
        onSubmitCustomer={async (displayName, phone) => {
          setSheetBusy(true);
          try {
            const s = await ensureSession();
            await createQuickCustomer(apiBaseUrl, s, displayName, phone);
            await refreshSnapshot(s);
            showToast(`Customer added: ${displayName}`);
          } finally {
            setSheetBusy(false);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.bg },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) + 10 : 12,
    paddingBottom: 8,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoDot: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: palette.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: palette.limeInk, fontSize: 18, fontWeight: '800' },
  title: { color: palette.text, fontSize: 19, fontWeight: '700' },
  subtitle: { color: palette.muted, fontSize: 11 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  alertPill: {
    backgroundColor: palette.surface2,
    borderColor: palette.line,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  alertText: { color: palette.text, fontSize: 11, fontWeight: '600' },
  currencyPill: {
    backgroundColor: palette.surface2,
    borderColor: palette.lime,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  currencyText: { color: palette.lime, fontSize: 11, fontWeight: '700' },
  statusPill: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
  },
  statusOk: { backgroundColor: palette.limeSoft, borderColor: palette.lime },
  statusErr: { backgroundColor: palette.redSoft, borderColor: palette.red },
  statusPending: { backgroundColor: palette.surface, borderColor: palette.line },
  statusText: { color: palette.text, fontSize: 11, fontWeight: '600' },
  toastBox: {
    marginHorizontal: 16,
    marginBottom: 6,
    borderRadius: 10,
    backgroundColor: palette.greenSoft,
    borderWidth: 1,
    borderColor: palette.green,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  toastText: { color: palette.green, fontSize: 12, fontWeight: '600' },
  scrollBody: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  modeRow: { flexDirection: 'row', gap: 8 },
  modePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.lineSoft,
  },
  modePillActive: { backgroundColor: palette.limeSoft, borderColor: palette.lime },
  modePillText: { color: palette.muted, fontSize: 12, fontWeight: '600' },
  modePillTextActive: { color: palette.lime },
  heroCard: {
    backgroundColor: palette.surface,
    borderColor: palette.lime,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  heroEyebrow: { color: palette.lime, fontSize: 10, fontWeight: '700' },
  heroTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48%',
    backgroundColor: palette.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 12,
    gap: 4,
  },
  kpiLabel: { color: palette.muted, fontSize: 11 },
  kpiValue: { color: palette.text, fontSize: 20, fontWeight: '700' },
  kpiMetaPos: { color: palette.green, fontSize: 11 },
  kpiMetaWarn: { color: palette.amber, fontSize: 11 },
  kpiMetaInfo: { color: palette.blue, fontSize: 11 },
  card: {
    backgroundColor: palette.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 14,
    gap: 8,
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  quickGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  quickTile: {
    flex: 1,
    backgroundColor: palette.surface2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 6,
  },
  quickDot: { width: 14, height: 14, borderRadius: 7 },
  quickLabel: { color: palette.text, fontSize: 11, fontWeight: '600' },
  barRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 84, gap: 6 },
  barCol: { flex: 1, alignItems: 'center', gap: 4 },
  barTrack: { width: '100%', height: 64, justifyContent: 'flex-end', backgroundColor: palette.surface2, borderRadius: 6, overflow: 'hidden' },
  barFill: { width: '100%', backgroundColor: palette.lime, borderRadius: 6 },
  barLabel: { color: palette.faint, fontSize: 10 },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: palette.lineSoft,
  },
  amountPos: { color: palette.green, fontSize: 13, fontWeight: '700' },
  amountNeg: { color: palette.red, fontSize: 13, fontWeight: '700' },
  approvalItem: {
    backgroundColor: palette.surface2,
    borderRadius: 10,
    padding: 10,
    gap: 6,
    borderWidth: 1,
    borderColor: palette.lineSoft,
  },
  badgeWarn: { color: palette.amber, fontSize: 10, fontWeight: '700' },
  badgeOk: { color: palette.green, fontSize: 10, fontWeight: '700' },
  rowText: { color: palette.text, fontSize: 13 },
  rowMuted: { color: palette.muted, fontSize: 12 },
  highlightText: { color: palette.lime, fontSize: 13, fontWeight: '700' },
  buttonRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  secondaryButton: {
    flex: 1,
    backgroundColor: palette.surface2,
    borderColor: palette.line,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryButtonText: { color: palette.text, fontSize: 12, fontWeight: '600' },
  primaryButton: {
    backgroundColor: palette.lime,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  primaryButtonText: { color: palette.limeInk, fontSize: 13, fontWeight: '700' },
  resultBoxOk: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.lime,
  },
  resultTextOk: { color: palette.lime, fontSize: 11, fontWeight: '600' },
  resultBoxErr: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: palette.redSoft,
    borderWidth: 1,
    borderColor: palette.red,
  },
  resultTextErr: { color: palette.red, fontSize: 11 },
  actionList: {
    backgroundColor: '#111519',
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    gap: 2,
  },
  actionOk: { color: palette.green, fontSize: 10, fontFamily: 'monospace' },
  actionFail: { color: palette.red, fontSize: 10, fontFamily: 'monospace' },
  bottomNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: Platform.OS === 'android' ? 84 : 70,
    backgroundColor: palette.surface,
    borderTopWidth: 1,
    borderTopColor: palette.line,
    paddingHorizontal: 4,
    paddingBottom: Platform.OS === 'android' ? 14 : 0,
  },
  navItem: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  navText: { color: palette.muted, fontSize: 11, fontWeight: '600' },
  navTextActive: { color: palette.lime },
  orbSlot: { width: 72, alignItems: 'center', marginTop: -22 },
  voiceOrb: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: palette.lime,
    borderWidth: 3,
    borderColor: palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceOrbText: { color: palette.limeInk, fontSize: 12, fontWeight: '800' },
  voiceOrbLabel: { color: palette.lime, fontSize: 10, fontWeight: '600', marginTop: 2 },
});
