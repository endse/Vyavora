import { COLLECT_GROUPS, COLLECT_GROUP_LABELS, REMINDER_FAILED, collectNote, partyLine, type CollectList, type CollectRow } from '@vyavora/contracts';
import { CalendarClock, FileText, IndianRupee, MessageCircleQuestion, Phone, QrCode, Send } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { callPhone } from './parties';
import { PromiseScreen } from './promise';
import { SendScreen } from './reminders';
import { Btn, Header, Loading, Nothing, money, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

/** The most the server takes at a time. */
const MOST = 100;

/** Everyone who owes money, those to ask today first. */
export function CollectScreen(): ReactElement {
  const { go } = useShop();
  const { data, error, reload } = useLoad<CollectList>('/commerce/books/collect');
  const [promising, setPromising] = useState<CollectRow | null>(null);
  const [reminding, setReminding] = useState(false);
  // Those to ask today. Others can be reminded from their own page.
  const toRemind = (data?.rows ?? []).filter((r) => r.group === 'LATE' || r.group === 'TODAY').map((r) => r.customerId).slice(0, MOST);
  return (
    <View style={ui.page}>
      <Header title="Collect dues" />
      <ScrollView contentContainerStyle={ui.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
        {toRemind.length > 0 && <Btn label="Send reminders" icon={Send} look="primary" onPress={() => setReminding(true)} />}
        <View style={ui.pair}>
          <Btn label="Answers" accessibilityLabel="Customer answers" icon={MessageCircleQuestion} style={ui.fill} onPress={() => go({ name: 'answers' })} />
          <Btn label="UPI QR" accessibilityLabel="QR payments" icon={QrCode} style={ui.fill} onPress={() => go({ name: 'qr-payments' })} />
        </View>
        {!data ? (
          <Loading error={error} onRetry={reload} />
        ) : data.rows.length === 0 ? (
          <Nothing art="done">No customer owes you anything.</Nothing>
        ) : (
          <>
            <View accessible>
              <Text style={ui.figure}>{money(data.totalPaise)}</Text>
              <Text style={ui.muted}>
                Owed in all. {data.toCollectCount === 0 ? 'Nobody to ask today.' : `${data.toCollectCount} ${data.toCollectCount === 1 ? 'customer' : 'customers'} to ask today.`}
              </Text>
            </View>
            {COLLECT_GROUPS.map((group) => {
              const rows = data.rows.filter((r) => r.group === group);
              return (
                rows.length > 0 && (
                  <View key={group} style={styles.group}>
                    <Text accessibilityRole="header" style={ui.heading}>{COLLECT_GROUP_LABELS[group]}</Text>
                    {rows.map((row) => <DueCard key={row.customerId} row={row} onPromise={() => setPromising(row)} />)}
                  </View>
                )
              );
            })}
          </>
        )}
      </ScrollView>
      {reminding && <SendScreen customerIds={toRemind} onClose={() => setReminding(false)} />}
      {promising && (
        <PromiseScreen
          customerId={promising.customerId}
          name={promising.name}
          owedPaise={promising.duePaise}
          promise={promising.promise?.state === 'KEPT' ? null : promising.promise}
          onClose={() => setPromising(null)}
        />
      )}
    </View>
  );
}

function DueCard({ row, onPromise }: { row: CollectRow; onPromise: () => void }): ReactElement {
  const { go } = useShop();
  const promised = row.promise !== null && row.promise.state !== 'KEPT';
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${row.name}, owes ${money(row.duePaise)}, ${collectNote(row)}${row.reminderFailed ? `. ${REMINDER_FAILED}` : ''}`} android_ripple={{ color: palette.surface2 }} style={styles.top} onPress={() => go({ name: 'party', kind: 'customer', id: row.customerId })}>
        <View style={ui.fill}>
          <Text style={styles.name}>{row.name}</Text>
          <Text style={ui.rowSub}>{partyLine(row)}</Text>
          <Text style={[ui.rowSub, row.group === 'LATE' && styles.late]}>{collectNote(row)}</Text>
          {row.reminderFailed && <Text style={[ui.rowSub, styles.late]}>{REMINDER_FAILED}</Text>}
          {promised && row.promise?.note ? <Text style={ui.rowSub}>{row.promise.note}</Text> : null}
        </View>
        <View style={ui.rowRight}>
          <Text style={styles.name}>{money(row.duePaise)}</Text>
          {row.latePaise > 0 && row.latePaise < row.duePaise && <Text style={[ui.rowSub, styles.late]}>{money(row.latePaise)} late</Text>}
        </View>
      </Pressable>
      <View style={styles.buttons}>
        {row.phone && <Btn label="Call" accessibilityLabel={`Call ${row.name}`} icon={Phone} style={styles.half} onPress={() => callPhone(row.phone!)} />}
        <Btn label="Receive" accessibilityLabel={`Receive payment from ${row.name}`} icon={IndianRupee} style={styles.half} onPress={() => go({ name: 'payment', kind: 'customer', partyId: row.customerId })} />
        <Btn label={promised ? 'Change date' : 'Set a date'} icon={CalendarClock} style={styles.half} onPress={onPromise} />
        <Btn label="Statement" accessibilityLabel={`Statement for ${row.name}`} icon={FileText} style={styles.half} onPress={() => go({ name: 'statement', kind: 'customer', id: row.customerId })} />
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    group: { gap: 10 },
    card: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, overflow: 'hidden' },
    top: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
    name: { color: palette.text, fontSize: 17, fontWeight: '700' },
    late: { color: palette.amber, fontWeight: '600' },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
    half: { flexGrow: 1, flexBasis: '45%' },
  }),
);
