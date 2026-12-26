import { ACCOUNTS_NOTE, accountsPath, entryTitle, type AccountEntry, type Accounted } from '@vyavora/contracts';
import { BookOpenText, ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Btn, Loading, money, showDate } from './ui';
import { useLoad } from './use-shop';

const cell = 'px-2 py-1.5 text-[15px] sm:px-3';
const figure = `${cell} w-[78px] sm:w-[104px] whitespace-nowrap text-right tabular-nums`;
const amount = (paise: number) => (paise ? money(paise) : '');

/** One entry in the accounts, as a CA writes it. */
export function EntryCard({ title, number, date, lines, total }: { title: string; number: string; date: string; lines: AccountEntry['lines']; /** Adds the headings and the total. */ total?: boolean }) {
  const head = 'pb-1 text-[13px] font-medium text-muted';
  return (
    <article aria-label={number} className="rounded-2xl border border-linesoft bg-surface py-3">
      <div className="flex flex-wrap justify-between gap-x-4 px-2 pb-2 sm:px-3">
        <strong className="text-[15px] font-semibold">{title}</strong>
        <span className="text-[14px] text-muted">{number} · {showDate(date)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className={total ? undefined : 'sr-only'}>
            <tr><th className={cn(cell, head)}>Account</th><th className={cn(figure, head)}>Debit</th><th className={cn(figure, head)}>Credit</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td className={cn(cell, l.creditPaise > 0 && 'pl-5 sm:pl-7')}>{l.account}</td>
                <td className={figure}>{amount(l.debitPaise)}</td>
                <td className={figure}>{amount(l.creditPaise)}</td>
              </tr>
            ))}
          </tbody>
          {total && (
            <tfoot>
              <tr className="border-t border-linesoft font-semibold">
                <th scope="row" className={cell}>Total</th>
                <td className={figure}>{money(lines.reduce((t, l) => t + l.debitPaise, 0))}</td>
                <td className={figure}>{money(lines.reduce((t, l) => t + l.creditPaise, 0))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </article>
  );
}

/** The entries behind one bill, purchase or payment. Loaded when opened. */
function Entries({ of, id }: { of: Accounted; id: string }) {
  const { data, error, reload } = useLoad<AccountEntry[]>(accountsPath(of, id));
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <div className="grid grid-cols-1 gap-3">
      {data.map((e) => <EntryCard key={e.id} title={entryTitle(e)} number={e.entryNumber} date={e.entryDate} lines={e.lines} total />)}
      <p className="m-0 text-[14px] text-muted">{data.length > 0 ? ACCOUNTS_NOTE : 'Nothing was written in the accounts for this.'}</p>
    </div>
  );
}

export function ShowAccounts({ of, id }: { of: Accounted; id: string }) {
  const [open, setOpen] = useState(false);
  const box = useId();
  return (
    <section>
      <Btn aria-expanded={open} aria-controls={open ? box : undefined} onClick={() => setOpen(!open)}><BookOpenText size={19} /> {open ? 'Hide accounts' : 'Show accounts'}</Btn>
      {open && <div id={box} className="mt-3"><Entries of={of} id={id} /></div>}
    </section>
  );
}

/** A payment in a list. It has no page of its own, so its accounts open beneath it. */
export function PaymentRow({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useId();
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={open ? box : undefined} title={open ? 'Hide accounts' : 'Show accounts'} onClick={() => setOpen(!open)} className={cn('focus-ring flex w-full items-center text-left hover:bg-surface2', className)}>
        <span className="min-w-0 flex-1">{children}</span>
        <ChevronDown aria-hidden size={18} className={cn('shrink-0 text-faint transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div id={box} className="bg-surface2 p-3"><Entries of="payment" id={id} /></div>}
    </>
  );
}
