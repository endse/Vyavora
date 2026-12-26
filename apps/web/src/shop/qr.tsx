import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ImageUp, QrCode } from 'lucide-react';
import {
  PAYMENT_REQUEST_LABELS, QR_WORDS, canStillArrive, customerNumberText, isToCheck, parseRupees, upiLimitNote, whenAsked,
  type PaymentQr, type PaymentRequest, type PaymentRequestWithQr, type ShopUpi, type ShopUpiDto,
} from '@vyavora/contracts';
import { useRef, useState } from 'react';
import { Modal } from '@/components/ui';
import { Btn, Card, Field, LinkBtn, Loading, Nothing, Notice, Page, money, showDate } from './ui';
import { smaller } from './uploads';
import { errorText, useLoad, useShop } from './use-shop';

export const useUpi = () => useLoad<{ upi: ShopUpi | null }>('/commerce/upi');

/** Always on white, so it can be scanned in the dark look too. */
const Qr = ({ src, amountPaise }: { src: string; amountPaise: number }) => (
  <div className="mx-auto w-full max-w-[340px] rounded-2xl bg-white p-3">
    <img src={src} alt={`UPI QR for ${money(amountPaise)}`} className="block w-full" />
  </div>
);

const LimitNote = ({ paise }: { paise: number }) => {
  const note = upiLimitNote(paise);
  return note && <Notice look="careful">{note}</Notice>;
};

/** Makes a customer's QR and opens it. Left without an amount, it asks for all that is owed. */
export function AskByQr({ customerId, saleId, amountPaise, label, disabled, onProblem }: {
  customerId: string;
  saleId?: string;
  amountPaise?: number;
  label: string;
  disabled?: boolean;
  onProblem: (text: string) => void;
}) {
  const { api } = useShop();
  const router = useRouter();
  const [making, setMaking] = useState(false);
  const make = async () => {
    setMaking(true);
    onProblem('');
    try {
      const { id } = await api<PaymentRequestWithQr>('/commerce/payment-requests', { method: 'POST', body: { customerId, saleId, amountPaise } });
      router.push(`/payments/requests/${id}`);
    } catch (e) {
      onProblem(`No QR was made. ${errorText(e)}`);
      setMaking(false);
    }
  };
  return <Btn disabled={disabled || making} onClick={() => void make()}><QrCode size={18} /> {making ? 'Making the QR…' : label}</Btn>;
}

/** On a saved bill that is not paid in full. */
export function BillQr({ customerId, saleId, duePaise }: { customerId: string; saleId: string; duePaise: number }) {
  const ready = Boolean(useUpi().data?.upi?.checkedAt);
  const [problem, setProblem] = useState('');
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[17px] font-semibold">{money(duePaise)} still due on this bill</p>
        <div className="flex flex-wrap gap-2.5">
          {ready && <AskByQr customerId={customerId} saleId={saleId} label="Show QR to pay" onProblem={setProblem} />}
          <LinkBtn href={`/payments/receive/${customerId}`}>Receive payment</LinkBtn>
        </div>
      </div>
      {problem && <Notice look="problem" className="mt-3">{problem}</Notice>}
    </Card>
  );
}

/** For the UPI part of a bill that is not saved yet. */
export function CounterQr({ amountPaise }: { amountPaise: number }) {
  const { api } = useShop();
  const ready = Boolean(useUpi().data?.upi?.checkedAt);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<PaymentQr | null>(null);
  const [problem, setProblem] = useState('');
  if (!ready || amountPaise <= 0) return null;
  const show = () => {
    setOpen(true);
    setShown(null);
    setProblem('');
    api<PaymentQr>('/commerce/upi/qr', { method: 'POST', body: { amountPaise } }).then(setShown, (e: unknown) => setProblem(errorText(e)));
  };
  return (
    <>
      <Btn className="mt-4 w-full" onClick={show}><QrCode size={18} /> Show QR for {money(amountPaise)}</Btn>
      <Modal open={open} onClose={() => setOpen(false)} title={`Pay ${money(amountPaise)} by UPI`}>
        <div className="grid gap-4 p-5">
          {shown ? <Qr src={shown.qr} amountPaise={shown.amountPaise} /> : <Loading error={problem} onRetry={show} />}
          <LimitNote paise={amountPaise} />
          <p className="m-0 text-center text-[15px] text-muted">{QR_WORDS.counter}</p>
          <Btn onClick={() => setOpen(false)}>Close</Btn>
        </div>
      </Modal>
    </>
  );
}

/** What the customer sent with it shows on the answer's own page. */
const openQr = (r: PaymentRequest) => (r.status === 'SAID_PAID' && r.answerId ? `/answers/${r.answerId}` : `/payments/requests/${r.id}`);
const nameOf = (r: PaymentRequest) => `${r.customerName} · ${customerNumberText(r.customerNumber)}`;

/** Every QR made for a customer, those nobody has checked yet first. */
export function QrPaymentsPage() {
  const { data, error, reload } = useLoad<{ requests: PaymentRequest[] }>('/commerce/payment-requests');
  const upi = useUpi();
  const waiting = data?.requests.filter((r) => isToCheck(r.status)) ?? [];
  const closed = data?.requests.filter((r) => !isToCheck(r.status)) ?? [];
  return (
    <Page title="QR payments" back={{ href: '/collect', label: 'Collect dues' }}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.requests.length === 0 ? (
        <div className="grid gap-4">
          <Nothing art="done">No QR has been made for a customer yet.</Nothing>
          {upi.data && !upi.data.upi?.checkedAt && <SetUpQr />}
        </div>
      ) : (
        <>
          <List id="qr-waiting" title="To check" none="Nothing to check." rows={waiting} />
          {closed.length > 0 && <List id="qr-closed" title="Earlier" rows={closed} />}
        </>
      )}
    </Page>
  );
}

function List({ id, title, rows, none }: { id: string; title: string; rows: PaymentRequest[]; none?: string }) {
  return (
    <section aria-labelledby={id} className="mb-6">
      <h2 id={id} className="m-0 mb-2.5 text-[17px] font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="m-0 text-[15px] text-muted">{none}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {rows.map((r) => (
            <li key={r.id} aria-label={r.customerName} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <Link href={openQr(r)} className="focus-ring min-w-0 flex-1 rounded hover:text-lime">
                <span className="block truncate text-[17px] font-semibold">{nameOf(r)}</span>
                <span className="block text-[14px] text-muted">
                  {[whenAsked(r.createdAt), r.invoiceNumber, r.status !== 'WAITING' && PAYMENT_REQUEST_LABELS[r.status]].filter(Boolean).join(' · ')}
                </span>
              </Link>
              <span className="text-[19px] font-bold">{money(r.amountPaise)}</span>
              {isToCheck(r.status) && <LinkBtn href={`/payments/requests/${r.id}/arrived`}><Check size={18} /> Money arrived</LinkBtn>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One QR to show the customer, and what became of it. */
export function QrPaymentPage({ id }: { id: string }) {
  const { api } = useShop();
  const router = useRouter();
  const { data: request, error, reload } = useLoad<PaymentRequestWithQr>(`/commerce/payment-requests/${id}`);
  const [other, setOther] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(errorText(e));
      // It may have been settled on another device.
      reload();
    } finally {
      setBusy(false);
    }
  };
  const close = (as: 'NOT_RECEIVED' | 'CANCELLED') =>
    run(async () => {
      await api(`/commerce/payment-requests/${id}/close`, { method: 'POST', body: { as } });
      reload();
    });
  const change = () => {
    const amountPaise = parseRupees(other);
    if (!amountPaise) return setProblem('Enter the amount in rupees, like 500.');
    void run(async () => {
      const next = await api<PaymentRequestWithQr>('/commerce/payment-requests', {
        method: 'POST', body: { customerId: request!.customerId, saleId: request!.saleId ?? undefined, amountPaise },
      });
      setOther('');
      router.replace(`/payments/requests/${next.id}`);
    });
  };

  return (
    <Page title="QR payment" back={{ href: '/payments/requests', label: 'All QR payments' }}>
      {!request ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid max-w-[520px] gap-4">
          <Card>
            <div className="mb-4 text-center">
              <Link href={`/customers/${request.customerId}`} className="focus-ring rounded text-[17px] font-semibold hover:text-lime">{nameOf(request)}</Link>
              <p className="m-0 text-[34px] font-bold tracking-[-0.02em]">{money(request.amountPaise)}</p>
              <p className="m-0 text-[14px] text-muted">{request.reference} · {whenAsked(request.createdAt)}</p>
              {request.status !== 'WAITING' && (
                <p role="status" className="m-0 mt-2 text-[17px] font-semibold">
                  {PAYMENT_REQUEST_LABELS[request.status]}{request.receiptNumber && ` · ${request.receiptNumber}`}
                </p>
              )}
            </div>
            {request.qr && <Qr src={request.qr} amountPaise={request.amountPaise} />}
            {request.status === 'WAITING' && !request.qr && <Notice look="careful">{QR_WORDS.old}</Notice>}
          </Card>
          {request.qr && <LimitNote paise={request.amountPaise} />}
          {problem && <Notice look="problem">{problem}</Notice>}
          {canStillArrive(request.status) && (
            <>
              <LinkBtn href={`/payments/requests/${id}/arrived`} look={isToCheck(request.status) ? 'primary' : 'secondary'} big><Check size={20} /> Money arrived</LinkBtn>
              <p className="m-0 text-[15px] text-muted">{isToCheck(request.status) ? QR_WORDS.check : QR_WORDS.late}</p>
            </>
          )}
          {request.status === 'SAID_PAID' && request.answerId && <LinkBtn href={`/answers/${request.answerId}`}>See what they sent</LinkBtn>}
          {request.status === 'WAITING' && (
            <>
              <div className="flex flex-wrap gap-2.5">
                <Btn disabled={busy} onClick={() => void close('NOT_RECEIVED')}>Not received</Btn>
                <Btn look="quiet" disabled={busy} onClick={() => void close('CANCELLED')}>Cancel this QR</Btn>
              </div>
              {request.qr && (
                <Card>
                  <form noValidate className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); change(); }}>
                    <Field label="Another amount (₹)" inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} className="flex-1" />
                    <Btn type="submit" className="h-12" disabled={busy || !other.trim()}>Make new QR</Btn>
                  </form>
                  <p className="m-0 mt-2 text-[14px] text-muted">The new QR takes the place of this one.</p>
                </Card>
              )}
            </>
          )}
        </div>
      )}
    </Page>
  );
}

const SetUpQr = () => (
  <Notice className="flex flex-wrap items-center justify-between gap-3">
    <span>{QR_WORDS.setUp}</span>
    <LinkBtn href="/settings">Open Settings</LinkBtn>
  </Notice>
);

/** On Receive payment: a QR for the amount typed, and any QR of theirs nobody has checked. */
export function QrOnPayment({ customerId, amountPaise, owedPaise, byUpi, onProblem }: {
  customerId: string;
  amountPaise: number | null;
  owedPaise: number;
  byUpi: boolean;
  onProblem: (text: string) => void;
}) {
  const upi = useUpi();
  const waiting = useLoad<{ requests: PaymentRequest[] }>('/commerce/payment-requests?status=WAITING').data?.requests.find((r) => r.customerId === customerId);
  const ask = amountPaise ?? owedPaise;
  return (
    <>
      {waiting && (
        <Notice look="careful" className="flex flex-wrap items-center justify-between gap-3">
          <span>A QR for {money(waiting.amountPaise)} is waiting. If this money came by it, record it there.</span>
          <LinkBtn href={`/payments/requests/${waiting.id}`}>Open it</LinkBtn>
        </Notice>
      )}
      {byUpi && upi.data && (upi.data.upi?.checkedAt ? (
        owedPaise > 0 && (
          <div>
            <AskByQr
              customerId={customerId}
              {...(amountPaise ? { amountPaise } : {})}
              label={`Show QR for ${money(ask)}`}
              disabled={ask > owedPaise}
              onProblem={onProblem}
            />
            {ask > owedPaise && <p className="m-0 mt-1.5 text-[14px] text-muted">A QR can ask for {money(owedPaise)} at most, which is all they owe.</p>}
          </div>
        )
      ) : (
        <SetUpQr />
      ))}
    </>
  );
}

/** Settings: the shop's own QR, read from a photo and proved with a real ₹1. */
export function ShopQrCard() {
  const { api, pushToast } = useShop();
  const { data, error, reload } = useUpi();
  const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<ShopUpiDto | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const upi = data?.upi ?? null;

  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy('');
    }
  };
  const read = (photo: File | undefined) =>
    photo && run('read', async () => {
      const body = new FormData();
      const file = await smaller(photo, ['image/jpeg', 'image/png']);
      body.append('file', file, file.name);
      setFound(await api<ShopUpiDto>('/commerce/upi/read-qr', { method: 'POST', body }));
    });
  const put = (next: ShopUpiDto | null) =>
    run('save', async () => {
      await api('/commerce/upi', { method: 'PUT', body: { upi: next } });
      setFound(null);
      reload();
    });
  const arrived = () =>
    run('check', async () => {
      await api('/commerce/upi/checked', { method: 'POST', body: { upiId: upi!.upiId } });
      pushToast('UPI QR is on', upi!.upiId, 'success');
      reload();
    });

  const choose = (label: string) => (
    <Btn disabled={Boolean(busy)} onClick={() => input.current?.click()}><ImageUp size={18} /> {busy === 'read' ? 'Reading the QR…' : label}</Btn>
  );
  return (
    <Card title="UPI QR">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Photo of the shop’s QR"
        className="hidden"
        onChange={(e) => {
          void read(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : found ? (
        <div className="grid gap-4">
          <UpiFacts upi={found} />
          {!found.merchantCode && <Notice look="careful">{QR_WORDS.personal}</Notice>}
          <div className="flex flex-wrap gap-2.5">
            <Btn look="primary" disabled={Boolean(busy)} onClick={() => void put(found)}>{busy === 'save' ? 'Saving…' : 'This is my shop’s QR'}</Btn>
            <Btn look="quiet" onClick={() => setFound(null)}>Cancel</Btn>
          </div>
        </div>
      ) : !upi ? (
        <div className="grid justify-items-start gap-3">
          <p className="m-0 text-[15px] text-muted">{QR_WORDS.start}</p>
          {choose('Add the shop’s QR')}
        </div>
      ) : (
        <div className="grid gap-4">
          <UpiFacts upi={upi} />
          {upi.checkedAt ? (
            <p className="m-0 text-[15px] text-muted">{QR_WORDS.on}</p>
          ) : (
            <TestQr key={upi.upiId} busy={Boolean(busy)} onArrived={() => void arrived()} />
          )}
          <div className="flex flex-wrap gap-2.5">
            {choose('Use another QR')}
            <Btn look="danger" disabled={Boolean(busy)} onClick={() => void put(null)}>Remove</Btn>
          </div>
        </div>
      )}
      {problem && <Notice look="problem" className="mt-3">{problem}</Notice>}
    </Card>
  );
}

const UpiFacts = ({ upi }: { upi: ShopUpiDto | ShopUpi }) => (
  <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-[16px]">
    <dt className="text-muted">UPI ID</dt><dd className="m-0 break-all font-semibold">{upi.upiId}</dd>
    <dt className="text-muted">Name</dt><dd className="m-0">{upi.name}</dd>
    <dt className="text-muted">Shop code</dt><dd className="m-0">{upi.merchantCode ?? 'None'}</dd>
    {'checkedAt' in upi && upi.checkedAt && <><dt className="text-muted">Tested on</dt><dd className="m-0">{showDate(upi.checkedAt.slice(0, 10))}</dd></>}
  </dl>
);

function TestQr({ busy, onArrived }: { busy: boolean; onArrived: () => void }) {
  const { data, error, reload } = useLoad<PaymentQr>('/commerce/upi/test-qr');
  return (
    <div className="grid gap-3">
      <Notice look="careful">Not on yet. Test it with a real ₹1 first.</Notice>
      <p className="m-0 text-[15px]">{QR_WORDS.test}</p>
      {data ? <Qr src={data.qr} amountPaise={data.amountPaise} /> : <Loading error={error} onRetry={reload} />}
      <Btn look="primary" big disabled={busy || !data} onClick={onArrived}>The ₹1 arrived</Btn>
      <p className="m-0 text-[14px] text-muted">{QR_WORDS.testBooks}</p>
    </div>
  );
}
