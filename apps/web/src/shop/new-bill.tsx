import { useRouter } from 'next/navigation';
import { Minus, Plus, Trash2, UserRound } from 'lucide-react';
import {
  PAY_LABELS, PAY_MODES, SPLIT_MODES, addToBill, billProblem, changeLine, keptBill, newBill, priceMemory, qtyText, quoteBody, removeLine,
  saleBody, saleFailure, searchByWords, searchItems, shopItems, splitLeft, stepQty, unitLabel, usesCredit,
  type BillCustomer, type BillDraft, type BillLine, type BillQuote, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/components/ui';
import { ApiClientError, newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { PartyEditor, type Party } from './parties';
import { ProductEditor } from './products';
import { Btn, Card, Field, Notice, Page, SearchBox, money } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const draftKey = (businessId: string) => `vyavora_bill_draft_${businessId}`;

/** The bill being made is kept in the browser, so leaving the page does not lose it. */
function useDraft(businessId: string) {
  const [bill, setBill] = useState<BillDraft>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(draftKey(businessId)) ?? 'null') as BillDraft | null;
      if (saved?.key && Array.isArray(saved.lines)) return keptBill(saved);
    } catch {
      // Start afresh.
    }
    return newBill(newIdempotencyKey());
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(draftKey(businessId), JSON.stringify(bill));
    } catch {
      // The draft then lasts while the page is open.
    }
  }, [bill, businessId]);
  return [bill, setBill] as const;
}

/** Asks the server for tax and total shortly after the bill changes. Gives a quote only for the bill as it is now. */
export function useQuote(bill: BillDraft) {
  const { api } = useShop();
  const body = JSON.stringify(quoteBody(bill, todayIst()));
  const [answer, setAnswer] = useState<{ for: string; quote: BillQuote | null; error: string } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (body === 'null') return;
    let current = true;
    const timer = window.setTimeout(() => {
      api<BillQuote>('/commerce/sales/quote', { method: 'POST', body: JSON.parse(body) })
        .then((quote) => current && setAnswer({ for: body, quote, error: '' }))
        .catch((e: unknown) => current && setAnswer({ for: body, quote: null, error: errorText(e) }));
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [api, body, round]);

  const fresh = answer?.for === body ? answer : null;
  return {
    quote: fresh?.quote ?? null,
    /** The last total, shown greyed while a new one is worked out. */
    lastTotal: answer?.quote && body !== 'null' ? answer.quote.totalPaise : null,
    error: fresh?.error ?? '',
    retry: () => setRound((n) => n + 1),
  };
}

export function NewBillPage({ onSaved }: { onSaved: (id: string) => void }) {
  const { api, businessId } = useShop();
  const router = useRouter();
  const [bill, setBill] = useDraft(businessId);
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const { quote, lastTotal, error: quoteError, retry } = useQuote(bill);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof saleFailure> | null>(null);
  const [newItem, setNewItem] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<{ variantId: string } | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const change = (next: BillDraft) => {
    setBill(next);
    if (failure?.kind === 'NOT_SAVED' || failure?.kind === 'OVER_LIMIT') setFailure(null);
  };
  const add = (item: ShopItem) => {
    change(addToBill(bill, item));
    // Next comes how many, then the price when there is none yet, then the next item.
    setJustAdded({ variantId: item.variantId });
  };
  const startAgain = () => {
    setBill(newBill(newIdempotencyKey()));
    setFailure(null);
    search.current?.focus();
  };

  const problem = billProblem(bill, quote);
  const save = async () => {
    const body = quote && !problem ? saleBody(bill, todayIst(), quote.totalPaise) : null;
    if (!body || saving) return;
    setSaving(true);
    try {
      const saved = await api<{ id: string }>('/commerce/sales', { method: 'POST', idempotencyKey: bill.key, body });
      window.localStorage.removeItem(draftKey(businessId));
      onSaved(saved.id);
      router.replace(`/bills/${saved.id}`);
    } catch (e) {
      setFailure(
        e instanceof ApiClientError ? saleFailure(e.status, e.error.code, e.message, e.error.details) : saleFailure(null, undefined, ''),
      );
      setSaving(false);
    }
  };

  return (
    <Page
      title="New bill"
      wide
      actions={bill.lines.length > 0 && <Btn look="quiet" onClick={startAgain}><Trash2 size={18} /> Clear bill</Btn>}
    >
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_400px]">
        <div className="grid gap-4">
          <ItemSearch
            items={items}
            loading={!products.data}
            error={products.error}
            onRetry={products.reload}
            onAdd={add}
            onNew={setNewItem}
            inputRef={search}
          />
          {bill.lines.length === 0 ? (
            <p className="m-0 rounded-2xl border border-dashed border-line px-5 py-12 text-center text-[16px] text-muted">
              Search for an item above and press Enter to add it.
            </p>
          ) : (
            <ul className="m-0 grid list-none gap-2.5 p-0">
              {bill.lines.map((line) => (
                <Line
                  key={line.variantId}
                  line={line}
                  quoted={quote?.lines.find((l) => l.variantId === line.variantId)}
                  justAdded={justAdded?.variantId === line.variantId ? justAdded : null}
                  onChange={(patch) => change(changeLine(bill, line.variantId, () => patch))}
                  onRemove={() => change(removeLine(bill, line.variantId))}
                  onDone={() => {
                    setJustAdded(null);
                    search.current?.focus();
                  }}
                />
              ))}
            </ul>
          )}
        </div>

        <div className="grid gap-4 xl:sticky xl:top-6">
          <CustomerPicker customer={bill.customer} onPick={(customer) => change({ ...bill, customer })} />
          <Card title="Payment">
            <div role="group" aria-label="How the customer pays" className="grid grid-cols-2 gap-2">
              {PAY_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={bill.payMode === mode}
                  onClick={() => change({ ...bill, payMode: mode })}
                  className={cn(
                    'focus-ring h-12 rounded-xl border text-[16px] font-semibold',
                    bill.payMode === mode ? 'border-lime bg-lime/12 text-lime' : 'border-line hover:bg-surface2',
                  )}
                >
                  {PAY_LABELS[mode]}
                </button>
              ))}
            </div>
            {bill.payMode === 'SPLIT' && (
              <div className="mt-4 grid grid-cols-2 gap-3">
                {SPLIT_MODES.map((mode) => (
                  <Field
                    key={mode}
                    label={`${PAY_LABELS[mode]} (₹)`}
                    inputMode="decimal"
                    value={bill.split[mode]}
                    onChange={(e) => change({ ...bill, split: { ...bill.split, [mode]: e.target.value } })}
                    onFocus={(e) => {
                      // Fills in what is left, which is nearly always what comes next.
                      const left = quote && !bill.split[mode] ? splitLeft(bill, quote.totalPaise) : null;
                      if (left && left > 0 && left < quote!.totalPaise) {
                        change({ ...bill, split: { ...bill.split, [mode]: qtyText((left / 100).toFixed(2)) } });
                        const box = e.target;
                        window.setTimeout(() => box.select());
                      }
                    }}
                  />
                ))}
              </div>
            )}
          </Card>
          <Card>
            <div className="flex items-baseline justify-between">
              <span className="text-[17px] font-semibold">Total</span>
              <span data-testid="bill-total" className={cn('text-[34px] font-bold tracking-[-0.02em]', !quote && 'text-faint')}>
                {money(quote?.totalPaise ?? lastTotal ?? 0)}
              </span>
            </div>
            {quote && (
              <p className="m-0 text-right text-[14px] text-muted">
                GST included: {money(quote.cgstPaise + quote.sgstPaise + quote.igstPaise)}
              </p>
            )}
            {quote?.warnings.map((w) => <Notice key={w} look="careful" className="mt-3">{w}</Notice>)}
            {quoteError && (
              <Notice look="problem" className="mt-3 flex items-center justify-between gap-3">
                <span>{quoteError}</span>
                <Btn onClick={retry}>Try again</Btn>
              </Notice>
            )}
            {failure && (
              <Notice look="problem" className="mt-3">
                <p className="m-0">{failure.text}</p>
                {failure.kind === 'ALREADY_SAVED' && (
                  <div className="mt-3 flex gap-2.5">
                    <Btn onClick={() => router.push('/bills')}>Open Bills</Btn>
                    <Btn onClick={startAgain}>Start a new bill</Btn>
                  </div>
                )}
              </Notice>
            )}
            {(failure?.kind === 'OVER_LIMIT' || bill.creditReason) && usesCredit(bill) && (
              <Field
                label="Reason for going over the limit"
                value={bill.creditReason}
                maxLength={300}
                onChange={(e) => setBill({ ...bill, creditReason: e.target.value })}
                className="mt-3"
              />
            )}
            <Btn look="primary" big className="mt-4 w-full" disabled={Boolean(problem) || saving || failure?.kind === 'ALREADY_SAVED'} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save bill'}
            </Btn>
            {problem && bill.lines.length > 0 && !quoteError && <p role="status" className="m-0 mt-2 text-center text-[15px] text-muted">{problem}</p>}
          </Card>
        </div>
      </div>

      <Modal open={newItem !== null} onClose={() => setNewItem(null)} title="Add item">
        <div className="p-5">
          <ProductEditor
            startName={newItem ?? ''}
            onCancel={() => setNewItem(null)}
            onSaved={(_name, created) => {
              setNewItem(null);
              products.reload();
              const [item] = created ? shopItems([created]) : [];
              if (item) add(item);
            }}
          />
        </div>
      </Modal>
    </Page>
  );
}

export function ItemSearch({ items, loading, error, onRetry, onAdd, onNew, inputRef, priceOf = (i) => i.sellingPricePaise, autoFocus = true }: {
  items: ShopItem[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onAdd: (item: ShopItem) => void;
  onNew: (name: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  priceOf?: (item: ShopItem) => number;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const found = query.trim() ? searchItems(items, query, 8) : [];
  const pick = (item: ShopItem | undefined) => {
    if (!item) return;
    setQuery('');
    setAt(0);
    onAdd(item);
  };
  return (
    <div>
      <SearchBox
        label="Search item to add"
        inputRef={inputRef}
        autoFocus={autoFocus}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') pick(found[at]);
          else if (e.key === 'ArrowDown') setAt(Math.min(at + 1, found.length - 1));
          else if (e.key === 'ArrowUp') setAt(Math.max(at - 1, 0));
          else return;
          e.preventDefault();
        }}
      />
      {query.trim() && (
        <div className="mt-2 overflow-hidden rounded-2xl border border-line bg-surface">
          {loading ? (
            <p className="m-0 flex items-center justify-between gap-3 px-5 py-4 text-[15px] text-muted">
              {error || 'Loading items…'}
              {error && <Btn onClick={onRetry}>Try again</Btn>}
            </p>
          ) : (
            <>
              <ul aria-label="Matching items" className="m-0 list-none p-0">
                {found.map((item, i) => (
                  <li key={item.variantId}>
                    <button
                      type="button"
                      onClick={() => pick(item)}
                      className={cn('flex w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-surface2', i === at && 'bg-lime/10')}
                    >
                      <span className="text-[16px] font-medium">{item.name}</span>
                      <span className="shrink-0 text-right text-[15px]">
                        {priceOf(item) > 0 ? money(priceOf(item)) : 'No price yet'}
                        <span className={cn('block text-[14px]', Number(item.onHandQty) > 0 ? 'text-muted' : 'text-warning')}>
                          {qtyText(item.onHandQty)} {unitLabel(item.unitCode)} in stock
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  onNew(query.trim());
                  setQuery('');
                }}
                className="flex w-full items-center gap-2 border-t border-linesoft px-5 py-3 text-left text-[15px] font-semibold text-lime hover:bg-lime/10"
              >
                <Plus size={18} /> {found.length === 0 ? `No match. Add “${query.trim()}” as a new item` : `Add “${query.trim()}” as a new item`}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const box = 'h-12 rounded-xl border border-line bg-surface px-3 text-right text-[17px] font-semibold outline-none focus:border-lime focus:ring-2 focus:ring-lime/25';

function Line({ line, quoted, justAdded, onChange, onRemove, onDone }: {
  line: BillLine;
  quoted: BillQuote['lines'][number] | undefined;
  /** A new object each time the item is added, so its quantity is selected again. */
  justAdded: object | null;
  onChange: (patch: Partial<BillLine>) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const price = useRef<HTMLInputElement>(null);
  const quantity = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (justAdded) quantity.current?.focus();
  }, [justAdded]);
  const memory = priceMemory(line);
  const onEnter = (next: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    next();
  };
  const short = quoted && Number(quoted.onHandQty) < Number(quoted.quantity);
  return (
    <li aria-label={line.name} className="rounded-2xl border border-linesoft bg-surface py-3 pl-4 pr-2">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-[17px] font-semibold">{line.name}</span>
        <span className="text-[18px] font-bold">{quoted ? money(quoted.lineTotalPaise) : '—'}</span>
        <button type="button" aria-label={`Remove ${line.name}`} onClick={onRemove} className="focus-ring flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-danger/10 hover:text-danger">
          <Trash2 size={19} />
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px]">
        <div className="flex items-center gap-1.5">
          <Btn aria-label={`One fewer ${line.name}`} className="h-12 w-11 px-0" onClick={() => onChange({ qty: stepQty(line.qty, -1) })}><Minus size={18} /></Btn>
          <input ref={quantity} aria-label={`Quantity of ${line.name}`} inputMode="decimal" value={line.qty} onChange={(e) => onChange({ qty: e.target.value })} onFocus={(e) => e.target.select()} onKeyDown={onEnter(() => (line.price ? onDone() : price.current?.focus()))} className={cn(box, 'w-20 text-center')} />
          <Btn aria-label={`One more ${line.name}`} className="h-12 w-11 px-0" onClick={() => onChange({ qty: stepQty(line.qty, 1) })}><Plus size={18} /></Btn>
          <span className="w-13 text-muted">{unitLabel(line.unitCode)}</span>
        </div>
        <label className="flex items-center gap-2 text-muted">
          ₹
          <input ref={price} aria-label={`Price of ${line.name}`} inputMode="decimal" placeholder="Price" value={line.price} onChange={(e) => onChange({ price: e.target.value })} onFocus={(e) => e.target.select()} onKeyDown={onEnter(onDone)} className={cn(box, 'w-28 text-ink')} />
        </label>
        {!line.priceIncludesTax && <span className="text-muted">GST is added to this price</span>}
        {quoted?.belowCost && <span className="font-medium text-danger">Below what it cost you</span>}
        {short && <span className="font-medium text-warning">Only {qtyText(quoted.onHandQty)} {unitLabel(line.unitCode)} in stock</span>}
        {memory === 'FIRST' && <span className="text-muted">This price will be remembered</span>}
        {memory === 'CHANGED' && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={line.remember} onChange={(e) => onChange({ remember: e.target.checked })} className="h-5 w-5 accent-lime" />
            Use as the usual price from now on (was {money(line.usualPricePaise)})
          </label>
        )}
      </div>
    </li>
  );
}

function CustomerPicker({ customer, onPick }: { customer: BillCustomer | null; onPick: (customer: BillCustomer | null) => void }) {
  const { data, error, reload } = useLoad<{ customers: Party[] }>('/commerce/customers');
  const [query, setQuery] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const known = data?.customers.find((c) => c.id === customer?.id);
  const found = searchByWords(data?.customers ?? [], query, (c) => `${c.displayName} ${c.phone ?? ''}`, 6);
  const pick = (next: Party | null) => {
    onPick(next && { id: next.id, displayName: next.displayName, phone: next.phone });
    setChoosing(false);
    setQuery('');
  };

  return (
    <Card title="Customer">
      {!choosing ? (
        <div className="flex items-center gap-3">
          <UserRound size={22} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[17px] font-semibold">{customer?.displayName ?? 'Walk-in customer'}</span>
            {customer?.phone && <span className="block text-[14px] text-muted">{customer.phone}</span>}
            {(known?.outstandingPaise ?? 0) > 0 && <span className="block text-[14px] text-warning">Owes you {money(known!.outstandingPaise!)}</span>}
          </span>
          <Btn onClick={() => setChoosing(true)}>{customer ? 'Change' : 'Choose'}</Btn>
        </div>
      ) : (
        <div>
          <SearchBox
            label="Name or phone"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim() && found[0]) pick(found[0]);
              if (e.key === 'Escape') setChoosing(false);
            }}
          />
          {!data && <p className="m-0 mt-2 text-[15px] text-muted">{error || 'Loading…'} {error && <Btn look="quiet" onClick={reload}>Try again</Btn>}</p>}
          <ul aria-label="Matching customers" className="m-0 mt-2 list-none p-0">
            {found.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => pick(c)} className="focus-ring flex w-full justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface2">
                  <span className="truncate text-[16px] font-medium">{c.displayName}</span>
                  <span className="shrink-0 text-[15px] text-muted">{c.phone}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn look="quiet" onClick={() => setAdding(query.trim())}><Plus size={18} /> New customer</Btn>
            <Btn look="quiet" onClick={() => pick(null)}>Walk-in</Btn>
          </div>
        </div>
      )}
      <Modal open={adding !== null} onClose={() => setAdding(null)} title="Add customer">
        <div className="p-5">
          <PartyEditor
            kind="customer"
            startName={adding ?? ''}
            onCancel={() => setAdding(null)}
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
