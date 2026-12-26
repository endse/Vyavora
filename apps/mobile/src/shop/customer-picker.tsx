import { partyLine, partyText, searchByWords, type BillCustomer } from '@vyavora/contracts';
import { Plus, UserRound } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '../components/form';
import { palette, themed } from '../theme';
import { PartyEditor, type Party } from './parties';
import { Btn, Loading, Nothing, Notice, Row, SearchBox, money, styles as ui } from './ui';
import { useLoad } from './use-shop';

/** The customer on a bill being made. */
export function CustomerPicker({ customer, onPick }: { customer: BillCustomer | null; onPick: (customer: BillCustomer | null) => void }): ReactElement {
  const { data } = useLoad<{ customers: Party[] }>('/commerce/customers');
  const [choosing, setChoosing] = useState(false);
  const owes = data?.customers.find((c) => c.id === customer?.id)?.outstandingPaise ?? 0;
  const pick = (next: BillCustomer | null) => {
    onPick(next);
    setChoosing(false);
  };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Customer: ${customer?.displayName ?? 'Walk-in customer'}. Change`} style={styles.customer} onPress={() => setChoosing(true)}>
        <UserRound size={24} color={palette.muted} />
        <View style={ui.fill}>
          <Text style={ui.rowSub}>Customer</Text>
          <Text style={styles.name} numberOfLines={1}>{customer?.displayName ?? 'Walk-in customer'}</Text>
          {customer && (customer.phone || customer.customerNumber) ? <Text style={ui.rowSub}>{partyLine(customer)}</Text> : null}
          {owes > 0 && <Text style={styles.owes}>Owes you {money(owes)}</Text>}
        </View>
        <Text style={styles.change}>{customer ? 'Change' : 'Choose'}</Text>
      </Pressable>
      {choosing && <ChooseCustomer title="Choose customer" onPick={pick} onWalkIn={() => pick(null)} onClose={() => setChoosing(false)} />}
    </>
  );
}

/** Finds a customer by name or phone, or adds a new one. */
export function ChooseCustomer({ title, onPick, onWalkIn, onClose, busy, error: problem }: {
  title: string;
  onPick: (customer: BillCustomer) => void;
  /** Offers to leave the bill without a customer. */
  onWalkIn?: () => void;
  onClose: () => void;
  busy?: boolean;
  error?: string;
}): ReactElement {
  const { data, error, reload } = useLoad<{ customers: Party[] }>('/commerce/customers');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const found = searchByWords(data?.customers ?? [], query, partyText, 40);
  const pick = (c: Party) => {
    if (!busy) onPick({ id: c.id, displayName: c.displayName, phone: c.phone, customerNumber: c.customerNumber, creditTermsDays: c.creditTermsDays });
  };
  if (adding) {
    return (
      <Screen title="Add customer" onBack={() => setAdding(false)}>
        <PartyEditor
          kind="customer"
          startName={query.trim()}
          onExisting={(known) => {
            setAdding(false);
            pick(data?.customers.find((c) => c.id === known.id) ?? known);
          }}
          onSaved={(saved) => {
            setAdding(false);
            setQuery(saved.displayName);
            reload();
            pick(saved);
          }}
        />
      </Screen>
    );
  }
  return (
    <Screen title={title} onBack={onClose}>
      <SearchBox label="Name or phone" value={query} onChange={setQuery} />
      {problem ? <Notice look="problem">{problem}</Notice> : null}
      <View style={styles.buttons}>
        <Btn label="New customer" icon={Plus} style={styles.wide} onPress={() => setAdding(true)} />
        {onWalkIn && <Btn label="Walk-in" style={ui.fill} onPress={onWalkIn} />}
      </View>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : found.length === 0 ? (
        <Nothing art={query ? 'search' : 'people'}>{query ? 'No customer matches. Tap New customer to add them.' : 'No customers yet.'}</Nothing>
      ) : (
        <View style={ui.list}>
          {found.map((c) => (
            <View key={c.id}>
              <Row
                title={c.displayName}
                sub={partyLine(c)}
                {...((c.outstandingPaise ?? 0) > 0 ? { right: money(c.outstandingPaise!), rightSub: 'Owes you', rightWarn: true } : {})}
                onPress={() => pick(c)}
              />
              <View style={ui.line} />
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    customer: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, paddingHorizontal: 14, paddingVertical: 10 },
    name: { color: palette.text, fontSize: 17, fontWeight: '600' },
    owes: { color: palette.amber, fontSize: 15, fontWeight: '600' },
    change: { color: palette.lime, fontSize: 16, fontWeight: '600' },
    buttons: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    wide: { flex: 1.7 },
  }),
);
