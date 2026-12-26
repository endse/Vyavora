import Link from 'next/link';
import { ChevronRight, Download } from 'lucide-react';
import {
  showPhone, DUE_AGES, DUE_AGE_LABELS, balanceLines, gstOf, gstRateLabel, gstRates, profitLines, qtyText, unitLabel,
  type BalanceReport, type DueReport, type GstSide, type GstSummary, type ProfitReport, type ReportLine, type StockReport,
} from '@vyavora/contracts';
import { useState } from 'react';
import { todayIst } from '@/lib/dates';
import { usePeriod } from './period';
import { Pills, Sum } from './pickers';
import { Btn, Card, Field, Loading, Nothing, Notice, Page, money, showDate } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const REPORTS = [
  { href: '/reports/profit', label: 'Profit', about: 'Sales, cost of goods and expenses' },
  { href: '/reports/dues', label: 'Dues', about: 'Who owes the shop, and whom the shop owes' },
  { href: '/reports/stock', label: 'Stock value', about: 'What is in the shop, at cost' },
  { href: '/reports/balance', label: 'Balance sheet', about: 'What the shop has, and where it came from' },
  { href: '/reports/gst', label: 'GST', about: 'GST on sales and GST paid on purchases' },
  { href: '/money', label: 'Cash and bank', about: 'Every entry that moved money' },
  { href: '/expenses', label: 'Expenses', about: 'What the shop spent, by kind' },
  { href: '/day-end', label: 'Day end', about: 'The count of each day' },
];
const back = { href: '/reports', label: 'Reports' };

export function ReportsPage({ report }: { report?: string }) {
  if (report === 'profit') return <ProfitPage />;
  if (report === 'dues') return <DuesPage />;
  if (report === 'stock') return <StockValuePage />;
  if (report === 'balance') return <BalancePage />;
  if (report === 'gst') return <GstPage />;
  return (
    <Page title="Reports">
      <ul className="m-0 mb-5 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
        {REPORTS.map(({ href, label, about }) => (
          <li key={href}>
            <Link href={href} className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface2">
              <span className="flex-1">
                <span className="block text-[16px] font-semibold">{label}</span>
                <span className="text-[14px] text-muted">{about}</span>
              </span>
              <ChevronRight size={19} className="text-faint" />
            </Link>
          </li>
        ))}
      </ul>
      <ExcelCard />
    </Page>
  );
}

function ExcelCard() {
  const { file } = useShop();
  const { range, query, picker } = usePeriod('LAST_MONTH');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    setProblem('');
    try {
      const url = URL.createObjectURL(await file(`/commerce/books/books.xlsx?${query}`));
      const link = document.createElement('a');
      link.href = url;
      link.download = `Books ${range.from} to ${range.to}.xlsx`;
      link.click();
      // The browser still reads the file just after the click.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setProblem(`The Excel file could not be made. ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Excel file for your CA">
      <p className="m-0 mb-3 text-[15px] text-muted">Sales, purchases, GST, expenses, cash, bank, dues, stock and accounts for the days you choose.</p>
      {picker}
      {problem && <Notice look="problem" className="mt-3">{problem}</Notice>}
      <Btn look="primary" big className="mt-4" disabled={busy || !query} onClick={() => void download()}><Download size={20} /> {busy ? 'Making the file…' : 'Download Excel file'}</Btn>
    </Card>
  );
}

const Lines = ({ label, lines }: { label: string; lines: ReportLine[] }) => (
  <dl aria-label={label} className="m-0 grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-[16px]">
    {lines.map((l) => <Sum key={l.label} label={l.label} paise={l.paise} strong={l.isTotal} />)}
  </dl>
);

function ProfitPage() {
  const { query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<ProfitReport>(query && `/reports/profit-loss?${query}`);
  return (
    <Page title="Profit" back={back}>
      <div className="mb-4">{picker}</div>
      {!query ? null : !data ? <Loading error={error} onRetry={reload} /> : <Card className="max-w-[620px]"><Lines label="Profit" lines={profitLines(data)} /></Card>}
    </Page>
  );
}

function BalancePage() {
  const today = todayIst();
  const [day, setDay] = useState(today);
  const { data, error, reload } = useLoad<BalanceReport>(`/reports/balance-sheet?asOf=${day}`);
  const sides = data && balanceLines(data);
  return (
    <Page title="Balance sheet" back={back}>
      <Field label="At the end of" type="date" max={today} value={day} onChange={(e) => setDay(e.target.value || today)} className="mb-4 max-w-[220px]" />
      {!sides ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {!data.isBalanced && <Notice look="problem" className="lg:col-span-2">The two sides do not match. Please tell your CA before using these figures.</Notice>}
          <Card title="What the shop has"><Lines label="What the shop has" lines={sides.has} /></Card>
          <Card title="Where it came from"><Lines label="Where it came from" lines={sides.from} /></Card>
        </div>
      )}
    </Page>
  );
}

function DuesPage() {
  const today = todayIst();
  const [who, setWho] = useState<DueReport['who']>('CUSTOMERS');
  const [day, setDay] = useState(today);
  const { data, error, reload } = useLoad<DueReport>(`/commerce/books/dues?who=${who}&asOf=${day}`);
  const path = who === 'CUSTOMERS' ? '/customers' : '/suppliers';
  return (
    <Page title="Dues" back={back}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Pills label="Whose dues" options={[['CUSTOMERS', 'Customers owe'], ['SUPPLIERS', 'You owe suppliers']]} value={who} onChange={setWho} className="flex-1" />
        <Field label="At the end of" type="date" max={today} value={day} onChange={(e) => setDay(e.target.value || today)} className="w-[200px]" />
      </div>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <Card title={who === 'CUSTOMERS' ? 'Customers owe you' : 'You owe suppliers'}>
            <p data-testid="due-total" className="m-0 mb-3 text-[30px] font-bold">{money(data.totalPaise)}</p>
            <dl aria-label="By age" className="m-0 grid max-w-[420px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
              {DUE_AGES.map((a) => <Sum key={a} label={DUE_AGE_LABELS[a]} paise={data.ages[a]} />)}
            </dl>
          </Card>
          {data.parties.length === 0 ? (
            <Nothing art="done">Nothing is owed.</Nothing>
          ) : (
            <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
              {data.parties.map((p) => (
                <li key={p.partyId}>
                  <Link href={`${path}/${p.partyId}`} className="focus-ring flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface2">
                    <span>
                      <span className="block text-[16px] font-semibold">{p.name}</span>
                      <span className="text-[14px] text-muted">{[p.phone && showPhone(p.phone), `oldest ${p.oldestDays} ${p.oldestDays === 1 ? 'day' : 'days'}`].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="text-[17px] font-semibold text-warning">{money(p.duePaise)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data.ahead.length > 0 && (
            <Card title={who === 'CUSTOMERS' ? 'Paid you ahead' : 'You paid ahead'}>
              <dl className="m-0 grid max-w-[460px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
                {data.ahead.map((a) => <Sum key={a.partyId} label={a.name} paise={a.aheadPaise} />)}
              </dl>
            </Card>
          )}
        </div>
      )}
    </Page>
  );
}

function StockValuePage() {
  const { data, error, reload } = useLoad<StockReport>('/commerce/books/stock');
  return (
    <Page title="Stock value" back={back}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <Card title={`At cost before GST, ${showDate(data.asOf)}`}><p data-testid="stock-total" className="m-0 text-[30px] font-bold">{money(data.totalPaise)}</p></Card>
          {data.items.length === 0 ? <Nothing art="shelf">Nothing is in stock.</Nothing> : (
            <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
              {data.items.map((i) => (
                <li key={i.variantId} className="flex items-center justify-between gap-4 px-5 py-3">
                  <span>
                    <span className="block text-[16px] font-medium">{i.name}</span>
                    <span className="text-[14px] text-muted">{qtyText(i.quantity)} {unitLabel(i.unitCode)}</span>
                  </span>
                  <span className="text-[16px] font-semibold">{money(i.valuePaise)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Page>
  );
}

function GstPage() {
  const { query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<GstSummary>(query && `/commerce/books/gst?${query}`);
  return (
    <Page title="GST" back={back}>
      <div className="mb-4">{picker}</div>
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <GstTable title="GST on sales, less returns" side={data.sales} />
          <GstTable title="GST paid on purchases and expenses" side={data.purchases} />
          <Card>
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-6">
              <Sum label={data.differencePaise < 0 ? 'More paid than collected' : 'Collected more than paid'} paise={Math.abs(data.differencePaise)} strong />
            </dl>
            <p className="m-0 mt-2 text-[15px] text-muted">Your CA decides what is really payable. The Excel file on the Reports page has each bill and HSN code.</p>
          </Card>
        </div>
      )}
    </Page>
  );
}

function GstTable({ title, side }: { title: string; side: GstSide }) {
  const cells = (row: GstSide['total']) =>
    [row.taxablePaise, row.cgstPaise, row.sgstPaise, row.igstPaise, gstOf(row)].map((paise, i) => <td key={i} className="py-2 pl-4 text-right">{money(paise)}</td>);
  return (
    <Card title={title} className="min-w-0">
      <div className="overflow-x-auto">
        <table aria-label={title} className="w-full min-w-[560px] border-collapse text-[15px]">
          <thead>
            <tr className="border-b border-linesoft text-[14px] text-muted">
              {['Rate', 'Before GST', 'CGST', 'SGST', 'IGST', 'GST'].map((h, i) => <th key={h} scope="col" className={i ? 'py-2 pl-4 text-right font-medium' : 'py-2 text-left font-medium'}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {gstRates(side.byRate).map((row) => (
              <tr key={String(row.ratePercent)} className="border-b border-linesoft"><td className="py-2">{gstRateLabel(row.ratePercent)}</td>{cells(row)}</tr>
            ))}
            <tr className="font-bold"><td className="py-2">Total</td>{cells(side.total)}</tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}
