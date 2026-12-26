import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight, Plus } from 'lucide-react';
import {
  GST_RATES, MONEY_MOVE_KINDS, MOVE_LABELS, PAYMENT_LABELS, PAYMENT_MODES, emptyExpense, emptyMove, paidFrom, parseRupees, readExpense, readMove, shortOfMoney,
  type ExpenseForm, type ExpenseList, type ExpenseType, type MoneyBook, type MoneyEntry, type MoneyPlace, type MoneySide, type MoveForm,
} from '@vyavora/contracts';
import { useState, type ReactNode } from 'react';
import { Modal } from '@/components/ui';
import { ApiClientError, newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { PartyEditor, type Party } from './parties';
import { failureText } from './payments';
import { usePeriod } from './period';
import { PartyPicker, Pills, Sum } from './pickers';
import { Btn, Card, Field, LinkBtn, Loading, Nothing, Notice, Page, money, showDate, spot, type Spot } from './ui';
import { useLoad, useShop } from './use-shop';

const list = 'm-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0';

/** Undoes a wrong entry with an opposite one. Both stay in the books, with the reason. */
export function CancelEntry({ entryId, what, onDone }: { entryId: string; what: string; onDone: () => void }) {
  const { api, pushToast } = useShop();
  const [open, setOpen] = useState(false);
  const [key] = useState(newIdempotencyKey);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!reason.trim()) return setProblem('Write the reason.');
    setSaving(true);
    try {
      await api(`/commerce/books/entries/${entryId}/cancel`, { method: 'POST', idempotencyKey: key, body: { reason: reason.trim() } });
      pushToast('Cancelled', what, 'success');
      setOpen(false);
      onDone();
    } catch (e) {
      setProblem(failureText(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Btn look="danger" aria-label={`Cancel ${what}`} onClick={() => setOpen(true)}>Cancel</Btn>
      <Modal open={open} onClose={() => setOpen(false)} title="Cancel this entry">
        <form
          noValidate
          className="grid gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <p className="m-0 text-[16px] font-semibold">{what}</p>
          <p className="m-0 text-[15px] text-muted">The money and dues go back to what they were. The entry stays in the list, marked as cancelled.</p>
          <Field label="Reason" autoFocus maxLength={300} placeholder="Like: entered twice" value={reason} onChange={(e) => { setReason(e.target.value); setProblem(''); }} />
          {problem && <Notice look="problem">{problem}</Notice>}
          <div className="flex gap-2.5">
            <Btn type="submit" look="danger" disabled={saving}>{saving ? 'Cancelling…' : 'Yes, cancel it'}</Btn>
            <Btn onClick={() => setOpen(false)}>Keep it</Btn>
          </div>
        </form>
      </Modal>
    </>
  );
}

// --- Expenses ---

export function ExpensesPage() {
  const { query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<ExpenseList>(query && `/commerce/books/expenses?${query}`);
  return (
    <Page title="Expenses" actions={<LinkBtn href="/expenses/new" look="primary"><Plus size={19} /> Add expense</LinkBtn>}>
      <div className="mb-4">{picker}</div>
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.expenses.length === 0 ? (
        <Nothing art="coins">No expenses in these days.</Nothing>
      ) : (
        <div className="grid gap-4">
          <Card title="Spent">
            <p data-testid="expense-total" className="m-0 mb-3 text-[30px] font-bold">{money(data.totalPaise)}</p>
            <dl className="m-0 grid max-w-[420px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
              {data.byType.map((t) => <Sum key={t.name} label={t.name} paise={t.amountPaise} />)}
            </dl>
          </Card>
          <ul className={list}>
            {data.expenses.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                <span className={cn('min-w-0 flex-1 basis-[220px]', x.cancelled && 'opacity-60')}>
                  <span className="block text-[16px] font-semibold">{x.typeName}{x.note ? ` · ${x.note}` : ''}</span>
                  <span className="block text-[14px] text-muted">
                    {[showDate(x.date), x.supplierName, x.mode === 'LATER' ? 'To pay later' : PAYMENT_LABELS[x.mode], x.taxPaise > 0 && `GST ${money(x.taxPaise)}`].filter(Boolean).join(' · ')}
                  </span>
                  {x.duePaise > 0 && !x.cancelled && <span className="block text-[14px] text-warning">{money(x.duePaise)} to pay</span>}
                </span>
                <CancelledNote reason={x.cancelled} />
                <span className={cn('text-[17px] font-semibold', x.cancelled && 'text-muted line-through')}>{money(x.amountPaise)}</span>
                {!x.cancelled && <CancelEntry entryId={x.entryId} what={`${x.typeName} ${money(x.amountPaise)}`} onDone={reload} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Page>
  );
}

const CancelledNote = ({ reason }: { reason: string | null }) =>
  reason === null ? null : <span className="rounded-lg bg-danger/10 px-2.5 py-1 text-[14px] text-danger">Cancelled: {reason}</span>;

/** What the cash drawer and the bank hold by the end of a day, to warn before taking more than that. */
function useBalances(date: string) {
  const { data } = useLoad<MoneyBook>(`/commerce/books/money?from=${date}&to=${date}`);
  return (place: MoneyPlace | null, takingPaise: number | null) =>
    data && place && takingPaise ? shortOfMoney(place, takingPaise, (place === 'CASH' ? data.cash : data.bank).endPaise) : null;
}

export function NewExpensePage() {
  const { api, pushToast } = useShop();
  const router = useRouter();
  const today = todayIst();
  const types = useLoad<{ types: ExpenseType[] }>('/commerce/books/expense-types');
  const [form, setForm] = useState<ExpenseForm>(emptyExpense);
  const [newType, setNewType] = useState<string | null>(null);
  const [addingGstin, setAddingGstin] = useState(false);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  /** The number of an expense just like this one, and whether the owner said to save it anyway. */
  const [twin, setTwin] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const [saving, setSaving] = useState(false);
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
    setSaving(true);
    setProblem('');
    setAgain(confirmDuplicate);
    try {
      await api('/commerce/books/expenses', { method: 'POST', idempotencyKey: key, body: { ...read.body, confirmDuplicate } });
      pushToast('Expense saved', money(read.body.amountPaise), 'success');
      router.push('/expenses');
    } catch (e) {
      const same = e instanceof ApiClientError && e.error.details?.expenseNumber;
      if (same) setTwin(String(same));
      else setProblem(failureText(e));
      setSaving(false);
    }
  };

  return (
    <Page title="Add expense" back={{ href: '/expenses', label: 'Expenses' }}>
      <form
        noValidate
        className="grid max-w-[680px] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save(again);
        }}
      >
        <Card title="What was it for?" mark={spot('kind', form.typeId)}>
          {!types.data ? (
            <Loading error={types.error} onRetry={types.reload} />
          ) : (
            <Pills label="Kind of expense" options={types.data.types.map((t) => [t.id, t.name] as const)} value={form.typeId} onChange={(typeId) => put({ typeId })} />
          )}
          {newType === null ? (
            <Btn look="quiet" className="mt-2" onClick={() => setNewType('')}><Plus size={18} /> Another kind</Btn>
          ) : (
            <div className="mt-3 flex items-end gap-2.5">
              <Field label="Name of the new kind" autoFocus maxLength={60} value={newType} onChange={(e) => setNewType(e.target.value)} className="flex-1" onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                void addType();
              }} />
              <Btn className="h-12" onClick={() => void addType()}>Add</Btn>
            </div>
          )}
        </Card>
        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field mark={spot('amount')} label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={(e) => put({ amount: e.target.value })} />
            <Field label="Date" type="date" max={today} value={form.date || today} onChange={(e) => put({ date: e.target.value })} />
          </div>
          <Labelled text="Paid by" mark={spot('mode', form.mode)}>
            <Pills label="Paid by" options={[...PAYMENT_MODES, 'LATER' as const].map((m) => [m, PAYMENT_LABELS[m]] as const)} value={form.mode} onChange={(mode) => put({ mode })} />
          </Labelled>
          <Labelled text="Did they give a GST bill?">
            <Pills label="GST bill" options={[['NO', 'No GST bill'], ['YES', 'Yes, with GST']]} value={form.gst ? 'YES' : 'NO'} onChange={(v) => put({ gst: v === 'YES' })} />
          </Labelled>
          {form.gst && (
            <Labelled text="GST rate on the bill">
              <Pills label="GST rate" options={GST_RATES.filter((r) => r !== '0').map((r) => [r, `${r}%`] as const)} value={form.gstRate as (typeof GST_RATES)[number]} onChange={(gstRate) => put({ gstRate })} />
              <p className="m-0 mt-2 text-[14px] text-muted">The amount above is the full bill, GST included.</p>
            </Labelled>
          )}
          <Field label="Note (if any)" maxLength={300} value={form.note} onChange={(e) => put({ note: e.target.value })} className="mt-4" />
        </Card>
        {needsSupplier && (
          <PartyPicker kind="supplier" chosen={form.supplier?.id ?? null} onPick={(p: Party) => put({ supplier: p })} />
        )}
        {form.gst && form.supplier && !form.supplier.gstin && (
          <Notice look="careful" className="flex flex-wrap items-center justify-between gap-3">
            <span>{form.supplier.displayName} has no GST number yet, so this GST cannot be claimed.</span>
            <Btn onClick={() => setAddingGstin(true)}>Add GST number</Btn>
          </Notice>
        )}
        {short && <Notice look="careful">{short}</Notice>}
        {problem && <Notice look="problem">{problem}</Notice>}
        {twin ? (
          <Notice look="careful" className="flex flex-wrap items-center justify-between gap-3">
            <span>The same expense is already saved for this day ({twin}). Save another one?</span>
            <Btn {...spot('save')} look="primary" disabled={saving} onClick={() => void save(true)}>{saving ? 'Saving…' : 'Yes, save another'}</Btn>
          </Notice>
        ) : (
          <Btn type="submit" {...spot('save')} look="primary" big disabled={saving}>{saving ? 'Saving…' : 'Save expense'}</Btn>
        )}
      </form>
      <Modal open={addingGstin} onClose={() => setAddingGstin(false)} title="Add GST number">
        <div className="p-5">
          {form.supplier && (
            <PartyEditor
              kind="supplier"
              party={form.supplier as Party}
              onCancel={() => setAddingGstin(false)}
              onSaved={(supplier) => {
                setAddingGstin(false);
                put({ supplier });
              }}
            />
          )}
        </div>
      </Modal>
    </Page>
  );
}

const Labelled = ({ text, children, mark }: { text: string; children: ReactNode; mark?: Spot }) => (
  <div {...mark} className="mt-4">
    <p className="m-0 mb-1.5 text-[15px] font-medium">{text}</p>
    {children}
  </div>
);

// --- Cash and bank ---

const signed = (paise: number) => (paise > 0 ? `+${money(paise)}` : money(paise));

export function MoneyPage() {
  const { query, picker } = usePeriod('TODAY');
  const { data, error, reload } = useLoad<MoneyBook>(query && `/commerce/books/money?${query}`);
  const [place, setPlace] = useState<'ALL' | MoneyPlace>('ALL');
  const endLabel = data?.to === todayIst() ? 'Now' : 'At the end';
  const entries = data?.entries.filter((e) => place === 'ALL' || (place === 'CASH' ? e.cashPaise : e.bankPaise) !== 0) ?? [];
  return (
    <Page title="Cash and bank" actions={<LinkBtn href="/money/move" look="primary"><ArrowLeftRight size={19} /> Move money</LinkBtn>}>
      <div className="mb-4">{picker}</div>
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Side title="Cash drawer" side={data.cash} endLabel={endLabel} />
            <Side title="Bank and UPI" side={data.bank} endLabel={endLabel} />
          </div>
          <Pills label="Show" options={[['ALL', 'All'], ['CASH', 'Cash'], ['BANK', 'Bank and UPI']]} value={place} onChange={setPlace} />
          {entries.length === 0 ? <Nothing art="coins">No money moved in these days.</Nothing> : <ul className={list}>{entries.map((e) => <EntryRow key={e.id} entry={e} onChanged={reload} />)}</ul>}
        </div>
      )}
    </Page>
  );
}

const Side = ({ title, side, endLabel }: { title: string; side: MoneySide; endLabel: string }) => (
  <Card title={title}>
    <dl aria-label={title} className="m-0 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[16px]">
      <Sum label="At the start" paise={side.startPaise} />
      <Sum label="Came in" paise={side.inPaise} />
      <Sum label="Went out" paise={-side.outPaise} />
      <Sum label={endLabel} paise={side.endPaise} strong />
    </dl>
  </Card>
);

function EntryRow({ entry: e, onChanged }: { entry: MoneyEntry; onChanged: () => void }) {
  const title = <span className="block text-[16px] font-semibold">{e.isCancellation ? `Cancelled: ${e.title}` : e.title}</span>;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <span className={cn('min-w-0 flex-1 basis-[220px]', e.cancelled !== null && 'opacity-60')}>
        {e.saleId ? <Link href={`/bills/${e.saleId}`} className="focus-ring rounded hover:text-lime">{title}</Link> : title}
        <span className="block text-[14px] text-muted">{[showDate(e.date), e.number, e.note].filter(Boolean).join(' · ')}</span>
      </span>
      {!e.isCancellation && <CancelledNote reason={e.cancelled} />}
      <span className="text-right text-[16px] font-semibold">
        {e.cashPaise !== 0 && <span className="block">{signed(e.cashPaise)} <span className="text-[14px] font-normal text-muted">cash</span></span>}
        {e.bankPaise !== 0 && <span className="block">{signed(e.bankPaise)} <span className="text-[14px] font-normal text-muted">bank</span></span>}
      </span>
      {e.canCancel && <CancelEntry entryId={e.id} what={`${e.title} ${money(Math.abs(e.cashPaise || e.bankPaise))}`} onDone={onChanged} />}
    </li>
  );
}

export function MoveMoneyPage() {
  const { api, pushToast } = useShop();
  const router = useRouter();
  const today = todayIst();
  const [form, setForm] = useState<MoveForm>(emptyMove);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const takenFrom = form.kind === 'CASH_TO_BANK' ? 'CASH' : form.kind === 'OWNER_TOOK' ? form.place : null;
  const short = useBalances(form.date || today)(takenFrom, parseRupees(form.amount));
  const put = (patch: Partial<MoveForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
  };
  const save = async () => {
    const read = readMove(form, today);
    if (!read.ok) return setProblem(read.text);
    setSaving(true);
    try {
      await api('/commerce/books/money/moves', { method: 'POST', idempotencyKey: key, body: read.body });
      pushToast(MOVE_LABELS[form.kind], money(read.body.amountPaise), 'success');
      router.push('/money');
    } catch (e) {
      setProblem(failureText(e));
      setSaving(false);
    }
  };
  return (
    <Page title="Move money" back={{ href: '/money', label: 'Cash and bank' }}>
      <form
        noValidate
        className="grid max-w-[620px] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Card title="What happened?">
          <Pills label="What happened" options={MONEY_MOVE_KINDS.map((k) => [k, MOVE_LABELS[k]] as const)} value={form.kind} onChange={(kind) => put({ kind })} />
          {form.kind !== 'CASH_TO_BANK' && (
            <Labelled text={form.kind === 'OWNER_TOOK' ? 'Taken from' : 'Put into'}>
              <Pills label="Cash or bank" options={[['CASH', 'Cash drawer'], ['BANK', 'Bank or UPI']]} value={form.place} onChange={(place) => put({ place })} />
            </Labelled>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={(e) => put({ amount: e.target.value })} />
            <Field label="Date" type="date" max={today} value={form.date || today} onChange={(e) => put({ date: e.target.value })} />
          </div>
          <Field label="Note (if any)" maxLength={300} value={form.note} onChange={(e) => put({ note: e.target.value })} className="mt-3" />
        </Card>
        {short && <Notice look="careful">{short}</Notice>}
        {problem && <Notice look="problem">{problem}</Notice>}
        <Btn type="submit" look="primary" big disabled={saving}>{saving ? 'Saving…' : 'Save'}</Btn>
      </form>
    </Page>
  );
}
