import { CARD_WORDS, HELP_WORDS } from '@vyavora/contracts';
import { BarChart3, BookOpenText, CalendarCheck, ChevronRight, CircleHelp, Flag, FlaskConical, Landmark, WalletCards, type LucideIcon } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getCurrentSession, logoutMobile } from '../api/mobile-store';
import { ShopDetailsScreen } from '../components/ShopDetailsScreen';
import { showDemo } from '../lib/demo';
import { palette, themed, type Look } from '../theme';
import { AppLockCard, type AppLock } from './app-lock';
import { NotificationSettingsCard } from './notifications';
import { ShopQrCard } from './qr';
import { ReminderRulesCard } from './reminders';
import { Btn, Card, Choices, Page, Row, styles as ui } from './ui';
import { useLoad, useShop, type Route } from './use-shop';

const DAILY: Array<{ label: string; icon: LucideIcon; route: Route }> = [
  { label: 'Expenses', icon: WalletCards, route: { name: 'expenses' } },
  { label: 'Cash and bank', icon: Landmark, route: { name: 'money' } },
  { label: 'Day end', icon: CalendarCheck, route: { name: 'day-end' } },
  { label: 'Reports', icon: BarChart3, route: { name: 'reports' } },
  { label: 'Starting balances', icon: Flag, route: { name: 'opening' } },
];
const FOR_CA: typeof DAILY = [{ label: 'Accounts', icon: BookOpenText, route: { name: 'earlier', show: 'accounting' } }];
const TESTS: typeof DAILY = [{ label: 'Test tools (development only)', icon: FlaskConical, route: { name: 'earlier', show: 'tests' } }];

/** The shop's money: what is spent, what is held and how the day went. */
export function BooksScreen(): ReactElement {
  return (
    <Page title="Books">
      <Links links={DAILY} />
      <Text style={ui.heading}>For your CA</Text>
      <Links links={FOR_CA} />
      {showDemo && <Links links={TESTS} />}
    </Page>
  );
}

function Links({ links }: { links: typeof DAILY }): ReactElement {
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

export function SettingsScreen({ look, onLook, lock, onSwitch, onSignOut }: {
  look: Look;
  onLook: (look: Look) => void;
  lock: AppLock;
  onSwitch: (shop: { id: string; displayName: string }) => void;
  onSignOut: () => void;
}): ReactElement {
  const { apiBaseUrl, session, back, go, toast } = useShop();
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
      <AppLockCard lock={lock} />
      <Card title="Shop">
        <Text style={ui.rowTitle}>{session.businessName}</Text>
        <Btn label="Change shop details" onPress={() => setDetails(true)} />
      </Card>
      <ShopQrCard />
      <Card title="Business card">
        <Text style={ui.muted}>{CARD_WORDS.about}</Text>
        <Btn label="See and share" accessibilityLabel="See and share the business card" onPress={() => go({ name: 'business-card' })} />
      </Card>
      <ReminderRulesCard />
      <NotificationSettingsCard />
      {others.length > 0 && (
        <>
          <Text style={ui.heading}>Your other shops</Text>
          <View style={ui.list}>
            {others.map((b) => <Row key={b.id} title={b.displayName} right="Open" onPress={() => onSwitch(b)} />)}
          </View>
        </>
      )}
      <Card title={HELP_WORDS.title}>
        <Text style={ui.muted}>{HELP_WORDS.about}</Text>
        <Btn label={HELP_WORDS.open} icon={CircleHelp} onPress={() => go({ name: 'help' })} />
      </Card>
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
