import Link from 'next/link';
import { CalendarClock, FileText, IndianRupee, MessageCircleQuestion, Phone, QrCode, Send } from 'lucide-react';
import { COLLECT_GROUPS, COLLECT_GROUP_LABELS, REMINDER_FAILED, collectNote, partyLine, type CollectList, type CollectRow } from '@vyavora/contracts';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { PromiseWindow } from './promise';
import { SendWindow } from './reminders';
import { Btn, LinkBtn, Loading, Nothing, Page, money } from './ui';
import { useLoad } from './use-shop';

/** The most the server takes at a time. */
const MOST = 100;

/** Everyone who owes money, those to ask today first. */
export function CollectPage() {
  const { data, error, reload } = useLoad<CollectList>('/commerce/books/collect');
  const [promising, setPromising] = useState<CollectRow | null>(null);
  const [reminding, setReminding] = useState(false);
  // Those to ask today. Others can be reminded from their own page.
  const toRemind = (data?.rows ?? []).filter((r) => r.group === 'LATE' || r.group === 'TODAY').map((r) => r.customerId).slice(0, MOST);
  return (
    <Page title="Collect dues" actions={
        <>
          {toRemind.length > 0 && <Btn look="primary" onClick={() => setReminding(true)}><Send size={18} /> Send reminders</Btn>}
          <LinkBtn href="/answers"><MessageCircleQuestion size={18} /> Answers</LinkBtn>
          <LinkBtn href="/payments/requests"><QrCode size={18} /> QR payments</LinkBtn>
        </>
      }
    >
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.rows.length === 0 ? (
        <Nothing art="done">No customer owes you anything.</Nothing>
      ) : (
        <>
          <p className="-mt-3 mb-5 text-[16px] text-muted">
            <span data-testid="collect-total" className="font-semibold text-ink">{money(data.totalPaise)}</span> owed in all.{' '}
            {data.toCollectCount === 0 ? 'Nobody to ask today.' : `${data.toCollectCount} ${data.toCollectCount === 1 ? 'customer' : 'customers'} to ask today.`}
          </p>
          {COLLECT_GROUPS.map((group) => {
            const rows = data.rows.filter((r) => r.group === group);
            return (
              rows.length > 0 && (
                <section key={group} aria-labelledby={`collect-${group}`} className="mb-6">
                  <h2 id={`collect-${group}`} className="m-0 mb-2.5 text-[17px] font-semibold">{COLLECT_GROUP_LABELS[group]}</h2>
                  <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
                    {rows.map((row) => <Row key={row.customerId} row={row} onPromise={() => setPromising(row)} />)}
                  </ul>
                </section>
              )
            );
          })}
        </>
      )}
      {reminding && <SendWindow customerIds={toRemind} onClose={() => setReminding(false)} onSent={reload} />}
      {promising && (
        <PromiseWindow
          customerId={promising.customerId}
          name={promising.name}
          owedPaise={promising.duePaise}
          promise={promising.promise?.state === 'KEPT' ? null : promising.promise}
          onClose={() => setPromising(null)}
          onSaved={() => {
            setPromising(null);
            reload();
          }}
        />
      )}
    </Page>
  );
}

function Row({ row, onPromise }: { row: CollectRow; onPromise: () => void }) {
  const call = 'focus-ring inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold hover:bg-surface2';
  return (
    <li aria-label={row.name} className="px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href={`/customers/${row.customerId}`} className="focus-ring block truncate rounded text-[17px] font-semibold hover:text-lime">{row.name}</Link>
          <p className="m-0 text-[14px] text-muted">{partyLine(row)}</p>
          <p className={cn('m-0 text-[15px] font-medium', row.group === 'LATE' ? 'text-warning' : 'text-muted')}>{collectNote(row)}</p>
          {row.reminderFailed && <p className="m-0 text-[15px] font-medium text-warning">{REMINDER_FAILED}</p>}
          {row.promise?.note && row.promise.state !== 'KEPT' && <p className="m-0 text-[14px] text-muted">{row.promise.note}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="m-0 text-[19px] font-bold">{money(row.duePaise)}</p>
          {row.latePaise > 0 && row.latePaise < row.duePaise && <p className="m-0 text-[14px] text-warning">{money(row.latePaise)} late</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {row.phone && <a href={`tel:${row.phone}`} className={call}><Phone size={18} /> Call</a>}
        <LinkBtn href={`/payments/receive/${row.customerId}`}><IndianRupee size={18} /> Receive payment</LinkBtn>
        <Btn onClick={onPromise}><CalendarClock size={18} /> {row.promise && row.promise.state !== 'KEPT' ? 'Change date' : 'Set a date'}</Btn>
        <LinkBtn href={`/customers/${row.customerId}/statement`} look="quiet"><FileText size={18} /> Statement</LinkBtn>
      </div>
    </li>
  );
}
