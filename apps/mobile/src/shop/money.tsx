import {
  GST_RATES, MONEY_MOVE_KINDS, MOVE_LABELS, PAYMENT_LABELS, PAYMENT_MODES, emptyExpense, emptyMove, paidFrom, parseRupees, readExpense, readMove, shortOfMoney,
  type ExpenseForm, type ExpenseList, type ExpenseType, type MoneyBook, type MoneyEntry, type MoneyPlace, type MoneySide, type MoveForm, type ShopExpense,
} from '@vyavora/contracts';
import { ArrowLeftRight, Plus } from 'lucide-react-native';
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { MobileApiError } from '../api/mobile-store';
import { Field, Screen, SubmitButton } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { PartyEditor, type Party } from './parties';
import { usePeriod } from './period';
import { DatePicker, PartyPicker, Sum, failureText } from './pickers';
import { Spot } from './spots';
import { Btn, Card, Choices, Loading, Nothing, Notice, Page, Row, money, showDate, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

const Labelled = ({ text, children }: { text: string; children: ReactNode }): ReactElement => (
  <View style={ui.group}>
    <Text style={ui.label}>{text}</Text>
    {children}
  </View>
);

/** Undoes a wrong entry with an opposite one. Both stay in the books, with the reason. */
function CancelEntry({ entryId, onDone }: { entryId: string; onDone: () => void }): ReactElement {
  const { api, toast, changed } = useShop();
  const [key] = useState(newIdempotencyKey);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!reason.trim()) return setProblem('Write the reason.');
    setSaving(true);
    try {
      await api(`/commerce/books/entries/${entryId}/cancel`, { method: 'POST', idempotencyKey: key, body: { reason: reason.trim() } });
      toast('Cancelled');
      changed();
      onDone();
    } catch (e) {
      setProblem(failureText(e));
      setSaving(false);
    }
  };
  return (
    <Card title="Entered by mistake?">
      <Text style={ui.muted}>Cancel it, and the money and dues go back to what they were. It stays in the list, marked as cancelled.</Text>
      <Field label="Reason" maxLength={300} placeholder="Like: entered twice" value={reason} onChangeText={(t) => { setReason(t); setProblem(''); }} />
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <Btn label={saving ? 'Cancelling…' : 'Cancel this entry'} look="danger" disabled={saving} onPress={() => void save()} />
    </Card>
  );
}

const Cancelled = ({ reason }: { reason: string }) => <Notice look="problem">{`Cancelled: ${reason}`}</Notice>;

const Detail = ({ label, value }: { label: string; value: string | null }) =>
  value ? (
    <View accessible style={ui.sumRow}>
      <Text style={[ui.muted, ui.fill]}>{label}</Text>
      <Text style={ui.sumText}>{value}</Text>
    </View>
  ) : null;

// --- Expenses ---

const howPaid = (x: ShopExpense) => (x.mode === 'LATER' ? 'To pay later' : PAYMENT_LABELS[x.mode]);

export function ExpensesScreen(): ReactElement {
  const { back, go } = useShop();
  const { query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<ExpenseList>(query && `/commerce/books/expenses?${query}`);
  const [open, setOpen] = useState<ShopExpense | null>(null);
  return (
    <Page title="Expenses" onBack={back}>
      <Btn label="Add expense" icon={Plus} look="primary" big onPress={() => go({ name: 'new-expense' })} />
      {picker}
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.expenses.length === 0 ? (
        <Nothing art="coins">No expenses in these days.</Nothing>
      ) : (
        <>
          <Card title="Spent">
            <Text style={ui.figure}>{money(data.totalPaise)}</Text>
            {data.byType.map((t) => <Sum key={t.name} label={t.name} paise={t.amountPaise} />)}
          </Card>
          <Text style={ui.muted}>Tap one to see it, or to cancel a mistake.</Text>
          <View style={ui.list}>
            {data.expenses.map((x, i) => (
              <View key={x.id}>
                {i > 0 && <View style={ui.line} />}
                <Row
                  title={x.note ? `${x.typeName} · ${x.note}` : x.typeName}
                  sub={[showDate(x.date), x.supplierName, howPaid(x)].filter(Boolean).join(' · ')}
                  warn={x.cancelled !== null ? `Cancelled: ${x.cancelled}` : x.duePaise > 0 ? `${money(x.duePaise)} to pay` : undefined}
                  right={money(x.amountPaise)}
                  rightSub={x.cancelled !== null ? 'not counted' : undefined}
                  onPress={() => setOpen(x)}
                />
              </View>
            ))}
          </View>
        </>
      )}
      {open && (
        <Screen title={open.typeName} onBack={() => setOpen(null)}>
          <Card>
            <Text style={ui.figure}>{money(open.amountPaise)}</Text>
            <Detail label="Number" value={open.number} />
            <Detail label="Date" value={showDate(open.date)} />
            <Detail label="Paid by" value={howPaid(open)} />
            <Detail label="Paid to" value={open.supplierName} />
            <Detail label="GST in it" value={open.taxPaise > 0 ? money(open.taxPaise) : null} />
            <Detail label="Still to pay" value={open.duePaise > 0 && open.cancelled === null ? money(open.duePaise) : null} />
            <Detail label="Note" value={open.note} />
          </Card>
          {open.cancelled !== null ? <Cancelled reason={open.cancelled} /> : <CancelEntry entryId={open.entryId} onDone={() => setOpen(null)} />}
        </Screen>
      )}
    </Page>
  );
}

/** What the cash drawer and the bank hold by the end of a day, to warn before taking more than that. */
function useBalances(date: string) {
  const { data } = useLoad<MoneyBook>(`/commerce/books/money?from=${date}&to=${date}`);
  return (place: MoneyPlace | null, takingPaise: number | null) =>
    data && place && takingPaise ? shortOfMoney(place, takingPaise, (place === 'CASH' ? data.cash : data.bank).endPaise) : null;
}

export function NewExpenseScreen(): ReactElement {
  const { api, back, toast, changed } = useShop();
  const today = todayIst();
  const types = useLoad<{ types: ExpenseType[] }>('/commerce/books/expense-types');
  const [form, setForm] = useState<ExpenseForm>(emptyExpense);
  const [dateOk, setDateOk] = useState(true);
  const [newType, setNewType] = useState<string | null>(null);
  const [addingGstin, setAddingGstin] = useState(false);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  /** The number of an expense just like this one, and whether the owner said to save it anyway. */
  const [twin, setTwin] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const short = useBalances(form.date || today)(paidFrom(form.mode), parseRupees(form.amount));
  const put = (patch: Partial<ExpenseForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
    setTwin(null);
    setAgain(false);
  };
  const needsSupplier = form.gst || form.mode === 'LATER';

  const addType = async () => {
    if (!newType?.trim()) return setProblem('Write what this kind of expense is called.');
    try {
      const added = await api<ExpenseType>('/commerce/books/expense-types', { method: 'POST', body: { name: newType.trim() } });
      types.reload();
      setNewType(null);
      put({ typeId: added.id });
    } catch (e) {
      setProblem(failureText(e));
    }
  };

  const save = async (confirmDuplicate: boolean) => {
    // One picked before the choices changed is not part of this expense.
    const read = readExpense(needsSupplier ? form : { ...form, supplier: null }, today);
    if (!read.ok) return setProblem(read.text);
    if (!dateOk) return setProblem('Check the date.');
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setProblem('');
    setAgain(confirmDuplicate);
    try {
      await api('/commerce/books/expenses', { method: 'POST', idempotencyKey: key, body: { ...read.body, confirmDuplicate } });
      toast(`Expense saved: ${money(read.body.amountPaise)}`);
      changed();
      back();
    } catch (e) {
      const same = e instanceof MobileApiError && e.details?.['expenseNumber'];
      if (same) setTwin(String(same));
      else setProblem(failureText(e));
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <Page title="Add expense" onBack={back}>
      <Spot name="kind" done={form.typeId}><Card title="What was it for?">
        {!types.data ? (
          <Loading error={types.error} onRetry={types.reload} />
        ) : (
          <Choices label="Kind of expense" value={form.typeId} options={types.data.types.map((t) => ({ value: t.id, label: t.name }))} onChange={(typeId) => put({ typeId })} />
        )}
        {newType === null ? (
          <Btn label="Another kind" icon={Plus} look="quiet" style={ui.start} onPress={() => setNewType('')} />
        ) : (
          <>
            <Field label="Name of the new kind" autoFocus maxLength={60} value={newType} onChangeText={setNewType} onSubmitEditing={() => void addType()} />
            <Btn label="Add this kind" onPress={() => void addType()} />
          </>
        )}
      </Card></Spot>
      <Card>
        <Spot name="amount"><Field label="Amount (₹)" keyboardType="decimal-pad" value={form.amount} onChangeText={(t) => put({ amount: t })} /></Spot>
        <Spot name="mode" done={form.mode}><Labelled text="Paid by">
          <Choices label="Paid by" value={form.mode} options={[...PAYMENT_MODES, 'LATER' as const].map((m) => ({ value: m, label: PAYMENT_LABELS[m] }))} onChange={(mode) => put({ mode })} />
        </Labelled></Spot>
        <Labelled text="Did they give a GST bill?">
          <Choices label="GST bill" value={form.gst ? 'YES' : 'NO'} options={[{ value: 'NO', label: 'No GST bill' }, { value: 'YES', label: 'Yes, with GST' }]} onChange={(v) => put({ gst: v === 'YES' })} />
        </Labelled>
        {form.gst && (
          <Labelled text="GST rate on the bill">
            <Choices label="GST rate" value={form.gstRate} options={GST_RATES.filter((r) => r !== '0').map((r) => ({ value: r as string, label: `${r}%` }))} onChange={(gstRate) => put({ gstRate })} />
            <Text style={ui.muted}>The amount above is the full bill, GST included.</Text>
          </Labelled>
        )}
        <DatePicker label="Date" value={form.date} onChange={(date, ok) => { put({ date }); setDateOk(ok); }} />
        <Field label="Note (if any)" maxLength={300} value={form.note} onChangeText={(t) => put({ note: t })} />
      </Card>
      {needsSupplier && <PartyPicker kind="supplier" chosen={form.supplier?.id ?? null} onPick={(supplier) => put({ supplier })} />}
      {form.gst && form.supplier && !form.supplier.gstin && (
        <Notice look="careful">
          <Text style={ui.warnText}>{form.supplier.displayName} has no GST number yet, so this GST cannot be claimed.</Text>
          <Btn label="Add GST number" onPress={() => setAddingGstin(true)} />
        </Notice>
      )}
      {short && <Notice look="careful">{short}</Notice>}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {twin ? (
        <Notice look="careful">
          <Text style={ui.warnText}>The same expense is already saved for this day ({twin}). Save another one?</Text>
          <Spot name="save"><Btn label={saving ? 'Saving…' : 'Yes, save another'} look="primary" disabled={saving} onPress={() => void save(true)} /></Spot>
        </Notice>
      ) : (
        <Spot name="save"><SubmitButton label="Save expense" busy={saving} onPress={() => void save(again)} /></Spot>
      )}
      {addingGstin && form.supplier && (
        <Screen title="Add GST number" onBack={() => setAddingGstin(false)}>
          <PartyEditor
            kind="supplier"
            party={form.supplier as Party}
            onSaved={(supplier) => {
              setAddingGstin(false);
              put({ supplier });
            }}
          />
        </Screen>
      )}
    </Page>
  );
}

// --- Cash and bank ---

const signed = (paise: number) => (paise > 0 ? `+${money(paise)}` : money(paise));
/** "-₹1,000.00 cash", and "+₹1,000.00 bank" under it when both moved. */
const moved = (e: MoneyEntry): string[] => [
  ...(e.cashPaise !== 0 ? [`${signed(e.cashPaise)} cash`] : []),
  ...(e.bankPaise !== 0 ? [`${signed(e.bankPaise)} bank`] : []),
];

export function MoneyScreen(): ReactElement {
  const { back, go } = useShop();
  const { query, picker } = usePeriod('TODAY');
  const { data, error, reload } = useLoad<MoneyBook>(query && `/commerce/books/money?${query}`);
  const [place, setPlace] = useState<'ALL' | MoneyPlace>('ALL');
  const [open, setOpen] = useState<MoneyEntry | null>(null);
  const entries = data?.entries.filter((e) => place === 'ALL' || (place === 'CASH' ? e.cashPaise : e.bankPaise) !== 0) ?? [];
  const endLabel = data?.to === todayIst() ? 'Now' : 'At the end';
  return (
    <Page title="Cash and bank" onBack={back}>
      <Btn label="Move money" icon={ArrowLeftRight} look="primary" big onPress={() => go({ name: 'move-money' })} />
      {picker}
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Side title="Cash drawer" side={data.cash} endLabel={endLabel} />
          <Side title="Bank and UPI" side={data.bank} endLabel={endLabel} />
          <Choices label="Show" value={place} options={[{ value: 'ALL', label: 'All' }, { value: 'CASH', label: 'Cash' }, { value: 'BANK', label: 'Bank and UPI' }]} onChange={setPlace} />
          {entries.length === 0 ? (
            <Nothing art="coins">No money moved in these days.</Nothing>
          ) : (
            <>
              <Text style={ui.muted}>Tap an entry to see it, or to cancel a mistake.</Text>
              <View style={ui.list}>
                {entries.map((e, i) => {
                  const [first, second] = moved(e);
                  return (
                    <View key={e.id}>
                      {i > 0 && <View style={ui.line} />}
                      <Row
                        title={e.isCancellation ? `Cancelled: ${e.title}` : e.title}
                        sub={[showDate(e.date), e.note].filter(Boolean).join(' · ')}
                        warn={e.cancelled !== null && !e.isCancellation ? `Cancelled: ${e.cancelled}` : undefined}
                        right={first!}
                        rightSub={second}
                        onPress={() => (e.saleId ? go({ name: 'bill', id: e.saleId }) : setOpen(e))}
                      />
                    </View>
                  );
                })}
              </View>
            </>
          )}
        </>
      )}
      {open && (
        <Screen title={open.isCancellation ? `Cancelled: ${open.title}` : open.title} onBack={() => setOpen(null)}>
          <Card>
            {moved(open).map((line) => <Text key={line} style={ui.figure}>{line}</Text>)}
            <Detail label="Number" value={open.number} />
            <Detail label="Date" value={showDate(open.date)} />
            <Detail label="Note" value={open.note} />
          </Card>
          {open.cancelled !== null && <Cancelled reason={open.cancelled} />}
          {open.canCancel && <CancelEntry entryId={open.id} onDone={() => setOpen(null)} />}
        </Screen>
      )}
    </Page>
  );
}

const Side = ({ title, side, endLabel }: { title: string; side: MoneySide; endLabel: string }) => (
  <Card title={title}>
    <Sum label="At the start" paise={side.startPaise} />
    <Sum label="Came in" paise={side.inPaise} />
    <Sum label="Went out" paise={-side.outPaise} />
    <Sum label={endLabel} paise={side.endPaise} strong />
  </Card>
);

export function MoveMoneyScreen(): ReactElement {
  const { api, back, toast, changed } = useShop();
  const today = todayIst();
  const [form, setForm] = useState<MoveForm>(emptyMove);
  const [dateOk, setDateOk] = useState(true);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const takenFrom = form.kind === 'CASH_TO_BANK' ? 'CASH' : form.kind === 'OWNER_TOOK' ? form.place : null;
  const short = useBalances(form.date || today)(takenFrom, parseRupees(form.amount));
  const put = (patch: Partial<MoveForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
  };
  const save = async () => {
    const read = readMove(form, today);
    if (!read.ok) return setProblem(read.text);
    if (!dateOk) return setProblem('Check the date.');
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      await api('/commerce/books/money/moves', { method: 'POST', idempotencyKey: key, body: read.body });
      toast(`${MOVE_LABELS[form.kind]}: ${money(read.body.amountPaise)}`);
      changed();
      back();
    } catch (e) {
      setProblem(failureText(e));
      sending.current = false;
      setSaving(false);
    }
  };
  return (
    <Page title="Move money" onBack={back}>
      <Card title="What happened?">
        <Choices label="What happened" value={form.kind} options={MONEY_MOVE_KINDS.map((k) => ({ value: k, label: MOVE_LABELS[k] }))} onChange={(kind) => put({ kind })} />
        {form.kind !== 'CASH_TO_BANK' && (
          <Labelled text={form.kind === 'OWNER_TOOK' ? 'Taken from' : 'Put into'}>
            <Choices label="Cash or bank" value={form.place} options={[{ value: 'CASH', label: 'Cash drawer' }, { value: 'BANK', label: 'Bank or UPI' }]} onChange={(place) => put({ place })} />
          </Labelled>
        )}
        <Field label="Amount (₹)" keyboardType="decimal-pad" value={form.amount} onChangeText={(t) => put({ amount: t })} />
        <DatePicker label="Date" value={form.date} onChange={(date, ok) => { put({ date }); setDateOk(ok); }} />
        <Field label="Note (if any)" maxLength={300} value={form.note} onChangeText={(t) => put({ note: t })} />
      </Card>
      {short && <Notice look="careful">{short}</Notice>}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <SubmitButton label="Save" busy={saving} onPress={() => void save()} />
    </Page>
  );
}
