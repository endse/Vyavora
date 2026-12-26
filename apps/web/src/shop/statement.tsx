import { partyLine, type Statement } from '@vyavora/contracts';
import type { PartyKind } from './parties';
import { PdfFile } from './pdf-file';
import { usePeriod } from './period';
import { Loading, Page, money, showDate } from './ui';
import { useLoad } from './use-shop';

const balance = (paise: number) => (paise < 0 ? `${money(-paise)} ahead` : money(paise));

/** Every bill and payment between two dates, with what was owed after each, to print or send. */
export function StatementPage({ kind, id }: { kind: PartyKind; id: string }) {
  const { query, picker } = usePeriod('MONTH');
  const path = `/commerce/${kind}s/${id}/statement`;
  const { data, error, reload } = useLoad<Statement>(query && `${path}?${query}`);
  const isCustomer = kind === 'customer';
  const extra = (data?.closingPaise ?? 0) < 0;
  const closing = isCustomer ? (extra ? 'Paid you extra' : 'Owes you') : extra ? 'You paid extra' : 'You owe';
  return (
    <Page title={data ? `Statement: ${data.name}` : 'Statement'} back={{ href: `/${kind}s/${id}`, label: isCustomer ? 'Customer' : 'Supplier' }}>
      <div className="grid gap-4">
        {picker}
        {!query ? null : !data ? (
          <Loading error={error} onRetry={reload} />
        ) : (
          <>
            <div>
              <p className="m-0 text-[15px] text-muted">{partyLine(data)}</p>
              <p className="m-0 mt-1 text-[19px] font-bold">{closing} on {showDate(data.to)}: <span data-testid="statement-balance">{money(Math.abs(data.closingPaise))}</span></p>
            </div>
            <PdfFile path={`${path}.pdf?${query}`} name={`Statement ${data.name} ${data.from} to ${data.to}`} what="statement" />
            <div className="overflow-x-auto rounded-2xl border border-linesoft bg-surface">
              <table className="w-full min-w-[560px] border-collapse text-[15px] [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3">
                <thead>
                  <tr className="border-b border-line text-left text-[14px] text-muted">
                    <th scope="col">Date</th>
                    <th scope="col">What</th>
                    <th scope="col" className="text-right">{isCustomer ? 'Bills' : 'Their bills'}</th>
                    <th scope="col" className="text-right">{isCustomer ? 'Paid or returned' : 'You paid or returned'}</th>
                    <th scope="col" className="text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linesoft">
                  <tr>
                    <td className="whitespace-nowrap">{showDate(data.from)}</td>
                    <td colSpan={3} className="text-muted">Owed before this</td>
                    <td className="text-right font-semibold">{balance(data.openingPaise)}</td>
                  </tr>
                  {data.lines.map((line, i) => (
                    <tr key={i}>
                      <td className="whitespace-nowrap">{showDate(line.date)}</td>
                      <td>{line.title}{line.note && <span className="block text-[14px] text-muted">{line.note}</span>}</td>
                      <td className="text-right">{line.addedPaise > 0 && money(line.addedPaise)}</td>
                      <td className="text-right">{line.takenPaise > 0 && money(line.takenPaise)}</td>
                      <td className="text-right font-semibold">{balance(line.balancePaise)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line text-[17px] font-bold">
                    <td colSpan={4}>{closing} on {showDate(data.to)}</td>
                    <td className="text-right">{money(Math.abs(data.closingPaise))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>
    </Page>
  );
}
