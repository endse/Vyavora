import { countFiles, historyLine, type CustomerHistoryEntry } from '@vyavora/contracts';
import { ChevronRight } from 'lucide-react-native';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { PaymentRow } from './proof';
import { Btn, Loading, Nothing, Notice, Row, money, showDate, styles as ui } from './ui';
import { errorText, useShop } from './use-shop';

/** Everything between the shop and one customer, newest first, with what they owed after each line. */
export function CustomerHistory({ customerId }: { customerId: string }): ReactElement {
  const { page, go, version } = useShop();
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
  // Starts from the newest again after anything is saved.
  useEffect(() => {
    let current = true;
    void load(null, () => current);
    return () => {
      current = false;
    };
  }, [load, version]);

  return (
    <>
      <Text style={ui.heading}>History</Text>
      {!entries ? (
        <Loading error={error} onRetry={() => void load(null)} />
      ) : entries.length === 0 ? (
        <Nothing art="bill">No bills or payments for this customer yet.</Nothing>
      ) : (
        <View style={ui.list}>
          {entries.map((entry) => {
            const { title, note, balance } = historyLine(entry);
            const { saleId } = entry;
            const row = {
              title,
              sub: [showDate(entry.date), note, entry.fileCount > 0 && countFiles(entry.fileCount)].filter(Boolean).join('\n'),
              right: money(entry.amountPaise),
              rightSub: balance,
              rightWarn: entry.balancePaise > 0,
            };
            return (
              <View key={`${entry.type}-${entry.id}`}>
                {saleId ? <Row {...row} end={ChevronRight} onPress={() => go({ name: 'bill', id: saleId })} /> : <PaymentRow {...row} id={entry.id} />}
                <View style={ui.line} />
              </View>
            );
          })}
        </View>
      )}
      {entries && error !== '' && <Notice look="problem">{error}</Notice>}
      {entries && next && <Btn label={loading ? 'Loading…' : error ? 'Try again' : 'Show older'} disabled={loading} onPress={() => void load(next)} />}
    </>
  );
}
