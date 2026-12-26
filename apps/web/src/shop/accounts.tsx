import Link from 'next/link';
import { todayIst } from '@/lib/dates';
import { usePeriod } from './period';
import { Card, Loading, Nothing, Notice, Page, money, showDate } from './ui';
import { useLoad } from './use-shop';

interface TrialBalance {
  isBalanced: boolean;
  accounts: Array<{ accountId: string; code: string; name: string; debitBalancePaise: number; creditBalancePaise: number }>;
}
interface Entry {
  id: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  lines: Array<{ id: string; accountId: string; debitPaise: number; creditPaise: number }>;
}

const head = 'px-4 py-2.5 text-[14px] font-medium text-muted';
const cell = 'px-4 py-2.5 text-[15px]';
const figure = `${cell} whitespace-nowrap text-right tabular-nums`;
const amount = (paise: number) => (paise ? money(paise) : '');

/** For the shop's CA: whether the accounts balance, what is in each, and the entries behind them. */
export function AccountsPage() {
  const today = todayIst();
  const trial = useLoad<TrialBalance>(`/reports/trial-balance?asOf=${today}`);
  const sheet = useLoad<{ isBalanced: boolean }>(`/reports/balance-sheet?asOf=${today}`);
  const { query, picker } = usePeriod('MONTH');
  const entries = useLoad<Entry[]>(query && `/accounting/journals?${query}`);
  const all = trial.data?.accounts ?? [];
  const used = all.filter((a) => a.debitBalancePaise || a.creditBalancePaise);
  const nameOf = new Map(all.map((a) => [a.accountId, a.name]));

  return (
    <Page title="For your CA">
      <div className="grid gap-4">
        {!trial.data || !sheet.data ? (
          <Loading error={trial.error || sheet.error} onRetry={() => { trial.reload(); sheet.reload(); }} />
        ) : trial.data.isBalanced && sheet.data.isBalanced ? (
          <Notice look="good">The accounts balance: total debit equals total credit.</Notice>
        ) : (
          <Notice look="problem">The accounts do not balance. Please tell your CA before using these figures.</Notice>
        )}

        {trial.data && (
          <Card title={`Trial balance on ${showDate(today)}`}>
            {used.length === 0 ? (
              <Nothing>Nothing has been entered yet.</Nothing>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table aria-label="Trial balance" className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-linesoft"><th className={head}>Account</th><th className={`${head} text-right`}>Debit</th><th className={`${head} text-right`}>Credit</th></tr>
                  </thead>
                  <tbody className="divide-y divide-linesoft">
                    {used.map((a) => (
                      <tr key={a.accountId}>
                        <td className={cell}>{a.name} <span className="text-[13px] text-muted">{a.code}</span></td>
                        <td className={figure}>{amount(a.debitBalancePaise)}</td>
                        <td className={figure}>{amount(a.creditBalancePaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line font-semibold">
                      <th scope="row" className={cell}>Total</th>
                      <td className={figure}>{money(used.reduce((t, a) => t + a.debitBalancePaise, 0))}</td>
                      <td className={figure}>{money(used.reduce((t, a) => t + a.creditBalancePaise, 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        )}

        <h2 className="m-0 mt-3 text-[19px] font-semibold">Entries</h2>
        {picker}
        {query && !entries.data && <Loading error={entries.error} onRetry={entries.reload} />}
        {entries.data?.length === 0 && <Nothing>No entries on these days.</Nothing>}
        {entries.data?.map((e) => (
          <article key={e.id} aria-label={e.entryNumber} className="rounded-2xl border border-linesoft bg-surface py-3">
            <div className="flex flex-wrap justify-between gap-x-4 px-4 pb-2">
              <strong className="text-[15px] font-semibold">{e.description}</strong>
              <span className="text-[14px] text-muted">{e.entryNumber} · {showDate(e.entryDate)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sr-only"><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead>
                <tbody>
                  {e.lines.map((l) => (
                    <tr key={l.id}>
                      <td className={`${cell} py-1.5 ${l.creditPaise ? 'pl-9' : ''}`}>{nameOf.get(l.accountId) ?? '…'}</td>
                      <td className={`${figure} w-[130px] py-1.5`}>{amount(l.debitPaise)}</td>
                      <td className={`${figure} w-[130px] py-1.5`}>{amount(l.creditPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        ))}
        <p className="m-0 text-[15px] text-muted">Your CA can get everything in one Excel file from <Link href="/reports" className="focus-ring font-semibold text-lime">Reports</Link>.</p>
      </div>
    </Page>
  );
}
