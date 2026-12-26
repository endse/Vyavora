import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import {
  GST_RATES, PAYMENT_LABELS, SUPPLIER_PAY, addToPurchase, changePurchaseLine, chargesGst, newPurchase, orderValuePaise, parseQty, parseRupees,
  purchaseLine, purchaseProblem, purchaseQuoteBody, purchaseRequest, qtyText, removePurchaseLine, rupeesText, setPricesIncludeTax, shopItems, unitLabel,
  type PurchaseDraft, type PurchaseKind, type PurchaseLine, type PurchaseQuote, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/components/ui';
import { newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { ItemSearch } from './new-bill';
import type { Party } from './parties';
import { failureText } from './payments';
import { PartyPicker, Pills } from './pickers';
import { ProductEditor } from './products';
import { Btn, Card, Field, Loading, Notice, Page, money, spot } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const TITLES: Record<PurchaseKind, string> = { BILL: 'Add purchase', GOODS: 'Goods arrived', ORDER: 'Order goods' };

/** Where the items come from: typed here, an order, or goods that already arrived. */
export type PurchaseSource = { kind: PurchaseKind; poId?: string; grnId?: string };

const draftKey = (businessId: string, s: PurchaseSource) => `vyavora_purchase_draft_${businessId}_${s.grnId ?? s.poId ?? ''}_${s.kind}`;

function readDraft(key: string): PurchaseDraft | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? 'null') as PurchaseDraft | null;
    return saved?.key && Array.isArray(saved.lines) ? saved : null;
  } catch {
    return null;
  }
}

interface OrderDetail { supplierId: string; lines: Array<{ id: string; variantId: string; orderedBaseQty: string; receivedBaseQty: string; unitCostPaise: number }> }
interface ReceiptDetail { supplierId: string; lines: Array<{ variantId: string; quantity: string; pricePaise: number }> }

/** Loads what the form starts from, then shows it. */
export function NewPurchasePage({ source }: { source: PurchaseSource }) {
  const { businessId } = useShop();
  const storeAt = draftKey(businessId, source);
  const [kept] = useState(() => readDraft(storeAt));
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const needsStart = !kept && Boolean(source.poId || source.grnId);
  const order = useLoad<OrderDetail>(needsStart && source.poId ? `/commerce/purchase-orders/${source.poId}` : null);
  const receipt = useLoad<ReceiptDetail>(needsStart && source.grnId ? `/commerce/purchases/receipts/${source.grnId}` : null);
  const suppliers = useLoad<{ suppliers: Party[] }>(needsStart ? '/commerce/suppliers' : null);

  const start = useMemo(() => {
    if (kept) return kept;
    if (!needsStart) return newPurchase(newIdempotencyKey(), source.kind);
    const from = order.data ?? receipt.data;
    if (!from || !suppliers.data || !products.data) return null;
    const byVariant = new Map(items.map((i) => [i.variantId, i]));
    const line = (variantId: string, quantity: string, pricePaise: number, poLineId?: string): PurchaseLine[] => {
      const item = byVariant.get(variantId);
      if (!item || !parseQty(quantity)) return [];
      return [purchaseLine(item, false, { qty: qtyText(quantity), ...(pricePaise > 0 ? { price: rupeesText(pricePaise) } : {}), ...(poLineId ? { poLineId } : {}) })];
    };
    const lines = order.data
      ? order.data.lines.flatMap((l) => line(l.variantId, Math.max(0, Number(l.orderedBaseQty) - Number(l.receivedBaseQty)).toFixed(6), l.unitCostPaise, l.id))
      : receipt.data!.lines.flatMap((l) => line(l.variantId, l.quantity, l.pricePaise));
    const supplier = suppliers.data.suppliers.find((s) => s.id === from.supplierId);
    return newPurchase(newIdempotencyKey(), source.kind, {
      supplier: supplier ? { id: supplier.id, displayName: supplier.displayName, gstin: supplier.gstin } : null,
      poId: source.poId, grnId: source.grnId, lines,
    });
  }, [kept, needsStart, source.kind, source.poId, source.grnId, order.data, receipt.data, suppliers.data, products.data, items]);

  if (!start) {
    const failed = [order, receipt, suppliers, products].find((l) => l.error);
    return <Page title={TITLES[source.kind]} back={{ href: '/purchases', label: 'Purchases' }}><Loading error={failed?.error ?? ''} onRetry={() => failed?.reload()} /></Page>;
  }
  return <PurchaseForm start={start} storeAt={storeAt} items={items} products={products} source={source} />;
}

/** Asks the server to add up the bill shortly after it changes. */
function usePurchaseQuote(draft: PurchaseDraft) {
  const { api } = useShop();
  const body = JSON.stringify(purchaseQuoteBody(draft, todayIst()));
  const [answer, setAnswer] = useState<{ for: string; quote: PurchaseQuote | null; error: string } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (body === 'null') return;
    let current = true;
    const timer = window.setTimeout(() => {
      api<PurchaseQuote>('/commerce/purchases/quote', { method: 'POST', body: JSON.parse(body) })
        .then((quote) => current && setAnswer({ for: body, quote, error: '' }))
        .catch((e: unknown) => current && setAnswer({ for: body, quote: null, error: errorText(e) }));
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [api, body, round]);
  const fresh = answer?.for === body ? answer : null;
  return { quote: fresh?.quote ?? null, error: fresh?.error ?? '', retry: () => setRound((n) => n + 1) };
}

function PurchaseForm({ start, storeAt, items, products, source }: {
  start: PurchaseDraft;
  storeAt: string;
  items: ShopItem[];
  products: { data: unknown; error: string; reload: () => void };
  source: PurchaseSource;
}) {
  const { api, pushToast } = useShop();
  const router = useRouter();
  const today = todayIst();
  const [draft, setDraft] = useState(start);
  const { quote, error: quoteError, retry } = usePurchaseQuote(draft);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<{ variantId: string } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const { kind } = draft;
  const fixedItems = Boolean(draft.grnId);
  const withGst = chargesGst(draft);

  const change = (next: PurchaseDraft) => {
    setDraft(next);
    setFailure('');
    try {
      window.localStorage.setItem(storeAt, JSON.stringify(next));
    } catch {
      // The draft then lasts while the page is open.
    }
  };
  const put = (patch: Partial<PurchaseDraft>) => change({ ...draft, ...patch });
  const add = (item: ShopItem) => {
    change(addToPurchase(draft, item));
    setJustAdded({ variantId: item.variantId });
  };
  const clear = () => {
    window.localStorage.removeItem(storeAt);
    if (source.poId || source.grnId) return router.push('/purchases');
    setDraft(newPurchase(newIdempotencyKey(), kind));
    setFailure('');
  };

  const problem = purchaseProblem(draft, quote);
  const save = async () => {
    if (problem || saving) return;
    setSaving(true);
    try {
      const { path, body } = purchaseRequest(draft, today, quote);
      const saved = await api<{ id: string }>(path, { method: 'POST', idempotencyKey: draft.key, body });
      window.localStorage.removeItem(storeAt);
      pushToast(kind === 'BILL' ? 'Purchase saved' : kind === 'GOODS' ? 'Goods added to stock' : 'Order saved', draft.supplier?.displayName, 'success');
      router.replace(kind === 'BILL' ? `/purchases/${saved.id}` : kind === 'ORDER' ? `/purchases/order/${saved.id}` : '/purchases');
    } catch (e) {
      setFailure(failureText(e));
      setSaving(false);
    }
  };

  return (
    <Page
      title={fixedItems ? 'Add their bill' : TITLES[kind]}
      wide
      back={{ href: '/purchases', label: 'Purchases' }}
      actions={draft.lines.length > 0 && <Btn look="quiet" onClick={clear}><Trash2 size={18} /> Clear</Btn>}
    >
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_400px]">
        <div className="grid gap-4">
          <PartyPicker
            mark={spot('supplier', draft.supplier?.id ?? null)}
            kind="supplier"
            chosen={draft.supplier?.id ?? null}
            fixed={Boolean(draft.poId || draft.grnId)}
            onPick={(p) => put({ supplier: { id: p.id, displayName: p.displayName, gstin: p.gstin } })}
          />
          <Card>
            <div {...spot('bill-details')} className="grid gap-3 sm:grid-cols-2">
              {kind === 'BILL' && (
                <Field label="Number on their bill" value={draft.billNumber} maxLength={64} spellCheck={false} onChange={(e) => put({ billNumber: e.target.value })} />
              )}
              <Field
                label={kind === 'BILL' ? 'Date on their bill' : kind === 'GOODS' ? 'Date the goods came' : 'Order date'}
                type="date"
                max={today}
                value={draft.date || today}
                onChange={(e) => put({ date: e.target.value })}
              />
            </div>
            {kind !== 'ORDER' && draft.supplier && (
              draft.supplier.gstin ? (
                <div className="mt-4 grid gap-3">
                  <label className="flex min-h-11 items-center gap-3 text-[16px]">
                    <input type="checkbox" checked={withGst} onChange={(e) => put({ gst: e.target.checked })} className="h-5 w-5 accent-lime" />
                    {kind === 'GOODS' ? 'This supplier charges GST' : 'This bill charges GST'}
                  </label>
                  {withGst && (
                    <Pills
                      label="Prices on the bill"
                      options={[['BEFORE', 'Prices before GST'], ['WITH', 'Prices with GST']]}
                      value={draft.pricesIncludeTax ? 'WITH' : 'BEFORE'}
                      onChange={(v) => change(setPricesIncludeTax(draft, v === 'WITH'))}
                    />
                  )}
                </div>
              ) : (
                <Notice className="mt-4">This supplier has no GST number saved, so no GST can be claimed on this bill. If they are registered, add their GST number first.</Notice>
              )
            )}
          </Card>
          <div {...spot('item-search')} className="grid gap-4">
          {!fixedItems && (
            <ItemSearch
              items={items}
              loading={!products.data}
              error={products.error}
              onRetry={products.reload}
              onAdd={add}
              onNew={setNewItem}
              inputRef={search}
              priceOf={(i) => i.lastCostPaise}
              autoFocus={false}
            />
          )}
          {fixedItems && <Notice>These goods are already in stock. Check the prices against the bill.</Notice>}
          <ul className="m-0 grid list-none gap-2.5 p-0">
            {draft.lines.map((line, i) => (
              <Line
                key={line.variantId}
                line={line}
                quoted={quote?.lines[i]}
                showGst={kind !== 'ORDER' && withGst}
                fixedQty={fixedItems}
                justAdded={justAdded?.variantId === line.variantId ? justAdded : null}
                onChange={(patch) => change(changePurchaseLine(draft, line.variantId, () => patch))}
                onRemove={() => change(removePurchaseLine(draft, line.variantId))}
                onDone={() => {
                  setJustAdded(null);
                  search.current?.focus();
                }}
              />
            ))}
          </ul>
          </div>
        </div>

        <div className="grid gap-4 xl:sticky xl:top-6">
          {kind === 'BILL' && (
            <Card title="Payment" mark={spot('pay', draft.pay)}>
              <Pills label="Payment to the supplier" options={SUPPLIER_PAY.map((m) => [m, m === 'LATER' ? 'Later' : PAYMENT_LABELS[m]] as const)} value={draft.pay} onChange={(pay) => put({ pay })} />
              {draft.pay !== 'LATER' && (
                <div className="mt-4 grid gap-3">
                  <Field label="Amount paid (₹)" inputMode="decimal" value={draft.paid} placeholder={quote ? rupeesText(quote.totalPaise) : ''} hint="Leave empty if you paid the whole bill." onChange={(e) => put({ paid: e.target.value })} />
                  {draft.pay !== 'CASH' && <Field label="Reference number (if any)" value={draft.reference} maxLength={120} onChange={(e) => put({ reference: e.target.value })} />}
                </div>
              )}
            </Card>
          )}
          <Card>
            {kind === 'BILL' && (
              <Field mark={spot('bill-total')} label="Total on their bill (₹)" inputMode="decimal" value={draft.billTotal} hint="Type it to check your entry. Up to ₹1 of rounding is allowed." onChange={(e) => put({ billTotal: e.target.value })} className="mb-4" />
            )}
            <div className="flex items-baseline justify-between">
              <span className="text-[17px] font-semibold">{kind === 'ORDER' ? 'About' : 'Total'}</span>
              <span data-testid="purchase-total" className={cn('text-[34px] font-bold tracking-[-0.02em]', kind !== 'ORDER' && !quote && 'text-faint')}>
                {money(kind === 'ORDER' ? orderValuePaise(draft) : (quote?.totalPaise ?? 0))}
              </span>
            </div>
            <p className="m-0 text-right text-[14px] text-muted">
              {kind === 'ORDER' ? 'Before GST' : quote && `Goods ${money(quote.subtotalPaise)} + GST ${money(quote.taxPaise)}${quote.roundOffPaise ? `, rounding ${money(quote.roundOffPaise)}` : ''}`}
            </p>
            {quoteError && (
              <Notice look="problem" className="mt-3 flex items-center justify-between gap-3">
                <span>{quoteError}</span>
                <Btn onClick={retry}>Try again</Btn>
              </Notice>
            )}
            {failure && <Notice look="problem" className="mt-3">{failure}</Notice>}
            <Btn {...spot('save')} look="primary" big className="mt-4 w-full" disabled={Boolean(problem) || saving} onClick={() => void save()}>
              {saving ? 'Saving…' : kind === 'BILL' ? 'Save purchase' : kind === 'GOODS' ? 'Add to stock' : 'Save order'}
            </Btn>
            {problem && !quoteError && <p role="status" className="m-0 mt-2 text-center text-[15px] text-muted">{problem}</p>}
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

const box = 'h-12 rounded-xl border border-line bg-surface px-3 text-right text-[17px] font-semibold outline-none focus:border-lime focus:ring-2 focus:ring-lime/25 disabled:opacity-60';

function Line({ line, quoted, showGst, fixedQty, justAdded, onChange, onRemove, onDone }: {
  line: PurchaseLine;
  quoted: PurchaseQuote['lines'][number] | undefined;
  showGst: boolean;
  fixedQty: boolean;
  justAdded: object | null;
  onChange: (patch: Partial<PurchaseLine>) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const quantity = useRef<HTMLInputElement>(null);
  const price = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (justAdded) quantity.current?.focus();
  }, [justAdded]);
  const onEnter = (next: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    next();
  };
  const rates = GST_RATES.includes(line.gstRate as (typeof GST_RATES)[number]) ? GST_RATES : [...GST_RATES, line.gstRate];
  return (
    <li aria-label={line.name} className="rounded-2xl border border-linesoft bg-surface py-3 pl-4 pr-2">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-[17px] font-semibold">{line.name}</span>
        <span className="text-[18px] font-bold">{quoted ? money(quoted.totalPaise) : ''}</span>
        {fixedQty ? <span className="h-11 w-2" /> : (
          <button type="button" aria-label={`Remove ${line.name}`} onClick={onRemove} className="focus-ring flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-danger/10 hover:text-danger">
            <Trash2 size={19} />
          </button>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px]">
        <label className="flex items-center gap-2 text-muted">
          <input ref={quantity} aria-label={`Quantity of ${line.name}`} disabled={fixedQty} inputMode="decimal" value={line.qty} onChange={(e) => onChange({ qty: e.target.value })} onFocus={(e) => e.target.select()} onKeyDown={onEnter(() => price.current?.focus())} className={cn(box, 'w-24 text-ink')} />
          {unitLabel(line.unitCode)}
        </label>
        <label className="flex items-center gap-2 text-muted">
          ₹
          <input ref={price} aria-label={`Price of ${line.name}`} inputMode="decimal" placeholder="Price" value={line.price} onChange={(e) => onChange({ price: e.target.value })} onFocus={(e) => e.target.select()} onKeyDown={onEnter(onDone)} className={cn(box, 'w-28 text-ink')} />
          each
        </label>
        {showGst && (
          <label className="flex items-center gap-2 text-muted">
            GST
            <select aria-label={`GST on ${line.name}`} value={line.gstRate} onChange={(e) => onChange({ gstRate: e.target.value })} className={cn(box, 'text-ink')}>
              {rates.map((r) => <option key={r} value={r}>{r}%</option>)}
            </select>
          </label>
        )}
        {line.price.trim() && parseRupees(line.price) === 0 && <span className="text-muted">Free item</span>}
      </div>
    </li>
  );
}
