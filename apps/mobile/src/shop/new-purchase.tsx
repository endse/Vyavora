import {
  GST_RATES, PAYMENT_LABELS, SUPPLIER_PAY, addToPurchase, changePurchaseLine, chargesGst, newPurchase, orderValuePaise, parseQty,
  purchaseLine, purchaseProblem, purchaseQuoteBody, purchaseRequest, qtyText, removePurchaseLine, rupeesText, searchItems, setPricesIncludeTax,
  shopItems, unitLabel, type PurchaseDraft, type PurchaseLine, type PurchaseQuote, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Field, Screen, SwitchRow } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import { keepPurchase, loadPurchase, type PurchaseSource } from './drafts';
import { Found } from './new-bill';
import type { Party } from './parties';
import { DatePicker, PartyPicker, failureText, useAnswer } from './pickers';
import { ProductEditor } from './products';
import { Scroller, Spot } from './spots';
import { Btn, Card, Choices, Header, IconBtn, Loading, Nothing, Notice, SearchBox, money, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

const TITLES = { BILL: 'Add purchase', GOODS: 'Goods arrived', ORDER: 'Order goods' };
const titleOf = (s: PurchaseSource) => (s.grnId ? 'Add their bill' : TITLES[s.kind]);

interface OrderDetail { supplierId: string; lines: Array<{ id: string; variantId: string; orderedBaseQty: string; receivedBaseQty: string; unitCostPaise: number }> }
interface ReceiptDetail { supplierId: string; lines: Array<{ variantId: string; quantity: string; pricePaise: number }> }

/** Loads what the form starts from, then shows it. */
export function NewPurchaseScreen({ source }: { source: PurchaseSource }): ReactElement {
  const { businessId, back } = useShop();
  // Undefined until the phone has looked for a kept draft.
  const [kept, setKept] = useState<PurchaseDraft | null | undefined>(undefined);
  const [from] = useState(source);
  const { poId, grnId, kind } = from;
  useEffect(() => {
    let current = true;
    void loadPurchase(businessId, from).then((saved) => current && setKept(saved));
    return () => {
      current = false;
    };
  }, [businessId, from]);
  const needsStart = kept === null && Boolean(poId ?? grnId);
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const order = useLoad<OrderDetail>(needsStart && poId ? `/commerce/purchase-orders/${poId}` : null);
  const receipt = useLoad<ReceiptDetail>(needsStart && grnId ? `/commerce/purchases/receipts/${grnId}` : null);
  const suppliers = useLoad<{ suppliers: Party[] }>(needsStart ? '/commerce/suppliers' : null);

  const begin = (): PurchaseDraft | null => {
    if (kept) return kept;
    if (kept === undefined) return null;
    if (!needsStart) return newPurchase(newIdempotencyKey(), kind);
    const goods = order.data ?? receipt.data;
    if (!goods || !suppliers.data || !products.data) return null;
    const items = new Map(shopItems(products.data.products).map((i) => [i.variantId, i]));
    const line = (variantId: string, quantity: string, pricePaise: number, poLineId?: string): PurchaseLine[] => {
      const item = items.get(variantId);
      if (!item || !parseQty(quantity)) return [];
      return [purchaseLine(item, false, { qty: qtyText(quantity), ...(pricePaise > 0 ? { price: rupeesText(pricePaise) } : {}), ...(poLineId ? { poLineId } : {}) })];
    };
    const supplier = suppliers.data.suppliers.find((s) => s.id === goods.supplierId);
    return newPurchase(newIdempotencyKey(), kind, {
      supplier: supplier ? { id: supplier.id, displayName: supplier.displayName, gstin: supplier.gstin } : null,
      ...(poId ? { poId } : {}),
      ...(grnId ? { grnId } : {}),
      lines: order.data
        ? order.data.lines.flatMap((l) => line(l.variantId, Math.max(0, Number(l.orderedBaseQty) - Number(l.receivedBaseQty)).toFixed(6), l.unitCostPaise, l.id))
        : receipt.data!.lines.flatMap((l) => line(l.variantId, l.quantity, l.pricePaise)),
    });
  };
  // Made once: loading again later must not replace what was typed.
  const started = useRef<PurchaseDraft | null>(null);
  started.current ??= begin();

  if (started.current) return <PurchaseForm start={started.current} source={from} products={products} />;
  const failed = [order, receipt, suppliers, products].find((l) => l.error !== '');
  return (
    <View style={ui.page}>
      <Header title={titleOf(from)} onBack={back} />
      <Loading error={failed?.error ?? ''} onRetry={() => failed?.reload()} />
    </View>
  );
}

function PurchaseForm({ start, source, products }: {
  start: PurchaseDraft;
  source: PurchaseSource;
  products: { data: { products: ShopProduct[] } | null; error: string; reload: () => void };
}): ReactElement {
  const { api, businessId, back, replace, toast, changed } = useShop();
  const [draft, setDraft] = useState(start);
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const { data: quote, error: quoteError, retry } = useAnswer<PurchaseQuote>('/commerce/purchases/quote', purchaseQuoteBody(draft, todayIst()));
  const [query, setQuery] = useState('');
  const [dateOk, setDateOk] = useState(true);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<{ variantId: string } | null>(null);
  const search = useRef<TextInput>(null);
  const sending = useRef(false);
  const { kind } = draft;
  const fixedItems = Boolean(draft.grnId);
  const withGst = chargesGst(draft);

  const change = (next: PurchaseDraft) => {
    setDraft(next);
    setFailure('');
    void keepPurchase(businessId, source, next);
  };
  const put = (patch: Partial<PurchaseDraft>) => change({ ...draft, ...patch });
  const add = (item: ShopItem) => {
    setQuery('');
    change(addToPurchase(draft, item));
    setJustAdded({ variantId: item.variantId });
  };
  const askToClear = () =>
    Alert.alert('Clear this form?', 'What you typed here will be removed.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          void keepPurchase(businessId, source, null);
          back();
        },
      },
    ]);

  const problem = dateOk ? purchaseProblem(draft, quote) : 'Check the date.';
  const save = async () => {
    if (problem || sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      const { path, body } = purchaseRequest(draft, todayIst(), quote);
      const saved = await api<{ id: string }>(path, { method: 'POST', idempotencyKey: draft.key, body });
      void keepPurchase(businessId, source, null);
      toast(kind === 'BILL' ? 'Purchase saved' : kind === 'GOODS' ? 'Goods added to stock' : 'Order saved');
      changed();
      if (kind === 'BILL') replace({ name: 'purchase', id: saved.id });
      else if (kind === 'ORDER') replace({ name: 'order', id: saved.id });
      else back();
    } catch (e) {
      setFailure(failureText(e));
      sending.current = false;
      setSaving(false);
    }
  };

  const searching = query.trim() !== '';
  return (
    <View style={ui.page}>
      <Header title={titleOf(source)} onBack={back}>
        {draft.lines.length > 0 && <Btn label="Clear" accessibilityLabel="Clear form" look="quiet" onPress={askToClear} />}
      </Header>
      {!fixedItems && (
        <Spot name="item-search" style={styles.searchWrap}>
          <SearchBox label="Search item to add" inputRef={search} value={query} onChange={setQuery} submitBehavior="submit" onSubmitEditing={() => {
            const first = searching ? searchItems(items, query, 1)[0] : undefined;
            if (first) add(first);
          }} />
        </Spot>
      )}
      {searching ? (
        <ScrollView style={ui.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {products.data ? (
            <Found items={items} query={query} priceOf={(i) => i.lastCostPaise} onAdd={add} onNew={() => { setNewItem(query.trim()); setQuery(''); }} />
          ) : (
            <Loading error={products.error} onRetry={products.reload} />
          )}
        </ScrollView>
      ) : (
        <Scroller contentContainerStyle={[styles.body, fixedItems && styles.bodyTop]} keyboardShouldPersistTaps="handled">
          <Spot name="supplier" done={draft.supplier?.id}><PartyPicker
            kind="supplier"
            chosen={draft.supplier?.id ?? null}
            fixed={Boolean(draft.poId ?? draft.grnId)}
            onPick={(p) => put({ supplier: { id: p.id, displayName: p.displayName, gstin: p.gstin } })}
          /></Spot>
          <Card>
            <Spot name="bill-details" style={styles.details}>
            {kind === 'BILL' && (
              <Field label="Number on their bill" maxLength={64} autoCorrect={false} autoCapitalize="characters" value={draft.billNumber} onChangeText={(billNumber) => put({ billNumber })} />
            )}
            <DatePicker
              label={kind === 'BILL' ? 'Date on their bill' : kind === 'GOODS' ? 'Date the goods came' : 'Order date'}
              value={draft.date}
              onChange={(date, ok) => {
                put({ date });
                setDateOk(ok);
              }}
            />
            </Spot>
            {kind !== 'ORDER' && draft.supplier && (
              draft.supplier.gstin ? (
                <>
                  <SwitchRow label={kind === 'GOODS' ? 'This supplier charges GST' : 'This bill charges GST'} value={withGst} onChange={(gst) => put({ gst })} />
                  {withGst && (
                    <View style={styles.group}>
                      <Text style={ui.muted}>Prices on the bill are</Text>
                      <Choices
                        label="Prices on the bill"
                        value={draft.pricesIncludeTax ? 'WITH' : 'BEFORE'}
                        options={[{ value: 'BEFORE', label: 'Before GST' }, { value: 'WITH', label: 'With GST' }]}
                        onChange={(v) => change(setPricesIncludeTax(draft, v === 'WITH'))}
                      />
                    </View>
                  )}
                </>
              ) : (
                <Text style={ui.muted}>This supplier has no GST number saved, so no GST can be claimed. If they are registered, add their GST number first.</Text>
              )
            )}
          </Card>
          {fixedItems && <Text style={ui.muted}>These goods are already in stock. Check the prices against the bill.</Text>}
          {draft.lines.length === 0 && <Nothing>Search for an item above and tap it to add it.</Nothing>}
          {/* Newest first, so the item just added is in view. */}
          {[...draft.lines].reverse().map((line) => (
            <Line
              key={line.variantId}
              line={line}
              total={quote?.lines.find((l) => l.variantId === line.variantId)?.totalPaise}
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
          {kind === 'BILL' && draft.lines.length > 0 && (
            <>
              <Spot name="pay" done={draft.pay}><Card title="Payment">
                <Choices label="Payment to the supplier" value={draft.pay} options={SUPPLIER_PAY.map((m) => ({ value: m, label: PAYMENT_LABELS[m] }))} onChange={(pay) => put({ pay })} />
                {draft.pay !== 'LATER' && (
                  <Field label="Amount paid (₹)" keyboardType="decimal-pad" placeholder={quote ? rupeesText(quote.totalPaise) : ''} hint="Leave empty if you paid the whole bill." value={draft.paid} onChangeText={(paid) => put({ paid })} />
                )}
                {(draft.pay === 'UPI' || draft.pay === 'BANK') && (
                  <Field label="Reference number (if any)" maxLength={120} autoCorrect={false} value={draft.reference} onChangeText={(reference) => put({ reference })} />
                )}
              </Card></Spot>
              <Spot name="bill-total"><Card>
                <Field label="Total on their bill (₹)" keyboardType="decimal-pad" hint="Type it to check your entry. Up to ₹1 of rounding is allowed." value={draft.billTotal} onChangeText={(billTotal) => put({ billTotal })} />
              </Card></Spot>
            </>
          )}
        </Scroller>
      )}
      {!searching && (
        <View style={styles.footer}>
          {quoteError !== '' && (
            <Notice look="problem">
              <Text style={styles.problem}>{quoteError}</Text>
              <Btn label="Try again" onPress={retry} />
            </Notice>
          )}
          {failure !== '' && <Notice look="problem">{failure}</Notice>}
          {problem && !quoteError && <Text accessibilityLiveRegion="polite" style={styles.next}>{problem}</Text>}
          <View style={styles.footRow}>
            <View accessible style={ui.fill}>
              <Text testID="purchase-total" style={[styles.total, kind !== 'ORDER' && !quote && styles.old]} numberOfLines={1} adjustsFontSizeToFit>
                {money(kind === 'ORDER' ? orderValuePaise(draft) : (quote?.totalPaise ?? 0))}
              </Text>
              <Text style={ui.rowSub}>{kind === 'ORDER' ? 'About, before GST' : quote ? `GST ${money(quote.taxPaise)}${quote.roundOffPaise ? `, rounding ${money(quote.roundOffPaise)}` : ''}` : 'Total'}</Text>
            </View>
            <Spot name="save"><Btn label={saving ? 'Saving…' : kind === 'BILL' ? 'Save purchase' : kind === 'GOODS' ? 'Add to stock' : 'Save order'} look="primary" big disabled={Boolean(problem) || saving} onPress={() => void save()} /></Spot>
          </View>
        </View>
      )}
      {newItem !== null && (
        <Screen title="Add item" onBack={() => setNewItem(null)}>
          <ProductEditor
            startName={newItem}
            onSaved={(_name, created) => {
              setNewItem(null);
              products.reload();
              const [item] = created ? shopItems([created]) : [];
              if (item) add(item);
            }}
          />
        </Screen>
      )}
    </View>
  );
}

function Line({ line, total, showGst, fixedQty, justAdded, onChange, onRemove, onDone }: {
  line: PurchaseLine;
  total: number | undefined;
  showGst: boolean;
  fixedQty: boolean;
  /** A new object each time the item is added, so its quantity is selected again. */
  justAdded: object | null;
  onChange: (patch: Partial<PurchaseLine>) => void;
  onRemove: () => void;
  onDone: () => void;
}): ReactElement {
  const quantity = useRef<TextInput>(null);
  const price = useRef<TextInput>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    if (justAdded) quantity.current?.focus();
  }, [justAdded]);
  const rates: string[] = GST_RATES.includes(line.gstRate as never) ? [...GST_RATES] : [...GST_RATES, line.gstRate];
  return (
    <View accessibilityLabel={line.name} style={styles.item}>
      <View style={styles.itemTop}>
        <Text style={styles.itemName}>{line.name}</Text>
        {total !== undefined && <Text style={styles.itemTotal}>{money(total)}</Text>}
        {!fixedQty && <IconBtn icon={Trash2} label={`Remove ${line.name}`} onPress={onRemove} />}
      </View>
      <View style={styles.itemRow}>
        <TextInput
          ref={quantity}
          accessibilityLabel={`Quantity of ${line.name}`}
          editable={!fixedQty}
          keyboardType="decimal-pad"
          selectTextOnFocus
          returnKeyType="next"
          submitBehavior="submit"
          value={line.qty}
          onChangeText={(qty) => onChange({ qty })}
          onSubmitEditing={() => price.current?.focus()}
          style={[styles.box, styles.qty, fixedQty && styles.fixed]}
        />
        <Text style={styles.unit} numberOfLines={1}>{unitLabel(line.unitCode)}</Text>
        <Text style={ui.muted}>₹</Text>
        <TextInput
          ref={price}
          accessibilityLabel={`Price of ${line.name}`}
          keyboardType="decimal-pad"
          placeholder="Price"
          placeholderTextColor={palette.muted}
          selectTextOnFocus
          returnKeyType="next"
          submitBehavior="submit"
          value={line.price}
          onChangeText={(text) => onChange({ price: text })}
          onSubmitEditing={onDone}
          style={[styles.box, ui.fill]}
        />
        {showGst && (
          <Pressable accessibilityRole="button" accessibilityLabel={`GST on ${line.name}: ${line.gstRate}%. Change`} style={styles.rate} onPress={() => setChoosing(!choosing)}>
            <Text style={styles.rateText}>GST {line.gstRate}%</Text>
          </Pressable>
        )}
      </View>
      {showGst && choosing && (
        <Choices
          label={`GST on ${line.name}`}
          value={line.gstRate}
          options={rates.map((r) => ({ value: r, label: `${r}%` }))}
          onChange={(gstRate) => {
            onChange({ gstRate });
            setChoosing(false);
          }}
        />
      )}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    searchWrap: { paddingHorizontal: 12, paddingVertical: 10 },
    group: { gap: 6 },
    body: { paddingHorizontal: 12, paddingBottom: 20, gap: 10 },
    details: { gap: 12 },
    bodyTop: { paddingTop: 12 },
    item: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, paddingLeft: 14, paddingRight: 8, paddingTop: 4, paddingBottom: 12, gap: 6 },
    itemTop: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
    itemName: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '600' },
    itemTotal: { color: palette.text, fontSize: 18, fontWeight: '700' },
    itemRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: 6 },
    box: { height: 50, borderWidth: 1, borderColor: palette.line, borderRadius: 12, backgroundColor: palette.surface, color: palette.text, fontSize: 18, fontWeight: '600', paddingHorizontal: 9, paddingVertical: 0 },
    qty: { width: 76, textAlign: 'center' },
    fixed: { color: palette.muted, backgroundColor: palette.surface2 },
    unit: { color: palette.muted, fontSize: 14, width: 46 },
    rate: { height: 50, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: palette.line },
    rateText: { color: palette.lime, fontSize: 15, fontWeight: '600' },
    footer: { backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.line, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
    footRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    next: { color: palette.amber, fontSize: 15, fontWeight: '500' },
    problem: { color: palette.red, fontSize: 15, lineHeight: 21, fontWeight: '500' },
    total: { color: palette.text, fontSize: 28, fontWeight: '700' },
    old: { color: palette.faint },
  }),
);
