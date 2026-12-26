import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, Phone, Plus } from 'lucide-react';
import {
  customerNumberText, emptyParty, partyLine, partyText, readParty, rupeesText, searchByWords, showPhone, withoutNulls, type PartyForm, type SimilarCustomer,
} from '@vyavora/contracts';
import { useState } from 'react';
import { Btn, Card, Field, LinkBtn, Loading, Nothing, Notice, Page, SearchBox, money, showDate } from './ui';
import { ContactCard } from './contact';
import { CustomerHistory } from './history';
import { PromiseCard } from './promise';
import { MessagesCard } from './reminders';
import { SupplierPayments } from './purchases';
import { errorText, useLoad, useShop } from './use-shop';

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
  customer: { many: 'Customers', path: '/customers', owes: 'Owes you', ahead: 'Paid you extra', add: 'Add customer', api: '/commerce/customers' },
  supplier: { many: 'Suppliers', path: '/suppliers', owes: 'You owe', ahead: 'You paid extra', add: 'Add supplier', api: '/commerce/suppliers' },
};

export function PartiesPage({ kind }: { kind: PartyKind }) {
  const w = words[kind];
  const { data, error, reload } = useLoad<Record<string, Party[]>>(w.api);
  const [query, setQuery] = useState('');
  const all = data?.[`${kind}s`] ?? [];
  const found = searchByWords(all, query, partyText, 300);
  return (
    <Page title={w.many} actions={<LinkBtn href={`${w.path}/new`} look="primary"><Plus size={19} /> {w.add}</LinkBtn>}>
      <SearchBox label={kind === 'customer' ? 'Search by name, phone or number' : 'Search by name or phone'} value={query} onChange={(e) => setQuery(e.target.value)} className="mb-4" />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : found.length === 0 ? (
        <Nothing art={query ? 'search' : 'people'}>{query ? `No ${kind} matches this search.` : `No ${kind}s yet.`}</Nothing>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {found.map((p) => (
            <li key={p.id}>
              <Link href={`${w.path}/${p.id}`} className="focus-ring flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface2">
                <span className="min-w-0">
                  <span className="block truncate text-[16px] font-semibold">{p.displayName}</span>
                  <span className="text-[14px] text-muted">{partyLine(p)}</span>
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
  const { data, error, reload } = useLoad<{ customer?: Party; supplier?: Party; bills?: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number; duePaise: number }>; payments?: React.ComponentProps<typeof SupplierPayments>['payments'] }>(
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
            onExisting={(known) => router.push(`${w.path}/${known.id}`)}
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
    <Page
      title={party.displayName}
      back={back}
      actions={
        <>
          {party.phone && <a href={`tel:${party.phone}`} className="focus-ring inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold hover:bg-surface2"><Phone size={18} /> Call</a>}
          <LinkBtn href={`${w.path}/${party.id}/statement`}><FileText size={18} /> Statement</LinkBtn>
        </>
      }
    >
      {party.customerNumber !== undefined && <p className="-mt-3 mb-4 text-[16px] text-muted">{partyLine(party)}</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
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
          {/* A new number or address needs a new yes, so the card starts again. */}
          {kind === 'customer' && <ContactCard key={`${party.phone} ${party.email}`} customerId={party.id} />}
        </div>
        <div className="order-first grid gap-4 lg:order-none">
          {party.outstandingPaise !== undefined && (
            <Card title={party.outstandingPaise < 0 ? w.ahead : w.owes}>
              <p className="m-0 mb-3 text-[28px] font-bold">{money(Math.abs(party.outstandingPaise))}</p>
              <LinkBtn href={`/payments/${kind === 'customer' ? 'receive' : 'pay'}/${party.id}`} look="primary">{kind === 'customer' ? 'Receive payment' : 'Pay supplier'}</LinkBtn>
            </Card>
          )}
          {kind === 'customer' && party.outstandingPaise !== undefined && <PromiseCard customerId={party.id} owedPaise={party.outstandingPaise} />}
          {kind === 'customer' && <MessagesCard key={party.outstandingPaise} customerId={party.id} name={party.displayName} owedPaise={party.outstandingPaise ?? 0} />}
          {kind === 'customer' ? (
            <CustomerHistory customerId={party.id} />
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
  onExisting,
  onCancel,
}: {
  kind: PartyKind;
  party?: Party;
  startName?: string;
  onSaved: (party: Party) => void;
  /** They are in the list already, so that one is used instead of adding them again. */
  onExisting?: (party: Party) => void;
  onCancel?: () => void;
}) {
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
  const put = (field: keyof PartyForm) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [field]: e.target.value });
    if (wrong) setWrong(null);
    if (field === 'displayName') setSimilar([]);
  };
  const errorAt = (field: keyof PartyForm) => wrong?.field === field && wrong.text;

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
      <Field label="Email" type="email" value={form.email} onChange={put('email')} error={errorAt('email')} maxLength={160} />
      <Field label="GSTIN (if registered)" value={form.gstin} onChange={put('gstin')} error={errorAt('gstin')} maxLength={15} spellCheck={false} />
      <Field label="Address" value={form.address} onChange={put('address')} maxLength={500} />
      {kind === 'customer' && (
        <>
          <Field label="Credit limit (₹)" inputMode="decimal" value={form.creditLimit} onChange={put('creditLimit')} error={errorAt('creditLimit')} hint="Leave empty for no limit." />
          <Field label="Usual days to pay" inputMode="numeric" value={form.creditTerms} onChange={put('creditTerms')} error={errorAt('creditTerms')} hint="Sets the pay-by date on credit bills." maxLength={3} />
        </>
      )}
      {wrong && !wrong.field && <Notice look="problem" className="sm:col-span-2">{wrong.text}</Notice>}
      {similar.length > 0 && (
        <Notice look="careful" className="sm:col-span-2">
          <p className="m-0 font-semibold">{similar.length === 1 ? 'Is this the same person?' : 'Is it one of these?'}</p>
          <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-ink">
            {similar.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{c.displayName} <span className="text-muted">{partyLine(c)}</span></span>
                {onExisting && <Btn aria-label={`Use ${c.displayName}, ${customerNumberText(c.customerNumber)}`} onClick={() => onExisting({ ...c, gstin: null, address: null })}>Use this one</Btn>}
              </li>
            ))}
          </ul>
          <Btn className="mt-3" disabled={saving} onClick={() => void save(true)}>No, add {form.displayName.trim()} as a new customer</Btn>
        </Notice>
      )}
      <div className="flex gap-2.5 sm:col-span-2">
        <Btn type="submit" look="primary" disabled={saving}>{saving ? 'Saving…' : party ? 'Save changes' : words[kind].add}</Btn>
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </div>
    </form>
  );
}
