import { StatusBar } from 'expo-status-bar';
import { BookOpenText, Package, ReceiptText, Store, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { AppState, BackHandler, Keyboard, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { getCurrentSession, logoutMobile, onSessionChange, setCurrentSession, shopRequest, type MobileSession } from './api/mobile-store';
import { loadSession, storeSession } from './api/session';
import type { PushTarget } from './lib/push-target';
import { clearPushes, onNewPushToken, onPushArrived, onPushTapped, startPush, type PushState } from './native/push';
import { AddButton, AddMenu } from './shop/add-menu';
import { AnswerScreen, AnswersScreen } from './shop/answers';
import { LockScreen, useAppLock, type AppLock } from './shop/app-lock';
import { BillScreen, BillsScreen } from './shop/bills';
import { CollectScreen } from './shop/collect';
import { BusinessCardScreen } from './shop/business-card';
import { DayEndScreen } from './shop/day-end';
import { EarlierScreen } from './shop/earlier';
import { HelpScreen } from './shop/help';
import { helpPlaceOf, VIEW_HELP } from './shop/help-places';
import { HomeScreen } from './shop/home';
import { BooksScreen, SettingsScreen } from './shop/more';
import { ExpensesScreen, MoneyScreen, MoveMoneyScreen, NewExpenseScreen } from './shop/money';
import { InViewContext, watchMotion } from './shop/motion';
import { NewBillScreen } from './shop/new-bill';
import { NewPurchaseScreen } from './shop/new-purchase';
import { NotificationsScreen } from './shop/notifications';
import { OpeningScreen } from './shop/opening';
import { photosLeftBehind } from './shop/pick-files';
import { PaperBillScreen, PaperBillsScreen } from './shop/paper-bills';
import { PartiesScreen, PartyScreen } from './shop/parties';
import { AnswerArrivedScreen, ArrivedScreen, PaymentScreen } from './shop/payments';
import { keepLook, keepTour, savedLook, savedTour } from './shop/prefs';
import { ProductScreen, ProductsScreen } from './shop/products';
import { OrderScreen, PurchaseScreen, PurchasesScreen } from './shop/purchases';
import { QrPaymentScreen, QrPaymentsScreen } from './shop/qr';
import { ReportScreen, ReportsScreen } from './shop/reports';
import { PurchaseReturnScreen, SaleReturnScreen } from './shop/returns';
import { SearchScreen } from './shop/search';
import { SignInScreen } from './shop/sign-in';
import { StatementScreen } from './shop/statement';
import { CountScreen, CountsScreen, StockScreen } from './shop/stock';
import { closeTop, LISTS, openForWalk, openList, openRoute, openTab, placeInView, START, swapTop, viewOf, type Place, type View as SectionView } from './shop/navigation';
import { addPaperBills, addUploads, sendAgain, setChoosing, startUploads } from './shop/uploads';
import { HelpContext, SectionContext, ShopContext, useKeyboard, WalkContext, type Route, type Shop, type Tab, type Walks } from './shop/use-shop';
import { Spot } from './shop/spots';
import { Tick } from './shop/touches';
import { Walkthrough } from './shop/walkthrough';
import { walkOf, type Walk } from '@vyavora/contracts';
import { palette, setLook, themed, type Look } from './theme';

const DEFAULT_API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:3000';

export function App({ apiBaseUrl = DEFAULT_API_BASE_URL }: { apiBaseUrl?: string } = {}): ReactElement {
  const [look, showLook] = useState<Look>(() => {
    const saved = savedLook();
    setLook(saved);
    return saved;
  });
  const [session, showSession] = useState<MobileSession | null>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState('');
  const [toast, setToast] = useState<{ id: number; text: string; problem: boolean } | null>(null);
  const showToast = useCallback((text: string, problem = false) => setToast({ id: Date.now(), text, problem }), []);
  useEffect(watchMotion, []);
  const lock = useAppLock();
  /** Nothing of the shop is loaded before the first unlock. Later the screens stay as they were left. */
  const [begun, setBegun] = useState(!lock.locked);
  if (!begun && !lock.locked) setBegun(true);
  /** A notification was tapped, and its page is still to be opened. */
  const [tapped, setTapped] = useState<PushTarget | null>(null);
  useEffect(() => onPushTapped(setTapped), []);

  /** Shows a sign-in, uses it for requests and keeps it on the phone. Null signs out. */
  const setSession = useCallback((next: MobileSession | null) => {
    setCurrentSession(next);
    showSession(next);
    setNote('');
    if (!next) {
      clearPushes();
      setTapped(null);
    }
    storeSession(next).catch(() => showToast('The phone could not keep you signed in.', true));
  }, [showToast]);

  useEffect(
    () =>
      onSessionChange((next) => {
        setSession(next);
        if (!next) setNote('Your sign-in has ended. Sign in again.');
      }),
    [setSession],
  );
  useEffect(() => {
    void loadSession().then((saved) => {
      // After leaving with Back, the app is drawn anew while the newest sign-in is still held here.
      const kept = getCurrentSession() ?? saved;
      if (kept) setSession(kept);
      setReady(true);
    });
  }, [setSession]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const signIn = (next: MobileSession) => {
    lock.open();
    setSession(next);
  };
  const signOutLocked = () => {
    const latest = getCurrentSession();
    if (latest) logoutMobile(apiBaseUrl, latest).catch(() => {});
    lock.switchOff();
    setSession(null);
  };

  const changeLook = (next: Look) => {
    setLook(next);
    keepLook(next);
    showLook(next);
  };

  return (
    <SafeAreaView style={styles.app}>
      <StatusBar translucent={false} backgroundColor={palette.bg} style={look === 'dark' ? 'light' : 'dark'} />
      {!ready ? null : session ? begun && (
        // A new shop starts on its own home page.
        <ShopApp key={session.businessId} apiBaseUrl={apiBaseUrl} session={session} setSession={setSession} look={look} onLook={changeLook} lock={lock} toast={showToast} tapped={lock.locked ? null : tapped} onOpened={setTapped} />
      ) : (
        <SignInScreen apiBaseUrl={apiBaseUrl} note={note} onSignedIn={signIn} />
      )}
      {session && (lock.locked || lock.covered) && <LockScreen locked={lock.locked} onOpen={lock.open} onSignOut={signOutLocked} />}
      {toast && (
        <View pointerEvents="none" style={styles.toastWrap}>
          <View style={styles.toast}>
            {/* One tick for each thing saved, also when they follow closely. */}
            {!toast.problem && <Tick key={toast.id} color={palette.bg} size={22} />}
            <Text accessibilityLiveRegion="polite" style={styles.toastText}>{toast.text}</Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const TABS: Array<{ id: Tab; label: string; icon: LucideIcon }> = [
  { id: 'today', label: 'Today', icon: Store },
  { id: 'sell', label: 'Sell', icon: ReceiptText },
  { id: 'stock', label: 'Stock', icon: Package },
  { id: 'books', label: 'Books', icon: BookOpenText },
];
const VIEWS: Array<{ id: SectionView; Screen: () => ReactElement }> = [
  { id: 'today', Screen: HomeScreen },
  { id: 'bills', Screen: BillsScreen },
  { id: 'paper-bills', Screen: PaperBillsScreen },
  { id: 'customers', Screen: () => <PartiesScreen kind="customer" /> },
  { id: 'collect', Screen: CollectScreen },
  { id: 'products', Screen: () => <ProductsScreen /> },
  { id: 'stock-now', Screen: StockScreen },
  { id: 'purchases', Screen: PurchasesScreen },
  { id: 'suppliers', Screen: () => <PartiesScreen kind="supplier" /> },
  { id: 'books', Screen: BooksScreen },
];
/** What the header of each view shows. Made once, so a list does not redraw when nothing changed. */
const SECTIONS = Object.fromEntries(
  VIEWS.map(({ id }) => {
    const lists = Object.values(LISTS).find((all) => all.some((l) => l.id === id)) ?? [];
    return [id, { lists, open: id === 'today' || id === 'books' ? null : id }];
  }),
);

function ShopApp({ apiBaseUrl, session, setSession, look, onLook, lock, toast, tapped, onOpened }: {
  apiBaseUrl: string;
  session: MobileSession;
  setSession: (session: MobileSession | null) => void;
  look: Look;
  onLook: (look: Look) => void;
  lock: AppLock;
  toast: Shop['toast'];
  tapped: PushTarget | null;
  onOpened: (next: null) => void;
}): ReactElement {
  const [place, setPlace] = useState<Place>(START);
  // Views opened once stay as they were left.
  const view = viewOf(place);
  const [opened, setOpened] = useState<SectionView[]>([view]);
  if (!opened.includes(view)) setOpened([...opened, view]);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const [push, setPush] = useState<PushState | null>(null);
  const typing = useKeyboard();
  const placeNow = useRef(place);
  placeNow.current = place;

  const changed = useCallback(() => setVersion((n) => n + 1), []);
  const shop = useMemo<Shop>(
    () => ({
      apiBaseUrl,
      session,
      version,
      changed,
      push,
      toast,
      go: (route) => {
        Keyboard.dismiss();
        setPlace((p) => openRoute(p, route));
      },
      replace: (route) => setPlace((p) => swapTop(p, route)),
      back: () => {
        Keyboard.dismiss();
        setPlace((p) => closeTop(p) ?? p);
      },
      goTab: (tab) => {
        Keyboard.dismiss();
        setPlace((p) => openTab(p, tab));
      },
      goList: (list) => {
        Keyboard.dismiss();
        setPlace((p) => openList(p, list));
      },
    }),
    [apiBaseUrl, session, version, changed, push, toast],
  );

  // This phone gets the shop's notifications for as long as it is signed in.
  useEffect(() => {
    let current = true;
    const register = (token: string) => shopRequest(apiBaseUrl, '/commerce/notifications/device', { method: 'PUT', body: { token, platform: 'ANDROID' } });
    const start = (ask: boolean) => void startPush(register, ask).then((state) => current && setPush(state));
    start(true);
    const stops = [onNewPushToken((token) => void register(token).catch(() => {})), onPushArrived(changed)];
    // They may have been allowed in the phone's settings meanwhile.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && start(false));
    return () => {
      current = false;
      sub.remove();
      stops.forEach((stop) => stop());
    };
  }, [apiBaseUrl, changed]);

  // A tapped notification opens Today or the customer's answer, in the shop it is about.
  useEffect(() => {
    if (!tapped) return;
    if (tapped.businessId === session.businessId) {
      onOpened(null);
      setAdding(false);
      changed();
      if (tapped.today) return shop.goTab('today');
      return shop.go(tapped.answerId ? { name: 'answer', id: tapped.answerId } : { name: 'notifications' });
    }
    let current = true;
    shopRequest<{ businesses: Array<{ id: string; displayName: string }> }>(apiBaseUrl, '/businesses').then(
      ({ businesses }) => {
        if (!current) return;
        const other = businesses.find((b) => b.id === tapped.businessId);
        if (other) return setSession({ ...(getCurrentSession() ?? session), businessId: other.id, businessName: other.displayName });
        onOpened(null);
        toast('This notification is for a shop you are not signed in to.', true);
      },
      () => {
        if (!current) return;
        onOpened(null);
        toast('The notification could not be opened. Look under the bell on Today.', true);
      },
    );
    return () => {
      current = false;
    };
    // The rest is as it was when the notification was tapped.
  }, [tapped]);
  // Leaving its screen ends a walkthrough.
  const [walk, setWalk] = useState<Walk | null>(null);
  const [offered, setOffered] = useState(() => !savedTour());
  const walkHere = walk !== null && walkOf(walk.id)?.place === placeInView(place);
  const walkNow = useRef(walkHere);
  walkNow.current = walkHere;
  useEffect(() => {
    if (walk && !walkHere) setWalk(null);
  }, [walk, walkHere]);
  const walks = useMemo<Walks>(() => {
    const answer = () => {
      setOffered(false);
      keepTour();
    };
    return {
      offered,
      answer,
      stop: () => setWalk(null),
      start: (id) => {
        const to = walkOf(id);
        if (!to) return;
        Keyboard.dismiss();
        if (id === 'tour') answer();
        setWalk({ id, at: 0 });
        setPlace((p) => openForWalk(p, to.place));
      },
    };
  }, [offered]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const next = closeTop(placeNow.current);
      if (next) setPlace(next);
      else if (walkNow.current) setWalk(null);
      return next !== null || walkNow.current;
    });
    return () => sub.remove();
  }, []);

  // Sends the photos the phone still keeps, and picks up one Android closed the app over.
  useEffect(() => {
    void (async () => {
      const owner = await startUploads(apiBaseUrl, changed);
      if (!owner) return;
      const photos = await photosLeftBehind(owner.since);
      if (photos.length > 0) {
        const isPaper = owner.to === 'NEW_PHOTO_BILL';
        await (isPaper ? addPaperBills(photos) : addUploads(owner, photos, 0));
        toast(isPaper ? 'The paper bill was added.' : 'The photo was added to its bill.');
      }
      await setChoosing(null);
    })().catch(() => {});
  }, [apiBaseUrl, changed, toast]);

  // Someone may have used the web while the phone was away.
  useEffect(() => {
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = true;
      else if (state === 'active' && away) {
        away = false;
        changed();
        sendAgain();
      }
    });
    return () => sub.remove();
  }, [changed]);

  const screenOf = (route: Route): ReactElement => {
    switch (route.name) {
      case 'new-bill': return <NewBillScreen />;
      case 'bill': return <BillScreen id={route.id} justSaved={route.justSaved ?? false} />;
      case 'paper-bills': return <PaperBillsScreen />;
      case 'paper-bill': return <PaperBillScreen id={route.id} />;
      case 'party': return <PartyScreen kind={route.kind} id={route.id} />;
      case 'statement': return <StatementScreen kind={route.kind} id={route.id} />;
      case 'suppliers': return <PartiesScreen kind="supplier" onBack={shop.back} />;
      case 'product': return <ProductScreen id={route.id} />;
      case 'running-low': return <ProductsScreen low onBack={shop.back} />;
      case 'search': return <SearchScreen />;
      case 'help': return <HelpScreen guide={route.guide} place={route.place} />;
      case 'settings':
        return (
          <SettingsScreen
            look={look}
            onLook={onLook}
            lock={lock}
            onSwitch={(b) => setSession({ ...(getCurrentSession() ?? session), businessId: b.id, businessName: b.displayName })}
            onSignOut={() => setSession(null)}
          />
        );
      case 'sale-return': return <SaleReturnScreen id={route.id} />;
      case 'payment': return <PaymentScreen kind={route.kind} partyId={route.partyId ?? null} />;
      case 'qr-payments': return <QrPaymentsScreen />;
      case 'qr-payment': return <QrPaymentScreen id={route.id} />;
      case 'qr-arrived': return <ArrivedScreen id={route.id} />;
      case 'answers': return <AnswersScreen />;
      case 'answer': return <AnswerScreen key={route.id} id={route.id} />;
      case 'answer-arrived': return <AnswerArrivedScreen id={route.id} />;
      case 'notifications': return <NotificationsScreen />;
      case 'purchases': return <PurchasesScreen />;
      case 'new-purchase': return <NewPurchaseScreen source={route} />;
      case 'purchase': return <PurchaseScreen id={route.id} />;
      case 'purchase-return': return <PurchaseReturnScreen id={route.id} />;
      case 'order': return <OrderScreen id={route.id} />;
      case 'stock': return <StockScreen />;
      case 'counts': return <CountsScreen />;
      case 'count': return <CountScreen id={route.id} />;
      case 'expenses': return <ExpensesScreen />;
      case 'new-expense': return <NewExpenseScreen />;
      case 'money': return <MoneyScreen />;
      case 'move-money': return <MoveMoneyScreen />;
      case 'business-card': return <BusinessCardScreen />;
      case 'opening': return <OpeningScreen />;
      case 'day-end': return <DayEndScreen date={route.date} />;
      case 'reports': return <ReportsScreen />;
      case 'report': return <ReportScreen show={route.show} />;
      case 'earlier': return <EarlierScreen show={route.show} />;
    }
  };

  const closeAdding = useCallback(() => setAdding(false), []);
  const tabButton = ({ id, label, icon: Icon }: (typeof TABS)[number]) => {
    const on = place.tab === id;
    return (
      <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} testID={`tab-${id}`} style={styles.tab} onPress={() => shop.goTab(id)}>
        <View style={[styles.tabIcon, on && styles.tabIconOn]}><Icon size={23} color={on ? palette.lime : palette.muted} /></View>
        <Text style={[styles.tabText, on && styles.tabOn]} numberOfLines={1}>{label}</Text>
      </Pressable>
    );
  };

  const covered = place.stack.length > 0;
  return (
    <ShopContext.Provider value={shop}>
      <WalkContext.Provider value={walks}>
      {/* A new look draws every screen again; where you are is kept above. */}
      <View key={look} style={styles.fill}>
        {VIEWS.filter((v) => opened.includes(v.id)).map(({ id, Screen }) => (
          <SectionContext.Provider key={id} value={SECTIONS[id] ?? null}>
            <InViewContext.Provider value={!covered && view === id}>
              <HelpContext.Provider value={VIEW_HELP[id]}>
                <View style={!covered && view === id ? styles.fill : styles.hidden}><Screen /></View>
              </HelpContext.Provider>
            </InViewContext.Provider>
          </SectionContext.Provider>
        ))}
        {place.stack.map((entry, i) => (
          <HelpContext.Provider key={entry.key} value={helpPlaceOf(entry.route)}>
            <InViewContext.Provider value={i === place.stack.length - 1}>
              <View style={i === place.stack.length - 1 ? styles.fill : styles.hidden}>{screenOf(entry.route)}</View>
            </InViewContext.Provider>
          </HelpContext.Provider>
        ))}
        {!covered && !typing && (
          <Spot name="sections">
          <View accessibilityRole="tablist" style={styles.tabs}>
            {TABS.slice(0, 2).map(tabButton)}
            <View style={styles.tab}>
              <Spot name="add"><AddButton open={adding} onPress={() => setAdding(true)} /></Spot>
            </View>
            {TABS.slice(2).map(tabButton)}
          </View>
          </Spot>
        )}
        {walkHere && <Walkthrough walk={walk} typing={typing} onMove={setWalk} />}
        <AddMenu open={adding} onClose={closeAdding} />
      </View>
      </WalkContext.Provider>
    </ShopContext.Provider>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    app: { flex: 1, backgroundColor: palette.bg },
    fill: { flex: 1 },
    hidden: { display: 'none' },
    tabs: { flexDirection: 'row', backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.line, paddingVertical: 6 },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 54 },
    // Android keeps the corners square when a background is only added later.
    tabIcon: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface },
    tabIconOn: { backgroundColor: palette.limeSoft },
    tabText: { color: palette.muted, fontSize: 13, fontWeight: '500' },
    tabOn: { color: palette.lime, fontWeight: '700' },
    toastWrap: { position: 'absolute', left: 16, right: 16, bottom: 84, alignItems: 'center' },
    toast: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.text, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14 },
    toastText: { flexShrink: 1, color: palette.bg, fontSize: 16, fontWeight: '600' },
  }),
);
