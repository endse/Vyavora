import { Plus } from 'lucide-react';
import { emptyOpening, readOpening, rupeesText, type OpeningBalances, type OpeningForm, type OpeningKind, type OpeningParty } from '@vyavora/contracts';
import { useState } from 'react';
import { newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { failureText } from './payments';
import { PartyPicker, Pills, Sum } from './pickers';
import { Btn, Card, Field, Loading, Notice, Page, money, showDate } from './ui';
import { useLoad, useShop } from './use-shop';

interface Editing {
  kind: OpeningKind;
  /** Null for cash and bank, and for a person still to be chosen. */
  party: OpeningParty | null;
  amountPaise: number;
}

const heading: Record<OpeningKind, string> = { CASH: 'Cash in the drawer', BANK: 'Money in the bank', CUSTOMER: "A customer's old due", SUPPLIER: 'Money owed to a supplier' };

export function OpeningPage() {
  const { data, error, reload } = useLoad<OpeningBalances>('/commerce/books/opening');
  const [day, setDay] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const today = todayIst();
  const back = { href: '/more', label: 'More' };
  if (!data) return <Page title="Starting balances" back={back}><Loading error={error} onRetry={reload} /></Page>;
  const asOf = data.asOf ?? (day || today);

  const people = (kind: 'CUSTOMER' | 'SUPPLIER', rows: OpeningParty[]) => (
    <Card title={kind === 'CUSTOMER' ? 'Customers' : 'Suppliers'}>
      {rows.length === 0 ? (
        <p className="m-0 text-[15px] text-muted">{kind === 'CUSTOMER' ? 'No old dues from customers.' : 'Nothing owed to suppliers from before.'}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft p-0">
          {rows.map((p) => (
            <li key={p.partyId} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-semibold">{p.name}</span>
                <span className="text-[14px] text-muted">{p.paidAhead ? 'Paid ahead' : p.dueSince ? `Due since ${showDate(p.dueSince)}` : 'Due'}</span>
              </span>
              <span className="text-[16px] font-semibold">{money(p.amountPaise)}</span>
              <Btn aria-label={`Change ${p.name}`} onClick={() => setEditing({ kind, party: p, amountPaise: p.amountPaise })}>Change</Btn>
            </li>
          ))}
        </ul>
      )}
      <Btn look="quiet" className="mt-2" onClick={() => setEditing({ kind, party: null, amountPaise: 0 })}><Plus size={18} /> Add {kind === 'CUSTOMER' ? 'customer' : 'supplier'}</Btn>
    </Card>
  );

  return (
    <Page title="Starting balances" back={back}>
      <div className="grid gap-4">
        <Card>
          <p className="m-0 mb-3 text-[15px] text-muted">What the shop had, and who owed what, before the first bill in this app. Enter each one once; it can be corrected later.</p>
          {data.asOf ? (
            <p className="m-0 text-[16px]"><strong>Morning of {showDate(data.asOf)}</strong> <span className="text-[14px] text-muted">To use another day, first take away the amounts below.</span></p>
          ) : (
            <Field label="From the morning of" type="date" max={today} value={asOf} onChange={(e) => setDay(e.target.value)} className="max-w-[260px]" />
          )}
        </Card>
        {editing ? (
          <OpeningEditor
            key={`${editing.kind}${editing.party?.partyId}`}
            editing={editing}
            asOf={asOf}
            taken={[...data.customers, ...data.suppliers]}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              reload();
            }}
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {([['CASH', data.cashPaise], ['BANK', data.bankPaise]] as const).map(([kind, paise]) => (
                <Card key={kind} title={heading[kind]}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[24px] font-bold">{money(paise)}</span>
                    <Btn aria-label={`Change ${heading[kind].toLowerCase()}`} onClick={() => setEditing({ kind, party: null, amountPaise: paise })}>{paise ? 'Change' : 'Enter'}</Btn>
                  </div>
                </Card>
              ))}
            </div>
            <div className="grid items-start gap-4 lg:grid-cols-2">
              {people('CUSTOMER', data.customers)}
              {people('SUPPLIER', data.suppliers)}
            </div>
            <Card title="All together">
              <dl className="m-0 grid max-w-[460px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
                <Sum label="Opening stock at cost, entered with the products" paise={data.stockPaise} />
                <Sum label="Owner's own money in the shop" paise={data.ownerPaise} strong />
              </dl>
            </Card>
          </>
        )}
      </div>
    </Page>
  );
}

function OpeningEditor({ editing, asOf, taken, onSaved, onCancel }: { editing: Editing; asOf: string; taken: OpeningParty[]; onSaved: () => void; onCancel: () => void }) {
  const { api, pushToast } = useShop();
  const { kind, party, amountPaise } = editing;
  const [partyId, setPartyId] = useState(party?.partyId ?? null);
  const [form, setForm] = useState<OpeningForm>({
    ...emptyOpening, amount: amountPaise ? rupeesText(amountPaise) : '', paidAhead: party?.paidAhead ?? false, dueSince: party?.dueSince ?? '',
  });
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const isParty = kind === 'CUSTOMER' || kind === 'SUPPLIER';
  const put = (patch: Partial<OpeningForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
  };
  const save = async (amount: string) => {
    if (isParty && !partyId) return setProblem(`Choose the ${kind === 'CUSTOMER' ? 'customer' : 'supplier'}.`);
    // One already in the list is changed there, so its amount is seen before it is replaced.
    if (isParty && !party && taken.some((p) => p.partyId === partyId)) return setProblem('This person is already in the list. Press Change next to their name.');
    const read = readOpening({ ...form, amount }, kind, asOf, partyId ?? undefined);
    if (!read.ok) return setProblem(read.text);
    if (isParty && !party && read.body.amountPaise === 0) return setProblem('Enter the amount.');
    setSaving(true);
    try {
      await api('/commerce/books/opening', { method: 'POST', idempotencyKey: key, body: read.body });
      pushToast(read.body.amountPaise ? 'Starting balance saved' : 'Starting balance taken away', undefined, 'success');
      onSaved();
    } catch (e) {
      setProblem(failureText(e));
      setSaving(false);
    }
  };
  return (
    <form
      noValidate
      className="grid max-w-[620px] gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(form.amount);
      }}
    >
      {isParty && <PartyPicker kind={kind === 'CUSTOMER' ? 'customer' : 'supplier'} chosen={partyId} fixed={party !== null} onPick={(p) => { setPartyId(p.id); setProblem(''); }} />}
      <Card title={heading[kind]}>
        {isParty && (
          <Pills
            label="Who owes"
            className="mb-4"
            options={kind === 'CUSTOMER' ? [['OWES', 'They owe the shop'], ['AHEAD', 'They paid ahead']] : [['OWES', 'The shop owes them'], ['AHEAD', 'The shop paid ahead']]}
            value={form.paidAhead ? 'AHEAD' : 'OWES'}
            onChange={(v) => put({ paidAhead: v === 'AHEAD' })}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (₹)" inputMode="decimal" autoFocus={!isParty} value={form.amount} onChange={(e) => put({ amount: e.target.value })} />
          {isParty && !form.paidAhead && <Field label="Due since (if known)" type="date" max={asOf} value={form.dueSince} onChange={(e) => put({ dueSince: e.target.value })} />}
        </div>
      </Card>
      {problem && <Notice look="problem">{problem}</Notice>}
      <div className="flex flex-wrap gap-2.5">
        <Btn type="submit" look="primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Btn>
        <Btn onClick={onCancel}>Back</Btn>
        {amountPaise > 0 && <Btn look="danger" disabled={saving} onClick={() => void save('0')}>Take it away</Btn>}
      </div>
    </form>
  );
}
