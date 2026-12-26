import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  countPaperBills,
  DAY_BILL_LABELS, DAY_ROWS, DAY_ROW_LABELS, dayBefore, drawerDifference, readCount, type DayBills, type DayEnd, type DayEndSummary, type DayMoney,
} from '@vyavora/contracts';
import { useState } from 'react';
import { ApiClientError, newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { usePaperCount } from './paper-bills';
import { failureText } from './payments';
import { Sum } from './pickers';
import { Btn, Card, Field, Loading, Notice, Page, money, showDate, spot, type Spot } from './ui';
import { useLoad, useShop } from './use-shop';
import { useWalk } from './walkthrough';

export function DayEndPage({ date }: { date?: string }) {
  const today = todayIst();
  const day = date ?? today;
  const router = useRouter();
  const { data, error, reload } = useLoad<DayEnd>(`/commerce/books/day-end?date=${day}`);
  const recent = useLoad<{ days: DayEndSummary[] }>(`/commerce/books/day-ends?from=${daysBefore(today, 13)}&to=${today}`);
  const [recounting, setRecounting] = useState(false);
  const { stop } = useWalk();
  const saved = data?.saved;
  const closed = data?.status === 'DONE' && !recounting;
  return (
    <Page
      title="Day end"
      actions={<Field label="Day" type="date" max={today} value={day} onChange={(e) => e.target.value && router.push(`/day-end/${e.target.value}`)} className="w-[190px]" />}
    >
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          {data.status === 'CHANGED' && (
            <Notice look="careful">
              <p className="m-0 mb-2 font-semibold">Something for this day was entered or cancelled after it was closed. Count again, or close it again with the same count.</p>
              <ul className="m-0 grid gap-1 pl-5">
                {data.changes.map((c) => (
                  <li key={c.label}>{c.label}: was {c.isMoney ? money(c.was) : c.was}, now {c.isMoney ? money(c.now) : c.now}</li>
                ))}
              </ul>
            </Notice>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Side mark={spot('drawer')} title="Cash drawer" rows={data.figures.cash} endLabel="Should be in the drawer" />
            <Side title="Bank and UPI" rows={data.figures.bank} endLabel="Should be in the bank" />
          </div>
          <Bills bills={data.figures.bills} />
          {closed && saved ? (
            <Card title={`${showDate(day)} is closed`}>
              <p data-testid="closed" className="m-0 text-[17px]">
                Counted <strong>{money(saved.countedPaise)}</strong>
                {saved.differencePaise === 0 ? ', exactly right.' : <>, <span className="text-warning">{drawerDifference(saved.countedPaise, saved.expectedPaise)}</span>. The difference is in the books.</>}
              </p>
              {saved.note && <p className="m-0 mt-1 text-[15px] text-muted">{saved.note}</p>}
              <Btn className="mt-3" onClick={() => setRecounting(true)}>Count again</Btn>
            </Card>
          ) : (
            <CountForm
              key={`${day}${saved?.version ?? 0}`}
              day={data}
              onReload={reload}
              onSaved={() => {
                stop();
                setRecounting(false);
                reload();
                recent.reload();
              }}
            />
          )}
        </div>
      )}
      <h2 className="m-0 mb-3 mt-8 text-[19px] font-semibold">Last two weeks</h2>
      {!recent.data ? (
        <Loading error={recent.error} onRetry={recent.reload} />
      ) : (
        <ul aria-label="Last two weeks" className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {recent.data.days.map((d) => (
            <li key={d.date}>
              <Link href={`/day-end/${d.date}`} className={cn('focus-ring flex items-center justify-between gap-4 px-5 py-3 hover:bg-surface2', d.date === day && 'bg-lime/8')}>
                <span>
                  <span className="block text-[16px] font-semibold">{showDate(d.date)}</span>
                  <span className="text-[14px] text-muted">{d.billCount} {d.billCount === 1 ? 'bill' : 'bills'}, {money(d.billsPaise)}</span>
                </span>
                <DayState day={d} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

function daysBefore(day: string, count: number): string {
  let at = day;
  for (let i = 0; i < count; i += 1) at = dayBefore(at);
  return at;
}

function DayState({ day }: { day: DayEndSummary }) {
  if (day.status === 'OPEN') return <span className="text-[15px] text-muted">Not closed</span>;
  const difference = day.countedPaise === null ? null : drawerDifference(day.countedPaise, day.countedPaise - (day.differencePaise ?? 0));
  return (
    <span className="text-right text-[15px]">
      <span className={cn('block font-semibold', day.status === 'CHANGED' ? 'text-warning' : 'text-positive')}>{day.status === 'CHANGED' ? 'Changed after closing' : 'Closed'}</span>
      {difference && <span className="text-warning">{difference}</span>}
    </span>
  );
}

const Side = ({ title, rows, endLabel, mark }: { title: string; rows: DayMoney; endLabel: string; mark?: Spot }) => (
  <Card title={title} mark={mark}>
    <dl aria-label={title} className="m-0 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[16px]">
      {DAY_ROWS.filter((r) => r !== 'end' && (r === 'start' || rows[r] !== 0)).map((r) => <Sum key={r} label={DAY_ROW_LABELS[r]} paise={rows[r]} />)}
      <Sum label={endLabel} paise={rows.end} strong />
    </dl>
  </Card>
);

const Bills = ({ bills }: { bills: DayBills }) => (
  <Card title={`${bills.count} ${bills.count === 1 ? 'bill' : 'bills'}`}>
    <dl aria-label="Bills" className="m-0 grid max-w-[460px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[16px]">
      {(['cashPaise', 'upiPaise', 'otherPaise', 'creditPaise'] as const)
        .filter((k) => k !== 'otherPaise' || bills[k] !== 0)
        .map((k) => <Sum key={k} label={DAY_BILL_LABELS[k]} paise={bills[k]} />)}
      <Sum label="All bills" paise={bills.totalPaise} strong />
      {bills.returnsPaise !== 0 && <Sum label={DAY_BILL_LABELS.returnsPaise} paise={bills.returnsPaise} />}
    </dl>
  </Card>
);

function CountForm({ day, onSaved, onReload }: { day: DayEnd; onSaved: () => void; onReload: () => void }) {
  const { api, pushToast } = useShop();
  const paper = usePaperCount();
  const [count, setCount] = useState('');
  const [note, setNote] = useState(day.saved?.note ?? '');
  const [key] = useState(newIdempotencyKey);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const expectedPaise = day.figures.cash.end;
  const countedPaise = readCount(count);
  const difference = countedPaise === null ? null : drawerDifference(countedPaise, expectedPaise);

  const save = async (confirmDifference: boolean) => {
    if (countedPaise === null) return setProblem(count.trim() ? 'Enter the counted cash in rupees, like 2110.' : 'Count the cash in the drawer and enter it. If it is empty, enter 0.');
    if (difference && !confirmDifference) return setAsking(true);
    setSaving(true);
    try {
      await api('/commerce/books/day-end', {
        method: 'POST', idempotencyKey: key,
        body: { date: day.date, countedPaise, expectedPaise, confirmDifference, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      pushToast('Day closed', showDate(day.date), 'success');
      onSaved();
    } catch (e) {
      setAsking(false);
      setProblem(failureText(e));
      setSaving(false);
      // The figures moved while counting: show the new ones.
      if (e instanceof ApiClientError && e.status === 409) onReload();
    }
  };

  return (
    <Card title="Count the cash">
      {paper > 0 && (
        <Notice look="careful" className="mb-4">
          {countPaperBills(paper)} {paper === 1 ? 'is' : 'are'} not typed in yet, so {paper === 1 ? 'its' : 'their'} money is not in these figures. You can still close the day.{' '}
          <Link href="/paper-bills" className="font-semibold underline">{paper === 1 ? 'Open it' : 'Open them'}</Link>
        </Notice>
      )}
      <form
        noValidate
        className="grid max-w-[560px] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <Field mark={spot('count')} label="Cash counted in the drawer (₹)" inputMode="decimal" value={count} onChange={(e) => { setCount(e.target.value); setProblem(''); setAsking(false); }} />
        {countedPaise !== null && <p role="status" data-testid="difference" className={cn('m-0 text-[17px] font-semibold', difference ? 'text-warning' : 'text-positive')}>{difference ?? 'Exactly right'}</p>}
        <Field label="Note (if any)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        {problem && <Notice look="problem">{problem}</Notice>}
        {asking ? (
          <Notice look="careful">
            <p className="m-0 mb-3">The drawer is {difference}. Record this in the books as cash short or extra?</p>
            <div className="flex flex-wrap gap-2.5">
              <Btn {...spot('save')} look="primary" disabled={saving} onClick={() => void save(true)}>{saving ? 'Saving…' : 'Yes, record it and close'}</Btn>
              <Btn onClick={() => setAsking(false)}>Count again</Btn>
            </div>
          </Notice>
        ) : (
          <Btn type="submit" {...spot('save')} look="primary" big disabled={saving}>{saving ? 'Saving…' : 'Close the day'}</Btn>
        )}
      </form>
    </Card>
  );
}
