import {
  LOSS_LABELS, countTotals, isDifferent, parseCount, qtyText, searchByWords, searchItems, shopItems, unitLabel,
  type CountLine, type ShopItem, type ShopProduct, type StockCount, type StockLossReason,
} from '@vyavora/contracts';
import { ClipboardCheck } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import { failureText } from './pickers';
import { Btn, Card, Choices, Header, Loading, Nothing, Notice, Page, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { useKeyboard, useLoad, useShop } from './use-shop';

type StockFilter = 'ALL' | 'IN' | 'OUT' | 'BELOW';

export function StockScreen(): ReactElement {
  const { go, back } = useShop();
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const valuation = useLoad<{ totalValuePaise: number; positions: Array<{ variantId: string; valuePaise: number }> }>('/commerce/inventory/valuation');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StockFilter>('ALL');
  const values = useMemo(() => new Map(valuation.data?.positions.map((p) => [p.variantId, p.valuePaise])), [valuation.data]);
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const found = useMemo(() => {
    const fits = (i: ShopItem) => {
      const qty = Number(i.onHandQty);
      return filter === 'ALL' || (filter === 'IN' ? qty > 0 : filter === 'OUT' ? qty === 0 : qty < 0);
    };
    return searchItems(items.filter(fits), query, 1000);
  }, [items, filter, query]);
  return (
    <View style={ui.page}>
      <Header title="Stock" onBack={back}>
        <Btn label="Count" accessibilityLabel="Count stock" icon={ClipboardCheck} look="primary" style={styles.headBtn} onPress={() => go({ name: 'counts' })} />
      </Header>
      <View style={styles.countTop}>
        <View accessible>
          <Text style={ui.muted}>Stock at what it cost, before GST</Text>
          <Text style={ui.figure}>{valuation.data ? money(valuation.data.totalValuePaise) : valuation.error || '…'}</Text>
        </View>
        <SearchBox label="Search items" value={query} onChange={setQuery} />
        <Choices label="Show" value={filter} options={[{ value: 'ALL', label: 'All' }, { value: 'IN', label: 'In stock' }, { value: 'OUT', label: 'None' }, { value: 'BELOW', label: 'Below 0' }]} onChange={setFilter} />
      </View>
      <FlatList
        data={found}
        keyExtractor={(i) => i.variantId}
        renderItem={({ item: i }) => (
          <Row title={i.name} right={`${qtyText(i.onHandQty)} ${unitLabel(i.unitCode)}`} rightSub={money(values.get(i.variantId) ?? 0)} rightWarn={Number(i.onHandQty) < 0} onPress={() => go({ name: 'product', id: i.productId })} />
        )}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        ListEmptyComponent={products.data ? <Nothing art="shelf">No item to show.</Nothing> : <Loading error={products.error} onRetry={products.reload} />}
      />
    </View>
  );
}

interface CountSummary { id: string; stocktakeDate: string; status: string }

/** Counts so far, and the way to start or go on with one. */
export function CountsScreen(): ReactElement {
  const { api, go, back, changed } = useShop();
  const { data, error, reload } = useLoad<{ stocktakes: CountSummary[] }>('/commerce/stocktakes');
  const open = data?.stocktakes.find((s) => s.status !== 'APPROVED' && s.status !== 'CANCELLED');
  const done = data?.stocktakes.filter((s) => s.status === 'APPROVED') ?? [];
  const key = useRef(newIdempotencyKey());
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState('');
  const start = async () => {
    setStarting(true);
    setProblem('');
    try {
      const made = await api<{ id: string }>('/commerce/stocktakes', { method: 'POST', idempotencyKey: key.current, body: { stocktakeDate: todayIst() } });
      // This screen stays open below, and may start another count later.
      key.current = newIdempotencyKey();
      changed();
      go({ name: 'count', id: made.id });
    } catch (e) {
      setProblem(failureText(e));
    }
    setStarting(false);
  };
  return (
    <Page title="Count stock" onBack={back}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Card>
            <Text style={ui.muted}>
              Count what is on the shelf and type it in. Nothing changes until you check the differences and tap Update stock. You can stop and go on another day, and keep selling meanwhile.
            </Text>
            {open ? (
              <Btn label={`Go on with the count of ${showDate(open.stocktakeDate)}`} look="primary" big onPress={() => go({ name: 'count', id: open.id })} />
            ) : (
              <Btn label={starting ? 'Starting…' : 'Start a new count'} look="primary" big disabled={starting} onPress={() => void start()} />
            )}
            {problem !== '' && <Notice look="problem">{problem}</Notice>}
          </Card>
          {done.length > 0 && (
            <>
              <Text style={ui.heading}>Earlier counts</Text>
              <View style={ui.list}>
                {done.map((s) => <Row key={s.id} title={showDate(s.stocktakeDate)} rightSub="See differences" onPress={() => go({ name: 'count', id: s.id })} />)}
              </View>
            </>
          )}
        </>
      )}
    </Page>
  );
}

type CountFilter = 'TODO' | 'DONE' | 'DIFFERENT';

export function CountScreen({ id }: { id: string }): ReactElement {
  const { api, back, toast, changed } = useShop();
  const count = useLoad<StockCount>(`/commerce/stocktakes/${id}`);
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const items = useMemo(() => new Map(shopItems(products.data?.products ?? []).map((i) => [i.variantId, i])), [products.data]);
  const [filter, setFilter] = useState<CountFilter>('TODO');
  const [query, setQuery] = useState('');
  const [reasons, setReasons] = useState<Record<string, StockLossReason>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const typing = useKeyboard();
  // Items typed on this visit stay in the list, so a slip can be put right at once.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const boxes = useRef(new Map<string, TextInput>());
  const finished = count.data?.status === 'APPROVED' || count.data?.status === 'CANCELLED';
  useEffect(() => {
    if (finished) setFilter('DIFFERENT');
  }, [finished]);
  const show = (next: CountFilter) => {
    setFilter(next);
    setSeen(new Set());
    setQuery('');
  };

  if (!count.data || !products.data) {
    const failed = count.error ? count : products;
    return <Page title="Count stock" onBack={back}><Loading error={failed.error} onRetry={failed.reload} /></Page>;
  }
  const { data } = count;
  const totals = countTotals(data);
  const rows = data.lines
    .flatMap((line) => {
      const item = items.get(line.variantId);
      return item ? [{ line, item }] : [];
    })
    .filter(({ line }) =>
      filter === 'DIFFERENT' ? isDifferent(line) : filter === 'DONE' ? line.countedQty !== null : line.countedQty === null || seen.has(line.variantId),
    )
    .sort((a, b) => a.item.name.localeCompare(b.item.name));
  const found = searchByWords(rows, query, (r) => `${r.item.name} ${r.item.sku}`, 1000);

  const saveCount = async (variantId: string, countedQty: string) => {
    await api(`/commerce/stocktakes/${id}/count`, { method: 'POST', body: { lines: [{ variantId, countedQty }] } });
    setSeen((s) => new Set(s).add(variantId));
    count.reload();
  };
  const finish = async (action: 'approve' | 'cancel') => {
    setBusy(true);
    setProblem('');
    try {
      const lossReasons = data.lines
        .filter((l) => isDifferent(l) && Number(l.varianceQty) < 0)
        .map((l) => ({ variantId: l.variantId, reason: reasons[l.variantId] ?? 'UNEXPLAINED_SHORTAGE' }));
      await api(`/commerce/stocktakes/${id}/${action}`, { method: 'POST', body: action === 'approve' ? { lossReasons } : {} });
      toast(action === 'approve' ? 'Stock updated' : 'Count thrown away');
      changed();
      back();
    } catch (e) {
      setProblem(failureText(e));
      setBusy(false);
    }
  };

  return (
    <View style={ui.page}>
      <Header title={`Count of ${showDate(data.stocktakeDate)}`} onBack={back} />
      <View style={styles.countTop}>
        {/* The keyboard leaves little room, so only the search stays above the list then. */}
        {!typing && (
          <>
            <View accessible>
              <Text style={ui.heading}>{totals.counted} of {totals.all} items counted</Text>
              <Text style={ui.muted}>
                {totals.different === 0 ? finished ? 'No differences.' : 'No differences so far.' : `${totals.different} different: ${finished ? '' : 'about '}${money(totals.missingPaise)} missing, ${money(totals.extraPaise)} extra.`}
              </Text>
            </View>
            {!finished && <Choices label="Show" even value={filter} options={[{ value: 'TODO', label: 'To count' }, { value: 'DONE', label: 'Counted' }, { value: 'DIFFERENT', label: 'Different' }]} onChange={show} />}
          </>
        )}
        <SearchBox label="Search items" value={query} onChange={setQuery} />
      </View>
      <FlatList
        data={found}
        keyExtractor={(r) => r.line.variantId}
        renderItem={({ item: { line, item }, index }) => (
          <CountRow
            line={line}
            item={item}
            locked={finished}
            boxRef={(box) => {
              if (box) boxes.current.set(line.variantId, box);
              else boxes.current.delete(line.variantId);
            }}
            onNext={() => {
              const next = found[index + 1];
              const box = next && boxes.current.get(next.line.variantId);
              if (box) box.focus();
              else boxes.current.get(line.variantId)?.blur();
            }}
            onSave={(qty) => saveCount(line.variantId, qty)}
          >
            {filter === 'DIFFERENT' && !finished && Number(line.varianceQty) < 0 && (
              <View style={styles.why}>
                <Text style={ui.rowSub}>Why is it missing?</Text>
                <Choices
                  label={`Why ${item.name} is missing`}
                  value={reasons[line.variantId] ?? 'UNEXPLAINED_SHORTAGE'}
                  options={(Object.keys(LOSS_LABELS) as StockLossReason[]).map((r) => ({ value: r, label: LOSS_LABELS[r] }))}
                  onChange={(reason) => setReasons({ ...reasons, [line.variantId]: reason })}
                />
              </View>
            )}
          </CountRow>
        )}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        ListEmptyComponent={<Nothing art={query ? 'search' : filter === 'TODO' ? 'done' : 'shelf'}>{query ? 'No item matches this search.' : filter === 'TODO' ? 'Everything is counted.' : 'Nothing here yet.'}</Nothing>}
      />
      {!finished && !typing && totals.counted > 0 && (
        <View style={styles.footer}>
          {problem !== '' && <Notice look="problem">{problem}</Notice>}
          {filter === 'DIFFERENT' ? (
            <>
              {totals.counted < totals.all && (
                <Text style={ui.muted}>{totals.all - totals.counted === 1 ? '1 item is' : `${totals.all - totals.counted} items are`} not counted. That stock stays as it is.</Text>
              )}
              <Btn label={busy ? 'Saving…' : 'Update stock'} look="primary" big disabled={busy} onPress={() => void finish('approve')} />
              <Btn
                label="Throw away this count"
                look="danger"
                disabled={busy}
                onPress={() =>
                  Alert.alert('Throw away this count?', 'Stock will not change.', [
                    { text: 'Keep it', style: 'cancel' },
                    { text: 'Throw away', style: 'destructive', onPress: () => void finish('cancel') },
                  ])
                }
              />
            </>
          ) : (
            <Btn label="Check differences" look="primary" big onPress={() => show('DIFFERENT')} />
          )}
        </View>
      )}
    </View>
  );
}

function CountRow({ line, item, locked, boxRef, onNext, onSave, children }: {
  line: CountLine;
  item: ShopItem;
  locked: boolean;
  boxRef: (box: TextInput | null) => void;
  onNext: () => void;
  onSave: (qty: string) => Promise<void>;
  children?: ReactNode;
}): ReactElement {
  const saved = line.countedQty === null ? '' : qtyText(line.countedQty);
  const [text, setText] = useState(saved);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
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
  const gap = Number(line.varianceQty ?? 0);
  return (
    <View style={styles.countRow}>
      <View style={styles.countLine}>
        <View style={ui.fill}>
          <Text style={ui.rowTitle}>{item.name}</Text>
          <Text style={[ui.rowSub, error ? styles.bad : gap ? styles.gap : null]}>
            {error || (saving ? 'Saving…' : line.countedQty === null ? 'Not counted' : gap ? `${qtyText(Math.abs(gap).toFixed(6))} ${gap < 0 ? 'missing' : 'extra'} (books say ${qtyText(line.systemQty ?? '0')})` : 'Matches the books')}
          </Text>
        </View>
        <TextInput
          ref={boxRef}
          accessibilityLabel={`Counted ${item.name}`}
          keyboardType="decimal-pad"
          editable={!locked}
          selectTextOnFocus
          returnKeyType="next"
          submitBehavior="submit"
          value={text}
          onChangeText={setText}
          onBlur={() => void save()}
          onSubmitEditing={onNext}
          style={styles.box}
        />
        <Text style={styles.unit} numberOfLines={1}>{unitLabel(item.unitCode)}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    headBtn: { marginRight: 10 },
    list: { paddingHorizontal: 16, paddingBottom: 24 },
    countTop: { paddingHorizontal: 16, paddingVertical: 12, gap: 10 },
    countRow: { backgroundColor: palette.surface, paddingHorizontal: 14, paddingVertical: 9, gap: 8 },
    countLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    box: { width: 82, height: 50, textAlign: 'center', borderWidth: 1, borderColor: palette.line, borderRadius: 12, backgroundColor: palette.surface, color: palette.text, fontSize: 18, fontWeight: '600', paddingVertical: 0 },
    unit: { color: palette.muted, fontSize: 14, width: 44 },
    why: { gap: 6 },
    bad: { color: palette.red },
    gap: { color: palette.amber },
    footer: { padding: 12, gap: 8, backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.lineSoft },
  }),
);
