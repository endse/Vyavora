import { StatusBar } from 'expo-status-bar';
import { Home, Menu, Package, ReceiptText, UsersRound, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { AppState, BackHandler, Keyboard, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { getCurrentSession, onSessionChange, setCurrentSession, type MobileSession } from './api/mobile-store';
import { loadSession, storeSession } from './api/session';
import { BillScreen, BillsScreen } from './shop/bills';
import { DayEndScreen } from './shop/day-end';
import { EarlierScreen } from './shop/earlier';
import { HomeScreen } from './shop/home';
import { MoreScreen, SettingsScreen } from './shop/more';
import { ExpensesScreen, MoneyScreen, MoveMoneyScreen, NewExpenseScreen } from './shop/money';
import { NewBillScreen } from './shop/new-bill';
import { NewPurchaseScreen } from './shop/new-purchase';
import { OpeningScreen } from './shop/opening';
import { photosLeftBehind } from './shop/pick-files';
import { PaperBillScreen, PaperBillsScreen } from './shop/paper-bills';
import { PartiesScreen, PartyScreen } from './shop/parties';
import { PaymentScreen } from './shop/payments';
import { keepLook, savedLook } from './shop/prefs';
import { ProductScreen, ProductsScreen } from './shop/products';
import { OrderScreen, PurchaseScreen, PurchasesScreen } from './shop/purchases';
import { ReportScreen, ReportsScreen } from './shop/reports';
import { PurchaseReturnScreen, SaleReturnScreen } from './shop/returns';
import { SignInScreen } from './shop/sign-in';
import { CountScreen, CountsScreen, StockScreen } from './shop/stock';
import { closeTop, openRoute, START, swapTop, type Place } from './shop/navigation';
import { addPaperBills, addUploads, sendAgain, setChoosing, startUploads } from './shop/uploads';
import { ShopContext, useKeyboard, type Route, type Shop, type Tab } from './shop/use-shop';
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
  const [toast, setToast] = useState('');

  /** Shows a sign-in, uses it for requests and keeps it on the phone. Null signs out. */
  const setSession = useCallback((next: MobileSession | null) => {
    setCurrentSession(next);
    showSession(next);
    setNote('');
    storeSession(next).catch(() => setToast('The phone could not keep you signed in.'));
  }, []);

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
      if (saved && !getCurrentSession()) setSession(saved);
      setReady(true);
    });
  }, [setSession]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const changeLook = (next: Look) => {
    setLook(next);
    keepLook(next);
    showLook(next);
  };

  return (
    <SafeAreaView style={styles.app}>
      <StatusBar translucent={false} backgroundColor={palette.bg} style={look === 'dark' ? 'light' : 'dark'} />
      {!ready ? null : session ? (
        // A new shop starts on its own home page.
        <ShopApp key={session.businessId} apiBaseUrl={apiBaseUrl} session={session} setSession={setSession} look={look} onLook={changeLook} toast={setToast} />
      ) : (
        <SignInScreen apiBaseUrl={apiBaseUrl} note={note} onSignedIn={setSession} />
      )}
      {toast !== '' && (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Text accessibilityLiveRegion="polite" style={styles.toast}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const TABS: Array<{ id: Tab; label: string; icon: LucideIcon; Screen: () => ReactElement }> = [
  { id: 'home', label: 'Home', icon: Home, Screen: HomeScreen },
  { id: 'bills', label: 'Bills', icon: ReceiptText, Screen: BillsScreen },
  { id: 'products', label: 'Products', icon: Package, Screen: ProductsScreen },
  { id: 'customers', label: 'Customers', icon: UsersRound, Screen: () => <PartiesScreen kind="customer" /> },
  { id: 'more', label: 'More', icon: Menu, Screen: MoreScreen },
];

function ShopApp({ apiBaseUrl, session, setSession, look, onLook, toast }: {
  apiBaseUrl: string;
  session: MobileSession;
  setSession: (session: MobileSession | null) => void;
  look: Look;
  onLook: (look: Look) => void;
  toast: (text: string) => void;
}): ReactElement {
  const [place, setPlace] = useState<Place>(START);
  // Tabs opened once stay as they were left.
  const [opened, setOpened] = useState<Tab[]>(['home']);
  const [version, setVersion] = useState(0);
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
        setOpened((all) => (all.includes(tab) ? all : [...all, tab]));
        setPlace((p) => ({ ...p, tab, stack: [] }));
      },
    }),
    [apiBaseUrl, session, version, changed, toast],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const next = closeTop(placeNow.current);
      if (next) setPlace(next);
      return next !== null;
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
      case 'suppliers': return <PartiesScreen kind="supplier" onBack={shop.back} />;
      case 'product': return <ProductScreen id={route.id} />;
      case 'settings':
        return (
          <SettingsScreen
            look={look}
            onLook={onLook}
            onSwitch={(b) => setSession({ ...(getCurrentSession() ?? session), businessId: b.id, businessName: b.displayName })}
            onSignOut={() => setSession(null)}
          />
        );
      case 'sale-return': return <SaleReturnScreen id={route.id} />;
      case 'payment': return <PaymentScreen kind={route.kind} partyId={route.partyId ?? null} />;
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
      case 'opening': return <OpeningScreen />;
      case 'day-end': return <DayEndScreen />;
      case 'reports': return <ReportsScreen />;
      case 'report': return <ReportScreen show={route.show} />;
      case 'earlier': return <EarlierScreen show={route.show} />;
    }
  };

  const covered = place.stack.length > 0;
  return (
    <ShopContext.Provider value={shop}>
      {/* A new look draws every screen again; where you are is kept above. */}
      <View key={look} style={styles.fill}>
        {TABS.filter((t) => opened.includes(t.id)).map(({ id, Screen }) => (
          <View key={id} style={!covered && place.tab === id ? styles.fill : styles.hidden}><Screen /></View>
        ))}
        {place.stack.map((entry, i) => (
          <View key={entry.key} style={i === place.stack.length - 1 ? styles.fill : styles.hidden}>{screenOf(entry.route)}</View>
        ))}
        {!covered && !typing && (
          <View accessibilityRole="tablist" style={styles.tabs}>
            {TABS.map(({ id, label, icon: Icon }) => {
              const on = place.tab === id;
              return (
                <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} testID={`tab-${id}`} style={styles.tab} onPress={() => shop.goTab(id)}>
                  <Icon size={24} color={on ? palette.lime : palette.muted} />
                  <Text style={[styles.tabText, on && styles.tabOn]} numberOfLines={1}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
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
    tabText: { color: palette.muted, fontSize: 13, fontWeight: '500' },
    tabOn: { color: palette.lime, fontWeight: '700' },
    toastWrap: { position: 'absolute', left: 16, right: 16, bottom: 84, alignItems: 'center' },
    toast: { backgroundColor: palette.text, color: palette.bg, fontSize: 16, fontWeight: '600', paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14, overflow: 'hidden' },
  }),
);
