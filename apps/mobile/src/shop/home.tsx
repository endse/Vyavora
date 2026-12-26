import { CalendarCheck, Camera, IndianRupee, Package, Plus, ShoppingCart, UserPlus, WalletCards } from 'lucide-react-native';
import type { ReactElement } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { BillRow, type BillSummary } from './bills';
import { PaperWaitingRow, usePhotographPaper } from './paper-bills';
import { Btn, Card, Header, Loading, Nothing, Notice, money, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

interface Dashboard {
  kpis: { receivablesPaise?: number | null; payablesPaise?: number | null; photoBillsToCompleteCount?: number | null };
  today?: { billCount: number; totalPaise: number; cashPaise: number; upiPaise: number; cardPaise: number; bankPaise: number; creditPaise: number };
}

export function HomeScreen(): ReactElement {
  const { session, go, goList } = useShop();
  const figures = useLoad<Dashboard>('/commerce/dashboard');
  const bills = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const paper = usePhotographPaper();
  const today = figures.data?.today;
  const reload = () => {
    figures.reload();
    bills.reload();
  };

  return (
    <View style={ui.page}>
      <Header title={session.businessName} />
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
        <Pressable accessibilityRole="button" accessibilityLabel="New bill" style={styles.newBill} onPress={() => go({ name: 'new-bill' })}>
          <Plus size={30} color={palette.limeInk} />
          <Text style={styles.newBillText}>New bill</Text>
        </Pressable>
        <Btn label={paper.busy ? 'One moment…' : 'Photograph paper bills'} icon={Camera} big disabled={paper.busy} onPress={() => void paper.add('camera')} />
        {paper.error !== '' && <Notice look="problem">{paper.error}</Notice>}
        <PaperWaitingRow onServer={figures.data?.kpis.photoBillsToCompleteCount ?? 0} />
        <View style={styles.actions}>
          {[
            { label: 'Receive payment', icon: IndianRupee, open: () => go({ name: 'payment', kind: 'customer' }) },
            { label: 'Add purchase', icon: ShoppingCart, open: () => go({ name: 'new-purchase', kind: 'BILL' }) },
            { label: 'Add expense', icon: WalletCards, open: () => go({ name: 'new-expense' }) },
            { label: 'Add customer', icon: UserPlus, open: () => go({ name: 'party', kind: 'customer', id: 'new' }) },
            { label: 'Add item', icon: Package, open: () => go({ name: 'product', id: 'new' }) },
            { label: 'Close the day', icon: CalendarCheck, open: () => go({ name: 'day-end' }) },
          ].map(({ label, icon: Icon, open }) => (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} style={styles.action} onPress={open}>
              <Icon size={24} color={palette.lime} />
              <Text style={styles.actionText}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {!figures.data ? (
          <Loading error={figures.error} onRetry={figures.reload} />
        ) : (
          <>
            {today && (
              <Card title="Today">
                <View>
                  <Text style={ui.figure}>{money(today.totalPaise)}</Text>
                  <Text style={ui.muted}>{today.billCount} {today.billCount === 1 ? 'bill' : 'bills'}</Text>
                </View>
                <View style={styles.tiles}>
                  {([
                    ['Cash', today.cashPaise], ['UPI', today.upiPaise], ['On credit', today.creditPaise],
                    // Only old bills were paid by card.
                    ['Card or bank', today.cardPaise + today.bankPaise],
                  ] as const).filter(([label, paise]) => label !== 'Card or bank' || paise !== 0).map(([label, paise]) => (
                    <View key={label} accessible style={styles.tile}>
                      <Text style={ui.rowSub}>{label}</Text>
                      <Text style={styles.tileText}>{money(paise)}</Text>
                    </View>
                  ))}
                </View>
              </Card>
            )}
            <View style={styles.dues}>
              <Due label="Customers owe you" paise={figures.data.kpis.receivablesPaise ?? 0} onPress={() => goList('customers')} />
              <Due label="You owe suppliers" paise={figures.data.kpis.payablesPaise ?? 0} onPress={() => goList('suppliers')} />
            </View>
          </>
        )}

        <View style={styles.headRow}>
          <Text style={ui.heading}>Recent bills</Text>
          <Btn label="All bills" look="quiet" onPress={() => goList('bills')} />
        </View>
        {!bills.data ? (
          <Loading error={bills.error} onRetry={bills.reload} />
        ) : bills.data.sales.length === 0 ? (
          <Nothing>No bills yet. Tap New bill to make the first one.</Nothing>
        ) : (
          <View style={ui.list}>
            {bills.data.sales.slice(0, 5).map((bill, i) => (
              <View key={bill.id}>
                {i > 0 && <View style={ui.line} />}
                <BillRow bill={bill} />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const Due = ({ label, paise, onPress }: { label: string; paise: number; onPress: () => void }) => (
  <Pressable accessibilityRole="button" style={styles.due} onPress={onPress}>
    <Text style={ui.rowSub}>{label}</Text>
    <Text style={styles.dueText} numberOfLines={1} adjustsFontSizeToFit>{money(paise)}</Text>
  </Pressable>
);

const styles = themed(() =>
  StyleSheet.create({
    body: { padding: 16, paddingTop: 4, gap: 14, paddingBottom: 28 },
    newBill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 78, borderRadius: 18, backgroundColor: palette.limeFill },
    newBillText: { color: palette.limeInk, fontSize: 23, fontWeight: '700' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    action: { flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 58, borderRadius: 16, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, padding: 6 },
    actionText: { color: palette.text, fontSize: 15, fontWeight: '600', textAlign: 'center' },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: { flexGrow: 1, flexBasis: '45%', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: palette.surface2 },
    tileText: { color: palette.text, fontSize: 17, fontWeight: '600' },
    dues: { flexDirection: 'row', gap: 10 },
    due: { flex: 1, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, backgroundColor: palette.surface, padding: 14, gap: 2 },
    dueText: { color: palette.text, fontSize: 21, fontWeight: '700' },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  }),
);
