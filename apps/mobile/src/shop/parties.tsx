import { emptyParty, readParty, rupeesText, searchByWords, withoutNulls, type PartyForm } from '@vyavora/contracts';
import { Plus } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { recordQuickPayment } from '../api/mobile-store';
import { Field, Screen, SubmitButton } from '../components/form';
import { newIdempotencyKey, parsePaise } from '../lib/input';
import { themed } from '../theme';
import { CustomerHistory } from './history';
import { Btn, Card, Header, Loading, Nothing, Notice, Page, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

export type PartyKind = 'customer' | 'supplier';

export interface Party {
  id: string;
  displayName: string;
  phone: string | null;
  gstin: string | null;
  address: string | null;
  creditLimitPaise?: number;
  outstandingPaise?: number;
}

const words = {
  customer: { many: 'Customers', owes: 'Owes you', ahead: 'Paid you extra', add: 'Add customer', api: '/commerce/customers' },
  supplier: { many: 'Suppliers', owes: 'You owe', ahead: 'You paid extra', add: 'Add supplier', api: '/commerce/suppliers' },
};

export function PartiesScreen({ kind, onBack }: { kind: PartyKind; onBack?: () => void }): ReactElement {
  const w = words[kind];
  const { go } = useShop();
  const { data, error, reload } = useLoad<Record<string, Party[]>>(w.api);
  const [query, setQuery] = useState('');
  const found = searchByWords(data?.[`${kind}s`] ?? [], query, (p) => `${p.displayName} ${p.phone ?? ''}`, 300);
  return (
    <View style={ui.page}>
      <Header title={w.many} {...(onBack ? { onBack } : {})}>
        <Btn label="Add" accessibilityLabel={w.add} icon={Plus} look="primary" style={styles.headBtn} onPress={() => go({ name: 'party', kind, id: 'new' })} />
      </Header>
      <View style={[styles.searchWrap, onBack && styles.searchBelowBar]}>
        <SearchBox label="Search name or phone" value={query} onChange={setQuery} />
      </View>
      <FlatList
        data={found}
        keyExtractor={(p) => p.id}
        renderItem={({ item: p }) => (
          <Row
            title={p.displayName}
            sub={p.phone ?? 'No phone number'}
            {...((p.outstandingPaise ?? 0) > 0 ? { right: money(p.outstandingPaise!), rightSub: w.owes, rightWarn: true } : {})}
            onPress={() => go({ name: 'party', kind, id: p.id })}
          />
        )}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={false}
        onRefresh={reload}
        ListEmptyComponent={data ? <Nothing>{query ? `No ${kind} matches this search.` : `No ${kind}s yet.`}</Nothing> : <Loading error={error} onRetry={reload} />}
      />
    </View>
  );
}

export function PartyScreen({ kind, id }: { kind: PartyKind; id: string }): ReactElement {
  const w = words[kind];
  const { back, replace, toast, changed } = useShop();
  const isNew = id === 'new';
  const { data, error, reload } = useLoad<{ customer?: Party; supplier?: Party; bills?: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number }> }>(
    isNew ? null : `${w.api}/${id}`,
  );
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const party = data?.[kind];

  if (isNew) {
    return (
      <Page title={w.add} onBack={back}>
        <PartyEditor
          kind={kind}
          onSaved={(saved) => {
            toast(`${saved.displayName} added`);
            changed();
            replace({ name: 'party', kind, id: saved.id });
          }}
        />
      </Page>
    );
  }
  const editor = party && (
    <PartyEditor
      key={party.id}
      kind={kind}
      party={party}
      onSaved={() => {
        toast('Details saved');
        setEditing(false);
        changed();
      }}
    />
  );
  return (
    <Page title={party?.displayName ?? (kind === 'customer' ? 'Customer' : 'Supplier')} onBack={back}>
      {!party ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          {party.outstandingPaise !== undefined && (
            <Card title={party.outstandingPaise < 0 ? w.ahead : w.owes}>
              <Text style={ui.figure}>{money(Math.abs(party.outstandingPaise))}</Text>
              {kind === 'customer' && party.outstandingPaise > 0 && <Btn label="Record cash received" onPress={() => setPaying(true)} />}
            </Card>
          )}
          {kind === 'customer' ? (
            <>
              <Card title="Details">
                <Text style={ui.muted}>{[party.phone ?? 'No phone number', party.address, party.gstin && `GSTIN ${party.gstin}`].filter(Boolean).join('\n')}</Text>
                <Btn label="Change details" onPress={() => setEditing(true)} />
              </Card>
              <CustomerHistory customerId={party.id} />
              {editing && <Screen title="Change details" onBack={() => setEditing(false)}>{editor}</Screen>}
            </>
          ) : (
            <>
              <Card title="Details">{editor}</Card>
              <Text style={ui.heading}>Their bills</Text>
              {data.bills?.length ? (
                <View style={ui.list}>
                  {data.bills.map((b) => <Row key={b.id} title={b.supplierInvoiceNumber || b.billNumber} sub={showDate(b.billDate)} right={money(b.totalPaise)} />)}
                </View>
              ) : (
                <Nothing>No bills from this supplier yet.</Nothing>
              )}
            </>
          )}
          {paying && <CashReceived party={party} onClose={() => setPaying(false)} />}
        </>
      )}
    </Page>
  );
}

function CashReceived({ party, onClose }: { party: Party; onClose: () => void }): ReactElement {
  const { apiBaseUrl, session, toast, changed } = useShop();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Trying again sends the same key, so the payment is saved once.
  const [key] = useState(newIdempotencyKey);
  const save = async () => {
    const paise = parsePaise(amount);
    if (!paise) return setError('Enter the amount in rupees, like 500.');
    setSaving(true);
    try {
      await recordQuickPayment(apiBaseUrl, session, party.id, paise, key);
      toast(`${money(paise)} received from ${party.displayName}`);
      changed();
      onClose();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
      setSaving(false);
    }
  };
  return (
    <Screen title="Cash received" onBack={() => !saving && onClose()}>
      <Text style={ui.muted}>{party.displayName} owes you {money(party.outstandingPaise ?? 0)}.</Text>
      <Field label="Amount (₹)" keyboardType="decimal-pad" autoFocus value={amount} onChangeText={(t) => { setAmount(t); setError(''); }} error={error} />
      <SubmitButton label="Save" busy={saving} onPress={() => void save()} />
    </Screen>
  );
}

/** Adds a customer or supplier, or changes one. */
export function PartyEditor({ kind, party, startName = '', onSaved }: { kind: PartyKind; party?: Party; startName?: string; onSaved: (party: Party) => void }): ReactElement {
  const { api } = useShop();
  const [form, setForm] = useState<PartyForm>(() =>
    party
      ? {
          displayName: party.displayName,
          phone: party.phone ?? '',
          gstin: party.gstin ?? '',
          address: party.address ?? '',
          creditLimit: party.creditLimitPaise ? rupeesText(party.creditLimitPaise) : '',
        }
      : /^[\d\s+-]{6,}$/.test(startName)
        ? { ...emptyParty, phone: startName }
        : { ...emptyParty, displayName: startName },
  );
  const [wrong, setWrong] = useState<{ field?: keyof PartyForm; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const box = (field: keyof PartyForm) => ({
    value: form[field],
    error: wrong?.field === field && wrong.text,
    onChangeText: (text: string) => {
      setForm((f) => ({ ...f, [field]: text }));
      setWrong(null);
    },
  });

  const save = async () => {
    const read = readParty(form);
    if (!read.ok) return setWrong(read);
    const { ok: _ok, creditLimitPaise, ...details } = read;
    const body = kind === 'customer' ? { ...details, creditLimitPaise } : details;
    setSaving(true);
    try {
      const path = words[kind].api;
      const reply = party
        ? await api<Partial<Party>>(`${path}/${party.id}`, { method: 'PATCH', body })
        : await api<Party>(path, { method: 'POST', body: withoutNulls(body) });
      onSaved({ ...details, creditLimitPaise, id: party?.id ?? reply.id! });
    } catch (e) {
      setWrong({ text: `Not saved. ${errorText(e)}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.form}>
      <Field label="Name" maxLength={160} autoCapitalize="words" autoFocus={!party && !form.displayName} {...box('displayName')} />
      <Field label="Phone" keyboardType="phone-pad" maxLength={20} {...box('phone')} />
      <Field label="Address" maxLength={500} {...box('address')} />
      <Field label="GSTIN (if registered)" autoCapitalize="characters" autoCorrect={false} maxLength={15} {...box('gstin')} />
      {kind === 'customer' && <Field label="Credit limit (₹)" keyboardType="decimal-pad" hint="Leave empty for no limit." {...box('creditLimit')} />}
      {wrong && !wrong.field && <Notice look="problem">{wrong.text}</Notice>}
      <SubmitButton label={party ? 'Save changes' : words[kind].add} busy={saving} onPress={() => void save()} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    headBtn: { marginRight: 10 },
    searchWrap: { paddingHorizontal: 16, paddingBottom: 12 },
    searchBelowBar: { paddingTop: 12 },
    list: { paddingHorizontal: 16, paddingBottom: 24 },
    form: { gap: 16 },
  }),
);
