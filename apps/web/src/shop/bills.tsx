import Link from 'next/link';
import { Download, Plus, Printer, Share2, UserPlus } from 'lucide-react';
import { PAY_LABELS, qtyText, searchByWords, unitLabel, type BillFileInfo, type BillPaper } from '@vyavora/contracts';
import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import { BillExtras } from './bill-extras';
import { CustomerSearch } from './customer-picker';
import { BillFiles } from './files';
import { PaperWaiting } from './paper-bills';
import type { Party } from './parties';
import { ShowAccounts } from './proof';
import { Tick } from './touches';
import { Btn, Card, LinkBtn, Loading, Nothing, Notice, Page, SearchBox, money, showDate } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

export interface BillSummary {
  id: string;
  invoiceNumber: string;
  /** The name printed on the bill. */
  buyerName: string | null;
  /** The customer whose account the bill is in; may be added after the sale. */
  customerName: string | null;
  saleDate: string;
  totalPaise: number;
  creditPaise: number;
}

const nameOn = (bill: Pick<BillSummary, 'buyerName' | 'customerName'>) => bill.customerName ?? bill.buyerName ?? 'Walk-in customer';

export function BillRows({ bills, show = money }: { bills: BillSummary[]; /** Writes an amount; Today can hide them. */ show?: (paise: number) => string }) {
  return (
    <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
      {bills.map((bill) => (
        <li key={bill.id}>
          <Link href={`/bills/${bill.id}`} className="focus-ring flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface2">
            <span className="min-w-0">
              <span className="block truncate text-[16px] font-semibold">{nameOn(bill)}</span>
              <span className="text-[14px] text-muted">
                {bill.invoiceNumber} · {showDate(bill.saleDate)}
              </span>
            </span>
            <span className="text-right">
              <span className="block text-[17px] font-semibold">{show(bill.totalPaise)}</span>
              {bill.creditPaise > 0 && <span className="text-[14px] text-warning">{show(bill.creditPaise)} on credit</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function BillsPage() {
  const { data, error, reload } = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const [query, setQuery] = useState('');
  const found = searchByWords(data?.sales ?? [], query, (b) => `${nameOn(b)} ${b.invoiceNumber} ${showDate(b.saleDate)}`, 200);
  return (
    <Page title="Bills" actions={<LinkBtn href="/bill/new" look="primary"><Plus size={19} /> New bill</LinkBtn>}>
      <SearchBox label="Search by customer, bill number or date" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-4" />
      <PaperWaiting />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : found.length === 0 ? (
        <Nothing art={query ? 'search' : 'bill'}>{query ? 'No bill matches this search.' : 'No bills yet.'}</Nothing>
      ) : (
        <BillRows bills={found} />
      )}
    </Page>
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

export function BillPage({ id, justSaved }: { id: string; justSaved: boolean }) {
  const { data: bill, error, reload } = useLoad<BillDetail>(`/commerce/sales/${id}`);
  return (
    <Page
      title={bill ? `Bill ${bill.invoiceNumber}` : 'Bill'}
      back={{ href: '/bills', label: 'All bills' }}
      actions={<LinkBtn href="/bill/new" look="primary"><Plus size={19} /> New bill</LinkBtn>}
    >
      {justSaved && <Notice look="good" className="mb-4 flex items-center gap-3 text-[17px] font-semibold"><Tick size={26} /> Bill saved.</Notice>}
      {justSaved && <PaperWaiting />}
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <BillFile id={id} number={bill.invoiceNumber} />
          <Card>
            <div className="mb-4 flex flex-wrap justify-between gap-3">
              <div>
                <BillCustomer bill={bill} onChanged={reload} />
                {bill.buyerGstin && <p className="m-0 text-[14px] text-muted">GSTIN {bill.buyerGstin}</p>}
                {bill.buyerAddress && <p className="m-0 text-[14px] text-muted">{bill.buyerAddress}</p>}
              </div>
              <p className="m-0 text-[15px] text-muted">{showDate(bill.saleDate)}</p>
            </div>
            <ul className="m-0 list-none divide-y divide-linesoft border-y border-linesoft p-0">
              {bill.lines.map((line) => (
                <li key={line.id} className="flex justify-between gap-4 py-3">
                  <span>
                    <span className="block text-[16px] font-medium">{line.description}</span>
                    <span className="text-[14px] text-muted">
                      {qtyText(line.quantity)} {unitLabel(line.unitCode)} × {money(line.unitPricePaise)} · GST {qtyText(line.taxRatePercent)}%
                      {line.hsnSac && ` · HSN ${line.hsnSac}`}
                    </span>
                  </span>
                  <span className="text-[16px] font-semibold">{money(line.lineTotalPaise)}</span>
                </li>
              ))}
            </ul>
            <dl className="ml-auto mt-4 grid max-w-[340px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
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
            </dl>
          </Card>
          <BillFiles of={{ owner: id, to: 'SALE' }} saved={bill.attachments} onChanged={reload} />
          <BillExtras id={id} note={bill.description} canReturn={bill.lines.some((l) => Number(l.returnedBaseQty) < Number(l.quantity))} />
          <ShowAccounts of="sale" id={id} />
        </div>
      )}
    </Page>
  );
}

/** Names the customer of a walk-in bill after the sale, or corrects that. */
function BillCustomer({ bill, onChanged }: { bill: BillDetail; onChanged: () => void }) {
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {bill.customerId ? (
          <Link href={`/customers/${bill.customerId}`} className="focus-ring rounded text-[18px] font-semibold hover:underline">{nameOn(bill)}</Link>
        ) : (
          <p className="m-0 text-[18px] font-semibold">{nameOn(bill)}</p>
        )}
        {bill.canChangeCustomer && (
          <Btn look="quiet" onClick={() => setChoosing(true)}>{bill.customerId ? 'Change customer' : <><UserPlus size={18} /> Add customer</>}</Btn>
        )}
      </div>
      {bill.customerId && bill.canChangeCustomer && (
        <p className="m-0 text-[14px] text-muted">Added after the sale, so the printed bill says {bill.buyerName ?? 'walk-in customer'}.</p>
      )}
      {choosing && <ChooseCustomer bill={bill} onClose={() => setChoosing(false)} onChanged={onChanged} />}
    </>
  );
}

function ChooseCustomer({ bill, onClose, onChanged }: { bill: BillDetail; onClose: () => void; onChanged: () => void }) {
  const { api, pushToast } = useShop();
  const customers = useLoad<{ customers: Party[] }>('/commerce/customers');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (customerId: string, name: string) => {
    setSaving(true);
    setError('');
    try {
      await api(`/commerce/sales/${bill.id}/customer`, { method: 'POST', body: { customerId } });
      pushToast(`Bill added to ${name}`, undefined, 'success');
      onChanged();
      onClose();
    } catch (e) {
      setError(`The customer was not saved. ${errorText(e)}`);
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={bill.customerId ? 'Change customer' : 'Add customer'}>
      <div className="p-5">
        <CustomerSearch customers={customers} busy={saving} onPick={(c) => c && void save(c.id, c.displayName)} />
        {error && <Notice look="problem" className="mt-3">{error}</Notice>}
      </div>
    </Modal>
  );
}

const Sum = ({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) => (
  <>
    <dt className={cn(strong ? 'text-[19px] font-bold' : 'text-muted')}>{label}</dt>
    <dd className={cn('m-0 text-right', strong && 'text-[19px] font-bold')}>{money(paise)}</dd>
  </>
);

const PAPER_KEY = 'vyavora_bill_paper';
const savedPaper = (): BillPaper => {
  try {
    return window.localStorage.getItem(PAPER_KEY) === 'A5' ? 'A5' : 'A4';
  } catch {
    return 'A4';
  }
};

/** Prints or sends the bill the server drew. */
function BillFile({ id, number }: { id: string; number: string }) {
  const { file } = useShop();
  const [paper, setPaper] = useState<BillPaper>(savedPaper);
  const [pdf, setPdf] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);

  // Fetched ahead: browsers only allow sharing straight after a click.
  useEffect(() => {
    let current = true;
    setPdf(null);
    setError('');
    file(`/commerce/sales/${id}/bill.pdf?paper=${paper}`)
      .then((blob) => current && setPdf(new File([blob], `Bill ${number.replace(/[\\/:*?"<>|]/g, '-')}.pdf`, { type: 'application/pdf' })))
      .catch((e: unknown) => current && setError(`The bill PDF could not be made. ${errorText(e)}`));
    return () => {
      current = false;
    };
  }, [file, id, number, paper, round]);

  const choose = (next: BillPaper) => {
    setPaper(next);
    try {
      window.localStorage.setItem(PAPER_KEY, next);
    } catch {
      // Asked again next time.
    }
  };
  const print = () => {
    const url = URL.createObjectURL(pdf!);
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => {
      try {
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
      } catch {
        window.open(url, '_blank');
      }
    };
    frame.src = url;
    document.querySelectorAll('iframe[data-bill]').forEach((old) => old.remove());
    frame.dataset.bill = '';
    document.body.append(frame);
  };
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(pdf!);
    link.download = pdf!.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  const share = () => {
    navigator.share({ files: [pdf!], title: pdf!.name }).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError('Sharing did not work here. Download the PDF and send that instead.');
    });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Btn look="primary" big disabled={!pdf} onClick={print}><Printer size={20} /> Print</Btn>
        {pdf && navigator.canShare?.({ files: [pdf] }) && <Btn big onClick={share}><Share2 size={20} /> Share</Btn>}
        <Btn big disabled={!pdf} onClick={download}><Download size={20} /> Download PDF</Btn>
        <div role="group" aria-label="Paper size" className="flex rounded-xl border border-line p-1">
          {(['A4', 'A5'] as const).map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={paper === size}
              onClick={() => choose(size)}
              className={cn('focus-ring h-11 rounded-lg px-4 text-[15px] font-semibold', paper === size ? 'bg-lime/15 text-lime' : 'text-muted')}
            >
              {size}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <Notice look="problem" className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          {!pdf && <Btn onClick={() => setRound((n) => n + 1)}>Try again</Btn>}
        </Notice>
      )}
    </div>
  );
}
