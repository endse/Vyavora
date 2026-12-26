import {
  customerNumberText, emptyParty, partyLine, partyText, readParty, rupeesText, searchByWords, showPhone, withoutNulls, type PartyForm, type SimilarCustomer,
} from '@vyavora/contracts';
import { FileText, Phone, Plus } from 'lucide-react-native';
import { useState, type ComponentProps, type ReactElement } from 'react';
import { FlatList, Linking, StyleSheet, Text, View } from 'react-native';
import { Field, Screen, SubmitButton } from '../components/form';
import { themed } from '../theme';
import { ContactCard } from './contact';
import { CustomerHistory } from './history';
import { PromiseCard } from './promise';
import { SupplierPayments } from './purchases';
import { MessagesCard } from './reminders';
import { Btn, Card, Header, Loading, Nothing, Notice, Page, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** Opens the phone's dialler with the number typed in. */
export const callPhone = (phone: string): void => void Linking.openURL(`tel:${phone}`).catch(() => {});

export type PartyKind = 'customer' | 'supplier';

export interface Party {
  id: string;
  displayName: string;
  /** Customers only. */
  customerNumber?: number;
  phone: string | null;
  email?: string | null;
  gstin: string | null;
  address: string | null;
  creditLimitPaise?: number;
  creditTermsDays?: number | null;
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
  const found = searchByWords(data?.[`${kind}s`] ?? [], query, partyText, 300);
  return (
    <View style={ui.page}>
      <Header title={w.many} {...(onBack ? { onBack } : {})}>
        <Btn label="Add" accessibilityLabel={w.add} icon={Plus} look="primary" style={styles.headBtn} onPress={() => go({ name: 'party', kind, id: 'new' })} />
      </Header>
      <View style={[styles.searchWrap, onBack && styles.searchBelowBar]}>
        <SearchBox label={kind === 'customer' ? 'Search name, phone or number' : 'Search name or phone'} value={query} onChange={setQuery} />
      </View>
      <FlatList
        data={found}
        keyExtractor={(p) => p.id}
        renderItem={({ item: p }) => (
          <Row
            title={p.displayName}
            sub={partyLine(p)}
            {...((p.outstandingPaise ?? 0) > 0 ? { right: money(p.outstandingPaise!), rightSub: w.owes, rightWarn: true } : {})}
            onPress={() => go({ name: 'party', kind, id: p.id })}
          />
        )}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={false}
        onRefresh={reload}
        ListEmptyComponent={data ? <Nothing art={query ? 'search' : 'people'}>{query ? `No ${kind} matches this search.` : `No ${kind}s yet.`}</Nothing> : <Loading error={error} onRetry={reload} />}
      />
    </View>
  );
}

export function PartyScreen({ kind, id }: { kind: PartyKind; id: string }): ReactElement {
  const w = words[kind];
  const { back, go, replace, toast, changed } = useShop();
  const isNew = id === 'new';
  const { data, error, reload } = useLoad<{ customer?: Party; supplier?: Party; bills?: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number; duePaise: number }>; payments?: ComponentProps<typeof SupplierPayments>['payments'] }>(
    isNew ? null : `${w.api}/${id}`,
  );
  const [editing, setEditing] = useState(false);
  const party = data?.[kind];

  if (isNew) {
    return (
      <Page title={w.add} onBack={back}>
        <PartyEditor
          kind={kind}
          onExisting={(known) => replace({ name: 'party', kind, id: known.id })}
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
              <Btn label={kind === 'customer' ? 'Receive payment' : 'Pay supplier'} look={party.outstandingPaise > 0 ? 'primary' : 'secondary'} onPress={() => go({ name: 'payment', kind, partyId: party.id })} />
            </Card>
          )}
          <View style={ui.pair}>
            {party.phone && <Btn label="Call" icon={Phone} style={ui.fill} onPress={() => callPhone(party.phone!)} />}
            <Btn label="Statement" icon={FileText} style={ui.fill} onPress={() => go({ name: 'statement', kind, id: party.id })} />
          </View>
          {kind === 'customer' ? (
            <>
              {party.outstandingPaise !== undefined && <PromiseCard customerId={party.id} owedPaise={party.outstandingPaise} />}
              <Card title="Details">
                <Text style={ui.muted}>{[partyLine(party), party.email, party.address, party.gstin && `GSTIN ${party.gstin}`, party.creditTermsDays != null && `Usually pays in ${party.creditTermsDays} ${party.creditTermsDays === 1 ? 'day' : 'days'}`].filter(Boolean).join('\n')}</Text>
                <Btn label="Change details" onPress={() => setEditing(true)} />
              </Card>
              <MessagesCard customerId={party.id} name={party.displayName} owedPaise={party.outstandingPaise ?? 0} />
              <ContactCard customerId={party.id} />
              <CustomerHistory customerId={party.id} />
              {editing && <Screen title="Change details" onBack={() => setEditing(false)}>{editor}</Screen>}
            </>
          ) : (
            <>
              <Card title="Details">{editor}</Card>
              <Text style={ui.heading}>Their bills</Text>
              {data.bills?.length ? (
                <View style={ui.list}>
                  {data.bills.map((b) => <Row key={b.id} title={b.supplierInvoiceNumber || b.billNumber} sub={showDate(b.billDate)} right={money(b.totalPaise)} rightSub={b.duePaise > 0 ? `${money(b.duePaise)} to pay` : 'Paid'} rightWarn={b.duePaise > 0} onPress={() => go({ name: 'purchase', id: b.id })} />)}
                </View>
              ) : (
                <Nothing art="truck">No bills from this supplier yet.</Nothing>
              )}
            </>
          )}
          {kind === 'supplier' && <SupplierPayments payments={data.payments ?? []} />}
        </>
      )}
    </Page>
  );
}

/** Adds a customer or supplier, or changes one. */
export function PartyEditor({ kind, party, startName = '', onSaved, onExisting }: {
  kind: PartyKind;
  party?: Party;
  startName?: string;
  onSaved: (party: Party) => void;
  /** They are in the list already, so that one is used instead of adding them again. */
  onExisting?: (party: Party) => void;
}): ReactElement {
  const { api } = useShop();
  const [form, setForm] = useState<PartyForm>(() =>
    party
      ? {
          displayName: party.displayName,
          phone: party.phone ? showPhone(party.phone) : '',
          email: party.email ?? '',
          gstin: party.gstin ?? '',
          address: party.address ?? '',
          creditLimit: party.creditLimitPaise ? rupeesText(party.creditLimitPaise) : '',
          creditTerms: party.creditTermsDays == null ? '' : String(party.creditTermsDays),
        }
      : /^[\d\s+-]{6,}$/.test(startName)
        ? { ...emptyParty, phone: startName }
        : { ...emptyParty, displayName: startName },
  );
  const [wrong, setWrong] = useState<{ field?: keyof PartyForm; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  /** People already in the list whose name is like this one. */
  const [similar, setSimilar] = useState<SimilarCustomer[]>([]);
  const box = (field: keyof PartyForm) => ({
    value: form[field],
    error: wrong?.field === field && wrong.text,
    onChangeText: (text: string) => {
      setForm((f) => ({ ...f, [field]: text }));
      setWrong(null);
      if (field === 'displayName') setSimilar([]);
    },
  });

  const save = async (sure = false) => {
    const read = readParty(form);
    if (!read.ok) return setWrong(read);
    const { ok: _ok, creditLimitPaise, creditTermsDays, ...details } = read;
    const body = kind === 'customer' ? { ...details, creditLimitPaise, creditTermsDays } : details;
    setSaving(true);
    try {
      const path = words[kind].api;
      if (kind === 'customer' && !party && !sure) {
        const { customers } = await api<{ customers: SimilarCustomer[] }>(`${path}/similar?name=${encodeURIComponent(details.displayName)}`);
        if (customers.length > 0) return setSimilar(customers);
      }
      const reply = party
        ? await api<Partial<Party>>(`${path}/${party.id}`, { method: 'PATCH', body })
        : await api<Party>(path, { method: 'POST', body: withoutNulls(body) });
      onSaved({
        ...details, creditLimitPaise, creditTermsDays, id: party?.id ?? reply.id!,
        ...(reply.customerNumber === undefined ? {} : { customerNumber: reply.customerNumber }),
      });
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
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={160} {...box('email')} />
      <Field label="Address" maxLength={500} {...box('address')} />
      <Field label="GSTIN (if registered)" autoCapitalize="characters" autoCorrect={false} maxLength={15} {...box('gstin')} />
      {kind === 'customer' && <Field label="Credit limit (₹)" keyboardType="decimal-pad" hint="Leave empty for no limit." {...box('creditLimit')} />}
      {kind === 'customer' && <Field label="Usual days to pay" keyboardType="number-pad" maxLength={3} hint="Sets the pay-by date on credit bills." {...box('creditTerms')} />}
      {wrong && !wrong.field && <Notice look="problem">{wrong.text}</Notice>}
      {similar.length > 0 ? (
        <Notice look="careful">
          <Text style={ui.rowTitle}>{similar.length === 1 ? 'Is this the same person?' : 'Is it one of these?'}</Text>
          {similar.map((c) => (
            <View key={c.id} style={styles.similar}>
              <View style={ui.fill}>
                <Text style={ui.rowTitle}>{c.displayName}</Text>
                <Text style={ui.rowSub}>{partyLine(c)}</Text>
              </View>
              {onExisting && <Btn label="Use" accessibilityLabel={`Use ${c.displayName}, ${customerNumberText(c.customerNumber)}`} onPress={() => onExisting({ ...c, gstin: null, address: null })} />}
            </View>
          ))}
          <Btn label={`No, add ${form.displayName.trim()} as new`} disabled={saving} onPress={() => void save(true)} />
        </Notice>
      ) : (
        <SubmitButton label={party ? 'Save changes' : words[kind].add} busy={saving} onPress={() => void save()} />
      )}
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
    similar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  }),
);
