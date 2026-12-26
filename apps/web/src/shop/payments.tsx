import { useRouter } from 'next/navigation';
import { PAYMENT_LABELS, PAYMENT_MODES, balanceAfter, emptyPayment, parseRupees, readPayment, rupeesText, saveFailure, type CustomerPromise, type PaymentForm, type PaymentRequest } from '@vyavora/contracts';
import { useState } from 'react';
import { ApiClientError, newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import type { Party, PartyKind } from './parties';
import { PartyPicker, Pills } from './pickers';
import { PromiseWindow } from './promise';
import { QrOnPayment } from './qr';
import { Btn, Card, Field, Loading, Notice, Page, money } from './ui';
import { useLoad, useShop } from './use-shop';

/** The text to show when saving failed, whatever went wrong. */
export const failureText = (e: unknown): string =>
  e instanceof ApiClientError ? saveFailure(e.status, e.error.code, e.message) : saveFailure(null, undefined, '');

const words = {
  customer: { title: 'Receive payment', path: '/customers', api: '/commerce/payments/received', idField: 'customerId', done: 'Payment received', owed: 'Owes you' },
  supplier: { title: 'Pay supplier', path: '/suppliers', api: '/commerce/payments/made', idField: 'supplierId', done: 'Payment saved', owed: 'You owe' },
};

/** Money arrived: the usual form, filled in from the QR. What is saved is what really came. */
export function ArrivedPage({ id }: { id: string }) {
  const { data, error, reload } = useLoad<PaymentRequest>(`/commerce/payment-requests/${id}`);
  if (data) return <PaymentPage kind="customer" partyId={data.customerId} request={data} />;
  return <Page title="Receive payment" back={{ href: '/payments/requests', label: 'All QR payments' }}><Loading error={error} onRetry={reload} /></Page>;
}

export function PaymentPage({ kind, partyId, request }: { kind: PartyKind; partyId?: string; request?: PaymentRequest }) {
  const w = words[kind];
  const { api, pushToast } = useShop();
  const router = useRouter();
  const today = todayIst();
  const [chosen, setChosen] = useState(partyId ?? null);
  const parties = useLoad<Record<string, Party[]>>(`/commerce/${kind}s`);
  const owed = parties.data?.[`${kind}s`]?.find((p) => p.id === chosen)?.outstandingPaise ?? 0;
  const [form, setForm] = useState<PaymentForm>(request ? { ...emptyPayment, mode: 'UPI', amount: rupeesText(request.amountPaise) } : emptyPayment);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  /** Saved, with this much still owed and no date for it. */
  const [rest, setRest] = useState<number | null>(null);
  const put = (patch: Partial<PaymentForm>) => {
    setForm({ ...form, ...patch });
    setProblem('');
  };
  const amount = parseRupees(form.amount);

  const leave = () => router.push(`${w.path}/${chosen}`);
  /** Asks when the rest will come, unless they already named a day. */
  const askForRest = async (left: number) => {
    try {
      const { promise } = await api<{ promise: CustomerPromise | null }>(`/commerce/customers/${chosen}/promise`);
      if (promise?.state !== 'WAITING') return setRest(left);
    } catch {
      // The payment is saved, and a date can be set on the customer's page.
    }
    leave();
  };

  const save = async () => {
    const read = readPayment(form, today);
    if (!chosen) return setProblem(`Choose the ${kind}.`);
    if (!read.ok) return setProblem(read.text);
    setSaving(true);
    try {
      const saved = await api<{ number: string; outstandingPaise?: number }>(w.api, {
        method: 'POST', idempotencyKey: key, body: { [w.idField]: chosen, ...read.body, ...(request ? { paymentRequestId: request.id } : {}) },
      });
      pushToast(w.done, `${money(read.body.amountPaise)} · ${saved.number}`, 'success');
      if (kind === 'customer' && (saved.outstandingPaise ?? 0) > 0) await askForRest(saved.outstandingPaise!);
      else leave();
    } catch (e) {
      setProblem(failureText(e));
      setSaving(false);
    }
  };

  return (
    <Page title={w.title} back={request ? { href: `/payments/requests/${request.id}`, label: 'Back' } : chosen ? { href: `${w.path}/${chosen}`, label: 'Back' } : { href: '/', label: 'Home' }}>
      <form
        noValidate
        className="grid max-w-[620px] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {request ? (
          <Card>
            <p className="m-0 text-[17px] font-semibold">{request.customerName}</p>
            <p className="m-0 text-[15px] text-muted">QR for {money(request.amountPaise)} · {request.reference}</p>
          </Card>
        ) : (
          <PartyPicker kind={kind} chosen={chosen} onPick={(p) => { setChosen(p.id); parties.reload(); }} />
        )}
        <Card>
          <div className="flex items-end gap-3">
            <Field label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={(e) => put({ amount: e.target.value })} className="flex-1" />
            {owed > 0 && <Btn className="h-12" onClick={() => put({ amount: rupeesText(owed) })}>All {money(owed)}</Btn>}
          </div>
          {chosen && Boolean(amount) && <p role="status" className="m-0 mt-2 text-[15px] text-muted">{balanceAfter(kind, owed, amount!)}</p>}
          {!request && (
            <>
              <p className="m-0 mb-1.5 mt-4 text-[15px] font-medium">{kind === 'customer' ? 'Received by' : 'Paid by'}</p>
              <Pills label="Payment mode" options={PAYMENT_MODES.map((m) => [m, PAYMENT_LABELS[m]] as const)} value={form.mode} onChange={(mode) => put({ mode })} />
            </>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Date" type="date" max={today} value={form.date || today} onChange={(e) => put({ date: e.target.value })} />
            {form.mode !== 'CASH' && <Field label="Reference number (if any)" value={form.reference} maxLength={120} onChange={(e) => put({ reference: e.target.value })} />}
          </div>
        </Card>
        {kind === 'customer' && !request && chosen && <QrOnPayment customerId={chosen} amountPaise={amount} owedPaise={owed} byUpi={form.mode === 'UPI'} onProblem={setProblem} />}
        {problem && <Notice look="problem">{problem}</Notice>}
        <Btn type="submit" look="primary" big disabled={saving}>{saving ? 'Saving…' : kind === 'customer' ? 'Save payment' : 'Save payment to supplier'}</Btn>
      </form>
      {rest !== null && <PromiseWindow customerId={chosen!} title={`${money(rest)} is still owed. When will they pay?`} owedPaise={rest} promise={null} onClose={leave} onSaved={leave} />}
    </Page>
  );
}
