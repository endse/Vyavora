import { HIDDEN_AMOUNT, greeting, needsYou, type Need, type TodayFigures } from '@vyavora/contracts';
import { CalendarCheck, CalendarX, Camera, ChevronRight, ClipboardList, Eye, EyeOff, HandCoins, IndianRupee, MessageCircleQuestion, MessageCircleX, PackageMinus, QrCode, ReceiptText, type LucideIcon } from 'lucide-react-native';
import { useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { BillRow, type BillSummary } from './bills';
import { useCountUp } from './motion';
import { BellBtn } from './notifications';
import type { List } from './navigation';
import { usePaperWaiting, usePhotographPaper } from './paper-bills';
import { keepHidden, savedHidden } from './prefs';
import { Scroller, Spot } from './spots';
import { Btn, Header, IconBtn, Loading, Nothing, Notice, money, styles as ui } from './ui';
import { useLoad, useShop, type Route } from './use-shop';
import { TourOffer } from './walkthrough';

const NEEDS: Record<Need['id'], { icon: LucideIcon; route: Route | List }> = {
  answers: { icon: MessageCircleQuestion, route: { name: 'answers' } },
  paper: { icon: Camera, route: { name: 'paper-bills' } },
  collect: { icon: HandCoins, route: 'collect' },
  qr: { icon: QrCode, route: { name: 'qr-payments' } },
  day: { icon: CalendarCheck, route: { name: 'day-end' } },
  count: { icon: ClipboardList, route: { name: 'counts' } },
  missed: { icon: CalendarX, route: 'collect' },
  failed: { icon: MessageCircleX, route: 'collect' },
  low: { icon: PackageMinus, route: { name: 'running-low' } },
};

export function HomeScreen(): ReactElement {
  const { session, go, goList } = useShop();
  const figures = useLoad<TodayFigures>('/commerce/dashboard');
  const bills = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const photos = usePhotographPaper();
  const waiting = usePaperWaiting(figures.data?.kpis.photoBillsToCompleteCount ?? 0);
  const [hidden, setHidden] = useState(savedHidden);
  const show = (paise: number) => (hidden ? HIDDEN_AMOUNT : money(paise));
  const { today, moneyIn, kpis } = figures.data ?? {};
  const needs = needsYou(figures.data ?? { kpis: {} }, waiting);
  const reload = () => {
    figures.reload();
    bills.reload();
  };

  return (
    <View style={ui.page}>
      <Header title={session.businessName}>
        <BellBtn />
        <IconBtn
          icon={hidden ? Eye : EyeOff}
          label={hidden ? 'Show amounts' : 'Hide amounts'}
          onPress={() => {
            setHidden(!hidden);
            keepHidden(!hidden);
          }}
        />
      </Header>
      <Scroller contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
        <Text style={ui.muted}>{greeting()}</Text>
        <TourOffer />
        {!figures.data ? (
          <Loading error={figures.error} onRetry={figures.reload} />
        ) : (
          (today || moneyIn) && (
            <Spot name="today" style={styles.pair}>
              {today && (
                <Figure label="Sold today" paise={today.totalPaise} show={show} onPress={() => goList('bills')}>
                  <Text style={ui.rowSub}>{today.billCount} {today.billCount === 1 ? 'bill' : 'bills'}</Text>
                  {today.creditPaise > 0 && <Text style={[ui.rowSub, styles.waiting]}>{show(today.creditPaise)} on credit</Text>}
                </Figure>
              )}
              {moneyIn && (
                <Figure label="Money in" paise={moneyIn.totalPaise} show={show} green onPress={() => go({ name: 'day-end' })}>
                  <Text style={ui.rowSub}>Cash {show(moneyIn.cashPaise)}</Text>
                  <Text style={ui.rowSub}>UPI and bank {show(moneyIn.bankPaise)}</Text>
                </Figure>
              )}
            </Spot>
          )
        )}

        <View style={styles.pair}>
          <Job label="New bill" icon={ReceiptText} main onPress={() => go({ name: 'new-bill' })} />
          <Job label="Receive" name="Receive payment" icon={IndianRupee} onPress={() => go({ name: 'payment', kind: 'customer' })} />
          <Job label="Snap" name="Snap paper bills" icon={Camera} disabled={photos.busy} onPress={() => void photos.add('camera')} />
        </View>
        {photos.error !== '' && <Notice look="problem">{photos.error}</Notice>}

        {needs.length > 0 && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={ui.heading}>Needs you</Text>
            <View style={ui.list}>
              {needs.map((need, i) => {
                const { icon: Icon, route: usual } = NEEDS[need.id];
                const route = need.id === 'day' ? { name: 'day-end' as const, date: need.date } : need.id === 'answers' && need.answerId ? { name: 'answer' as const, id: need.answerId } : usual;
                return (
                  <Pressable
                    key={need.id}
                    accessibilityRole="button"
                    accessibilityLabel={need.text}
                    android_ripple={{ color: palette.surface2 }}
                    style={[styles.need, i > 0 && styles.divided]}
                    onPress={() => (typeof route === 'string' ? goList(route) : go(route))}
                  >
                    <Icon size={22} color={palette.amber} />
                    <Text style={[ui.rowTitle, ui.fill]}>{need.text}</Text>
                    <ChevronRight size={20} color={palette.faint} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {kpis && (kpis.receivablesPaise != null || kpis.payablesPaise != null) && (
          <View style={styles.pair}>
            {kpis.receivablesPaise != null && <Figure small label="Customers owe you" paise={kpis.receivablesPaise} show={show} onPress={() => goList('customers')} />}
            {kpis.payablesPaise != null && <Figure small label="You owe suppliers" paise={kpis.payablesPaise} show={show} onPress={() => goList('suppliers')} />}
          </View>
        )}

        <View style={styles.headRow}>
          <Text accessibilityRole="header" style={ui.heading}>Recent bills</Text>
          <Btn label="All bills" look="quiet" onPress={() => goList('bills')} />
        </View>
        {!bills.data ? (
          <Loading error={bills.error} onRetry={bills.reload} />
        ) : bills.data.sales.length === 0 ? (
          <Nothing art="bill">No bills yet. Tap New bill to make the first one.</Nothing>
        ) : (
          <View style={ui.list}>
            {bills.data.sales.slice(0, 5).map((bill, i) => (
              <View key={bill.id}>
                {i > 0 && <View style={ui.line} />}
                <BillRow bill={bill} show={show} />
              </View>
            ))}
          </View>
        )}
      </Scroller>
    </View>
  );
}

function Figure({ label, paise, show, green, small, children, onPress }: { label: string; paise: number; show: (paise: number) => string; green?: boolean; small?: boolean; children?: ReactNode; onPress: () => void }): ReactElement {
  const { businessId } = useShop();
  const counted = useCountUp(`${businessId} ${label}`, paise);
  return (
    <Pressable accessibilityRole="button" style={styles.figure} onPress={onPress}>
      <Text style={ui.rowSub}>{label}</Text>
      <Text style={[styles.amount, small && styles.amountSmall, green && styles.green]} numberOfLines={1} adjustsFontSizeToFit>{show(counted)}</Text>
      {children}
    </Pressable>
  );
}

/** One of the three jobs. The colour sits behind the button, because its ripple is drawn in place of its own. */
const Job = ({ label, name = label, icon: Icon, main, disabled, onPress }: { label: string; name?: string; icon: LucideIcon; main?: boolean; disabled?: boolean; onPress: () => void }): ReactElement => (
  <View style={[styles.job, main && styles.jobMain, disabled && styles.off]}>
    <Pressable accessibilityRole="button" accessibilityLabel={name} disabled={disabled} android_ripple={{ color: main ? palette.lime : palette.surface3 }} style={styles.jobPress} onPress={onPress}>
      <Icon size={28} color={main ? palette.limeInk : palette.lime} />
      <Text style={[styles.jobText, main && styles.jobTextMain]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
    </Pressable>
  </View>
);

const styles = themed(() =>
  StyleSheet.create({
    body: { padding: 16, paddingTop: 4, gap: 14, paddingBottom: 28 },
    pair: { flexDirection: 'row', gap: 10 },
    figure: { flex: 1, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, backgroundColor: palette.surface, padding: 14, gap: 2 },
    amount: { color: palette.text, fontSize: 25, fontWeight: '700' },
    amountSmall: { fontSize: 20 },
    green: { color: palette.green },
    waiting: { color: palette.amber },
    job: { flex: 1, height: 92, borderRadius: 18, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, overflow: 'hidden' },
    jobMain: { borderColor: palette.limeFill, backgroundColor: palette.limeFill },
    jobPress: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 },
    jobText: { color: palette.text, fontSize: 17, fontWeight: '700' },
    jobTextMain: { color: palette.limeInk },
    off: { opacity: 0.5 },
    section: { gap: 10 },
    need: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 10 },
    divided: { borderTopWidth: 1, borderColor: palette.lineSoft },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  }),
);
