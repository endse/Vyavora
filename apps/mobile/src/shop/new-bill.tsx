import {
  paperDifference, PAY_LABELS, PAY_MODES, SPLIT_MODES, addToBill, billDueDate, billProblem, changeLine, newBill, priceMemory, qtyText, quoteBody, removeLine,
  rupeesText, saleBody, saleFailure, searchItems, shopItems, splitLeft, stepQty, unitLabel, upiPart, usesCredit, withCustomer,
  type BillDraft, type BillFileInfo, type BillLine, type BillQuote, type PaperDetails, type PhotoBill, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { Minus, Plus, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MobileApiError } from '../api/mobile-store';
import { Field, Screen, SwitchRow } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import { CustomerPicker } from './customer-picker';
import { keepDraft, loadDraft } from './drafts';
import { BillFiles, DraftFiles, PaperPhotos } from './files';
import { AheadPicker, DatePicker } from './pickers';
import { ProductEditor } from './products';
import { CounterQr } from './qr';
import { Scroller, Spot } from './spots';
import { Btn, Card, Choices, Header, IconBtn, Loading, Nothing, Notice, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { billSaved, dropUploadsOf, useUploads } from './uploads';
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

/** The photographed bill being typed in. */
export interface PaperOnForm {
  photo: PhotoBill;
  files: BillFileInfo[];
  /** Asks the server whether someone else has finished it. */
  recheck: () => void;
  onRemove: () => void;
}

/** With `paper` it types in a photographed bill, whose photo stays above the form. */
export function BillForm({ start, paper }: { start: BillDraft; paper?: PaperOnForm }): ReactElement {
  const { api, businessId, back, replace, goList, changed } = useShop();
  const photoId = paper?.photo.id;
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
  const hasFiles = useUploads(bill.key).length > 0;
  const [dateOk, setDateOk] = useState(true);
  const [dueOk, setDueOk] = useState(true);

  useEffect(() => void keepDraft(businessId, bill, photoId), [bill, businessId, photoId]);
  // A refusal may mean it was finished on another device, or by a try whose reply was lost.
  const recheck = paper?.recheck;
  useEffect(() => {
    if (quoteError || failure) recheck?.();
  }, [quoteError, failure, recheck]);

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
    dropUploadsOf(bill.key);
    setBill(newBill(newIdempotencyKey()));
    setFailure(null);
    setQuery('');
  };
  const askToClear = () =>
    Alert.alert('Clear this bill?', 'All items and photos on it will be removed.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: startAgain },
    ]);

  const changePaper = (part: Partial<PaperDetails>) => bill.paper && change({ ...bill, paper: { ...bill.paper, ...part } });

  const today = todayIst();
  const billDate = bill.paper?.saleDate || today;
  const dueDate = billDueDate(bill, today);
  const problem = !dateOk ? 'Enter the date on the paper.' : usesCredit(bill) && !dueOk ? 'Enter the pay-by date.' : billProblem(bill, quote, today);
  const difference = paperDifference(bill, quote);
  const save = async () => {
    const body = quote && !problem ? saleBody(bill, todayIst(), quote.totalPaise) : null;
    if (!body || sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      const saved = await api<{ id: string }>('/commerce/sales', { method: 'POST', idempotencyKey: bill.key, body });
      // Before the draft goes, so its photos are never left without a bill.
      await billSaved(photoId ?? bill.key, saved.id);
      void keepDraft(businessId, null, photoId);
      changed();
      replace({ name: 'bill', id: saved.id, justSaved: true });
    } catch (e) {
      setFailure(e instanceof MobileApiError ? saleFailure(e.status || null, e.code, e.message, e.details) : saleFailure(null, undefined, ''));
      sending.current = false;
      setSaving(false);
    }
  };

  const who = bill.customer?.displayName ?? 'Walk-in customer';
  const how = bill.payMode ? [PAY_LABELS[bill.payMode]] : [];
  const footWords = bill.paper ? [showDate(bill.paper.saleDate || todayIst()), ...how, who] : [who, ...how];
  const searching = query.trim() !== '';
  /** The keyboard leaves little room: the photo and what is being typed matter most. */
  const roomNeeded = Boolean(paper && typing);
  return (
    <View style={ui.page}>
      {!roomNeeded && <Header title={paper ? 'Paper bill' : 'New bill'} onBack={back}>
        {paper && <Btn label="Remove" accessibilityLabel="Remove this paper bill" look="quiet" onPress={paper.onRemove} />}
        {!paper && (bill.lines.length > 0 || hasFiles) && <Btn label="Clear" accessibilityLabel="Clear bill" look="quiet" onPress={askToClear} />}
      </Header>}
      {paper && <PaperPhotos id={paper.photo.id} saved={paper.files} height={typing ? 170 : 240} />}
      <Spot name="item-search" done={justAdded?.variantId} style={styles.searchWrap}>
        <SearchBox label="Search item to add" inputRef={search} autoFocus={!paper && bill.lines.length === 0} value={query} onChange={setQuery} onSubmitEditing={() => {
          const first = searching ? searchItems(items, query, 1)[0] : undefined;
          if (first) add(first);
        }} submitBehavior="submit" />
      </Spot>

      {searching ? (
        <ScrollView style={ui.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {products.data ? (
            <Found items={items} query={query} onAdd={add} onNew={() => { setNewItem(query.trim()); setQuery(''); }} />
          ) : (
            <Loading error={products.error} onRetry={products.reload} />
          )}
        </ScrollView>
      ) : (
        <Scroller scrollRef={scroller} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {bill.lines.length === 0 && <Nothing>Search for an item above and tap it to add it.</Nothing>}
          {/* Newest first, so the item just added is in view above the keyboard. */}
          {bill.lines.length > 0 && <Spot name="bill-lines" style={styles.lines}>{[...bill.lines].reverse().map((line) => (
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
          ))}</Spot>}
          {bill.paper && (
            <Card title="On the paper">
              <DatePicker
                label="Bill date"
                value={bill.paper.saleDate}
                onChange={(saleDate, ok) => {
                  setDateOk(ok);
                  changePaper({ saleDate });
                }}
              />
              <Field label="Bill number (if any)" value={bill.paper.number} maxLength={40} onChangeText={(number) => changePaper({ number })} />
              <Field label="Total on the paper (₹, if any)" keyboardType="decimal-pad" value={bill.paper.total} onChangeText={(total) => changePaper({ total })} />
            </Card>
          )}
          <Spot name="customer" done={bill.customer?.id}><CustomerPicker customer={bill.customer} onPick={(customer) => change(withCustomer(bill, customer))} /></Spot>
          {paper ? <BillFiles of={{ owner: paper.photo.id, to: 'PHOTO_BILL' }} saved={paper.files} /> : <DraftFiles draftKey={bill.key} />}
          <Spot name="pay" done={bill.payMode === 'SPLIT' ? null : bill.payMode}><Card title="Payment">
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
            {usesCredit(bill) && (
              <>
                <AheadPicker
                  key={`${bill.key} ${bill.customer?.id} ${billDate}`}
                  label="Pay by"
                  from={billDate}
                  value={dueDate}
                  days={[{ days: 7, label: '7 days' }, { days: 15, label: '15 days' }, { days: 30, label: '30 days' }]}
                  onChange={(date) => change({ ...bill, dueDate: date })}
                  onOk={setDueOk}
                />
                {dueDate === '' && <Text style={ui.muted}>If you choose none: their usual days to pay, or the day of the bill if none are set.</Text>}
              </>
            )}
            {quote && !problem && <CounterQr amountPaise={upiPart(bill, quote.totalPaise)} />}
          </Card></Spot>
          {quote?.warnings.map((w) => <Notice key={w} look="careful">{w}</Notice>)}
          {(failure?.kind === 'OVER_LIMIT' || bill.creditReason !== '') && usesCredit(bill) && (
            <Field label="Reason for going over the limit" value={bill.creditReason} maxLength={300} onChangeText={(creditReason) => setBill({ ...bill, creditReason })} />
          )}
        </Scroller>
      )}

      {!searching && !roomNeeded && (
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
              {failure.kind === 'ALREADY_SAVED' && !paper && (
                <View style={styles.footRow}>
                  <Btn label="Open Bills" onPress={() => goList('bills')} />
                  <Btn label="Start a new bill" onPress={startAgain} />
                </View>
              )}
            </Notice>
          )}
          {/* With many items these are below the screen; saving must not hide who pays and how. */}
          {!typing && bill.lines.length > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel="Customer and payment" hitSlop={6} style={styles.footRow} onPress={() => scroller.current?.scrollToEnd()}>
              <Text style={[ui.rowTitle, ui.fill]} numberOfLines={1}>{footWords.join(' · ')}</Text>
              <Text style={styles.change}>Change</Text>
            </Pressable>
          )}
          {difference && <Text accessibilityLiveRegion="polite" style={styles.next}>{difference}</Text>}
          {problem && bill.lines.length > 0 && !quoteError && <Text accessibilityLiveRegion="polite" style={styles.next}>{problem}</Text>}
          <Spot name="save" style={styles.footRow}>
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
          </Spot>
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

const styles = themed(() =>
  StyleSheet.create({
    searchWrap: { paddingHorizontal: 12, paddingVertical: 10 },
    body: { paddingHorizontal: 12, paddingBottom: 20, gap: 10 },
    lines: { gap: 10 },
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
    change: { color: palette.lime, fontSize: 16, fontWeight: '600' },
    split: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    splitBox: { flexGrow: 1, flexBasis: '45%' },
    footer: { backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.line, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
    footRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    next: { color: palette.amber, fontSize: 15, fontWeight: '500' },
    problem: { color: palette.red, fontSize: 15, lineHeight: 21, fontWeight: '500' },
    total: { color: palette.text, fontSize: 28, fontWeight: '700' },
    old: { color: palette.faint },
    save: { minWidth: 140 },
  }),
);
