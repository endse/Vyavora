import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { emptyParty, readParty, rupeesText, searchByWords, withoutNulls, type PartyForm } from '@vyavora/contracts';
import { useState } from 'react';
import { Btn, Card, Field, LinkBtn, Loading, Nothing, Notice, Page, SearchBox, money, showDate } from './ui';
import { BillRows, type BillSummary } from './bills';
import { SupplierPayments } from './purchases';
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
  customer: { many: 'Customers', path: '/customers', owes: 'Owes you', ahead: 'Paid you extra', add: 'Add customer', api: '/commerce/customers' },
  supplier: { many: 'Suppliers', path: '/suppliers', owes: 'You owe', ahead: 'You paid extra', add: 'Add supplier', api: '/commerce/suppliers' },
};

export function PartiesPage({ kind }: { kind: PartyKind }) {
  const w = words[kind];
  const { data, error, reload } = useLoad<Record<string, Party[]>>(w.api);
  const [query, setQuery] = useState('');
  const all = data?.[`${kind}s`] ?? [];
  const found = searchByWords(all, query, (p) => `${p.displayName} ${p.phone ?? ''}`, 300);
  return (
    <Page title={w.many} actions={<LinkBtn href={`${w.path}/new`} look="primary"><Plus size={19} /> {w.add}</LinkBtn>}>
      <SearchBox label="Search by name or phone" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-4" />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : found.length === 0 ? (
        <Nothing>{query ? `No ${kind} matches this search.` : `No ${kind}s yet.`}</Nothing>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {found.map((p) => (
            <li key={p.id}>
              <Link href={`${w.path}/${p.id}`} className="focus-ring flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface2">
                <span className="min-w-0">
                  <span className="block truncate text-[16px] font-semibold">{p.displayName}</span>
                  <span className="text-[14px] text-muted">{p.phone ?? 'No phone number'}</span>
                </span>
                {(p.outstandingPaise ?? 0) > 0 && (
                  <span className="text-right">
                    <span className="block text-[14px] text-muted">{w.owes}</span>
                    <span className="text-[17px] font-semibold text-warning">{money(p.outstandingPaise!)}</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

export function PartyPage({ kind, id }: { kind: PartyKind; id: string }) {
  const w = words[kind];
  const { pushToast } = useShop();
  const router = useRouter();
  const isNew = id === 'new';
  const { data, error, reload } = useLoad<{ customer?: Party; supplier?: Party; purchases?: Array<Omit<BillSummary, 'buyerName'>>; bills?: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number; duePaise: number }>; payments?: React.ComponentProps<typeof SupplierPayments>['payments'] }>(
    isNew ? null : `${w.api}/${id}`,
  );
  const party = data?.[kind];
  const back = { href: w.path, label: w.many };

  if (isNew) {
    return (
      <Page title={w.add} back={back}>
        <Card>
          <PartyEditor
            kind={kind}
            onSaved={(saved) => {
              pushToast(`${saved.displayName} added`, undefined, 'success');
              router.push(`${w.path}/${saved.id}`);
            }}
          />
        </Card>
      </Page>
    );
  }
  if (!party) return <Page title={kind === 'customer' ? 'Customer' : 'Supplier'} back={back}><Loading error={error} onRetry={reload} /></Page>;
  return (
    <Page title={party.displayName} back={back}>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Details">
          <PartyEditor
            key={party.id}
            kind={kind}
            party={party}
            onSaved={(saved) => {
              pushToast('Details saved', saved.displayName, 'success');
              reload();
            }}
          />
        </Card>
        <div className="grid gap-4">
          {party.outstandingPaise !== undefined && (
            <Card title={party.outstandingPaise < 0 ? w.ahead : w.owes}>
              <p className="m-0 mb-3 text-[28px] font-bold">{money(Math.abs(party.outstandingPaise))}</p>
              <LinkBtn href={`/payments/${kind === 'customer' ? 'receive' : 'pay'}/${party.id}`} look="primary">{kind === 'customer' ? 'Receive payment' : 'Pay supplier'}</LinkBtn>
            </Card>
          )}
          {kind === 'customer' ? (
            <div>
              <h2 className="m-0 mb-3 text-[17px] font-semibold">Bills</h2>
              {data.purchases?.length ? (
                <BillRows bills={data.purchases.map((b) => ({ ...b, buyerName: party.displayName }))} />
              ) : (
                <Nothing>No bills for this customer yet.</Nothing>
              )}
            </div>
          ) : (
            <Card title="Their bills">
              {data.bills?.length ? (
                <ul className="m-0 list-none divide-y divide-linesoft p-0">
                  {data.bills.map((b) => (
                    <li key={b.id}>
                      <Link href={`/purchases/${b.id}`} className="focus-ring flex justify-between gap-3 py-2.5 text-[15px] hover:text-lime">
                        <span>{b.supplierInvoiceNumber || b.billNumber} · {showDate(b.billDate)}</span>
                        <span className="text-right font-semibold">{money(b.totalPaise)}{b.duePaise > 0 && <span className="block font-normal text-warning">{money(b.duePaise)} to pay</span>}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-[15px] text-muted">No bills from this supplier yet.</p>
              )}
            </Card>
          )}
          {kind === 'supplier' && <SupplierPayments payments={data.payments ?? []} />}
        </div>
      </div>
    </Page>
  );
}

/** Adds a customer or supplier, or changes one. */
export function PartyEditor({
  kind,
  party,
  startName = '',
  onSaved,
  onCancel,
}: {
  kind: PartyKind;
  party?: Party;
  startName?: string;
  onSaved: (party: Party) => void;
  onCancel?: () => void;
}) {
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
  const put = (field: keyof PartyForm) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [field]: e.target.value });
    if (wrong) setWrong(null);
  };
  const errorAt = (field: keyof PartyForm) => wrong?.field === field && wrong.text;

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
    <form
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void save();
      }}
    >
      <Field label="Name" value={form.displayName} onChange={put('displayName')} error={errorAt('displayName')} maxLength={160} autoFocus={!party} className="sm:col-span-2" />
      <Field label="Phone" type="tel" value={form.phone} onChange={put('phone')} error={errorAt('phone')} maxLength={20} />
      <Field label="GSTIN (if registered)" value={form.gstin} onChange={put('gstin')} error={errorAt('gstin')} maxLength={15} spellCheck={false} />
      <Field label="Address" value={form.address} onChange={put('address')} maxLength={500} className="sm:col-span-2" />
      {kind === 'customer' && (
        <Field
          label="Credit limit (₹)"
          inputMode="decimal"
          value={form.creditLimit}
          onChange={put('creditLimit')}
          error={errorAt('creditLimit')}
          hint="Leave empty for no limit."
          className="sm:col-span-2"
        />
      )}
      {wrong && !wrong.field && <Notice look="problem" className="sm:col-span-2">{wrong.text}</Notice>}
      <div className="flex gap-2.5 sm:col-span-2">
        <Btn type="submit" look="primary" disabled={saving}>{saving ? 'Saving…' : party ? 'Save changes' : words[kind].add}</Btn>
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </div>
    </form>
  );
}
