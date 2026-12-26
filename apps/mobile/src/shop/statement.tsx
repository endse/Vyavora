import { customerNumberText, partyLine, type Statement } from '@vyavora/contracts';
import type { ReactElement } from 'react';
import { Text, View } from 'react-native';
import { fetchStatement } from './bill-pdf';
import type { PartyKind } from './parties';
import { PdfButtons } from './pdf-buttons';
import { usePeriod } from './period';
import { Card, Loading, Page, Row, money, showDate, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

const balance = (paise: number) => (paise < 0 ? `${money(-paise)} ahead` : `${money(paise)} due`);

/** Every bill and payment between two dates, with what was owed after each, to print or send. */
export function StatementScreen({ kind, id }: { kind: PartyKind; id: string }): ReactElement {
  const { back } = useShop();
  const { range, query, picker } = usePeriod('MONTH');
  const { data, error, reload } = useLoad<Statement>(query && `/commerce/${kind}s/${id}/statement?${query}`);
  const isCustomer = kind === 'customer';
  const label = data && data.closingPaise < 0 ? (isCustomer ? 'Paid you extra' : 'You paid extra') : isCustomer ? 'Owes you' : 'You owe';
  return (
    <Page title="Statement" onBack={back}>
      {data && (
        <View>
          <Text style={ui.heading}>{data.name}</Text>
          <Text style={ui.muted}>{partyLine(data)}</Text>
        </View>
      )}
      {picker}
      {!query ? null : !data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Card title={`${label} on ${showDate(data.to)}`}>
            <Text testID="statement-balance" style={ui.figure}>{money(Math.abs(data.closingPaise))}</Text>
            <PdfButtons
              what="statement"
              fetch={(baseUrl, paper) => fetchStatement(baseUrl, kind, id, range, data.customerNumber === null ? data.name : customerNumberText(data.customerNumber), paper)}
            />
          </Card>
          <View style={ui.list}>
            <Row title="Owed before this" sub={showDate(data.from)} right={balance(data.openingPaise)} />
            {data.lines.map((line, i) => (
              <View key={i}>
                <View style={ui.line} />
                <Row
                  title={line.title}
                  sub={[showDate(line.date), line.note].filter(Boolean).join(' · ')}
                  right={line.takenPaise > 0 ? `− ${money(line.takenPaise)}` : `+ ${money(line.addedPaise)}`}
                  rightSub={balance(line.balancePaise)}
                />
              </View>
            ))}
          </View>
        </>
      )}
    </Page>
  );
}
