import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PackageCheck, Plus, RotateCcw, Truck, WalletCards } from 'lucide-react';
import {
  qtyText, searchByWords, shopItems, unitLabel,
  type PurchaseDetail, type PurchaseOverview, type ShopProduct,
} from '@vyavora/contracts';
import { useMemo, useState } from 'react';
import { failureText } from './payments';
import { Sum } from './pickers';
import { PaymentRow, ShowAccounts } from './proof';
import { Btn, Card, Field, LinkBtn, Loading, Nothing, Notice, Page, SearchBox, money, showDate } from './ui';
import { useLoad, useShop } from './use-shop';

const list = 'm-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0';

export function PurchasesPage() {
  const { data, error, reload } = useLoad<PurchaseOverview>('/commerce/purchases');
  const [query, setQuery] = useState('');
  const bills = searchByWords(data?.bills ?? [], query, (b) => `${b.supplierName} ${b.supplierInvoiceNumber} ${b.billNumber} ${showDate(b.billDate)}`, 200);
  return (
    <Page title="Purchases" actions={<LinkBtn href="/purchases/new" look="primary"><Plus size={19} /> Add purchase</LinkBtn>}>
      <div className="mb-5 flex flex-wrap gap-2.5">
        <LinkBtn href="/purchases/new/goods"><PackageCheck size={18} /> Goods came without a bill</LinkBtn>
        <LinkBtn href="/purchases/new/order"><Truck size={18} /> Order goods</LinkBtn>
        <LinkBtn href="/payments/pay"><WalletCards size={18} /> Pay supplier</LinkBtn>
      </div>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-6">
          {data.waitingForBill.length > 0 && (
            <section>
              <h2 className="m-0 mb-3 text-[17px] font-semibold">Goods waiting for their bill</h2>
              <ul className={list}>
                {data.waitingForBill.map((g) => (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <span>
                      <span className="block text-[16px] font-semibold">{g.supplierName}</span>
                      <span className="text-[14px] text-muted">Came {showDate(g.receiptDate)} · about {money(g.costPaise)} before GST</span>
                    </span>
                    <LinkBtn href={`/purchases/new/grn/${g.id}`}>Add their bill</LinkBtn>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.orders.length > 0 && (
            <section>
              <h2 className="m-0 mb-3 text-[17px] font-semibold">Orders not complete</h2>
              <ul className={list}>
                {data.orders.map((o) => (
                  <li key={o.id}>
                    <Link href={`/purchases/order/${o.id}`} className="focus-ring flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface2">
                      <span>
                        <span className="block text-[16px] font-semibold">{o.supplierName}</span>
                        <span className="text-[14px] text-muted">{o.poNumber} · {showDate(o.orderDate)}</span>
                      </span>
                      <span className="text-[15px] text-muted">{o.status === 'OPEN' ? 'Nothing came yet' : 'Part has come'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2 className="m-0 mb-3 text-[17px] font-semibold">Supplier bills</h2>
            <SearchBox label="Search by supplier, bill number or date" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-3" />
            {bills.length === 0 ? (
              <Nothing art={query ? 'search' : 'truck'}>{query ? 'No bill matches this search.' : 'No purchases yet.'}</Nothing>
            ) : (
              <ul className={list}>
                {bills.map((b) => (
                  <li key={b.id}>
                    <Link href={`/purchases/${b.id}`} className="focus-ring flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface2">
                      <span className="min-w-0">
                        <span className="block truncate text-[16px] font-semibold">{b.supplierName}</span>
                        <span className="text-[14px] text-muted">{b.supplierInvoiceNumber} · {showDate(b.billDate)}</span>
                      </span>
                      <span className="text-right">
                        <span className="block text-[17px] font-semibold">{money(b.totalPaise)}</span>
                        <span className={b.duePaise > 0 ? 'text-[14px] text-warning' : 'text-[14px] text-muted'}>{b.duePaise > 0 ? `${money(b.duePaise)} to pay` : 'Paid'}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}

const SETTLED: Record<string, string> = { PAYMENT: 'Paid', DEBIT_NOTE: 'Goods sent back' };

export function PurchasePage({ id }: { id: string }) {
  const { data: bill, error, reload } = useLoad<PurchaseDetail>(`/commerce/purchases/${id}`);
  const canReturn = bill?.lines.some((l) => Number(l.quantity) > Number(l.returnedQty));
  return (
    <Page
      title={bill ? `Bill ${bill.supplierInvoiceNumber}` : 'Purchase'}
      back={{ href: '/purchases', label: 'Purchases' }}
      actions={bill && (
        <>
          {canReturn && <LinkBtn href={`/purchases/${id}/return`}><RotateCcw size={18} /> Send items back</LinkBtn>}
          {bill.duePaise > 0 && <LinkBtn href={`/payments/pay/${bill.supplier.id}`} look="primary">Pay supplier</LinkBtn>}
        </>
      )}
    >
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <Card>
            <div className="mb-4 flex flex-wrap justify-between gap-3">
              <div>
                <Link href={`/suppliers/${bill.supplier.id}`} className="focus-ring text-[18px] font-semibold hover:text-lime">{bill.supplier.displayName}</Link>
                <p className="m-0 text-[14px] text-muted">{bill.supplier.gstin ? `GSTIN ${bill.supplier.gstin}` : 'No GST number, so no GST is claimed'}</p>
              </div>
              <p className="m-0 text-right text-[15px] text-muted">
                {showDate(bill.billDate)}
                {bill.duePaise > 0 && bill.dueDate && <span className="block">Pay by {showDate(bill.dueDate)}</span>}
              </p>
            </div>
            {bill.lines.length === 0 ? (
              <Notice>This bill was entered without its items.</Notice>
            ) : (
              <ul className="m-0 list-none divide-y divide-linesoft border-y border-linesoft p-0">
                {bill.lines.map((l) => (
                  <li key={l.id} className="flex justify-between gap-4 py-3">
                    <span>
                      <span className="block text-[16px] font-medium">{l.description}</span>
                      <span className="text-[14px] text-muted">
                        {qtyText(l.quantity)} {unitLabel(l.unitCode)} × {money(l.pricePaise)} {l.priceIncludesTax ? 'with GST' : ''} · GST {qtyText(l.taxRatePercent)}%
                      </span>
                      {Number(l.returnedQty) > 0 && <span className="block text-[14px] text-warning">{qtyText(l.returnedQty)} {unitLabel(l.unitCode)} sent back</span>}
                    </span>
                    <span className="text-[16px] font-semibold">{money(l.totalPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="ml-auto mt-4 grid max-w-[380px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
              <Sum label="Before GST" paise={bill.subtotalPaise} />
              {bill.igstPaise > 0 && <Sum label="IGST" paise={bill.igstPaise} />}
              {bill.cgstPaise > 0 && <><Sum label="CGST" paise={bill.cgstPaise} /><Sum label="SGST" paise={bill.sgstPaise} /></>}
              {bill.roundOffPaise !== 0 && <Sum label="Rounding" paise={bill.roundOffPaise} />}
              <Sum label="Total" paise={bill.totalPaise} strong />
              {bill.settlements.map((s, i) => <Sum key={i} label={`${SETTLED[s.type] ?? s.type} ${showDate(s.date)} (${s.number})`} paise={-s.amountPaise} />)}
              <Sum label={bill.duePaise > 0 ? 'Still to pay' : 'Fully settled'} paise={bill.duePaise} strong />
            </dl>
            {bill.returns.map((r) => (
              <p key={r.id} className="m-0 mt-3 text-[14px] text-muted">
                Sent back {showDate(r.returnDate)}: {money(r.totalPaise)} ({r.debitNoteNumber}), {r.reason}
              </p>
            ))}
          </Card>
          <ShowAccounts of="purchase" id={id} />
        </div>
      )}
    </Page>
  );
}

interface Order {
  id: string; poNumber: string; supplierId: string; orderDate: string; status: string; expectedTotalPaise: number;
  lines: Array<{ id: string; variantId: string; orderedQty: string; receivedQty: string; unitCostPaise: number }>;
}
const ORDER_STATUS: Record<string, string> = {
  OPEN: 'Nothing came yet', PARTIALLY_RECEIVED: 'Part has come', RECEIVED: 'Everything came', CANCELLED: 'Cancelled', CLOSED: 'Closed',
};

export function OrderPage({ id }: { id: string }) {
  const { api, pushToast } = useShop();
  const router = useRouter();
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
      pushToast('Order ended', order!.poNumber, 'success');
      router.push('/purchases');
    } catch (e) {
      setProblem(failureText(e));
    }
  };
  return (
    <Page title={order ? `Order ${order.poNumber}` : 'Order'} back={{ href: '/purchases', label: 'Purchases' }}>
      {!order ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          {going && (
            <div className="flex flex-wrap gap-2.5">
              <LinkBtn href={`/purchases/new/po/${id}`} look="primary">Goods came with a bill</LinkBtn>
              <LinkBtn href={`/purchases/new/po-goods/${id}`}>Goods came, bill later</LinkBtn>
              <Btn look="danger" onClick={() => setEnding(true)}>{order.status === 'OPEN' ? 'Cancel order' : 'Nothing more will come'}</Btn>
            </div>
          )}
          {ending && (
            <Card>
              <Field label="Reason" value={reason} maxLength={500} autoFocus onChange={(e) => { setReason(e.target.value); setProblem(''); }} error={problem} />
              <div className="mt-3 flex gap-2.5"><Btn look="danger" onClick={() => void end()}>End this order</Btn><Btn onClick={() => setEnding(false)}>Keep it</Btn></div>
            </Card>
          )}
          <Card>
            <div className="mb-4 flex flex-wrap justify-between gap-3">
              <p className="m-0 text-[18px] font-semibold">{suppliers.data?.suppliers.find((s) => s.id === order.supplierId)?.displayName}</p>
              <p className="m-0 text-[15px] text-muted">{showDate(order.orderDate)} · {ORDER_STATUS[order.status] ?? order.status}</p>
            </div>
            <ul className="m-0 list-none divide-y divide-linesoft border-y border-linesoft p-0">
              {order.lines.map((l) => {
                const item = items.get(l.variantId);
                return (
                  <li key={l.id} className="flex justify-between gap-4 py-3 text-[16px]">
                    <span className="font-medium">{item?.name ?? 'Item'}</span>
                    <span className="text-muted">{qtyText(l.receivedQty)} of {qtyText(l.orderedQty)} {unitLabel(item?.unitCode)} came</span>
                  </li>
                );
              })}
            </ul>
            <p className="m-0 mt-3 text-right text-[15px] text-muted">About {money(order.expectedTotalPaise)} before GST</p>
          </Card>
        </div>
      )}
    </Page>
  );
}

/** Payments and returns on a supplier's page. */
export function SupplierPayments({ payments }: { payments: Array<{ id: string; type: string; number: string; date: string; amountPaise: number }> }) {
  if (payments.length === 0) return null;
  return (
    <Card title="Paid and sent back">
      <ul className="m-0 list-none divide-y divide-linesoft p-0">
        {payments.map((p) => (
          <li key={p.id} className="-mx-2">
            <PaymentRow id={p.id} className="rounded-lg px-2 py-2.5">
              <span className="flex justify-between gap-3 pr-3 text-[15px]">
                <span>{SETTLED[p.type] ?? p.type} · {showDate(p.date)} · {p.number}</span>
                <span className="font-semibold">{money(p.amountPaise)}</span>
              </span>
            </PaymentRow>
          </li>
        ))}
      </ul>
    </Card>
  );
}
