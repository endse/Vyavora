import { PAY_LABELS, countFiles, qtyText, searchByWords, unitLabel, type BillFileInfo, type BillPaper } from '@vyavora/contracts';
import { Plus, Printer, Share2, UserPlus } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { BillExtras } from './bill-extras';
import { fetchBillPdf, printBill, shareBill } from './bill-pdf';
import { ChooseCustomer } from './customer-picker';
import { BillFiles } from './files';
import { PaperWaiting } from './paper-bills';
import { keepPaper, savedPaper } from './prefs';
import { ShowAccounts } from './proof';
import { Tick } from './touches';
import { Btn, Card, Choices, Header, Loading, Nothing, Notice, Page, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { isWaiting, useUploads } from './uploads';
import { errorText, useLoad, useShop } from './use-shop';

export interface BillSummary {
  id: string;
  invoiceNumber: string;
  /** The name printed on the bill. */
  buyerName?: string | null;
  /** The customer whose account the bill is in; may be added after the sale. */
  customerName?: string | null;
  saleDate: string;
  totalPaise: number;
  creditPaise: number;
}

const nameOn = (bill: Pick<BillSummary, 'buyerName' | 'customerName'>): string => bill.customerName ?? bill.buyerName ?? 'Walk-in customer';

export function BillRow({ bill, show = money }: { bill: BillSummary; /** Writes an amount; Today can hide them. */ show?: (paise: number) => string }): ReactElement {
  const { go } = useShop();
  const waiting = useUploads(bill.id).filter(isWaiting).length;
  return (
    <Row
      title={nameOn(bill)}
      sub={`${bill.invoiceNumber}\n${showDate(bill.saleDate)}`}
      warn={waiting > 0 ? `${countFiles(waiting)} waiting to be sent` : undefined}
      right={show(bill.totalPaise)}
      rightSub={bill.creditPaise > 0 ? `${show(bill.creditPaise)} on credit` : undefined}
      rightWarn
      onPress={() => go({ name: 'bill', id: bill.id })}
    />
  );
}

export function BillsScreen(): ReactElement {
  const { go } = useShop();
  const { data, error, reload } = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const [query, setQuery] = useState('');
  const found = searchByWords(data?.sales ?? [], query, (b) => `${nameOn(b)} ${b.invoiceNumber} ${showDate(b.saleDate)}`, 200);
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
        ListHeaderComponent={<PaperWaiting style={styles.paper} />}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) => <BillRow bill={item} />}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={false}
        onRefresh={reload}
        ListEmptyComponent={data ? <Nothing art={query ? 'search' : 'bill'}>{query ? 'No bill matches this search.' : 'No bills yet.'}</Nothing> : <Loading error={error} onRetry={reload} />}
      />
    </View>
  );
}

interface BillDetail extends BillSummary {
  customerId: string | null;
  canChangeCustomer: boolean;
  attachments: BillFileInfo[];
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
      {justSaved && (
        <Notice look="good">
          <View style={styles.saved}><Tick color={palette.green} size={26} /><Text style={[ui.noticeText, { color: palette.green }]}>Bill saved.</Text></View>
        </Notice>
      )}
      {justSaved && <PaperWaiting />}
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <BillFile id={id} number={bill.invoiceNumber} />
          <Card>
            <View>
              <Text style={ui.heading}>{nameOn(bill)}</Text>
              {bill.buyerGstin && <Text style={ui.muted}>GSTIN {bill.buyerGstin}</Text>}
              {bill.buyerAddress && <Text style={ui.muted}>{bill.buyerAddress}</Text>}
              <Text style={ui.muted}>{showDate(bill.saleDate)}</Text>
            </View>
            {bill.canChangeCustomer && <BillCustomer bill={bill} />}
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
          <BillFiles of={{ owner: id, to: 'SALE' }} saved={bill.attachments} />
          <BillExtras id={id} note={bill.description} canReturn={bill.lines.some((l) => Number(l.returnedBaseQty) < Number(l.quantity))} />
          <ShowAccounts of="sale" id={id} />
        </>
      )}
    </Page>
  );
}

/** Names the customer of a walk-in bill after the sale, or corrects that. */
function BillCustomer({ bill }: { bill: BillDetail }): ReactElement {
  const { api, changed, toast } = useShop();
  const [choosing, setChoosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const label = bill.customerId ? 'Change customer' : 'Add customer';
  const save = async (customerId: string, name: string) => {
    setSaving(true);
    setError('');
    try {
      await api(`/commerce/sales/${bill.id}/customer`, { method: 'POST', body: { customerId } });
      setChoosing(false);
      toast(`Bill added to ${name}`);
      changed();
    } catch (e) {
      setError(`The customer was not saved. ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      {bill.customerId && <Text style={ui.rowSub}>Added after the sale, so the printed bill says {bill.buyerName ?? 'walk-in customer'}.</Text>}
      <Btn label={label} icon={UserPlus} onPress={() => { setError(''); setChoosing(true); }} />
      {choosing && <ChooseCustomer title={label} busy={saving} error={error} onPick={(c) => void save(c.id, c.displayName)} onClose={() => setChoosing(false)} />}
    </>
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
    paper: { marginBottom: 12 },
    saved: { flexDirection: 'row', alignItems: 'center', gap: 10 },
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
