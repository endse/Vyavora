import { qtyText, searchByWords, shopItems, unitLabel, type PurchaseDetail, type PurchaseOverview, type ShopProduct } from '@vyavora/contracts';
import { PackageCheck, Plus, RotateCcw, Truck, WalletCards } from 'lucide-react-native';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Field } from '../components/form';
import { palette, themed } from '../theme';
import { Sum, failureText } from './pickers';
import { PaymentRow, ShowAccounts } from './proof';
import { Btn, Card, Loading, Nothing, Notice, Page, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

const Lines = ({ children }: { children: ReactNode[] }): ReactElement => (
  <View style={ui.list}>
    {children.map((child, i) => (
      <View key={i}>
        {i > 0 && <View style={ui.line} />}
        {child}
      </View>
    ))}
  </View>
);

export function PurchasesScreen(): ReactElement {
  const { go, back } = useShop();
  const { data, error, reload } = useLoad<PurchaseOverview>('/commerce/purchases');
  const [query, setQuery] = useState('');
  const bills = searchByWords(data?.bills ?? [], query, (b) => `${b.supplierName} ${b.supplierInvoiceNumber} ${b.billNumber} ${showDate(b.billDate)}`, 100);
  return (
    <Page title="Purchases" onBack={back}>
      <Btn label="Add purchase" icon={Plus} look="primary" big onPress={() => go({ name: 'new-purchase', kind: 'BILL' })} />
      <Btn label="Goods came without a bill" icon={PackageCheck} onPress={() => go({ name: 'new-purchase', kind: 'GOODS' })} />
      <View style={styles.pair}>
        <Btn label="Order goods" icon={Truck} style={ui.fill} onPress={() => go({ name: 'new-purchase', kind: 'ORDER' })} />
        <Btn label="Pay supplier" icon={WalletCards} style={ui.fill} onPress={() => go({ name: 'payment', kind: 'supplier' })} />
      </View>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          {data.waitingForBill.length > 0 && (
            <>
              <Text style={ui.heading}>Goods waiting for their bill</Text>
              <Lines>
                {data.waitingForBill.map((g) => (
                  <Row key={g.id} title={g.supplierName} sub={`Came ${showDate(g.receiptDate)}`} right={money(g.costPaise)} rightSub="Add their bill" onPress={() => go({ name: 'new-purchase', kind: 'BILL', grnId: g.id })} />
                ))}
              </Lines>
            </>
          )}
          {data.orders.length > 0 && (
            <>
              <Text style={ui.heading}>Orders not complete</Text>
              <Lines>
                {data.orders.map((o) => (
                  <Row key={o.id} title={o.supplierName} sub={`${o.poNumber}\n${showDate(o.orderDate)}`} rightSub={o.status === 'OPEN' ? 'Nothing came yet' : 'Part has come'} onPress={() => go({ name: 'order', id: o.id })} />
                ))}
              </Lines>
            </>
          )}
          <Text style={ui.heading}>Supplier bills</Text>
          <SearchBox label="Search supplier, number or date" value={query} onChange={setQuery} />
          {bills.length === 0 ? (
            <Nothing art={query ? 'search' : 'truck'}>{query ? 'No bill matches this search.' : 'No purchases yet.'}</Nothing>
          ) : (
            <Lines>
              {bills.map((b) => (
                <Row
                  key={b.id}
                  title={b.supplierName}
                  sub={`${b.supplierInvoiceNumber}\n${showDate(b.billDate)}`}
                  right={money(b.totalPaise)}
                  rightSub={b.duePaise > 0 ? `${money(b.duePaise)} to pay` : 'Paid'}
                  rightWarn={b.duePaise > 0}
                  onPress={() => go({ name: 'purchase', id: b.id })}
                />
              ))}
            </Lines>
          )}
        </>
      )}
    </Page>
  );
}

const SETTLED: Record<string, string> = { PAYMENT: 'Paid', DEBIT_NOTE: 'Goods sent back' };

export function PurchaseScreen({ id }: { id: string }): ReactElement {
  const { go, back } = useShop();
  const { data: bill, error, reload } = useLoad<PurchaseDetail>(`/commerce/purchases/${id}`);
  return (
    <Page title={bill ? `Bill ${bill.supplierInvoiceNumber}` : 'Purchase'} onBack={back}>
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <View style={styles.pair}>
            {bill.lines.some((l) => Number(l.quantity) > Number(l.returnedQty)) && (
              <Btn label="Send items back" icon={RotateCcw} style={ui.fill} onPress={() => go({ name: 'purchase-return', id })} />
            )}
            {bill.duePaise > 0 && <Btn label="Pay supplier" look="primary" style={ui.fill} onPress={() => go({ name: 'payment', kind: 'supplier', partyId: bill.supplier.id })} />}
          </View>
          <Card>
            <View>
              <Text style={ui.heading}>{bill.supplier.displayName}</Text>
              <Text style={ui.muted}>{bill.supplier.gstin ? `GSTIN ${bill.supplier.gstin}` : 'No GST number, so no GST is claimed'}</Text>
              <Text style={ui.muted}>{showDate(bill.billDate)}{bill.duePaise > 0 && bill.dueDate ? ` · Pay by ${showDate(bill.dueDate)}` : ''}</Text>
            </View>
            {bill.lines.length === 0 && <Text style={ui.muted}>This bill was entered without its items.</Text>}
            {bill.lines.map((l) => (
              <View key={l.id} style={styles.line}>
                <View style={ui.fill}>
                  <Text style={ui.rowTitle}>{l.description}</Text>
                  <Text style={ui.rowSub}>{qtyText(l.quantity)} {unitLabel(l.unitCode)} × {money(l.pricePaise)}{l.priceIncludesTax ? ' with GST' : ''} · GST {qtyText(l.taxRatePercent)}%</Text>
                  {Number(l.returnedQty) > 0 && <Text style={[ui.rowSub, { color: palette.amber }]}>{qtyText(l.returnedQty)} {unitLabel(l.unitCode)} sent back</Text>}
                </View>
                <Text style={ui.rowTitle}>{money(l.totalPaise)}</Text>
              </View>
            ))}
            <View style={styles.sums}>
              <Sum label="Before GST" paise={bill.subtotalPaise} />
              {bill.igstPaise > 0 && <Sum label="IGST" paise={bill.igstPaise} />}
              {bill.cgstPaise > 0 && <Sum label="CGST" paise={bill.cgstPaise} />}
              {bill.sgstPaise > 0 && <Sum label="SGST" paise={bill.sgstPaise} />}
              {bill.roundOffPaise !== 0 && <Sum label="Rounding" paise={bill.roundOffPaise} />}
              <Sum label="Total" paise={bill.totalPaise} strong />
              {bill.settlements.map((s, i) => <Sum key={i} label={`${SETTLED[s.type] ?? s.type} ${showDate(s.date)} (${s.number})`} paise={-s.amountPaise} />)}
              <Sum label={bill.duePaise > 0 ? 'Still to pay' : 'Fully settled'} paise={bill.duePaise} strong />
            </View>
            {bill.returns.map((r) => <Text key={r.id} style={ui.muted}>Sent back {showDate(r.returnDate)}: {money(r.totalPaise)}, {r.reason}</Text>)}
          </Card>
          <ShowAccounts of="purchase" id={id} />
        </>
      )}
    </Page>
  );
}

interface Order {
  id: string; poNumber: string; supplierId: string; orderDate: string; status: string; expectedTotalPaise: number;
  lines: Array<{ id: string; variantId: string; orderedQty: string; receivedQty: string }>;
}
const ORDER_STATUS: Record<string, string> = {
  OPEN: 'Nothing came yet', PARTIALLY_RECEIVED: 'Part has come', RECEIVED: 'Everything came', CANCELLED: 'Cancelled', CLOSED: 'Closed',
};

export function OrderScreen({ id }: { id: string }): ReactElement {
  const { api, go, back, toast, changed } = useShop();
  const { data: order, error, reload } = useLoad<Order>(`/commerce/purchase-orders/${id}`);
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const suppliers = useLoad<{ suppliers: Array<{ id: string; displayName: string }> }>('/commerce/suppliers');
  const items = useMemo(() => new Map(shopItems(products.data?.products ?? []).map((i) => [i.variantId, i])), [products.data]);
  const [ending, setEnding] = useState(false);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const going = order?.status === 'OPEN' || order?.status === 'PARTIALLY_RECEIVED';
  const end = async () => {
    if (reason.trim().length < 3) return setProblem('Write the reason.');
    try {
      await api(`/commerce/purchase-orders/${id}/${order!.status === 'OPEN' ? 'cancel' : 'close'}`, { method: 'POST', body: { reason: reason.trim() } });
      toast('Order ended');
      changed();
      back();
    } catch (e) {
      setProblem(failureText(e));
    }
  };
  return (
    <Page title={order ? order.poNumber : 'Order'} onBack={back}>
      {!order ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          {going && (
            <>
              <Btn label="Goods came with a bill" look="primary" big onPress={() => go({ name: 'new-purchase', kind: 'BILL', poId: id })} />
              <Btn label="Goods came, bill later" onPress={() => go({ name: 'new-purchase', kind: 'GOODS', poId: id })} />
            </>
          )}
          <Card>
            <View>
              <Text style={ui.heading}>{suppliers.data?.suppliers.find((s) => s.id === order.supplierId)?.displayName ?? ''}</Text>
              <Text style={ui.muted}>{showDate(order.orderDate)} · {ORDER_STATUS[order.status] ?? order.status}</Text>
            </View>
            {order.lines.map((l) => {
              const item = items.get(l.variantId);
              return (
                <View key={l.id} style={styles.line}>
                  <Text style={[ui.rowTitle, ui.fill]}>{item?.name ?? 'Item'}</Text>
                  <Text style={ui.muted}>{qtyText(l.receivedQty)} of {qtyText(l.orderedQty)} {unitLabel(item?.unitCode)} came</Text>
                </View>
              );
            })}
            <Text style={ui.muted}>About {money(order.expectedTotalPaise)} before GST</Text>
          </Card>
          {going && !ending && <Btn label={order.status === 'OPEN' ? 'Cancel order' : 'Nothing more will come'} look="danger" onPress={() => setEnding(true)} />}
          {ending && (
            <Card>
              <Field label="Reason" autoFocus maxLength={500} value={reason} onChangeText={(t) => { setReason(t); setProblem(''); }} />
              {problem !== '' && <Notice look="problem">{problem}</Notice>}
              <View style={styles.pair}>
                <Btn label="End this order" look="danger" style={ui.fill} onPress={() => void end()} />
                <Btn label="Keep it" style={ui.fill} onPress={() => setEnding(false)} />
              </View>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}

/** Payments and returns on a supplier's page. */
export function SupplierPayments({ payments }: { payments: Array<{ id: string; type: string; number: string; date: string; amountPaise: number }> }): ReactElement | null {
  if (payments.length === 0) return null;
  return (
    <>
      <Text style={ui.heading}>Paid and sent back</Text>
      <Lines>
        {payments.map((p) => <PaymentRow key={p.id} id={p.id} title={SETTLED[p.type] ?? p.type} sub={`${p.number}\n${showDate(p.date)}`} right={money(p.amountPaise)} />)}
      </Lines>
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    pair: { flexDirection: 'row', gap: 10 },
    line: { flexDirection: 'row', gap: 12, paddingTop: 12, borderTopWidth: 1, borderColor: palette.lineSoft },
    sums: { gap: 6, paddingTop: 12, borderTopWidth: 1, borderColor: palette.lineSoft },
  }),
);
