import { useRouter } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';
import {
  LOSS_LABELS, countTotals, isDifferent, parseCount, qtyText, searchByWords, searchItems, shopItems, unitLabel,
  type CountLine, type ShopItem, type ShopProduct, type StockCount, type StockLossReason,
} from '@vyavora/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { failureText } from './payments';
import { Pills } from './pickers';
import { Btn, Card, Choice, LinkBtn, Loading, Nothing, Notice, Page, SearchBox, money, showDate } from './ui';
import { useLoad, useShop } from './use-shop';

const list = 'm-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0';
type StockFilter = 'ALL' | 'IN' | 'OUT' | 'BELOW';

export function StockPage() {
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const valuation = useLoad<{ totalValuePaise: number; positions: Array<{ variantId: string; valuePaise: number }> }>('/commerce/inventory/valuation');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StockFilter>('ALL');
  const values = useMemo(() => new Map(valuation.data?.positions.map((p) => [p.variantId, p.valuePaise])), [valuation.data]);
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const fits = (i: ShopItem) => {
    const qty = Number(i.onHandQty);
    return filter === 'ALL' || (filter === 'IN' ? qty > 0 : filter === 'OUT' ? qty === 0 : qty < 0);
  };
  const found = searchItems(items.filter(fits), query, 300);
  return (
    <Page title="Stock" actions={<LinkBtn href="/stock/count" look="primary"><ClipboardCheck size={19} /> Count stock</LinkBtn>}>
      <Card className="mb-4">
        <p className="m-0 text-[15px] text-muted">Stock in the shop, at what it cost before GST</p>
        <p className="m-0 text-[30px] font-bold tracking-[-0.02em]" data-testid="stock-value">{valuation.data ? money(valuation.data.totalValuePaise) : valuation.error || '…'}</p>
      </Card>
      <SearchBox label="Search item" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-3" />
      <Pills label="Show" options={[['ALL', 'All'], ['IN', 'In stock'], ['OUT', 'None left'], ['BELOW', 'Below zero']]} value={filter} onChange={setFilter} className="mb-4 max-w-[560px]" />
      {!products.data ? (
        <Loading error={products.error} onRetry={products.reload} />
      ) : found.length === 0 ? (
        <Nothing art="shelf">No item to show.</Nothing>
      ) : (
        <ul className={list}>
          {found.map((i) => (
            <li key={i.variantId} className="flex items-center justify-between gap-4 px-5 py-3">
              <span className="text-[16px] font-medium">{i.name}</span>
              <span className="shrink-0 text-right">
                <span className={cn('block text-[17px] font-semibold', Number(i.onHandQty) < 0 && 'text-danger')}>{qtyText(i.onHandQty)} {unitLabel(i.unitCode)}</span>
                <span className="text-[14px] text-muted">{money(values.get(i.variantId) ?? 0)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {items.length > found.length && !query && found.length === 300 && <p className="mt-3 text-center text-[15px] text-muted">Showing the first 300. Search to find the rest.</p>}
    </Page>
  );
}

interface CountSummary { id: string; stocktakeNumber: string; stocktakeDate: string; status: string }

/** Counts so far, and the way to start or go on with one. */
export function CountsPage() {
  const { api } = useShop();
  const router = useRouter();
  const { data, error, reload } = useLoad<{ stocktakes: CountSummary[] }>('/commerce/stocktakes');
  const open = data?.stocktakes.find((s) => s.status !== 'APPROVED' && s.status !== 'CANCELLED');
  const [key] = useState(newIdempotencyKey);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState('');
  const start = async () => {
    setStarting(true);
    setProblem('');
    try {
      const made = await api<{ id: string }>('/commerce/stocktakes', { method: 'POST', idempotencyKey: key, body: { stocktakeDate: todayIst() } });
      router.push(`/stock/count/${made.id}`);
    } catch (e) {
      setProblem(failureText(e));
      setStarting(false);
    }
  };
  const done = data?.stocktakes.filter((s) => s.status === 'APPROVED') ?? [];
  return (
    <Page title="Count stock" back={{ href: '/stock', label: 'Stock' }}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-5">
          <Card>
            <p className="m-0 mb-4 text-[16px]">
              Count what is on the shelf and type it in. Nothing changes until you check the differences and press Update stock. You can stop and go on another day, and keep selling meanwhile.
            </p>
            {open ? (
              <LinkBtn href={`/stock/count/${open.id}`} look="primary" big>Go on with the count of {showDate(open.stocktakeDate)}</LinkBtn>
            ) : (
              <Btn look="primary" big disabled={starting} onClick={() => void start()}>{starting ? 'Starting…' : 'Start a new count'}</Btn>
            )}
            {problem && <Notice look="problem" className="mt-3">{problem}</Notice>}
          </Card>
          {done.length > 0 && (
            <section>
              <h2 className="m-0 mb-3 text-[17px] font-semibold">Earlier counts</h2>
              <ul className={list}>
                {done.map((s) => (
                  <li key={s.id} className="flex items-center justify-between px-5 py-3 text-[16px]">
                    <span>{showDate(s.stocktakeDate)}</span>
                    <LinkBtn href={`/stock/count/${s.id}`} look="quiet">See differences</LinkBtn>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Page>
  );
}

type CountFilter = 'TODO' | 'DONE' | 'DIFFERENT';

export function CountPage({ id }: { id: string }) {
  const { api, pushToast } = useShop();
  const router = useRouter();
  const count = useLoad<StockCount>(`/commerce/stocktakes/${id}`);
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const items = useMemo(() => new Map(shopItems(products.data?.products ?? []).map((i) => [i.variantId, i])), [products.data]);
  const [filter, setFilter] = useState<CountFilter>('TODO');
  const [query, setQuery] = useState('');
  const [reasons, setReasons] = useState<Record<string, StockLossReason>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  // Items typed on this visit stay in the list, so a slip can be put right at once.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const finished = count.data?.status === 'APPROVED' || count.data?.status === 'CANCELLED';
  useEffect(() => {
    if (finished) setFilter('DIFFERENT');
  }, [finished]);

  if (!count.data || !products.data) {
    const failed = count.error ? count : products;
    return <Page title="Count stock" back={{ href: '/stock/count', label: 'Counts' }}><Loading error={failed.error} onRetry={failed.reload} /></Page>;
  }
  const totals = countTotals(count.data);
  const rows = count.data.lines
    .flatMap((line) => {
      const item = items.get(line.variantId);
      return item ? [{ line, item }] : [];
    })
    .filter(({ line }) =>
      filter === 'DIFFERENT' ? isDifferent(line) : filter === 'DONE' ? line.countedQty !== null : line.countedQty === null || seen.has(line.variantId),
    )
    .sort((a, b) => a.item.name.localeCompare(b.item.name));
  const found = searchByWords(rows, query, (r) => `${r.item.name} ${r.item.sku}`, 100);

  const saveCount = async (variantId: string, countedQty: string) => {
    await api(`/commerce/stocktakes/${id}/count`, { method: 'POST', body: { lines: [{ variantId, countedQty }] } });
    setSeen((s) => new Set(s).add(variantId));
    count.reload();
  };
  const finish = async (action: 'approve' | 'cancel') => {
    setBusy(true);
    setProblem('');
    try {
      const lossReasons = count.data!.lines
        .filter((l) => isDifferent(l) && Number(l.varianceQty) < 0)
        .map((l) => ({ variantId: l.variantId, reason: reasons[l.variantId] ?? 'UNEXPLAINED_SHORTAGE' }));
      await api(`/commerce/stocktakes/${id}/${action}`, { method: 'POST', body: action === 'approve' ? { lossReasons } : {} });
      pushToast(action === 'approve' ? 'Stock updated' : 'Count thrown away', undefined, 'success');
      router.push('/stock');
    } catch (e) {
      setProblem(failureText(e));
      setBusy(false);
    }
  };

  return (
    <Page title={`Count of ${showDate(count.data.stocktakeDate)}`} back={{ href: '/stock/count', label: 'Counts' }}>
      <Card className="mb-4">
        <p className="m-0 text-[17px] font-semibold">{totals.counted} of {totals.all} items counted</p>
        <p className="m-0 text-[15px] text-muted">
          {totals.different === 0 ? finished ? 'No differences.' : 'No differences so far.' : `${totals.different} different: ${finished ? '' : 'about '}${money(totals.missingPaise)} missing, ${money(totals.extraPaise)} extra.`}
        </p>
      </Card>
      {!finished && (
        <Pills label="Show" options={[['TODO', 'To count'], ['DONE', 'Counted'], ['DIFFERENT', 'Different']]} value={filter} onChange={(f) => { setFilter(f); setSeen(new Set()); setQuery(''); }} className="mb-3 max-w-[480px]" />
      )}
      <SearchBox label="Search item" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-3" />
      {found.length === 0 ? (
        <Nothing art={query ? 'search' : filter === 'TODO' ? 'done' : 'shelf'}>{query ? 'No item matches this search.' : filter === 'TODO' ? 'Everything is counted.' : 'Nothing here yet.'}</Nothing>
      ) : (
        <ul className={list}>
          {found.map(({ line, item }) => (
            <CountRow key={line.variantId} line={line} item={item} locked={finished} onSave={(qty) => saveCount(line.variantId, qty)}>
              {filter === 'DIFFERENT' && !finished && Number(line.varianceQty) < 0 && (
                <Choice label="Why is it missing?" value={reasons[line.variantId] ?? 'UNEXPLAINED_SHORTAGE'} onChange={(e) => setReasons({ ...reasons, [line.variantId]: e.target.value as StockLossReason })} className="mt-2 max-w-[280px]">
                  {Object.entries(LOSS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </Choice>
              )}
            </CountRow>
          ))}
        </ul>
      )}
      {rows.length > 100 && !query && <p className="mt-3 text-center text-[15px] text-muted">Showing 100 of {rows.length}. Search for an item, or count these first.</p>}
      {problem && <Notice look="problem" className="mt-4">{problem}</Notice>}
      {!finished && totals.counted > 0 && filter === 'DIFFERENT' && (
        <div className="mt-5 grid gap-3">
          {totals.counted < totals.all && <Notice>{totals.all - totals.counted === 1 ? '1 item is' : `${totals.all - totals.counted} items are`} not counted. That stock stays as it is.</Notice>}
          <div className="flex flex-wrap gap-2.5">
            <Btn look="primary" big disabled={busy} onClick={() => void finish('approve')}>{busy ? 'Saving…' : 'Update stock'}</Btn>
            <Btn look="danger" big disabled={busy} onClick={() => window.confirm('Throw away this whole count? Stock will not change.') && void finish('cancel')}>Throw away this count</Btn>
          </div>
        </div>
      )}
      {!finished && totals.counted > 0 && filter !== 'DIFFERENT' && (
        <Btn look="primary" big className="mt-5" onClick={() => { setFilter('DIFFERENT'); setQuery(''); }}>Check differences</Btn>
      )}
    </Page>
  );
}

function CountRow({ line, item, locked, onSave, children }: { line: CountLine; item: ShopItem; locked: boolean; onSave: (qty: string) => Promise<void>; children?: React.ReactNode }) {
  const saved = line.countedQty === null ? '' : qtyText(line.countedQty);
  const [text, setText] = useState(saved);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const save = async () => {
    const typed = text.trim();
    if (typed === saved || saving) return;
    const qty = parseCount(typed);
    if (!qty) return setError(typed ? 'Enter a number.' : saved ? 'Type 0 if there is none.' : '');
    setSaving(true);
    setError('');
    try {
      await onSave(qty);
    } catch (e) {
      setError(failureText(e));
    }
    setSaving(false);
  };
  const unit = unitLabel(item.unitCode);
  const gap = Number(line.varianceQty ?? 0);
  return (
    <li aria-label={item.name} className="px-5 py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          <span className="block text-[16px] font-medium">{item.name}</span>
          <span className={cn('text-[14px]', error ? 'text-danger' : gap ? 'text-warning' : 'text-muted')}>
            {error || (saving ? 'Saving…' : line.countedQty === null ? 'Not counted' : gap ? `${qtyText(Math.abs(gap).toFixed(6))} ${unit} ${gap < 0 ? 'missing' : 'extra'} (books say ${qtyText(line.systemQty ?? '0')})` : 'Matches the books')}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[15px] text-muted">
          <input
            ref={input}
            aria-label={`Counted ${item.name}`}
            inputMode="decimal"
            disabled={locked}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              // Saves this one by leaving it, and goes on to the next box.
              const boxes = [...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Counted "]')];
              const next = boxes[boxes.indexOf(input.current!) + 1];
              if (next) next.focus();
              else input.current?.blur();
            }}
            className="h-12 w-24 rounded-xl border border-line bg-surface px-3 text-right text-[17px] font-semibold text-ink outline-none focus:border-lime focus:ring-2 focus:ring-lime/25 disabled:opacity-60"
          />
          <span className="w-12">{unit}</span>
        </span>
      </div>
      {children}
    </li>
  );
}
