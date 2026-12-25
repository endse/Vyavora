import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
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
  ArrowRight,
  AudioLines,
  BarChart3,
  Bell,
  BookOpenText,
  Building2,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Home,
  IndianRupee,
  Layers3,
  LayoutGrid,
  Menu,
  Mic,
  Package,
  PackagePlus,
  ReceiptText,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Truck,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react-native';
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
  getCurrentSession,
  loginLiveMobileStore,
  logoutMobile,
  onSessionChange,
  setCurrentSession,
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
import { loadSession, storeSession } from './api/session';
import { AgentActionCards } from './components/AgentActionCards';
import { ActionSheetModal, type QuickSheetKind } from './components/ActionSheetModal';
import { ModuleSheets, type ModuleSheetKind } from './components/ModuleSheets';
import { PulseChart } from './components/PulseChart';
import { ShopDetailsScreen } from './components/ShopDetailsScreen';
import { VoiceOverlay } from './components/VoiceOverlay';
import { showDemo } from './lib/demo';
import {
  getRuntimeBridges,
  type ExtendedBiometricsAvailability,
} from './native/runtime-bridges';
import type { VoiceState } from './native/voice-engine';
import {
  compactInrFromPaise,
  formatInrFromPaise,
  getGreetingDateLabel,
  getInitials,
  palette,
} from './theme';

const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:3000';

type AndroidTab = 'home' | 'insights' | 'approvals' | 'more';
type DashboardMode = 'priority' | 'performance' | 'operations';

const MODE_COPY: Record<DashboardMode, { label: string; detail: string }> = {
  priority: {
    label: 'PRIORITIES FIRST',
    detail: 'Collections and decisions are surfaced before trends.',
  },
  performance: {
    label: 'PERFORMANCE FIRST',
    detail: 'Momentum and profitability lead this arrangement.',
  },
  operations: {
    label: 'OPERATIONS FIRST',
    detail: 'Counter actions and stock tasks lead this arrangement.',
  },
};

export interface MobileAppShellProps {
  apiBaseUrl?: string;
}

export function App({
  apiBaseUrl = DEFAULT_API_BASE_URL,
}: MobileAppShellProps = {}): ReactElement {
  const bridges = useMemo(() => getRuntimeBridges(), []);

  const [tab, setTab] = useState<AndroidTab>('home');
  const [mode, setMode] = useState<DashboardMode>('priority');
  const [approvalFilter, setApprovalFilter] = useState<'pending' | 'resolved'>('pending');
  const [sheetKind, setSheetKind] = useState<QuickSheetKind>(null);
  const [moduleSheet, setModuleSheet] = useState<ModuleSheetKind>(null);
  const [moduleSheetSelectedId, setModuleSheetSelectedId] = useState<string | null>(null);
  const [voiceLanguage, setVoiceLanguage] = useState<string>('English (India)');
  const [shopDetailsOpen, setShopDetailsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [bioInfo, setBioInfo] = useState<ExtendedBiometricsAvailability | null>(null);

  const [session, showSession] = useState<MobileSession | null>(null);
  const businessRef = useRef('');
  const [snapshot, setSnapshot] = useState<MobileSnapshot | null>(null);
  const [storeLoading, setStoreLoading] = useState(false);

  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceExpanded, setVoiceExpanded] = useState(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);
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
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  }, []);

  const refreshSnapshot = useCallback(
    async (activeSession: MobileSession) => {
      const snap = await fetchMobileSnapshot(apiBaseUrl, activeSession);
      // Slow figures from a business the person has since left must not be shown.
      if (businessRef.current === activeSession.businessId) setSnapshot(snap);
    },
    [apiBaseUrl],
  );

  /** Shows a sign-in, uses it for requests and keeps it on the phone. Null signs out. */
  const setSession = useCallback((next: MobileSession | null) => {
    if (businessRef.current !== (next?.businessId ?? '')) setSnapshot(null);
    businessRef.current = next?.businessId ?? '';
    setCurrentSession(next);
    showSession(next);
    storeSession(next).catch(() => showToast('The phone could not keep you signed in.'));
  }, [showToast]);

  /** Something was saved. If only the figures fail to reload, it must not look unsaved. */
  const reloadFigures = useCallback(
    (activeSession: MobileSession) =>
      refreshSnapshot(activeSession).catch(() => showToast('Saved, but the figures could not be updated.')),
    [refreshSnapshot, showToast],
  );

  useEffect(
    () =>
      onSessionChange((next) => {
        setSession(next);
        if (!next) showToast('Your sign-in has ended. Sign in again.');
      }),
    [setSession, showToast],
  );

  useEffect(() => {
    void loadSession().then((saved) => {
      if (!saved || businessRef.current) return;
      setSession(saved);
      refreshSnapshot(saved).catch((e: unknown) => showToast(e instanceof Error ? e.message : String(e)));
    });
  }, [refreshSnapshot, setSession, showToast]);

  const handleConnectLiveStore = useCallback(async () => {
    setStoreLoading(true);
    try {
      const next = await bootstrapLiveMobileStore(apiBaseUrl);
      setSession(next);
      await refreshSnapshot(next);
      showToast('Demo store opened');
    } catch (err) {
      showToast(`Connect error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setStoreLoading(false);
    }
  }, [apiBaseUrl, refreshSnapshot, setSession, showToast]);

  useEffect(() => {
    if (!voiceActive) return;
    const timer = setInterval(() => setVoiceElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [voiceActive]);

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

  const handleOpenVoice = () => {
    handleTestVoice();
    setVoiceActive(true);
    setVoiceExpanded(true);
  };

  const handleEndVoice = () => {
    setVoiceActive(false);
    setVoiceExpanded(false);
    setVoiceElapsed(0);
    setVoiceTranscript('');
    setVoiceResponse('');
  };

  const handleVoicePrompt = (prompt: string) => {
    setVoiceTranscript(prompt);
    handleTestVoice();
    if (!session) {
      setVoiceResponse('Sign in first, then ask again.');
      return;
    }
    setVoiceResponse('Checking your books…');
    void askMobileAssistant(apiBaseUrl, session, prompt, voiceLanguage)
      .then((res) => {
        setVoiceResponse(res.message.text);
      })
      .catch((err) => {
        setVoiceResponse(`Could not answer. ${err instanceof Error ? err.message : String(err)}`);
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

  const requireSession = (): MobileSession => {
    if (!session) throw new Error('Sign in first.');
    return session;
  };

  const openQuickSheet = (kind: QuickSheetKind) => (session ? setSheetKind(kind) : openModuleSheet('auth'));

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
    },
    [apiBaseUrl, session],
  );

  const pendingApprovals = snapshot?.approvals.filter((a) => a.status === 'pending') ?? [];
  const filteredApprovals = (snapshot?.approvals ?? []).filter((a) =>
    approvalFilter === 'pending' ? a.status === 'pending' : a.status !== 'pending',
  );
  const { salesPaise: netSales = 0, profitPaise: netProfit = 0 } = snapshot?.kpis ?? {};
  const netMarginPct =
    netSales === null || netProfit === null
      ? '—'
      : netSales > 0
        ? ((netProfit / netSales) * 100).toFixed(1)
        : '0.0';
  const someProducts = (snapshot?.products ?? []).slice(0, 2);
  const someCustomers = [...(snapshot?.customers ?? [])].slice(0, 3);
  const ownerFirstName = session ? session.email.split('@')[0]?.replace(/[._-].*$/, '') || 'Owner' : '';
  const ownerDisplay = ownerFirstName.charAt(0).toUpperCase() + ownerFirstName.slice(1);
  const ownerInitials = session ? getInitials(session.businessName) : 'VY';
  const dockVisible = voiceActive && !voiceExpanded;

  const apiBadgeText = health
    ? `API: ${health.status.toUpperCase()} | DB: ${health.db.toUpperCase()} | REDIS: ${health.redis.toUpperCase()}`
    : healthError
      ? showDemo ? `API: ERROR (${healthError})` : 'Cannot reach Vyavora. Check the internet connection.'
      : 'API: CHECKING...';

  const homeSectionOrder: Array<'briefing' | 'kpis' | 'actions' | 'pulse' | 'customers' | 'approvals' | 'stock'> =
    mode === 'performance'
      ? ['briefing', 'pulse', 'kpis', 'customers', 'approvals', 'actions', 'stock']
      : mode === 'operations'
        ? ['briefing', 'actions', 'stock', 'kpis', 'pulse', 'customers', 'approvals']
        : ['briefing', 'kpis', 'actions', 'pulse', 'customers', 'approvals', 'stock'];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />

      {/* Top Native App Bar */}
      <View style={styles.appBar}>
        <View style={styles.brandGroup}>
          <View style={styles.logoMark}>
            <Text style={styles.logoMarkText}>V</Text>
          </View>
          <Text style={styles.brandTitle} testID="vyavora-title">
            Vyavora Mobile
          </Text>
          <View style={styles.androidPill}>
            <Text style={styles.androidPillText}>ANDROID</Text>
          </View>
        </View>
        <View style={styles.appBarRight}>
          <Pressable
            accessibilityLabel="btn-notifications"
            testID="btn-notifications"
            style={styles.iconCircle}
            onPress={() => openModuleSheet('notifications')}
          >
            <Bell size={20} color={palette.text} />
            {pendingApprovals.length > 0 && <View style={styles.notifDot} />}
          </Pressable>
          <Pressable
            accessibilityLabel="btn-owner-profile"
            style={styles.avatarBtn}
            onPress={() => openModuleSheet('settings')}
          >
            <Text style={styles.avatarText}>{ownerInitials}</Text>
          </Pressable>
        </View>
      </View>

      {/* The shop's app only mentions the server when it cannot be reached. */}
      {(showDemo || healthError) && (
        <View
          style={[
            styles.telemetryPill,
            health?.status === 'ok' ? styles.telemetryOk : healthError ? styles.telemetryErr : styles.telemetryPending,
          ]}
        >
          <View
            style={[
              styles.telemetryDot,
              { backgroundColor: health?.status === 'ok' ? palette.green : healthError ? palette.red : palette.amber },
            ]}
          />
          <Text style={styles.telemetryText} testID="api-health-status">
            {apiBadgeText}
          </Text>
        </View>
      )}

      {toast && (
        <View style={styles.toastBox}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody}>
        {/* ===================== HOME TAB ===================== */}
        {tab === 'home' && (
          <>
            {/* Business Switcher Card */}
            <Pressable
              accessibilityLabel="btn-switch-business"
              testID="btn-switch-business"
              style={styles.bizCard}
              onPress={() => openModuleSheet(session ? 'business' : 'auth')}
            >
              <View style={styles.bizIconBox}>
                <Building2 size={18} color={palette.lime} />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.bizCardName} numberOfLines={1}>
                  {session ? session.businessName : 'Not signed in'}
                </Text>
                <Text style={styles.bizCardSub} numberOfLines={1}>
                  {session ? 'India • INR' : 'Tap to sign in'}
                </Text>
              </View>
              <ChevronDown size={18} color={palette.muted} />
            </Pressable>

            {/* Greeting Hero */}
            <View style={styles.heroWrap}>
              <View style={styles.syncRow}>
                <View style={[styles.syncDot, { backgroundColor: session ? palette.green : palette.amber }]} />
                <Text style={styles.syncText}>
                  {getGreetingDateLabel()}
                </Text>
              </View>
              <Text style={styles.heroGreeting}>
                {session ? `Hello,\n${ownerDisplay}.` : 'Welcome to Vyavora.'}
              </Text>
            </View>

            {!session && (
              <View style={styles.connectCard}>
                <Text style={styles.connectTitle}>Sign in to see your shop&apos;s sales, stock and dues.</Text>
                <Pressable accessibilityLabel="btn-sign-in" style={styles.primaryBtn} onPress={() => openModuleSheet('auth')}>
                  <Text style={styles.primaryBtnText}>Sign in</Text>
                  <ArrowRight size={16} color={palette.limeInk} />
                </Pressable>
                {showDemo && (
                  <Pressable
                    accessibilityLabel="btn-connect-store"
                    testID="btn-connect-store"
                    style={[styles.primaryBtn, storeLoading && styles.disabled]}
                    disabled={storeLoading}
                    onPress={() => {
                      void handleConnectLiveStore();
                    }}
                  >
                    <Text style={styles.primaryBtnText}>
                      {storeLoading ? 'Opening demo store…' : 'Launch Live Store'}
                    </Text>
                    <ArrowRight size={16} color={palette.limeInk} />
                  </Pressable>
                )}
              </View>
            )}

            {/* Adaptive Home Switcher */}
            <View style={styles.adaptiveWrap}>
              <View style={styles.adaptiveHead}>
                <Text style={styles.monoLabel}>ADAPTIVE HOME</Text>
                <Pressable style={styles.customizeBtn} onPress={() => openModuleSheet('dashboard')}>
                  <SlidersHorizontal size={13} color={palette.lime} />
                  <Text style={styles.customizeText}>Customize</Text>
                </Pressable>
              </View>
              <View style={styles.segmentedWell}>
                {(['priority', 'performance', 'operations'] as DashboardMode[]).map((m) => (
                  <Pressable
                    key={m}
                    style={[styles.segBtn, mode === m && styles.segBtnActive]}
                    onPress={() => handleSelectMode(m)}
                  >
                    <Text style={[styles.segText, mode === m && styles.segTextActive]}>
                      {m[0]!.toUpperCase() + m.slice(1)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.modeDetail}>{MODE_COPY[mode].detail}</Text>
            </View>

            {/* Reorderable Home Sections matching exact reference */}
            {homeSectionOrder.map((key) => {
              if (key === 'briefing') {
                // No figures yet: say nothing rather than claim the shop has ₹0.
                if (!snapshot) return null;
                return (
                  <View key="briefing" style={styles.briefingCard}>
                    <View style={styles.briefingBar} />
                    <View style={styles.briefingTop}>
                      <View style={styles.sparkBox}>
                        <Sparkles size={15} color={palette.lime} />
                      </View>
                      <Text style={styles.briefingEyebrow}>{MODE_COPY[mode].label}</Text>
                      <View style={styles.priorityPill}>
                        <Text style={styles.priorityPillText}>
                          {pendingApprovals.length} to approve
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.briefingBody}>
                      {mode === 'performance' ? (
                        <>
                          Net margin is{' '}
                          <Text style={styles.briefingStrong}>{netMarginPct}%</Text> with{' '}
                          <Text style={styles.briefingStrong}>
                            {snapshot ? compactInrFromPaise(snapshot.kpis.salesPaise) : '₹0'}
                          </Text>{' '}
                          in net sales. {snapshot?.trialBalanceBalanced ? 'The books balance.' : ''}
                        </>
                      ) : mode === 'operations' ? (
                        <>
                          Start with counter actions and{' '}
                          <Text style={styles.briefingStrong}>{snapshot?.kpis.productCount ?? 0} products</Text>.{' '}
                          {pendingApprovals.length} approvals are waiting for you.
                        </>
                      ) : (
                        <>
                          There is{' '}
                          <Text style={styles.briefingStrong}>
                            {snapshot ? formatInrFromPaise(snapshot.kpis.receivablesPaise) : '₹0'}
                          </Text>{' '}
                          in receivables to collect,{' '}
                          <Text style={styles.briefingStrong}>
                            {snapshot ? compactInrFromPaise(snapshot.kpis.inventoryValuePaise) : '₹0'}
                          </Text>{' '}
                          in stock, and {pendingApprovals.length} pending approvals.
                        </>
                      )}
                    </Text>
                    <View style={styles.briefingBtns}>
                      <Pressable
                        style={[styles.primaryBtn, styles.flex1]}
                        onPress={() => openModuleSheet('customers')}
                      >
                        <Text style={styles.primaryBtnText}>Review dues</Text>
                        <ArrowRight size={15} color={palette.limeInk} />
                      </Pressable>
                      <Pressable
                        style={[styles.secondaryBtn, styles.flex1]}
                        onPress={handleOpenVoice}
                      >
                        <Sparkles size={14} color={palette.lime} />
                        <Text style={styles.secondaryBtnText}>Ask Vyavora</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              }

              if (key === 'kpis') {
                return (
                  <View key="kpis" style={styles.kpiGrid}>
                    <Pressable style={styles.kpiCard} onPress={() => setTab('insights')}>
                      <View style={styles.kpiHead}>
                        <Text style={styles.kpiLabel}>Net sales</Text>
                        <CircleDollarSign size={16} color={palette.lime} />
                      </View>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.salesPaise) : '—'}
                      </Text>
                      <Text style={styles.kpiDeltaPos}>
                        {snapshot ? `${snapshot.kpis.salesCount} invoices` : ''}
                      </Text>
                    </Pressable>

                    <Pressable style={styles.kpiCard} onPress={() => setTab('insights')}>
                      <View style={styles.kpiHead}>
                        <Text style={styles.kpiLabel}>Net profit</Text>
                        <TrendingUp size={16} color={palette.lime} />
                      </View>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.profitPaise) : '—'}
                      </Text>
                      <Text style={styles.kpiDeltaPos}>
                        {snapshot?.trialBalanceBalanced ? `${netMarginPct}% of sales` : ''}
                      </Text>
                    </Pressable>

                    <Pressable style={styles.kpiCard} onPress={() => openModuleSheet('customers')}>
                      <View style={styles.kpiHead}>
                        <Text style={styles.kpiLabel}>Receivables</Text>
                        <WalletCards size={16} color={palette.amber} />
                      </View>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.receivablesPaise) : '—'}
                      </Text>
                      <Text style={styles.kpiDeltaWarn}>
                        {snapshot ? `${snapshot.kpis.customerCount} customers` : ''}
                      </Text>
                    </Pressable>

                    <Pressable style={styles.kpiCard} onPress={() => openModuleSheet('products')}>
                      <View style={styles.kpiHead}>
                        <Text style={styles.kpiLabel}>Stock value</Text>
                        <Package size={16} color={palette.amber} />
                      </View>
                      <Text style={styles.kpiValue}>
                        {snapshot ? compactInrFromPaise(snapshot.kpis.inventoryValuePaise) : '—'}
                      </Text>
                      <Text style={styles.kpiDeltaWarn}>
                        {snapshot ? `${snapshot.kpis.productCount} products` : ''}
                      </Text>
                    </Pressable>
                  </View>
                );
              }

              if (key === 'actions') {
                return (
                  <View key="actions" style={styles.sectionBlock}>
                    <View style={styles.sectionHead}>
                      <View>
                        <Text style={styles.sectionTitle}>Quick actions</Text>
                        <Text style={styles.sectionSub}>Common counter workflows</Text>
                      </View>
                    </View>
                    <View style={styles.quickRow}>
                      {[
                        {
                          label: 'New sale',
                          bg: palette.limeSoft,
                          border: palette.limeBorder,
                          icon: <IndianRupee size={19} color={palette.lime} />,
                          onPress: () => openQuickSheet('sale'),
                        },
                        {
                          label: 'Stock in',
                          bg: palette.blueSoft,
                          border: palette.blueBorder,
                          icon: <PackagePlus size={19} color={palette.blue} />,
                          onPress: () => openQuickSheet('stock'),
                        },
                        {
                          label: 'Purchase',
                          bg: palette.amberSoft,
                          border: palette.amberBorder,
                          icon: <FileText size={19} color={palette.amber} />,
                          onPress: () => openModuleSheet(session ? 'purchase' : 'auth'),
                        },
                        {
                          label: 'Expense',
                          bg: palette.redSoft,
                          border: palette.redBorder,
                          icon: <ReceiptText size={19} color={palette.red} />,
                          onPress: () => openQuickSheet('expense'),
                        },
                      ].map((qa) => (
                        <Pressable key={qa.label} style={styles.quickTile} onPress={qa.onPress}>
                          <View style={[styles.quickIconBox, { backgroundColor: qa.bg, borderColor: qa.border }]}>
                            {qa.icon}
                          </View>
                          <Text style={styles.quickLabel}>{qa.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              }

              if (key === 'pulse') {
                return (
                  <View key="pulse" style={styles.pulseCard}>
                    <View style={styles.pulseHead}>
                      <View>
                        <Text style={styles.cardHeading}>Business pulse</Text>
                        <Text style={styles.sectionSub}>Sales vs expenses · 7 days</Text>
                      </View>
                      <Pressable style={styles.linkBtn} onPress={() => setTab('insights')}>
                        <Text style={styles.linkText}>Insights</Text>
                        <ChevronRight size={15} color={palette.lime} />
                      </Pressable>
                    </View>
                    <PulseChart data={snapshot?.dailyTrend ?? []} height={162} />
                  </View>
                );
              }

              if (key === 'customers' && someCustomers.length > 0) {
                return (
                  <View key="customers" style={styles.sectionBlock}>
                    <View style={styles.sectionHead}>
                      <View>
                        <Text style={styles.sectionTitle}>Customers</Text>
                        <Text style={styles.sectionSub}>Tap one to see what they owe</Text>
                      </View>
                      <Pressable style={styles.linkBtn} onPress={() => openModuleSheet('customers')}>
                        <Text style={styles.linkText}>View all</Text>
                        <ChevronRight size={15} color={palette.lime} />
                      </Pressable>
                    </View>
                    <View style={styles.groupCard}>
                      {someCustomers.map((c, idx) => (
                        <Pressable
                          key={c.id}
                          style={[styles.groupRow, idx < someCustomers.length - 1 && styles.rowBorder]}
                          onPress={() => openModuleSheet('customer-detail', c.id)}
                        >
                          <View style={styles.custInitials}>
                            <Text style={styles.custInitialsText}>{getInitials(c.displayName)}</Text>
                          </View>
                          <View style={styles.flex1}>
                            <View style={styles.nameDotRow}>
                              <Text style={styles.rowTitle} numberOfLines={1}>
                                {c.displayName}
                              </Text>
                            </View>
                            <Text style={styles.rowSub}>{c.phone || 'Customer account'}</Text>
                          </View>
                          <ChevronRight size={16} color={palette.faint} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              }

              if (key === 'approvals' && pendingApprovals.length > 0) {
                return (
                  <View key="approvals" style={styles.sectionBlock}>
                    <View style={styles.sectionHead}>
                      <View>
                        <Text style={styles.sectionTitle}>Needs authorization</Text>
                        <Text style={styles.sectionSub}>Waiting for your decision</Text>
                      </View>
                      <Pressable style={styles.linkBtn} onPress={() => setTab('approvals')}>
                        <Text style={styles.linkText}>{pendingApprovals.length} pending</Text>
                        <ChevronRight size={15} color={palette.lime} />
                      </Pressable>
                    </View>
                    <View style={{ gap: 10 }}>
                      {pendingApprovals.slice(0, 2).map((a) => (
                        <Pressable key={a.id} style={styles.approvalPreview} onPress={() => setTab('approvals')}>
                          <View style={styles.approvalIconBox}>
                            <CheckCheck size={19} color={palette.amber} />
                          </View>
                          <View style={styles.flex1}>
                            <Text style={styles.rowTitle} numberOfLines={1}>
                              {a.title}
                            </Text>
                            <Text style={styles.rowSub} numberOfLines={1}>
                              {a.detail}
                            </Text>
                          </View>
                          <ChevronRight size={16} color={palette.faint} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              }

              if (key === 'stock' && someProducts.length > 0) {
                return (
                  <View key="stock" style={styles.sectionBlock}>
                    <View style={styles.sectionHead}>
                      <View>
                        <Text style={styles.sectionTitle}>Products</Text>
                        <Text style={styles.sectionSub}>From your product list</Text>
                      </View>
                      <Pressable style={styles.linkBtn} onPress={() => openModuleSheet('products')}>
                        <Text style={styles.linkText}>Manage</Text>
                        <ChevronRight size={15} color={palette.lime} />
                      </Pressable>
                    </View>
                    <View style={styles.groupCard}>
                      {someProducts.map((p, idx) => (
                        <Pressable
                          key={p.id}
                          style={[styles.groupRow, idx < someProducts.length - 1 && styles.rowBorder]}
                          onPress={() => openModuleSheet('products')}
                        >
                          <View style={styles.warnIconBox}>
                            <Package size={17} color={palette.amber} />
                          </View>
                          <View style={styles.flex1}>
                            <Text style={styles.rowTitle} numberOfLines={1}>
                              {p.name}
                            </Text>
                            <Text style={styles.rowSubMono}>{p.variants?.[0]?.sku ?? 'SKU'}</Text>
                          </View>
                          <Text style={styles.linkText}>View</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              }

              return null;
            })}

            {/* Recent Sales */}
            {snapshot && snapshot.sales.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHead}>
                  <View>
                    <Text style={styles.sectionTitle}>Recent sales</Text>
                    <Text style={styles.sectionSub}>Posted invoices &amp; returns</Text>
                  </View>
                  <Pressable style={styles.linkBtn} onPress={() => openModuleSheet('sales')}>
                    <Text style={styles.linkText}>View all</Text>
                    <ChevronRight size={15} color={palette.lime} />
                  </Pressable>
                </View>
                <View style={styles.groupCard}>
                  {snapshot.sales.slice(0, 4).map((s, idx) => (
                    <Pressable
                      key={s.id}
                      style={[styles.groupRow, idx < Math.min(4, snapshot.sales.length) - 1 && styles.rowBorder]}
                      onPress={() => openModuleSheet('sale-detail', s.id)}
                    >
                      <View style={styles.saleIconBox}>
                        <ReceiptText size={17} color={palette.lime} />
                      </View>
                      <View style={styles.flex1}>
                        <Text style={styles.rowTitle}>{s.invoiceNumber}</Text>
                        <Text style={styles.rowSub}>{s.saleDate} • {s.status}</Text>
                      </View>
                      <Text style={styles.amountPos}>{formatInrFromPaise(s.totalPaise)}</Text>
                      <ChevronRight size={16} color={palette.faint} />
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {/* Open Business Workspace CTA */}
            <Pressable style={styles.workspaceCta} onPress={() => setTab('more')}>
              <View style={styles.workspaceCtaIcon}>
                <LayoutGrid size={21} color={palette.limeInk} />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.workspaceCtaTitle}>Open business workspace</Text>
                <Text style={styles.rowSub}>
                  Sales, customers, inventory, purchases &amp; accounting
                </Text>
              </View>
              <ChevronRight size={18} color={palette.lime} />
            </Pressable>

          </>
        )}

        {/* ===================== INSIGHTS TAB ===================== */}
        {tab === 'insights' && (
          <>
            <View style={styles.pageHead}>
              <View>
                <Text style={styles.pageEyebrow}>ADAPTIVE ANALYTICS</Text>
                <Text style={styles.pageTitle}>Business insights</Text>
              </View>
              <View style={styles.bluePill}>
                <Text style={styles.bluePillText}>
                  {session ? getInitials(session.businessName) : 'INR'}
                </Text>
              </View>
            </View>

            <View style={styles.briefingCard}>
              <View style={styles.briefingBar} />
              <View style={styles.briefingTop}>
                <Sparkles size={15} color={palette.lime} />
                <Text style={styles.briefingEyebrow}>VYAVORA SYNTHESIS</Text>
              </View>
              <Text style={styles.briefingBody}>
                Net margin is <Text style={styles.briefingStrong}>{netMarginPct}%</Text>. Trial Balance is{' '}
                <Text style={styles.briefingStrong}>
                  {snapshot?.trialBalanceBalanced ? 'BALANCED' : 'not checked yet'}
                </Text>{' '}
                and Balance Sheet is{' '}
                <Text style={styles.briefingStrong}>
                  {snapshot?.balanceSheetBalanced ? 'BALANCED' : 'not checked yet'}
                </Text>
                . Total posted debits:{' '}
                <Text style={styles.briefingStrong}>
                  {snapshot ? formatInrFromPaise(snapshot.totalDebitsPaise) : '₹0'}
                </Text>
                .
              </Text>
              <Pressable style={styles.linkBtn} onPress={() => openModuleSheet('accounting')}>
                <Text style={styles.linkText}>Inspect book position</Text>
                <ArrowRight size={14} color={palette.lime} />
              </Pressable>
            </View>

            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <CircleDollarSign size={17} color={palette.lime} />
                <Text style={[styles.kpiLabel, { marginTop: 8 }]}>Net sales</Text>
                <Text style={styles.kpiValue}>
                  {snapshot ? compactInrFromPaise(snapshot.kpis.salesPaise) : '—'}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <TrendingUp size={17} color={palette.lime} />
                <Text style={[styles.kpiLabel, { marginTop: 8 }]}>Net profit</Text>
                <Text style={styles.kpiValue}>
                  {snapshot ? compactInrFromPaise(snapshot.kpis.profitPaise) : '—'}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <WalletCards size={17} color={palette.amber} />
                <Text style={[styles.kpiLabel, { marginTop: 8 }]}>Receivables</Text>
                <Text style={styles.kpiValue}>
                  {snapshot ? compactInrFromPaise(snapshot.kpis.receivablesPaise) : '—'}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <BarChart3 size={17} color={palette.green} />
                <Text style={[styles.kpiLabel, { marginTop: 8 }]}>Net margin</Text>
                <Text style={styles.kpiValue}>{netMarginPct}%</Text>
              </View>
            </View>

            <View style={styles.pulseCard}>
              <View style={styles.pulseHead}>
                <View>
                  <Text style={styles.cardHeading}>Revenue momentum</Text>
                  <Text style={styles.sectionSub}>Sales vs expenses · last 7 days</Text>
                </View>
              </View>
              <PulseChart data={snapshot?.dailyTrend ?? []} height={176} />
            </View>

            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>Expenses summary</Text>
              <View style={styles.groupCard}>
                {snapshot && snapshot.expenses.length > 0 ? (
                  snapshot.expenses.slice(0, 6).map((e, idx) => (
                    <View
                      key={e.id}
                      style={[styles.groupRow, idx < Math.min(6, snapshot.expenses.length) - 1 && styles.rowBorder]}
                    >
                      <View style={styles.flex1}>
                        <Text style={styles.rowTitle}>{e.description}</Text>
                        <Text style={styles.rowSub}>{e.expenseNumber} · {e.paymentStatus}</Text>
                      </View>
                      <Text style={styles.amountNeg}>{formatInrFromPaise(e.totalPaise)}</Text>
                    </View>
                  ))
                ) : (
                  <View style={styles.emptyBox}>
                    <Text style={styles.rowSub}>No expenses posted yet. Use Quick Actions on Home.</Text>
                  </View>
                )}
              </View>
            </View>
          </>
        )}

        {/* ===================== APPROVALS TAB ===================== */}
        {tab === 'approvals' && (
          <>
            <View style={styles.pageHead}>
              <View>
                <Text style={styles.pageEyebrow}>OWNER AUTHORIZATION</Text>
                <Text style={styles.pageTitle}>Approvals</Text>
              </View>
              <View style={styles.amberPill}>
                <Text style={styles.amberPillText}>{pendingApprovals.length} pending</Text>
              </View>
            </View>

            <View style={styles.segmentedWell}>
              {(['pending', 'resolved'] as const).map((item) => (
                <Pressable
                  key={item}
                  style={[styles.segBtn, approvalFilter === item && styles.segBtnActive]}
                  onPress={() => setApprovalFilter(item)}
                >
                  <Text style={[styles.segText, approvalFilter === item && styles.segTextActive]}>
                    {item[0]!.toUpperCase() + item.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            {approvalFilter === 'pending' && session && (
              <AgentActionCards apiBaseUrl={apiBaseUrl} session={session} onChanged={() => void reloadFigures(session)} />
            )}

            {filteredApprovals.length > 0 ? (
              filteredApprovals.map((a) => (
                <View key={a.id} style={styles.approvalCard}>
                  <View style={styles.approvalTop}>
                    <View style={styles.approvalIconBox}>
                      <CheckCheck size={19} color={palette.amber} />
                    </View>
                    <View style={styles.flex1}>
                      <View style={styles.neutralTag}>
                        <Text style={styles.neutralTagText}>{a.kind}</Text>
                      </View>
                      <Text style={[styles.rowTitle, { marginTop: 6 }]}>{a.title}</Text>
                      <Text style={styles.rowSub}>{a.detail}</Text>
                    </View>
                    <Text style={a.status === 'pending' ? styles.badgeWarn : styles.badgeOk}>
                      {a.status.toUpperCase()}
                    </Text>
                  </View>
                  {a.kind === 'STOCKTAKE' && a.status === 'pending' && session && (
                    <Pressable
                      style={styles.primaryBtn}
                      onPress={() => {
                        void approveQuickStocktake(apiBaseUrl, session, a.entityId)
                          .then(() => {
                            showToast('Stocktake variance approved');
                            return reloadFigures(session);
                          })
                          .catch((e: unknown) => showToast(`Not approved. ${e instanceof Error ? e.message : String(e)}`));
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Approve Variance</Text>
                    </Pressable>
                  )}
                </View>
              ))
            ) : (
              <View style={styles.emptyCenter}>
                <CheckCheck size={30} color={palette.green} />
                <Text style={[styles.sectionTitle, { marginTop: 10 }]}>Nothing in this queue</Text>
                <Text style={[styles.rowSub, { textAlign: 'center' }]}>
                  Stocktake variances and supplier discrepancies appear here automatically.
                </Text>
              </View>
            )}
          </>
        )}

        {/* ===================== MORE TAB ===================== */}
        {tab === 'more' && (
          <>
            <View style={styles.pageHead}>
              <View>
                <Text style={styles.pageEyebrow}>ANDROID WORKSPACE</Text>
                <Text style={styles.pageTitle}>Your business OS</Text>
              </View>
              <Pressable style={styles.avatarBtn} onPress={() => openModuleSheet('settings')}>
                <Text style={styles.avatarText}>{ownerInitials}</Text>
              </Pressable>
            </View>

            <Pressable style={styles.workspaceCta} onPress={handleOpenVoice}>
              <View style={styles.workspaceCtaIcon}>
                <LayoutGrid size={21} color={palette.limeInk} />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.workspaceCtaTitle}>Dynamic workspace launcher</Text>
                <Text style={styles.rowSub}>Compose contextual views with Vyavora</Text>
              </View>
              <ChevronRight size={18} color={palette.lime} />
            </Pressable>

            <View style={styles.sectionBlock}>
              <View style={styles.sectionHead}>
                <View>
                  <Text style={styles.sectionTitle}>Modules</Text>
                  <Text style={styles.sectionSub}>Everything in your business</Text>
                </View>
              </View>
              <View style={styles.moduleGrid}>
                {(
                  [
                    { id: 'sales' as const, label: 'Sales & POS', count: snapshot?.kpis.salesCount ?? 0, icon: <CircleDollarSign size={19} color={palette.lime} /> },
                    { id: 'customers' as const, label: 'Customers', count: snapshot?.kpis.customerCount ?? 0, icon: <UsersRound size={19} color={palette.lime} /> },
                    { id: 'products' as const, label: 'Inventory', count: snapshot?.kpis.productCount ?? 0, icon: <Package size={19} color={palette.lime} /> },
                    { id: 'purchase' as const, label: 'Purchases', count: undefined, icon: <ShoppingCart size={19} color={palette.lime} /> },
                    { id: 'suppliers' as const, label: 'Suppliers', count: snapshot?.kpis.supplierCount ?? 0, icon: <Truck size={19} color={palette.lime} /> },
                    { id: 'invoice' as const, label: 'Supplier bills', count: undefined, icon: <FileText size={19} color={palette.lime} /> },
                    { id: 'accounting' as const, label: 'Accounting', count: undefined, icon: <BookOpenText size={19} color={palette.lime} /> },
                    { id: 'settings' as const, label: 'Settings', count: undefined, icon: <Settings size={19} color={palette.lime} /> },
                  ] as const
                ).map((m) => (
                  <Pressable
                    key={m.id}
                    accessibilityLabel={`mod-${m.id}`}
                    testID={`mod-${m.id}`}
                    style={styles.moduleTile}
                    onPress={() => openModuleSheet(m.id)}
                  >
                    <View style={styles.moduleIconBox}>{m.icon}</View>
                    <View style={styles.moduleFooter}>
                      <Text style={styles.moduleLabel}>
                        {m.count !== undefined ? `${m.label} (${m.count})` : m.label}
                      </Text>
                      <ChevronRight size={15} color={palette.faint} />
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.groupCard}>
              <Pressable style={[styles.groupRow, styles.rowBorder]} onPress={() => setTab('insights')}>
                <BarChart3 size={19} color={palette.lime} />
                <Text style={[styles.rowTitle, styles.flex1]}>Business analytics</Text>
                <ChevronRight size={16} color={palette.faint} />
              </Pressable>
              <Pressable style={[styles.groupRow, styles.rowBorder]} onPress={() => openModuleSheet('session')}>
                <Layers3 size={19} color={palette.lime} />
                <Text style={[styles.rowTitle, styles.flex1]}>Assistant history</Text>
                <ChevronRight size={16} color={palette.faint} />
              </Pressable>
              <Pressable style={[styles.groupRow, styles.rowBorder]} onPress={() => openModuleSheet('language')}>
                <Mic size={19} color={palette.lime} />
                <Text style={[styles.rowTitle, styles.flex1]}>Voice language ({voiceLanguage})</Text>
                <ChevronRight size={16} color={palette.faint} />
              </Pressable>
              <Pressable style={styles.groupRow} onPress={() => openModuleSheet('auth')}>
                <UsersRound size={19} color={palette.lime} />
                <Text style={[styles.rowTitle, styles.flex1]}>Account</Text>
                <ChevronRight size={16} color={palette.faint} />
              </Pressable>
            </View>

            {/* Test buttons for development. Leave them out of the shop's app. */}
            {showDemo && (
              <>
                <View style={styles.diagCard}>
                  <Text style={styles.cardHeading}>Native Kotlin Modules</Text>
                  <Text style={styles.diagText} testID="bridge-mode">
                    Bridge: {bridges.nativeBacked ? 'KOTLIN NATIVE' : 'JS FALLBACK'}
                  </Text>
                  <Text style={styles.diagText} testID="device-info">
                    Device: {bioInfo?.deviceModel ?? 'Detecting...'} • Android {bioInfo?.androidVersion ?? '?'}
                  </Text>
                  <Text style={styles.diagText} testID="biometrics-status">
                    Biometrics: {bioInfo?.available ? 'READY' : (bioInfo?.reason ?? 'CHECKING')}
                  </Text>
                  <Text style={styles.highlightText} testID="voice-state">
                    {voiceLabel}
                  </Text>
                  <Text style={styles.rowSub} testID="offline-pending-count">
                    Pending Offline: {pendingCount} (PENDING)
                  </Text>
                  <View style={styles.buttonRow}>
                    <Pressable
                      accessibilityLabel="btn-test-voice"
                      testID="btn-test-voice"
                      style={[styles.secondaryBtn, styles.flex1]}
                      onPress={handleTestVoice}
                    >
                      <Text style={styles.secondaryBtnText}>Test Voice Kotlin</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="btn-queue-offline"
                      testID="btn-queue-offline"
                      style={[styles.secondaryBtn, styles.flex1]}
                      onPress={handleQueueOffline}
                    >
                      <Text style={styles.secondaryBtnText}>Queue Offline Kotlin</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.diagCard}>
                  <Text style={styles.cardHeading}>Live Phase 1 Accounting E2E</Text>
                  <Pressable
                    accessibilityLabel="btn-run-e2e"
                    testID="btn-run-e2e"
                    style={[styles.primaryBtn, e2eRunning && styles.disabled]}
                    disabled={e2eRunning}
                    onPress={() => {
                      void handleRunLiveE2e();
                    }}
                  >
                    <Text style={styles.primaryBtnText}>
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

                <View style={styles.diagCard}>
                  <Text style={styles.cardHeading}>{`Live Phase 2 Commerce E2E (${PHASE2_ACTION_COUNT} Actions)`}</Text>
                  <Pressable
                    accessibilityLabel="btn-run-phase2-e2e"
                    testID="btn-run-phase2-e2e"
                    style={[styles.primaryBtn, p2Running && styles.disabled]}
                    disabled={p2Running}
                    onPress={() => {
                      void handleRunPhase2E2e();
                    }}
                  >
                    <Text style={styles.primaryBtnText}>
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
          </>
        )}
      </ScrollView>

      {/* Compact Voice Dock (when minimized) */}
      {dockVisible && (
        <View style={styles.dockWrap}>
          <Pressable style={styles.dockLeft} onPress={() => setVoiceExpanded(true)}>
            <View style={styles.dockIcon}>
              <AudioLines size={19} color={palette.lime} />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.dockTitle}>
                Voice docked · {String(Math.floor(voiceElapsed / 60)).padStart(2, '0')}:{String(voiceElapsed % 60).padStart(2, '0')}
              </Text>
              <Text style={styles.rowSub} numberOfLines={1}>
                {voiceTranscript || voiceResponse || 'Context preserved · tap to expand'}
              </Text>
            </View>
          </Pressable>
          <Pressable style={styles.dockClose} onPress={handleEndVoice}>
            <X size={18} color={palette.muted} />
          </Pressable>
        </View>
      )}

      {/* Bottom OS Nav + Floating Lime Center Orb */}
      <View style={styles.bottomNav}>
        <Pressable
          accessibilityLabel="tab-home"
          testID="tab-home"
          style={styles.navItem}
          onPress={() => setTab('home')}
        >
          <View style={[styles.navPill, tab === 'home' && styles.navPillActive]}>
            <Home size={20} color={tab === 'home' ? palette.lime : palette.muted} />
          </View>
          <Text style={[styles.navText, tab === 'home' && styles.navTextActive]}>Home</Text>
        </Pressable>

        <Pressable
          accessibilityLabel="tab-insights"
          testID="tab-insights"
          style={styles.navItem}
          onPress={() => setTab('insights')}
        >
          <View style={[styles.navPill, tab === 'insights' && styles.navPillActive]}>
            <BarChart3 size={20} color={tab === 'insights' ? palette.lime : palette.muted} />
          </View>
          <Text style={[styles.navText, tab === 'insights' && styles.navTextActive]}>Insights</Text>
        </Pressable>

        <View style={styles.orbSlot}>
          <Pressable
            accessibilityLabel="btn-voice-orb"
            testID="btn-voice-orb"
            style={styles.voiceOrb}
            onPress={handleOpenVoice}
          >
            {voiceActive ? (
              <AudioLines size={24} color={palette.limeInk} />
            ) : (
              <Mic size={24} color={palette.limeInk} />
            )}
            {voiceActive && <View style={styles.orbActiveDot} />}
          </Pressable>
          <Text style={styles.voiceOrbLabel}>Vyavora</Text>
        </View>

        <Pressable
          accessibilityLabel="tab-approvals"
          testID="tab-approvals"
          style={styles.navItem}
          onPress={() => setTab('approvals')}
        >
          <View style={[styles.navPill, tab === 'approvals' && styles.navPillActive]}>
            <CheckCheck size={20} color={tab === 'approvals' ? palette.lime : palette.muted} />
            {pendingApprovals.length > 0 && (
              <View style={styles.navBadge}>
                <Text style={styles.navBadgeText}>{pendingApprovals.length}</Text>
              </View>
            )}
          </View>
          <Text style={[styles.navText, tab === 'approvals' && styles.navTextActive]}>Approvals</Text>
        </Pressable>

        <Pressable
          accessibilityLabel="tab-more"
          testID="tab-more"
          style={styles.navItem}
          onPress={() => setTab('more')}
        >
          <View style={[styles.navPill, tab === 'more' && styles.navPillActive]}>
            <Menu size={20} color={tab === 'more' ? palette.lime : palette.muted} />
          </View>
          <Text style={[styles.navText, tab === 'more' && styles.navTextActive]}>More</Text>
        </Pressable>
      </View>

      <VoiceOverlay
        visible={voiceActive && voiceExpanded}
        voiceState={voiceState}
        nativeBacked={bridges.nativeBacked}
        businessName={session?.businessName ?? 'Not connected'}
        voiceLanguage={voiceLanguage}
        transcript={voiceTranscript}
        response={voiceResponse}
        elapsedSec={voiceElapsed}
        onMinimize={() => setVoiceExpanded(false)}
        onEnd={handleEndVoice}
        onCycleVoice={handleTestVoice}
        onQuickPrompt={handleVoicePrompt}
        onOpenBusiness={() => {
          setVoiceExpanded(false);
          openModuleSheet('business');
        }}
        onOpenLanguage={() => {
          setVoiceExpanded(false);
          openModuleSheet('language');
        }}
        onOpenSession={() => {
          setVoiceExpanded(false);
          openModuleSheet('session');
        }}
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
          const latest = getCurrentSession();
          if (!latest) return;
          const next: MobileSession = {
            ...latest,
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
        onLogin={async (email, password, totpCode) => {
          const next = await loginLiveMobileStore(apiBaseUrl, email, password, undefined, totpCode);
          setSession(next);
          await refreshSnapshot(next);
          showToast(`Signed in: ${next.businessName}`);
        }}
        onQuickDemo={handleConnectLiveStore}
        onSignOut={() => {
          // Offline, the phone still signs out; the server's copy then ends when it expires.
          if (session) logoutMobile(apiBaseUrl, session).catch(() => {});
          setSession(null);
          showToast('Signed out');
        }}
        onOpenShopDetails={() => {
          setModuleSheet(null);
          setShopDetailsOpen(true);
        }}
        onOpenQuickAction={(action) => openQuickSheet(action)}
        onRefresh={async () => {
          if (session) await reloadFigures(session);
        }}
        onToast={showToast}
      />

      <ActionSheetModal
        kind={sheetKind}
        onClose={() => setSheetKind(null)}
        onSubmitSale={async (quantity, unitPricePaise, key) => {
          const s = requireSession();
          const res = await createQuickSale(apiBaseUrl, s, quantity, unitPricePaise, key);
          showToast(`Sale saved: ${res.invoiceNumber}`);
          void reloadFigures(s);
        }}
        onSubmitStock={async (quantity, unitCostPaise, key) => {
          const s = requireSession();
          const res = await createQuickGrn(apiBaseUrl, s, quantity, unitCostPaise, key);
          showToast(`Stock received: ${res.grnNumber}`);
          void reloadFigures(s);
        }}
        onSubmitExpense={async (description, amountPaise, key) => {
          const s = requireSession();
          const res = await createQuickExpense(apiBaseUrl, s, description, amountPaise, key);
          showToast(`Expense saved: ${res.expenseNumber}`);
          void reloadFigures(s);
        }}
        onSubmitCustomer={async (displayName, phone) => {
          const s = requireSession();
          await createQuickCustomer(apiBaseUrl, s, displayName, phone);
          showToast(`Customer added: ${displayName}`);
          void reloadFigures(s);
        }}
      />

      {shopDetailsOpen && session && (
        <ShopDetailsScreen
          apiBaseUrl={apiBaseUrl}
          session={session}
          onBack={() => setShopDetailsOpen(false)}
          onSaved={(details) => {
            setShopDetailsOpen(false);
            const latest = getCurrentSession();
            if (latest) setSession({ ...latest, businessName: details.displayName });
            showToast('Shop details saved');
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.bg },
  flex1: { flex: 1 },
  disabled: { opacity: 0.55 },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) + 8 : 10,
    paddingBottom: 6,
  },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logoMark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: palette.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMarkText: { color: palette.limeInk, fontSize: 16, fontWeight: '800' },
  brandTitle: { color: palette.text, fontSize: 16, fontWeight: '700', letterSpacing: -0.3 },
  androidPill: {
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  androidPillText: { color: palette.lime, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  appBarRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: palette.lime,
    borderWidth: 1.5,
    borderColor: palette.bg,
  },
  avatarBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: palette.avatarBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: palette.avatarInk, fontSize: 12, fontWeight: '700' },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryOk: { backgroundColor: palette.aiSurface, borderColor: palette.limeBorder },
  telemetryErr: { backgroundColor: palette.redSoft, borderColor: palette.redBorder },
  telemetryPending: { backgroundColor: palette.surface, borderColor: palette.lineSoft },
  telemetryDot: { width: 6, height: 6, borderRadius: 3 },
  telemetryText: { color: palette.muted, fontSize: 10, fontWeight: '600', letterSpacing: 0.3 },
  toastBox: {
    marginHorizontal: 14,
    marginBottom: 6,
    borderRadius: 14,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.green,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  toastText: { color: palette.green, fontSize: 12, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollBody: { paddingHorizontal: 14, paddingBottom: 28, gap: 14 },
  bizCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  bizIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bizCardName: { color: palette.text, fontSize: 14, fontWeight: '700' },
  bizCardSub: { color: palette.muted, fontSize: 11.5, marginTop: 1 },
  heroWrap: { marginTop: 2 },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  syncDot: { width: 7, height: 7, borderRadius: 4 },
  syncText: { color: palette.muted, fontSize: 12, fontWeight: '500' },
  heroGreeting: {
    color: palette.text,
    fontSize: 29,
    fontWeight: '700',
    lineHeight: 33,
    letterSpacing: -0.9,
    marginTop: 6,
  },
  connectCard: {
    backgroundColor: palette.aiSurface,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  connectHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  connectEyebrow: { color: palette.lime, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  connectTitle: { color: palette.text, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  adaptiveWrap: { gap: 8 },
  adaptiveHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monoLabel: { color: palette.faint, fontSize: 10, fontWeight: '600', letterSpacing: 1.1 },
  customizeBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 4, paddingVertical: 2 },
  customizeText: { color: palette.lime, fontSize: 11.5, fontWeight: '600' },
  segmentedWell: {
    flexDirection: 'row',
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    borderRadius: 16,
    padding: 4,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: { backgroundColor: palette.surface2 },
  segText: { color: palette.muted, fontSize: 12, fontWeight: '600' },
  segTextActive: { color: palette.lime },
  modeDetail: { color: palette.muted, fontSize: 11.5 },
  briefingCard: {
    backgroundColor: palette.aiSurface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    padding: 16,
    gap: 12,
    overflow: 'hidden',
  },
  briefingBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3.5,
    backgroundColor: palette.lime,
  },
  briefingTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sparkBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  briefingEyebrow: { color: palette.lime, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  priorityPill: {
    marginLeft: 'auto',
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  priorityPillText: { color: palette.lime, fontSize: 10, fontWeight: '700' },
  briefingBody: { color: palette.muted, fontSize: 13.5, lineHeight: 21 },
  briefingStrong: { color: palette.text, fontWeight: '700' },
  briefingBtns: { flexDirection: 'row', gap: 10 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: palette.lime,
    borderRadius: 15,
    minHeight: 46,
    paddingHorizontal: 14,
  },
  primaryBtnText: { color: palette.limeInk, fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.line,
    borderRadius: 15,
    minHeight: 46,
    paddingHorizontal: 14,
  },
  secondaryBtnText: { color: palette.text, fontSize: 12.5, fontWeight: '600' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  kpiCard: {
    width: '48.4%',
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 14,
    gap: 4,
  },
  kpiHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kpiLabel: { color: palette.muted, fontSize: 12 },
  kpiValue: { color: palette.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.6, marginTop: 6, fontVariant: ['tabular-nums'] },
  kpiDeltaPos: { color: palette.green, fontSize: 11, fontWeight: '600', marginTop: 2 },
  kpiDeltaWarn: { color: palette.amber, fontSize: 11, fontWeight: '600', marginTop: 2 },
  sectionBlock: { gap: 10 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  sectionTitle: { color: palette.text, fontSize: 16.5, fontWeight: '700', letterSpacing: -0.3 },
  sectionSub: { color: palette.muted, fontSize: 11.5, marginTop: 1 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 },
  linkText: { color: palette.lime, fontSize: 12, fontWeight: '600' },
  quickRow: { flexDirection: 'row', gap: 8 },
  quickTile: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 7,
  },
  quickIconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: { color: palette.text, fontSize: 11, fontWeight: '600' },
  pulseCard: {
    backgroundColor: palette.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    paddingTop: 14,
    paddingBottom: 6,
    overflow: 'hidden',
  },
  pulseHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 4,
  },
  cardHeading: { color: palette.text, fontSize: 15.5, fontWeight: '700', letterSpacing: -0.2 },
  groupCard: {
    backgroundColor: palette.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    overflow: 'hidden',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: palette.lineSoft },
  custInitials: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  custInitialsText: { color: palette.muted, fontSize: 12, fontWeight: '700' },
  nameDotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  warnDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.amber },
  rowTitle: { color: palette.text, fontSize: 13.5, fontWeight: '600' },
  rowSub: { color: palette.muted, fontSize: 11.5, marginTop: 1 },
  rowSubMono: { color: palette.faint, fontSize: 10.5, fontVariant: ['tabular-nums'], marginTop: 1 },
  rightCol: { alignItems: 'flex-end' },
  rowAmount: { color: palette.text, fontSize: 13.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  amountPos: { color: palette.green, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  amountNeg: { color: palette.red, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  approvalPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 13,
  },
  approvalIconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: palette.amberSoft,
    borderWidth: 1,
    borderColor: palette.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warnIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: palette.amberSoft,
    borderWidth: 1,
    borderColor: palette.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saleIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspaceCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: palette.aiSurface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    padding: 15,
  },
  workspaceCtaIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: palette.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspaceCtaTitle: { color: palette.text, fontSize: 14.5, fontWeight: '700' },
  footerNote: { color: palette.faint, fontSize: 10, textAlign: 'center', lineHeight: 15, marginTop: 4 },
  pageHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 },
  pageEyebrow: { color: palette.lime, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  pageTitle: { color: palette.text, fontSize: 23, fontWeight: '700', letterSpacing: -0.5, marginTop: 2 },
  bluePill: {
    backgroundColor: palette.blueSoft,
    borderWidth: 1,
    borderColor: palette.blueBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  bluePillText: { color: palette.blue, fontSize: 11, fontWeight: '700' },
  amberPill: {
    backgroundColor: palette.amberSoft,
    borderWidth: 1,
    borderColor: palette.amberBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  amberPillText: { color: palette.amber, fontSize: 11, fontWeight: '700' },
  approvalCard: {
    backgroundColor: palette.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 15,
    gap: 12,
  },
  approvalTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  neutralTag: {
    alignSelf: 'flex-start',
    backgroundColor: palette.surface2,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  neutralTagText: { color: palette.muted, fontSize: 10, fontWeight: '700' },
  badgeWarn: { color: palette.amber, fontSize: 10, fontWeight: '700' },
  badgeOk: { color: palette.green, fontSize: 10, fontWeight: '700' },
  emptyBox: { padding: 18, alignItems: 'center' },
  emptyCenter: { paddingVertical: 48, alignItems: 'center', gap: 6 },
  moduleGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  moduleTile: {
    width: '48.4%',
    minHeight: 98,
    backgroundColor: palette.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 14,
    justifyContent: 'space-between',
  },
  moduleIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  moduleLabel: { color: palette.text, fontSize: 12.5, fontWeight: '600' },
  diagCard: {
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    padding: 14,
    gap: 8,
  },
  diagText: { color: palette.text, fontSize: 12.5 },
  highlightText: { color: palette.lime, fontSize: 12.5, fontWeight: '700' },
  buttonRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  resultBoxOk: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.lime,
  },
  resultTextOk: { color: palette.lime, fontSize: 11, fontWeight: '600' },
  resultBoxErr: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: palette.redSoft,
    borderWidth: 1,
    borderColor: palette.red,
  },
  resultTextErr: { color: palette.red, fontSize: 11 },
  actionList: {
    backgroundColor: '#111519',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: palette.lineSoft,
    gap: 2,
  },
  actionOk: { color: palette.green, fontSize: 10, fontFamily: 'monospace' },
  actionFail: { color: palette.red, fontSize: 10, fontFamily: 'monospace' },
  dockWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 10,
    borderRadius: 22,
    backgroundColor: palette.aiSurface,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    gap: 8,
  },
  dockLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dockIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.limeSoft,
    borderWidth: 1,
    borderColor: palette.limeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockTitle: { color: palette.text, fontSize: 12.5, fontWeight: '700' },
  dockClose: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  bottomNav: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
    height: Platform.OS === 'android' ? 86 : 74,
    backgroundColor: palette.surface,
    borderTopWidth: 1,
    borderTopColor: palette.line,
    paddingTop: 8,
    paddingHorizontal: 6,
    paddingBottom: Platform.OS === 'android' ? 14 : 6,
  },
  navItem: { flex: 1, alignItems: 'center', gap: 3 },
  navPill: {
    width: 48,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navPillActive: { backgroundColor: palette.limeSoft },
  navBadge: {
    position: 'absolute',
    top: -3,
    right: 3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: palette.amber,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  navBadgeText: { color: palette.bg, fontSize: 9, fontWeight: '800' },
  navText: { color: palette.muted, fontSize: 10.5, fontWeight: '500' },
  navTextActive: { color: palette.lime, fontWeight: '700' },
  orbSlot: { width: 72, alignItems: 'center' },
  voiceOrb: {
    marginTop: -26,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: palette.lime,
    borderWidth: 4,
    borderColor: palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbActiveDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: palette.green,
    borderWidth: 2,
    borderColor: palette.bg,
  },
  voiceOrbLabel: { color: palette.lime, fontSize: 10, fontWeight: '600', marginTop: 2 },
});
