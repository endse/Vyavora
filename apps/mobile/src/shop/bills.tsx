import { PAY_LABELS, qtyText, searchByWords, unitLabel, type BillPaper } from '@vyavora/contracts';
import { Plus, Printer, Share2 } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { BillExtras } from './bill-extras';
import { fetchBillPdf, printBill, shareBill } from './bill-pdf';
import { keepPaper, savedPaper } from './prefs';
import { Btn, Card, Choices, Header, Loading, Nothing, Notice, Page, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

export interface BillSummary {
  id: string;
  invoiceNumber: string;
  buyerName?: string | null;
  saleDate: string;
  totalPaise: number;
  creditPaise: number;
}

export function BillRow({ bill }: { bill: BillSummary }): ReactElement {
  const { go } = useShop();
  return (
    <Row
      title={bill.buyerName ?? 'Walk-in customer'}
      sub={`${bill.invoiceNumber}\n${showDate(bill.saleDate)}`}
      right={money(bill.totalPaise)}
      rightSub={bill.creditPaise > 0 ? `${money(bill.creditPaise)} on credit` : undefined}
      rightWarn
      onPress={() => go({ name: 'bill', id: bill.id })}
    />
  );
}

export function BillsScreen(): ReactElement {
  const { go } = useShop();
  const { data, error, reload } = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const [query, setQuery] = useState('');
  const found = searchByWords(data?.sales ?? [], query, (b) => `${b.buyerName ?? 'walk-in customer'} ${b.invoiceNumber} ${showDate(b.saleDate)}`, 200);
  return (
    <View style={ui.page}>
      <Header title="Bills">
        <Btn label="New bill" icon={Plus} look="primary" style={styles.headBtn} onPress={() => go({ name: 'new-bill' })} />
      </Header>
      <View style={styles.searchWrap}>
        <SearchBox label="Search customer, number or date" value={query} onChange={setQuery} />
      </View>
      <FlatList
        data={found}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) => <BillRow bill={item} />}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={false}
        onRefresh={reload}
        ListEmptyComponent={data ? <Nothing>{query ? 'No bill matches this search.' : 'No bills yet.'}</Nothing> : <Loading error={error} onRetry={reload} />}
      />
    </View>
  );
}

interface BillDetail extends BillSummary {
  buyerGstin: string | null;
  buyerAddress: string | null;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  description: string | null;
  lines: Array<{ id: string; description: string; hsnSac: string | null; unitCode: string; quantity: string; returnedBaseQty: string; taxRatePercent: string; unitPricePaise: number; lineTotalPaise: number }>;
  tenders: Array<{ id: string; tenderType: keyof typeof PAY_LABELS; amountPaise: number }>;
  returns: Array<{ id: string; creditNoteNumber: string; returnDate: string; totalPaise: number }>;
}

export function BillScreen({ id, justSaved }: { id: string; justSaved: boolean }): ReactElement {
  const { back, replace } = useShop();
  const { data: bill, error, reload } = useLoad<BillDetail>(`/commerce/sales/${id}`);
  return (
    <Page
      title={bill ? bill.invoiceNumber : 'Bill'}
      onBack={back}
      footer={justSaved && (
        <View style={styles.footer}>
          <Btn label="New bill" icon={Plus} look="primary" big onPress={() => replace({ name: 'new-bill' })} />
        </View>
      )}
    >
      {justSaved && <Notice look="good">Bill saved.</Notice>}
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <BillFile id={id} number={bill.invoiceNumber} />
          <Card>
            <View>
              <Text style={ui.heading}>{bill.buyerName ?? 'Walk-in customer'}</Text>
              {bill.buyerGstin && <Text style={ui.muted}>GSTIN {bill.buyerGstin}</Text>}
              {bill.buyerAddress && <Text style={ui.muted}>{bill.buyerAddress}</Text>}
              <Text style={ui.muted}>{showDate(bill.saleDate)}</Text>
            </View>
            {bill.lines.map((line) => (
              <View key={line.id} style={styles.line}>
                <View style={ui.fill}>
                  <Text style={ui.rowTitle}>{line.description}</Text>
                  <Text style={ui.rowSub}>
                    {qtyText(line.quantity)} {unitLabel(line.unitCode)} × {money(line.unitPricePaise)} · GST {qtyText(line.taxRatePercent)}%
                  </Text>
                </View>
                <Text style={ui.rowTitle}>{money(line.lineTotalPaise)}</Text>
              </View>
            ))}
            <View style={styles.sums}>
              <Sum label="Before GST" paise={bill.subtotalPaise} />
              {bill.igstPaise > 0 ? (
                <Sum label="IGST" paise={bill.igstPaise} />
              ) : (
                <>
                  <Sum label="CGST" paise={bill.cgstPaise} />
                  <Sum label="SGST" paise={bill.sgstPaise} />
                </>
              )}
              <Sum label="Total" paise={bill.totalPaise} strong />
              {bill.tenders.map((t) => (
                <Sum key={t.id} label={t.tenderType === 'CREDIT' ? 'To be paid later' : `Paid by ${PAY_LABELS[t.tenderType]}`} paise={t.amountPaise} />
              ))}
              {bill.returns.map((r) => (
                <Sum key={r.id} label={`Returned ${showDate(r.returnDate)} (${r.creditNoteNumber})`} paise={-r.totalPaise} />
              ))}
            </View>
          </Card>
          <BillExtras id={id} note={bill.description} canReturn={bill.lines.some((l) => Number(l.returnedBaseQty) < Number(l.quantity))} />
        </>
      )}
    </Page>
  );
}

const Sum = ({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) => (
  <View accessible style={styles.sum}>
    <Text style={strong ? styles.total : [ui.muted, ui.fill]}>{label}</Text>
    <Text style={strong ? styles.total : styles.sumText}>{money(paise)}</Text>
  </View>
);

/** Shares or prints the bill the server drew. */
function BillFile({ id, number }: { id: string; number: string }): ReactElement {
  const { apiBaseUrl } = useShop();
  const [paper, setPaper] = useState<BillPaper>(savedPaper);
  const [busy, setBusy] = useState<'share' | 'print' | null>(null);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [paper]);

  const send = async (how: 'share' | 'print') => {
    setBusy(how);
    setError('');
    try {
      const uri = await fetchBillPdf(apiBaseUrl, id, number, paper);
      await (how === 'share' ? shareBill(uri) : printBill(uri));
    } catch (e) {
      setError(`This did not work. ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.file}>
      <View style={styles.fileRow}>
        <Btn label={busy === 'share' ? 'Opening…' : 'Share'} icon={Share2} look="primary" big disabled={busy !== null} style={ui.fill} onPress={() => void send('share')} />
        <Btn label={busy === 'print' ? 'Opening…' : 'Print'} icon={Printer} big disabled={busy !== null} style={ui.fill} onPress={() => void send('print')} />
      </View>
      <View style={styles.fileRow}>
        <Text style={ui.muted}>Paper</Text>
        <Choices
          label="Paper size"
          value={paper}
          options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }]}
          onChange={(next) => {
            setPaper(next);
            keepPaper(next);
          }}
        />
      </View>
      {error !== '' && <Notice look="problem">{error}</Notice>}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    headBtn: { marginRight: 10 },
    searchWrap: { paddingHorizontal: 16, paddingBottom: 12 },
    list: { paddingHorizontal: 16, paddingBottom: 24 },
    footer: { padding: 12, backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.lineSoft },
    line: { flexDirection: 'row', gap: 12, paddingTop: 12, borderTopWidth: 1, borderColor: palette.lineSoft },
    sums: { gap: 6, paddingTop: 12, borderTopWidth: 1, borderColor: palette.lineSoft },
    sum: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    sumText: { color: palette.text, fontSize: 15 },
    total: { color: palette.text, fontSize: 20, fontWeight: '700' },
    file: { gap: 10 },
    fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  }),
);
