import { ACCOUNTS_NOTE, accountsPath, entryTitle, type AccountEntry, type Accounted } from '@vyavora/contracts';
import { BookOpenText, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState, type ComponentProps, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { Btn, Loading, Row, money, showDate, styles as ui } from './ui';
import { useLoad } from './use-shop';

/** An account and its two amounts. */
const Line = ({ account, debit, credit, look }: { account: string; debit: string; credit: string; look?: object }): ReactElement => (
  <View style={styles.line}>
    <Text style={[styles.text, ui.fill, look]}>{account}</Text>
    <Text style={[styles.text, styles.amount, look]} numberOfLines={1} adjustsFontSizeToFit>{debit}</Text>
    <Text style={[styles.text, styles.amount, look]} numberOfLines={1} adjustsFontSizeToFit>{credit}</Text>
  </View>
);
const amount = (paise: number) => (paise ? money(paise) : '');

/** The entries behind one bill, purchase or payment, as a CA writes them. Loaded when opened. */
function Entries({ of, id }: { of: Accounted; id: string }): ReactElement {
  const { data, error, reload } = useLoad<AccountEntry[]>(accountsPath(of, id));
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <View style={styles.entries}>
      {data.map((e) => (
        <View key={e.id} style={styles.entry}>
          <Text style={ui.rowTitle}>{entryTitle(e)}</Text>
          <Text style={ui.rowSub}>{e.entryNumber} · {showDate(e.entryDate)}</Text>
          <Line account="Account" debit="Debit" credit="Credit" look={styles.head} />
          {e.lines.map((l) => <Line key={l.id} account={l.account} debit={amount(l.debitPaise)} credit={amount(l.creditPaise)} {...(l.creditPaise ? { look: styles.credit } : {})} />)}
          <View style={ui.line} />
          <Line account="Total" debit={money(e.lines.reduce((t, l) => t + l.debitPaise, 0))} credit={money(e.lines.reduce((t, l) => t + l.creditPaise, 0))} look={styles.total} />
        </View>
      ))}
      <Text style={ui.rowSub}>{data.length > 0 ? ACCOUNTS_NOTE : 'Nothing was written in the accounts for this.'}</Text>
    </View>
  );
}

export function ShowAccounts({ of, id }: { of: Accounted; id: string }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn label={open ? 'Hide accounts' : 'Show accounts'} icon={BookOpenText} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} />
      {open && <Entries of={of} id={id} />}
    </>
  );
}

/** A payment in a list. It has no screen of its own, so its accounts open beneath it. */
export function PaymentRow({ id, ...row }: { id: string } & Omit<ComponentProps<typeof Row>, 'onPress' | 'end' | 'expanded'>): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row {...row} end={open ? ChevronUp : ChevronDown} expanded={open} onPress={() => setOpen(!open)} />
      {open && <View style={styles.beneath}><Entries of="payment" id={id} /></View>}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    entries: { gap: 10 },
    entry: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, backgroundColor: palette.surface },
    line: { flexDirection: 'row', gap: 8 },
    text: { color: palette.text, fontSize: 14, lineHeight: 20 },
    amount: { width: 88, textAlign: 'right' },
    head: { color: palette.muted, fontSize: 13, paddingTop: 4 },
    credit: { paddingLeft: 12 },
    total: { fontWeight: '700' },
    beneath: { padding: 10, backgroundColor: palette.surface2 },
  }),
);
