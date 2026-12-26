import { Plus, Truck, UserRound } from 'lucide-react';
import { partyLine, partyText, searchByWords } from '@vyavora/contracts';
import { useState } from 'react';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import { PartyEditor, type Party, type PartyKind } from './parties';
import { Btn, Card, SearchBox, money, type Spot } from './ui';
import { useLoad } from './use-shop';

/** Chooses a customer or supplier by name or phone, or adds a new one on the spot. */
export function PartyPicker({ kind, chosen, onPick, fixed, mark }: { kind: PartyKind; chosen: string | null; onPick: (party: Party) => void; fixed?: boolean; mark?: Spot }) {
  const { data, error, reload } = useLoad<Record<string, Party[]>>(`/commerce/${kind}s`);
  const all = data?.[`${kind}s`] ?? [];
  const [query, setQuery] = useState('');
  const [changing, setChanging] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const party = all.find((p) => p.id === chosen);
  const found = searchByWords(all, query, partyText, 6);
  const Icon = kind === 'customer' ? UserRound : Truck;
  const pick = (next: Party) => {
    onPick(next);
    setChanging(false);
    setQuery('');
  };

  return (
    <Card title={kind === 'customer' ? 'Customer' : 'Supplier'} mark={mark}>
      {chosen && !changing ? (
        <div className="flex items-center gap-3">
          <Icon size={22} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[17px] font-semibold">{party?.displayName ?? (error || 'Loading…')}</span>
            {party && (
              <span className={cn('block text-[14px]', (party.outstandingPaise ?? 0) > 0 ? 'text-warning' : 'text-muted')}>
                {(party.outstandingPaise ?? 0) > 0
                  ? `${kind === 'customer' ? 'Owes you' : 'You owe'} ${money(party.outstandingPaise!)}`
                  : 'Nothing owed'}
              </span>
            )}
          </span>
          {!fixed && <Btn onClick={() => setChanging(true)}>Change</Btn>}
        </div>
      ) : (
        <div>
          <SearchBox
            label={`Search ${kind} by name or phone`}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim() && found[0]) {
                e.preventDefault();
                pick(found[0]);
              }
              if (e.key === 'Escape') setChanging(false);
            }}
          />
          {!data && <p className="m-0 mt-2 text-[15px] text-muted">{error || 'Loading…'} {error && <Btn look="quiet" onClick={reload}>Try again</Btn>}</p>}
          <ul aria-label={`Matching ${kind}s`} className="m-0 mt-2 list-none p-0">
            {found.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => pick(p)} className="focus-ring flex w-full justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface2">
                  <span className="min-w-0">
                    <span className="block truncate text-[16px] font-medium">{p.displayName}</span>
                    <span className="block text-[14px] text-muted">{partyLine(p)}</span>
                  </span>
                  <span className="shrink-0 text-[15px] text-muted">{(p.outstandingPaise ?? 0) > 0 && money(p.outstandingPaise!)}</span>
                </button>
              </li>
            ))}
          </ul>
          <Btn look="quiet" className="mt-2" onClick={() => setAdding(query.trim())}><Plus size={18} /> New {kind}</Btn>
        </div>
      )}
      <Modal open={adding !== null} onClose={() => setAdding(null)} title={`Add ${kind}`}>
        <div className="p-5">
          <PartyEditor
            kind={kind}
            startName={adding ?? ''}
            onCancel={() => setAdding(null)}
            onExisting={(known) => {
              setAdding(null);
              pick(all.find((p) => p.id === known.id) ?? known);
            }}
            onSaved={(saved) => {
              setAdding(null);
              reload();
              pick(saved);
            }}
          />
        </div>
      </Modal>
    </Card>
  );
}

/** One of a few choices, shown as large buttons. */
export function Pills<T extends string>({ label, options, value, onChange, className }: {
  label: string;
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn(
            'focus-ring h-12 min-w-max grow basis-20 rounded-xl border px-3 text-[16px] font-semibold',
            value === key ? 'border-lime bg-lime/12 text-lime' : 'border-line hover:bg-surface2',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export const Sum = ({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) => (
  <>
    <dt className={cn(strong ? 'text-[19px] font-bold' : 'text-muted')}>{label}</dt>
    <dd className={cn('m-0 text-right', strong && 'text-[19px] font-bold')}>{money(paise)}</dd>
  </>
);
