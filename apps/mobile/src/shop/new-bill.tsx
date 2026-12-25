import {
  PAY_LABELS, PAY_MODES, SPLIT_MODES, addToBill, billProblem, changeLine, newBill, priceMemory, qtyText, quoteBody, removeLine,
  rupeesText, saleBody, saleFailure, searchByWords, searchItems, shopItems, splitLeft, stepQty, unitLabel, usesCredit,
  type BillCustomer, type BillDraft, type BillLine, type BillQuote, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { Minus, Plus, Trash2, UserRound } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MobileApiError } from '../api/mobile-store';
import { Field, Screen, SwitchRow } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import { keepDraft, loadDraft } from './drafts';
import { PartyEditor, type Party } from './parties';
import { ProductEditor } from './products';
import { Btn, Card, Choices, Header, IconBtn, Loading, Nothing, Notice, Row, SearchBox, money, styles as ui } from './ui';
import { errorText, useKeyboard, useLoad, useShop } from './use-shop';

export function NewBillScreen(): ReactElement {
  const { businessId, back } = useShop();
  const [start, setStart] = useState<BillDraft | null>(null);
  useEffect(() => {
    let current = true;
    void loadDraft(businessId).then((saved) => current && setStart(saved ?? newBill(newIdempotencyKey())));
    return () => {
      current = false;
    };
  }, [businessId]);
  if (start) return <BillForm start={start} />;
  return (
    <View style={ui.page}>
      <Header title="New bill" onBack={back} />
      <Loading error="" onRetry={() => {}} />
    </View>
  );
}

/** Asks the server for tax and total shortly after the bill changes. Gives a quote only for the bill as it is now. */
function useQuote(bill: BillDraft) {
  const { api } = useShop();
  const body = JSON.stringify(quoteBody(bill, todayIst()));
  const [answer, setAnswer] = useState<{ for: string; quote: BillQuote | null; error: string } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (body === 'null') return;
    let current = true;
    const timer = setTimeout(() => {
      api<BillQuote>('/commerce/sales/quote', { method: 'POST', body: JSON.parse(body) })
        .then((quote) => current && setAnswer({ for: body, quote, error: '' }))
        .catch((e: unknown) => current && setAnswer({ for: body, quote: null, error: errorText(e) }));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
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

function BillForm({ start }: { start: BillDraft }): ReactElement {
  const { api, businessId, back, replace, goTab, changed } = useShop();
  const [bill, setBill] = useState(start);
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const { quote, lastTotal, error: quoteError, retry } = useQuote(bill);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof saleFailure> | null>(null);
  /** The split box just filled in for them: its amount is selected, so typing replaces it. */
  const [filled, setFilled] = useState<string | null>(null);
  const [newItem, setNewItem] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<{ variantId: string } | null>(null);
  const search = useRef<TextInput>(null);
  const scroller = useRef<ScrollView>(null);
  const typing = useKeyboard();
  const sending = useRef(false);

  useEffect(() => void keepDraft(businessId, bill), [bill, businessId]);

  const change = (next: BillDraft) => {
    setBill(next);
    if (failure?.kind === 'NOT_SAVED' || failure?.kind === 'OVER_LIMIT') setFailure(null);
  };
  const add = (item: ShopItem) => {
    setQuery('');
    change(addToBill(bill, item));
    // Next comes how many, then the price when there is none yet, then the next item.
    setJustAdded({ variantId: item.variantId });
  };
  const startAgain = () => {
    setBill(newBill(newIdempotencyKey()));
    setFailure(null);
    setQuery('');
  };
  const askToClear = () =>
    Alert.alert('Clear this bill?', 'All items on it will be removed.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: startAgain },
    ]);

  const problem = billProblem(bill, quote);
  const save = async () => {
    const body = quote && !problem ? saleBody(bill, todayIst(), quote.totalPaise) : null;
    if (!body || sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      const saved = await api<{ id: string }>('/commerce/sales', { method: 'POST', idempotencyKey: bill.key, body });
      void keepDraft(businessId, null);
      changed();
      replace({ name: 'bill', id: saved.id, justSaved: true });
    } catch (e) {
      setFailure(e instanceof MobileApiError ? saleFailure(e.status || null, e.code, e.message, e.details) : saleFailure(null, undefined, ''));
      sending.current = false;
      setSaving(false);
    }
  };

  const searching = query.trim() !== '';
  return (
    <View style={ui.page}>
      <Header title="New bill" onBack={back}>
        {bill.lines.length > 0 && <Btn label="Clear" accessibilityLabel="Clear bill" look="quiet" onPress={askToClear} />}
      </Header>
      <View style={styles.searchWrap}>
        <SearchBox label="Search item to add" inputRef={search} autoFocus={bill.lines.length === 0} value={query} onChange={setQuery} onSubmitEditing={() => {
          const first = searching ? searchItems(items, query, 1)[0] : undefined;
          if (first) add(first);
        }} submitBehavior="submit" />
      </View>

      {searching ? (
        <ScrollView style={ui.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {products.data ? (
            <Found items={items} query={query} onAdd={add} onNew={() => { setNewItem(query.trim()); setQuery(''); }} />
          ) : (
            <Loading error={products.error} onRetry={products.reload} />
          )}
        </ScrollView>
      ) : (
        <ScrollView ref={scroller} style={ui.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {bill.lines.length === 0 && <Nothing>Search for an item above and tap it to add it.</Nothing>}
          {/* Newest first, so the item just added is in view above the keyboard. */}
          {[...bill.lines].reverse().map((line) => (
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
          <CustomerPicker customer={bill.customer} onPick={(customer) => change({ ...bill, customer })} />
          <Card title="Payment">
            <Choices
              label="How the customer pays"
              value={bill.payMode}
              options={PAY_MODES.map((mode) => ({ value: mode, label: PAY_LABELS[mode] }))}
              onChange={(payMode) => change({ ...bill, payMode })}
            />
            {bill.payMode === 'SPLIT' && (
              <View style={styles.split}>
                {SPLIT_MODES.map((mode) => (
                  <View key={mode} style={styles.splitBox}>
                    <Field
                      label={`${PAY_LABELS[mode]} (₹)`}
                      keyboardType="decimal-pad"
                      selectTextOnFocus
                      value={bill.split[mode]}
                      {...(filled === mode ? { selection: { start: 0, end: bill.split[mode].length } } : {})}
                      onChangeText={(text) => {
                        setFilled(null);
                        change({ ...bill, split: { ...bill.split, [mode]: text } });
                      }}
                      onBlur={() => setFilled(null)}
                      onFocus={() => {
                        // Fills in what is left, which is nearly always what comes next.
                        const left = quote && !bill.split[mode] ? splitLeft(bill, quote.totalPaise) : null;
                        if (left && left > 0 && left < quote!.totalPaise) {
                          change({ ...bill, split: { ...bill.split, [mode]: rupeesText(left) } });
                          setFilled(mode);
                        }
                      }}
                    />
                  </View>
                ))}
              </View>
            )}
          </Card>
          {quote?.warnings.map((w) => <Notice key={w} look="careful">{w}</Notice>)}
          {(failure?.kind === 'OVER_LIMIT' || bill.creditReason !== '') && usesCredit(bill) && (
            <Field label="Reason for going over the limit" value={bill.creditReason} maxLength={300} onChangeText={(creditReason) => setBill({ ...bill, creditReason })} />
          )}
        </ScrollView>
      )}

      {!searching && (
        <View style={styles.footer}>
          {quoteError !== '' && (
            <Notice look="problem">
              <Text style={styles.problem}>{quoteError}</Text>
              <Btn label="Try again" onPress={retry} />
            </Notice>
          )}
          {failure && (
            <Notice look="problem">
              <Text style={styles.problem}>{failure.text}</Text>
              {failure.kind === 'ALREADY_SAVED' && (
                <View style={styles.footRow}>
                  <Btn label="Open Bills" onPress={() => goTab('bills')} />
                  <Btn label="Start a new bill" onPress={startAgain} />
                </View>
              )}
            </Notice>
          )}
          {/* With many items these are below the screen; saving must not hide who pays and how. */}
          {!typing && bill.lines.length > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel="Customer and payment" hitSlop={6} style={styles.footRow} onPress={() => scroller.current?.scrollToEnd()}>
              <Text style={[ui.rowTitle, ui.fill]} numberOfLines={1}>{bill.customer?.displayName ?? 'Walk-in customer'} · {PAY_LABELS[bill.payMode]}</Text>
              <Text style={styles.change}>Change</Text>
            </Pressable>
          )}
          {problem && bill.lines.length > 0 && !quoteError && <Text accessibilityLiveRegion="polite" style={styles.next}>{problem}</Text>}
          <View style={styles.footRow}>
            <View accessible style={ui.fill}>
              <Text testID="bill-total" style={[styles.total, !quote && styles.old]} numberOfLines={1} adjustsFontSizeToFit>
                {money(quote?.totalPaise ?? lastTotal ?? 0)}
              </Text>
              <Text style={ui.rowSub}>{quote ? `GST included: ${money(quote.cgstPaise + quote.sgstPaise + quote.igstPaise)}` : 'Total with GST'}</Text>
            </View>
            <Btn
              label={saving ? 'Saving…' : 'Save bill'}
              look="primary"
              big
              style={styles.save}
              disabled={Boolean(problem) || saving || failure?.kind === 'ALREADY_SAVED'}
              onPress={() => void save()}
            />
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

export function Found({ items, query, priceOf = (i) => i.sellingPricePaise, onAdd, onNew }: { items: ShopItem[]; query: string; priceOf?: (item: ShopItem) => number; onAdd: (item: ShopItem) => void; onNew: () => void }): ReactElement {
  const found = searchItems(items, query, 25);
  const fresh = `Add “${query.trim()}” as a new item`;
  return (
    <View style={ui.list}>
      {found.map((item) => (
        <View key={item.variantId}>
          <Row
            title={item.name}
            right={priceOf(item) > 0 ? money(priceOf(item)) : 'No price yet'}
            rightSub={`${qtyText(item.onHandQty)} ${unitLabel(item.unitCode)}`}
            rightWarn={Number(item.onHandQty) <= 0}
            onPress={() => onAdd(item)}
          />
          <View style={ui.line} />
        </View>
      ))}
      <Btn label={found.length === 0 ? `No match. ${fresh}` : fresh} icon={Plus} look="quiet" big onPress={onNew} />
    </View>
  );
}

function Line({ line, quoted, justAdded, onChange, onRemove, onDone }: {
  line: BillLine;
  quoted: BillQuote['lines'][number] | undefined;
  /** A new object each time the item is added, so its quantity is selected again. */
  justAdded: object | null;
  onChange: (patch: Partial<BillLine>) => void;
  onRemove: () => void;
  onDone: () => void;
}): ReactElement {
  const quantity = useRef<TextInput>(null);
  const price = useRef<TextInput>(null);
  useEffect(() => {
    if (justAdded) quantity.current?.focus();
  }, [justAdded]);
  const memory = priceMemory(line);
  const short = quoted && Number(quoted.onHandQty) < Number(quoted.quantity);
  return (
    <View accessibilityLabel={line.name} style={styles.item}>
      <View style={styles.itemTop}>
        <Text style={styles.itemName}>{line.name}</Text>
        <Text style={styles.itemTotal}>{quoted ? money(quoted.lineTotalPaise) : '—'}</Text>
        <IconBtn icon={Trash2} label={`Remove ${line.name}`} onPress={onRemove} />
      </View>
      <View style={styles.itemRow}>
        <IconBtn icon={Minus} boxed color={palette.text} label={`One fewer ${line.name}`} onPress={() => onChange({ qty: stepQty(line.qty, -1) })} />
        <TextInput
          ref={quantity}
          accessibilityLabel={`Quantity of ${line.name}`}
          keyboardType="decimal-pad"
          selectTextOnFocus
          returnKeyType="next"
          submitBehavior="submit"
          value={line.qty}
          onChangeText={(qty) => onChange({ qty })}
          onSubmitEditing={() => (line.price ? onDone() : price.current?.focus())}
          style={[styles.box, styles.qty]}
        />
        <IconBtn icon={Plus} boxed color={palette.text} label={`One more ${line.name}`} onPress={() => onChange({ qty: stepQty(line.qty, 1) })} />
        <Text style={styles.unit} numberOfLines={1}>{unitLabel(line.unitCode)}</Text>
        <View style={styles.priceWrap}>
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
        </View>
      </View>
      {!line.priceIncludesTax && <Text style={ui.rowSub}>GST is added to this price</Text>}
      {quoted?.belowCost && <Text style={[styles.note, { color: palette.red }]}>Below what it cost you</Text>}
      {short && <Text style={[styles.note, { color: palette.amber }]}>Only {qtyText(quoted.onHandQty)} {unitLabel(line.unitCode)} in stock</Text>}
      {memory === 'FIRST' && <Text style={ui.rowSub}>This price will be remembered</Text>}
      {memory === 'CHANGED' && (
        <SwitchRow label="Use as the usual price from now on" hint={`It was ${money(line.usualPricePaise)}`} value={line.remember} onChange={(remember) => onChange({ remember })} />
      )}
    </View>
  );
}

function CustomerPicker({ customer, onPick }: { customer: BillCustomer | null; onPick: (customer: BillCustomer | null) => void }): ReactElement {
  const { data, error, reload } = useLoad<{ customers: Party[] }>('/commerce/customers');
  const [query, setQuery] = useState('');
  const [step, setStep] = useState<'closed' | 'choose' | 'add'>('closed');
  const known = data?.customers.find((c) => c.id === customer?.id);
  const found = searchByWords(data?.customers ?? [], query, (c) => `${c.displayName} ${c.phone ?? ''}`, 40);
  const pick = (next: Party | null) => {
    onPick(next && { id: next.id, displayName: next.displayName, phone: next.phone });
    setStep('closed');
    setQuery('');
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Customer: ${customer?.displayName ?? 'Walk-in customer'}. Change`} style={styles.customer} onPress={() => setStep('choose')}>
        <UserRound size={24} color={palette.muted} />
        <View style={ui.fill}>
          <Text style={ui.rowSub}>Customer</Text>
          <Text style={styles.itemName} numberOfLines={1}>{customer?.displayName ?? 'Walk-in customer'}</Text>
          {(known?.outstandingPaise ?? 0) > 0 && <Text style={[styles.note, { color: palette.amber }]}>Owes you {money(known!.outstandingPaise!)}</Text>}
        </View>
        <Text style={styles.change}>{customer ? 'Change' : 'Choose'}</Text>
      </Pressable>
      {step === 'choose' && (
        <Screen title="Choose customer" onBack={() => setStep('closed')}>
          <SearchBox label="Name or phone" value={query} onChange={setQuery} />
          <View style={styles.footRow}>
            <Btn label="New customer" icon={Plus} style={styles.wide} onPress={() => setStep('add')} />
            <Btn label="Walk-in" style={ui.fill} onPress={() => pick(null)} />
          </View>
          {!data ? (
            <Loading error={error} onRetry={reload} />
          ) : found.length === 0 ? (
            <Nothing>{query ? 'No customer matches. Tap New customer to add them.' : 'No customers yet.'}</Nothing>
          ) : (
            <View style={ui.list}>
              {found.map((c) => (
                <View key={c.id}>
                  <Row
                    title={c.displayName}
                    sub={c.phone ?? undefined}
                    {...((c.outstandingPaise ?? 0) > 0 ? { right: money(c.outstandingPaise!), rightSub: 'Owes you', rightWarn: true } : {})}
                    onPress={() => pick(c)}
                  />
                  <View style={ui.line} />
                </View>
              ))}
            </View>
          )}
        </Screen>
      )}
      {step === 'add' && (
        <Screen title="Add customer" onBack={() => setStep('choose')}>
          <PartyEditor
            kind="customer"
            startName={query.trim()}
            onSaved={(saved) => {
              reload();
              pick(saved);
            }}
          />
        </Screen>
      )}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    searchWrap: { paddingHorizontal: 12, paddingVertical: 10 },
    body: { paddingHorizontal: 12, paddingBottom: 20, gap: 10 },
    item: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, paddingLeft: 14, paddingRight: 8, paddingTop: 4, paddingBottom: 12, gap: 4 },
    itemTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    itemName: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '600' },
    itemTotal: { color: palette.text, fontSize: 18, fontWeight: '700' },
    itemRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 6 },
    box: { height: 50, borderWidth: 1, borderColor: palette.line, borderRadius: 12, backgroundColor: palette.surface, color: palette.text, fontSize: 18, fontWeight: '600', paddingHorizontal: 7, paddingVertical: 0 },
    qty: { width: 58, textAlign: 'center' },
    unit: { color: palette.muted, fontSize: 14, width: 46 },
    priceWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
    note: { fontSize: 15, fontWeight: '600' },
    customer: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, paddingHorizontal: 14, paddingVertical: 10 },
    change: { color: palette.lime, fontSize: 16, fontWeight: '600' },
    split: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    splitBox: { flexGrow: 1, flexBasis: '45%' },
    footer: { backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.line, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
    wide: { flex: 1.7 },
    footRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    next: { color: palette.amber, fontSize: 15, fontWeight: '500' },
    problem: { color: palette.red, fontSize: 15, lineHeight: 21, fontWeight: '500' },
    total: { color: palette.text, fontSize: 28, fontWeight: '700' },
    old: { color: palette.faint },
    save: { minWidth: 140 },
  }),
);
