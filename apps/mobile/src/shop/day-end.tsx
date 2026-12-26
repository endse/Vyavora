import {
  countPaperBills,
  DAY_BILL_LABELS, DAY_ROWS, DAY_ROW_LABELS, dayBefore, drawerDifference, readCount, type DayEnd, type DayEndSummary, type DayMoney,
} from '@vyavora/contracts';
import { useRef, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { MobileApiError } from '../api/mobile-store';
import { Field, SubmitButton } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette } from '../theme';
import { usePaperCount } from './paper-bills';
import { DatePicker, Sum, failureText } from './pickers';
import { Spot } from './spots';
import { Btn, Card, Loading, Notice, Page, Row, money, showDate, styles as ui } from './ui';
import { useLoad, useShop, useWalk } from './use-shop';

export function DayEndScreen({ date }: { date?: string | undefined }): ReactElement {
  const { back } = useShop();
  const today = todayIst();
  const [day, setDay] = useState(date ?? today);
  // Tapping a day in the list has to move the date picker too.
  const [picked, setPicked] = useState(0);
  const { data, error, reload } = useLoad<DayEnd>(`/commerce/books/day-end?date=${day}`);
  const recent = useLoad<{ days: DayEndSummary[] }>(`/commerce/books/day-ends?from=${daysBefore(today, 13)}&to=${today}`);
  const [recounting, setRecounting] = useState('');
  const saved = data?.saved;
  const version = `${day}-${saved?.version ?? 0}`;
  const bills = data?.figures.bills;
  return (
    <Page title="Day end" onBack={back}>
      <DatePicker key={picked} label="Day" value={day} onChange={(date, ok) => ok && setDay(date || today)} />
      {!data || !bills ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          {data.status === 'CHANGED' && (
            <Notice look="careful">
              <Text style={ui.warnText}>Something for this day was entered or cancelled after it was closed. Count again, or close it again with the same count.</Text>
              {data.changes.map((c) => (
                <Text key={c.label} style={ui.muted}>{c.label}: was {c.isMoney ? money(c.was) : c.was}, now {c.isMoney ? money(c.now) : c.now}</Text>
              ))}
            </Notice>
          )}
          <Spot name="drawer"><Side title="Cash drawer" rows={data.figures.cash} endLabel="Should be in the drawer" /></Spot>
          <Side title="Bank and UPI" rows={data.figures.bank} endLabel="Should be in the bank" />
          <Card title={`${bills.count} ${bills.count === 1 ? 'bill' : 'bills'}`}>
            {(['cashPaise', 'upiPaise', 'otherPaise', 'creditPaise'] as const)
              .filter((k) => k !== 'otherPaise' || bills[k] !== 0)
              .map((k) => <Sum key={k} label={DAY_BILL_LABELS[k]} paise={bills[k]} />)}
            <Sum label="All bills" paise={bills.totalPaise} strong />
            {bills.returnsPaise !== 0 && <Sum label={DAY_BILL_LABELS.returnsPaise} paise={bills.returnsPaise} />}
          </Card>
          {data.status === 'DONE' && saved && recounting !== version ? (
            <Card title={`${showDate(day)} is closed`}>
              <Text style={ui.rowTitle}>
                Counted {money(saved.countedPaise)}{saved.differencePaise === 0 ? ', exactly right.' : `, ${drawerDifference(saved.countedPaise, saved.expectedPaise)}. The difference is in the books.`}
              </Text>
              {saved.note && <Text style={ui.muted}>{saved.note}</Text>}
              <Btn label="Count again" onPress={() => setRecounting(version)} />
            </Card>
          ) : (
            <CountForm key={version} day={data} />
          )}
        </>
      )}
      <Text style={ui.heading}>Last two weeks</Text>
      {!recent.data ? (
        <Loading error={recent.error} onRetry={recent.reload} />
      ) : (
        <View style={ui.list}>
          {recent.data.days.map((d, i) => (
            <View key={d.date}>
              {i > 0 && <View style={ui.line} />}
              <Row
                title={showDate(d.date)}
                sub={`${d.billCount} ${d.billCount === 1 ? 'bill' : 'bills'}, ${money(d.billsPaise)}`}
                right={d.status === 'OPEN' ? 'Not closed' : d.status === 'CHANGED' ? 'Changed' : 'Closed'}
                rightSub={d.countedPaise === null ? undefined : (drawerDifference(d.countedPaise, d.countedPaise - (d.differencePaise ?? 0)) ?? undefined)}
                rightWarn
                onPress={() => {
                  setDay(d.date);
                  setPicked((n) => n + 1);
                }}
              />
            </View>
          ))}
        </View>
      )}
    </Page>
  );
}

function daysBefore(day: string, count: number): string {
  let at = day;
  for (let i = 0; i < count; i += 1) at = dayBefore(at);
  return at;
}

const Side = ({ title, rows, endLabel }: { title: string; rows: DayMoney; endLabel: string }) => (
  <Card title={title}>
    {DAY_ROWS.filter((r) => r !== 'end' && (r === 'start' || rows[r] !== 0)).map((r) => <Sum key={r} label={DAY_ROW_LABELS[r]} paise={rows[r]} />)}
    <Sum label={endLabel} paise={rows.end} strong />
  </Card>
);

function CountForm({ day }: { day: DayEnd }): ReactElement {
  const { api, toast, changed, go } = useShop();
  const { stop } = useWalk();
  const paper = usePaperCount();
  const [count, setCount] = useState('');
  const [note, setNote] = useState(day.saved?.note ?? '');
  const [key] = useState(newIdempotencyKey);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const expectedPaise = day.figures.cash.end;
  const countedPaise = readCount(count);
  const difference = countedPaise === null ? null : drawerDifference(countedPaise, expectedPaise);

  const save = async (confirmDifference: boolean) => {
    if (countedPaise === null) return setProblem(count.trim() ? 'Enter the counted cash in rupees, like 2110.' : 'Count the cash in the drawer and enter it. If it is empty, enter 0.');
    if (difference && !confirmDifference) return setAsking(true);
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      await api('/commerce/books/day-end', {
        method: 'POST', idempotencyKey: key,
        body: { date: day.date, countedPaise, expectedPaise, confirmDifference, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      toast(`${showDate(day.date)} is closed`);
      stop();
      changed();
    } catch (e) {
      setAsking(false);
      setProblem(failureText(e));
      // The figures moved while counting: show the new ones.
      if (e instanceof MobileApiError && e.status === 409) changed();
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <Card title="Count the cash">
      {paper > 0 && (
        <Notice look="careful">
          <Text style={ui.warnText}>{countPaperBills(paper)} {paper === 1 ? 'is' : 'are'} not typed in yet, so {paper === 1 ? 'its' : 'their'} money is not in these figures. You can still close the day.</Text>
          <Btn label={paper === 1 ? 'Open it' : 'Open them'} onPress={() => go({ name: 'paper-bills' })} />
        </Notice>
      )}
      <Spot name="count"><Field label="Cash counted in the drawer (₹)" keyboardType="decimal-pad" value={count} onChangeText={(t) => { setCount(t); setProblem(''); setAsking(false); }} /></Spot>
      {countedPaise !== null && <Text accessibilityLiveRegion="polite" style={[ui.rowTitle, { color: difference ? palette.amber : palette.green }]}>{difference ?? 'Exactly right'}</Text>}
      <Field label="Note (if any)" maxLength={300} value={note} onChangeText={setNote} />
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {asking ? (
        <Notice look="careful">
          <Text style={ui.warnText}>The drawer is {difference}. Record this in the books as cash short or extra?</Text>
          <Spot name="save"><Btn label={saving ? 'Saving…' : 'Yes, record it and close'} look="primary" disabled={saving} onPress={() => void save(true)} /></Spot>
          <Btn label="Count again" onPress={() => setAsking(false)} />
        </Notice>
      ) : (
        <Spot name="save"><SubmitButton label="Close the day" busy={saving} onPress={() => void save(false)} /></Spot>
      )}
    </Card>
  );
}
