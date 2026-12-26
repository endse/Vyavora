import Link from 'next/link';
import { ChevronRight, Paperclip } from 'lucide-react';
import { countFiles, historyLine, type CustomerHistoryEntry } from '@vyavora/contracts';
import { useCallback, useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { Btn, Loading, Nothing, Notice, money, showDate } from './ui';
import { PaymentRow } from './proof';
import { errorText, useShop } from './use-shop';

/** Everything between the shop and one customer, newest first, with what they owed after each line. */
export function CustomerHistory({ customerId }: { customerId: string }) {
  const { page } = useShop();
  const [entries, setEntries] = useState<CustomerHistoryEntry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (cursor: string | null, isCurrent: () => boolean = () => true) => {
      setLoading(true);
      setError('');
      try {
        const more = await page<CustomerHistoryEntry>(
          `/commerce/customers/${customerId}/history?limit=30${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        );
        if (!isCurrent()) return;
        setEntries((old) => (cursor && old ? [...old, ...more.items] : more.items));
        setNext(more.next);
      } catch (e) {
        if (isCurrent()) setError(errorText(e));
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [page, customerId],
  );
  useEffect(() => {
    let current = true;
    void load(null, () => current);
    return () => {
      current = false;
    };
  }, [load]);

  return (
    <section>
      <h2 className="m-0 mb-3 text-[17px] font-semibold">History</h2>
      {!entries ? (
        <Loading error={error} onRetry={() => void load(null)} />
      ) : entries.length === 0 ? (
        <Nothing art="bill">No bills or payments for this customer yet.</Nothing>
      ) : (
        <>
          <ol aria-label="History" className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
            {entries.map((entry) => (
              <li key={`${entry.type}-${entry.id}`}>
                {entry.saleId ? (
                  <Link href={`/bills/${entry.saleId}`} className="focus-ring flex items-center pr-4 hover:bg-surface2"><Entry entry={entry} /><ChevronRight aria-hidden size={18} className="shrink-0 text-faint" /></Link>
                ) : (
                  <PaymentRow id={entry.id} className="pr-4"><Entry entry={entry} /></PaymentRow>
                )}
              </li>
            ))}
          </ol>
          {error && <Notice look="problem" className="mt-3">{error}</Notice>}
          {next && (
            <Btn className="mt-3 w-full" disabled={loading} onClick={() => void load(next)}>
              {loading ? 'Loading…' : error ? 'Try again' : 'Show older'}
            </Btn>
          )}
        </>
      )}
    </section>
  );
}

function Entry({ entry }: { entry: CustomerHistoryEntry }) {
  const { title, note, balance } = historyLine(entry);
  return (
    <span className="flex min-w-0 flex-1 justify-between gap-4 py-3.5 pl-5 pr-3">
      <span className="min-w-0">
        <span className="block text-[16px] font-semibold">{title}</span>
        <span className="block text-[14px] text-muted">{[showDate(entry.date), note].filter(Boolean).join(' · ')}</span>
        {entry.fileCount > 0 && (
          <span className="mt-0.5 flex items-center gap-1 text-[14px] text-muted"><Paperclip size={14} /> {countFiles(entry.fileCount)}</span>
        )}
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-[17px] font-semibold">{money(entry.amountPaise)}</span>
        <span className={cn('block text-[14px]', entry.balancePaise > 0 ? 'text-warning' : 'text-muted')}>{balance}</span>
      </span>
    </span>
  );
}
