import {
  showPhone, DUE_AGES, DUE_AGE_LABELS, balanceLines, gstOf, gstRateLabel, gstRates, profitLines, qtyText, unitLabel,
  type BalanceReport, type DueReport, type GstAmounts, type GstSide, type GstSummary, type ProfitReport, type ReportLine, type StockReport,
} from '@vyavora/contracts';
import { FileSpreadsheet } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { todayIst } from '../lib/dates';
import { fetchBooks, shareBooks } from './bill-pdf';
import { usePeriod } from './period';
import { DatePicker, Sum } from './pickers';
import { Btn, Card, Choices, Loading, Nothing, Notice, Page, Row, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop, type Route } from './use-shop';

type Report = Extract<Route, { name: 'report' }>['show'];

const REPORTS: Array<{ label: string; about: string; route: Route }> = [
  { label: 'Profit', about: 'Sales, cost of goods and expenses', route: { name: 'report', show: 'profit' } },
  { label: 'Dues', about: 'Who owes the shop, and whom the shop owes', route: { name: 'report', show: 'dues' } },
  { label: 'Stock value', about: 'What is in the shop, at cost', route: { name: 'report', show: 'stock' } },
  { label: 'Balance sheet', about: 'What the shop has, and where it came from', route: { name: 'report', show: 'balance' } },
  { label: 'GST', about: 'GST on sales and GST paid on purchases', route: { name: 'report', show: 'gst' } },
  { label: 'Cash and bank', about: 'Every entry that moved money', route: { name: 'money' } },
  { label: 'Expenses', about: 'What the shop spent, by kind', route: { name: 'expenses' } },
  { label: 'Day end', about: 'The count of each day', route: { name: 'day-end' } },
];

export function ReportsScreen(): ReactElement {
  const { back, go } = useShop();
  return (
    <Page title="Reports" onBack={back}>
      <View style={ui.list}>
        {REPORTS.map(({ label, about, route }, i) => (
          <View key={label}>
            {i > 0 && <View style={ui.line} />}
            <Row title={label} sub={about} onPress={() => go(route)} />
          </View>
        ))}
      </View>
      <ExcelCard />
    </Page>
  );
}

function ExcelCard(): ReactElement {
  const { apiBaseUrl } = useShop();
  const { range, query, picker } = usePeriod('LAST_MONTH');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    setProblem('');
    try {
      await shareBooks(await fetchBooks(apiBaseUrl, range));
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Excel file for your CA">
      <Text style={ui.muted}>Sales, purchases, GST, expenses, cash, bank, dues, stock and accounts for the days you choose.</Text>
      {picker}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <Btn label={busy ? 'Making the file…' : 'Share Excel file'} icon={FileSpreadsheet} look="primary" big disabled={busy || !query} onPress={() => void share()} />
    </Card>
  );
}

export function ReportScreen({ show }: { show: Report }): ReactElement {
  const { back } = useShop();
  const [title, Body] = {
    profit: ['Profit', Profit] as const,
    dues: ['Dues', Dues] as const,
    stock: ['Stock value', StockValue] as const,
    balance: ['Balance sheet', Balance] as const,
    gst: ['GST', Gst] as const,
  }[show];
  return (
    <Page title={title} onBack={back}>
      <Body />
    </Page>
  );
}

const Lines = ({ lines }: { lines: ReportLine[] }) => <>{lines.map((l) => <Sum key={l.label} label={l.label} paise={l.paise} strong={l.isTotal ?? false} />)}</>;

function Profit(): ReactElement {
  const { query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<ProfitReport>(query && `/reports/profit-loss?${query}`);
  return (
    <>
      {picker}
      {!query ? null : !data ? <Loading error={error} onRetry={reload} /> : <Card><Lines lines={profitLines(data)} /></Card>}
    </>
  );
}

function Balance(): ReactElement {
  const [day, setDay] = useState('');
  const { data, error, reload } = useLoad<BalanceReport>(`/reports/balance-sheet?asOf=${day || todayIst()}`);
  const sides = data && balanceLines(data);
  return (
    <>
      <DatePicker label="At the end of" value={day} onChange={(date, ok) => ok && setDay(date)} />
      {!sides ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          {!data.isBalanced && <Notice look="problem">The two sides do not match. Please tell your CA before using these figures.</Notice>}
          <Card title="What the shop has"><Lines lines={sides.has} /></Card>
          <Card title="Where it came from"><Lines lines={sides.from} /></Card>
        </>
      )}
    </>
  );
}

function Dues(): ReactElement {
  const { go } = useShop();
  const [who, setWho] = useState<DueReport['who']>('CUSTOMERS');
  const [day, setDay] = useState('');
  const { data, error, reload } = useLoad<DueReport>(`/commerce/books/dues?who=${who}&asOf=${day || todayIst()}`);
  const kind = who === 'CUSTOMERS' ? 'customer' : 'supplier';
  return (
    <>
      <Choices label="Whose dues" value={who} options={[{ value: 'CUSTOMERS', label: 'Customers owe' }, { value: 'SUPPLIERS', label: 'You owe suppliers' }]} onChange={setWho} />
      <DatePicker label="At the end of" value={day} onChange={(date, ok) => ok && setDay(date)} />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Card title={who === 'CUSTOMERS' ? 'Customers owe you' : 'You owe suppliers'}>
            <Text style={ui.figure}>{money(data.totalPaise)}</Text>
            {DUE_AGES.map((a) => <Sum key={a} label={DUE_AGE_LABELS[a]} paise={data.ages[a]} />)}
          </Card>
          {data.parties.length === 0 ? (
            <Nothing art="done">Nothing is owed.</Nothing>
          ) : (
            <View style={ui.list}>
              {data.parties.map((p, i) => (
                <View key={p.partyId}>
                  {i > 0 && <View style={ui.line} />}
                  <Row title={p.name} sub={[p.phone && showPhone(p.phone), `oldest ${p.oldestDays} ${p.oldestDays === 1 ? 'day' : 'days'}`].filter(Boolean).join(' · ')} right={money(p.duePaise)} onPress={() => go({ name: 'party', kind, id: p.partyId })} />
                </View>
              ))}
            </View>
          )}
          {data.ahead.length > 0 && (
            <Card title={who === 'CUSTOMERS' ? 'Paid you ahead' : 'You paid ahead'}>
              {data.ahead.map((a) => <Sum key={a.partyId} label={a.name} paise={a.aheadPaise} />)}
            </Card>
          )}
        </>
      )}
    </>
  );
}

function StockValue(): ReactElement {
  const { data, error, reload } = useLoad<StockReport>('/commerce/books/stock');
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <>
      <Card title={`At cost before GST, ${showDate(data.asOf)}`}><Text style={ui.figure}>{money(data.totalPaise)}</Text></Card>
      {data.items.length === 0 ? (
        <Nothing art="shelf">Nothing is in stock.</Nothing>
      ) : (
        <View style={ui.list}>
          {data.items.map((item, i) => (
            <View key={item.variantId}>
              {i > 0 && <View style={ui.line} />}
              <Row title={item.name} sub={`${qtyText(item.quantity)} ${unitLabel(item.unitCode)}`} right={money(item.valuePaise)} />
            </View>
          ))}
        </View>
      )}
    </>
  );
}

function Gst(): ReactElement {
  const { query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<GstSummary>(query && `/commerce/books/gst?${query}`);
  return (
    <>
      {picker}
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <GstPart title="On sales, less returns" side={data.sales} />
          <GstPart title="Paid on purchases and expenses" side={data.purchases} />
          <Card>
            <Sum label={data.differencePaise < 0 ? 'More paid than collected' : 'Collected more than paid'} paise={Math.abs(data.differencePaise)} strong />
            <Text style={ui.muted}>Your CA decides what is really payable. The Excel file on the Reports screen has each bill and HSN code.</Text>
          </Card>
        </>
      )}
    </>
  );
}

const split = (a: GstAmounts) =>
  a.igstPaise ? `IGST ${money(a.igstPaise)}${a.cgstPaise ? ` · CGST ${money(a.cgstPaise)} · SGST ${money(a.sgstPaise)}` : ''}` : `CGST ${money(a.cgstPaise)} · SGST ${money(a.sgstPaise)}`;

const GstPart = ({ title, side }: { title: string; side: GstSide }) => (
  <>
    <Text style={ui.heading}>{title}</Text>
    <View style={ui.list}>
      {[...gstRates(side.byRate).map((row) => ({ ...row, label: gstRateLabel(row.ratePercent) })), { ...side.total, label: 'Total' }].map((row, i) => (
        <View key={row.label}>
          {i > 0 && <View style={ui.line} />}
          <View accessible style={ui.gstRow}>
            <View style={ui.sumRow}>
              <Text style={[ui.rowTitle, ui.fill]}>{row.label}</Text>
              <Text style={ui.rowTitle}>{money(gstOf(row))}</Text>
            </View>
            <Text style={ui.rowSub}>Before GST {money(row.taxablePaise)}</Text>
            {gstOf(row) !== 0 && <Text style={ui.rowSub}>{split(row)}</Text>}
          </View>
        </View>
      ))}
    </View>
  </>
);
