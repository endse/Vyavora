import { Plus, UserRound } from 'lucide-react';
import { partyLine, partyText, searchByWords, type BillCustomer } from '@vyavora/contracts';
import { useState } from 'react';
import { Modal } from '@/components/ui';
import { PartyEditor, type Party } from './parties';
import { Btn, Card, SearchBox, money, spot } from './ui';
import { useLoad } from './use-shop';

/** The customer on a bill being made. */
export function CustomerPicker({ customer, onPick }: { customer: BillCustomer | null; onPick: (customer: BillCustomer | null) => void }) {
  const [choosing, setChoosing] = useState(false);
  const customers = useLoad<{ customers: Party[] }>('/commerce/customers');
  const owes = customers.data?.customers.find((c) => c.id === customer?.id)?.outstandingPaise ?? 0;
  const pick = (next: BillCustomer | null) => {
    onPick(next);
    setChoosing(false);
  };
  return (
    <Card title="Customer" mark={spot('customer', customer?.id ?? null)}>
      {choosing ? (
        <CustomerSearch customers={customers} onPick={pick} onCancel={() => setChoosing(false)} walkIn />
      ) : (
        <div className="flex items-center gap-3">
          <UserRound size={22} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[17px] font-semibold">{customer?.displayName ?? 'Walk-in customer'}</span>
            {customer && (customer.phone || customer.customerNumber) && <span className="block text-[14px] text-muted">{partyLine(customer)}</span>}
            {owes > 0 && <span className="block text-[14px] text-warning">Owes you {money(owes)}</span>}
          </span>
          <Btn onClick={() => setChoosing(true)}>{customer ? 'Change' : 'Choose'}</Btn>
        </div>
      )}
    </Card>
  );
}

/** Finds a customer by name or phone, or adds a new one. */
export function CustomerSearch({ customers, onPick, onCancel, walkIn, busy }: {
  customers: ReturnType<typeof useLoad<{ customers: Party[] }>>;
  onPick: (customer: BillCustomer | null) => void;
  onCancel?: () => void;
  /** Offers to leave the bill without a customer. */
  walkIn?: boolean;
  busy?: boolean;
}) {
  const { data, error, reload } = customers;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const found = searchByWords(data?.customers ?? [], query, partyText, 6);
  const pick = (c: Party) => onPick({ id: c.id, displayName: c.displayName, phone: c.phone, customerNumber: c.customerNumber, creditTermsDays: c.creditTermsDays });
  return (
    <div>
      <SearchBox
        label="Name or phone"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && query.trim() && found[0] && !busy) pick(found[0]);
          if (e.key === 'Escape') onCancel?.();
        }}
      />
      {!data && <p className="m-0 mt-2 text-[15px] text-muted">{error || 'Loading…'} {error && <Btn look="quiet" onClick={reload}>Try again</Btn>}</p>}
      <ul aria-label="Matching customers" className="m-0 mt-2 list-none p-0">
        {found.map((c) => (
          <li key={c.id}>
            <button type="button" disabled={busy} onClick={() => pick(c)} className="focus-ring flex w-full justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface2">
              <span className="truncate text-[16px] font-medium">{c.displayName}</span>
              <span className="shrink-0 text-[15px] text-muted">{partyLine(c)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn look="quiet" disabled={busy} onClick={() => setAdding(query.trim())}><Plus size={18} /> New customer</Btn>
        {walkIn && <Btn look="quiet" onClick={() => onPick(null)}>Walk-in</Btn>}
      </div>
      <Modal open={adding !== null} onClose={() => setAdding(null)} title="Add customer">
        <div className="p-5">
          <PartyEditor
            kind="customer"
            startName={adding ?? ''}
            onCancel={() => setAdding(null)}
            onExisting={(known) => {
              setAdding(null);
              pick(data?.customers.find((c) => c.id === known.id) ?? known);
            }}
            onSaved={(saved) => {
              setAdding(null);
              reload();
              pick(saved);
            }}
          />
        </div>
      </Modal>
    </div>
  );
}
