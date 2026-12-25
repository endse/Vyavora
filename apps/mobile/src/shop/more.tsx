import { BarChart3, BookOpenText, CalendarCheck, Camera, ChartPie, CheckCheck, ChevronRight, Flag, FlaskConical, Landmark, Settings, ShoppingCart, Sparkles, Truck, WalletCards, Warehouse, type LucideIcon } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getCurrentSession, logoutMobile } from '../api/mobile-store';
import { ShopDetailsScreen } from '../components/ShopDetailsScreen';
import { showDemo } from '../lib/demo';
import { palette, themed, type Look } from '../theme';
import { Btn, Card, Choices, Page, Row, styles as ui } from './ui';
import { useLoad, useShop, type Route } from './use-shop';

const MAIN: Array<{ label: string; icon: LucideIcon; route: Route }> = [
  { label: 'Paper bills', icon: Camera, route: { name: 'paper-bills' } },
  { label: 'Purchases', icon: ShoppingCart, route: { name: 'purchases' } },
  { label: 'Suppliers', icon: Truck, route: { name: 'suppliers' } },
  { label: 'Stock', icon: Warehouse, route: { name: 'stock' } },
  { label: 'Expenses', icon: WalletCards, route: { name: 'expenses' } },
  { label: 'Cash and bank', icon: Landmark, route: { name: 'money' } },
  { label: 'Day end', icon: CalendarCheck, route: { name: 'day-end' } },
  { label: 'Reports', icon: BarChart3, route: { name: 'reports' } },
  { label: 'Starting balances', icon: Flag, route: { name: 'opening' } },
  { label: 'Settings', icon: Settings, route: { name: 'settings' } },
];
const EARLIER: Array<{ label: string; icon: LucideIcon; route: Route }> = [
  { label: 'Charts', icon: ChartPie, route: { name: 'earlier', show: 'insights' } },
  { label: 'Accounts', icon: BookOpenText, route: { name: 'earlier', show: 'accounting' } },
  { label: 'Approvals', icon: CheckCheck, route: { name: 'earlier', show: 'approvals' } },
  { label: 'Ask Vyavora', icon: Sparkles, route: { name: 'earlier', show: 'assistant' } },
  ...(showDemo ? [{ label: 'Test tools (development only)', icon: FlaskConical, route: { name: 'earlier', show: 'tests' } as const }] : []),
];

export function MoreScreen(): ReactElement {
  return (
    <Page title="More">
      <Links links={MAIN} />
      <Text style={ui.muted}>Earlier screens</Text>
      <Links links={EARLIER} />
    </Page>
  );
}

function Links({ links }: { links: typeof MAIN }): ReactElement {
  const { go } = useShop();
  return (
    <View style={ui.list}>
      {links.map(({ label, icon: Icon, route }, i) => (
        <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} android_ripple={{ color: palette.surface2 }} style={[styles.link, i > 0 && styles.divided]} onPress={() => go(route)}>
          <Icon size={22} color={palette.lime} />
          <Text style={[ui.rowTitle, ui.fill]}>{label}</Text>
          <ChevronRight size={20} color={palette.faint} />
        </Pressable>
      ))}
    </View>
  );
}

export function SettingsScreen({ look, onLook, onSwitch, onSignOut }: {
  look: Look;
  onLook: (look: Look) => void;
  onSwitch: (shop: { id: string; displayName: string }) => void;
  onSignOut: () => void;
}): ReactElement {
  const { apiBaseUrl, session, back, toast } = useShop();
  const shops = useLoad<{ businesses: Array<{ id: string; displayName: string }> }>('/businesses');
  const [details, setDetails] = useState(false);
  const signOut = () => {
    // Offline, the phone still signs out; the server's copy then ends when it expires.
    const latest = getCurrentSession();
    if (latest) logoutMobile(apiBaseUrl, latest).catch(() => {});
    onSignOut();
  };
  const others = (shops.data?.businesses ?? []).filter((b) => b.id !== session.businessId);
  return (
    <Page title="Settings" onBack={back}>
      <Card title="Look">
        <Choices label="Look" value={look} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={onLook} />
      </Card>
      <Card title="Shop">
        <Text style={ui.rowTitle}>{session.businessName}</Text>
        <Btn label="Change shop details" onPress={() => setDetails(true)} />
      </Card>
      {others.length > 0 && (
        <>
          <Text style={ui.heading}>Your other shops</Text>
          <View style={ui.list}>
            {others.map((b) => <Row key={b.id} title={b.displayName} right="Open" onPress={() => onSwitch(b)} />)}
          </View>
        </>
      )}
      <Card title="Signed in">
        <Text style={ui.muted}>{session.email}</Text>
        <Btn label="Sign out" look="danger" onPress={signOut} />
      </Card>
      {details && (
        <ShopDetailsScreen
          apiBaseUrl={apiBaseUrl}
          session={getCurrentSession() ?? session}
          onBack={() => setDetails(false)}
          onSaved={(saved) => {
            setDetails(false);
            onSwitch({ id: session.businessId, displayName: saved.displayName });
            toast('Shop details saved');
          }}
        />
      )}
    </Page>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    link: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 16 },
    divided: { borderTopWidth: 1, borderColor: palette.lineSoft },
  }),
);
