import { emptyOpening, parseTypedDate, readOpening, rupeesText, typedDate, type OpeningBalances, type OpeningForm, type OpeningKind, type OpeningParty } from '@vyavora/contracts';
import { Plus } from 'lucide-react-native';
import { useRef, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { Field, Screen, SubmitButton } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { DatePicker, PartyPicker, Sum, failureText } from './pickers';
import { Btn, Card, Choices, Loading, Notice, Page, Row, money, showDate, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

interface Editing {
  kind: OpeningKind;
  /** Null for cash and bank, and for a person still to be chosen. */
  party: OpeningParty | null;
  amountPaise: number;
}

const heading: Record<OpeningKind, string> = { CASH: 'Cash in the drawer', BANK: 'Money in the bank', CUSTOMER: "A customer's old due", SUPPLIER: 'Money owed to a supplier' };

export function OpeningScreen(): ReactElement {
  const { back } = useShop();
  const { data, error, reload } = useLoad<OpeningBalances>('/commerce/books/opening');
  const [day, setDay] = useState('');
  const [dayOk, setDayOk] = useState(true);
  const [editing, setEditing] = useState<Editing | null>(null);
  if (!data) return <Page title="Starting balances" onBack={back}><Loading error={error} onRetry={reload} /></Page>;
  const asOf = data.asOf ?? (day || todayIst());
  const edit = (next: Editing) => (data.asOf || dayOk) && setEditing(next);

  const people = (kind: 'CUSTOMER' | 'SUPPLIER', rows: OpeningParty[]) => (
    <>
      <Text style={ui.heading}>{kind === 'CUSTOMER' ? 'Customers' : 'Suppliers'}</Text>
      {rows.length > 0 && (
        <View style={ui.list}>
          {rows.map((p, i) => (
            <View key={p.partyId}>
              {i > 0 && <View style={ui.line} />}
              <Row title={p.name} sub={p.paidAhead ? 'Paid ahead' : p.dueSince ? `Due since ${showDate(p.dueSince)}` : 'Due'} right={money(p.amountPaise)} rightSub="Change" onPress={() => edit({ kind, party: p, amountPaise: p.amountPaise })} />
            </View>
          ))}
        </View>
      )}
      <Btn label={`Add ${kind === 'CUSTOMER' ? 'customer' : 'supplier'}`} icon={Plus} onPress={() => edit({ kind, party: null, amountPaise: 0 })} />
    </>
  );

  return (
    <Page title="Starting balances" onBack={back}>
      <Card>
        <Text style={ui.muted}>What the shop had, and who owed what, before the first bill in this app. Enter each one once; it can be corrected later.</Text>
        {data.asOf ? (
          <>
            <Text style={ui.rowTitle}>Morning of {showDate(data.asOf)}</Text>
            <Text style={ui.rowSub}>To use another day, first take away the amounts below.</Text>
          </>
        ) : (
          <DatePicker label="From the morning of" value={day} onChange={(date, ok) => { setDay(date); setDayOk(ok); }} />
        )}
      </Card>
      <View style={ui.list}>
        {([['CASH', data.cashPaise], ['BANK', data.bankPaise]] as const).map(([kind, paise], i) => (
          <View key={kind}>
            {i > 0 && <View style={ui.line} />}
            <Row title={heading[kind]} right={money(paise)} rightSub={paise ? 'Change' : 'Enter'} onPress={() => edit({ kind, party: null, amountPaise: paise })} />
          </View>
        ))}
      </View>
      {people('CUSTOMER', data.customers)}
      {people('SUPPLIER', data.suppliers)}
      <Card title="All together">
        <Sum label="Opening stock at cost, entered with the products" paise={data.stockPaise} />
        <Sum label="Owner's own money" paise={data.ownerPaise} strong />
      </Card>
      {editing && <OpeningEditor editing={editing} asOf={asOf} taken={[...data.customers, ...data.suppliers]} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function OpeningEditor({ editing, asOf, taken, onClose }: { editing: Editing; asOf: string; taken: OpeningParty[]; onClose: () => void }): ReactElement {
  const { api, toast, changed } = useShop();
  const { kind, party, amountPaise } = editing;
  const [partyId, setPartyId] = useState(party?.partyId ?? null);
  const [form, setForm] = useState<OpeningForm>({ ...emptyOpening, amount: amountPaise ? rupeesText(amountPaise) : '', paidAhead: party?.paidAhead ?? false });
  const [since, setSince] = useState(party?.dueSince ? typedDate(party.dueSince) : '');
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const isParty = kind === 'CUSTOMER' || kind === 'SUPPLIER';
  const dueSince = since.trim() ? parseTypedDate(since, asOf) : '';
  const put = (patch: Partial<OpeningForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
  };
  const save = async (amount: string) => {
    if (isParty && !partyId) return setProblem(`Choose the ${kind === 'CUSTOMER' ? 'customer' : 'supplier'}.`);
    // One already in the list is changed there, so its amount is seen before it is replaced.
    if (isParty && !party && taken.some((p) => p.partyId === partyId)) return setProblem('This person is already in the list. Go back and tap their name.');
    if (dueSince === null && !form.paidAhead) return setProblem('Check the date it is due since.');
    const read = readOpening({ ...form, amount, dueSince: dueSince ?? '' }, kind, asOf, partyId ?? undefined);
    if (!read.ok) return setProblem(read.text);
    if (isParty && !party && read.body.amountPaise === 0) return setProblem('Enter the amount.');
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      await api('/commerce/books/opening', { method: 'POST', idempotencyKey: key, body: read.body });
      toast(read.body.amountPaise ? 'Starting balance saved' : 'Starting balance taken away');
      changed();
      onClose();
    } catch (e) {
      setProblem(failureText(e));
      sending.current = false;
      setSaving(false);
    }
  };
  return (
    <Screen title={heading[kind]} onBack={onClose}>
      {isParty && <PartyPicker kind={kind === 'CUSTOMER' ? 'customer' : 'supplier'} chosen={partyId} fixed={party !== null} onPick={(p) => { setPartyId(p.id); setProblem(''); }} />}
      {isParty && (
        <Choices
          label="Who owes"
          value={form.paidAhead ? 'AHEAD' : 'OWES'}
          options={kind === 'CUSTOMER'
            ? [{ value: 'OWES', label: 'They owe the shop' }, { value: 'AHEAD', label: 'They paid ahead' }]
            : [{ value: 'OWES', label: 'The shop owes them' }, { value: 'AHEAD', label: 'The shop paid ahead' }]}
          onChange={(v) => put({ paidAhead: v === 'AHEAD' })}
        />
      )}
      <Field label="Amount (₹)" keyboardType="decimal-pad" selectTextOnFocus value={form.amount} onChangeText={(t) => put({ amount: t })} />
      {isParty && !form.paidAhead && (
        <Field
          label="Due since (if known)"
          keyboardType="numbers-and-punctuation"
          value={since}
          onChangeText={(t) => { setSince(t); setProblem(''); }}
          hint={dueSince ? showDate(dueSince) : 'Like 5/3 or 5/3/2026'}
        />
      )}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <SubmitButton label="Save" busy={saving} onPress={() => void save(form.amount)} />
      {amountPaise > 0 && <Btn label="Take it away" look="danger" disabled={saving} onPress={() => void save('0')} />}
    </Screen>
  );
}
