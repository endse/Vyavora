import { useRouter } from 'next/navigation';
import { PAYMENT_LABELS, PAYMENT_MODES, balanceAfter, emptyPayment, parseRupees, readPayment, rupeesText, saveFailure, type PaymentForm } from '@vyavora/contracts';
import { useState } from 'react';
import { ApiClientError, newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import type { Party, PartyKind } from './parties';
import { PartyPicker, Pills } from './pickers';
import { Btn, Card, Field, Notice, Page, money, spot } from './ui';
import { useLoad, useShop } from './use-shop';

/** The text to show when saving failed, whatever went wrong. */
export const failureText = (e: unknown): string =>
  e instanceof ApiClientError ? saveFailure(e.status, e.error.code, e.message) : saveFailure(null, undefined, '');

const words = {
  customer: { title: 'Receive payment', path: '/customers', api: '/commerce/payments/received', idField: 'customerId', done: 'Payment received', owed: 'Owes you' },
  supplier: { title: 'Pay supplier', path: '/suppliers', api: '/commerce/payments/made', idField: 'supplierId', done: 'Payment saved', owed: 'You owe' },
};

export function PaymentPage({ kind, partyId }: { kind: PartyKind; partyId?: string }) {
  const w = words[kind];
  const { api, pushToast } = useShop();
  const router = useRouter();
  const today = todayIst();
  const [chosen, setChosen] = useState(partyId ?? null);
  const parties = useLoad<Record<string, Party[]>>(`/commerce/${kind}s`);
  const owed = parties.data?.[`${kind}s`]?.find((p) => p.id === chosen)?.outstandingPaise ?? 0;
  const [form, setForm] = useState<PaymentForm>(emptyPayment);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const put = (patch: Partial<PaymentForm>) => {
    setForm({ ...form, ...patch });
    setProblem('');
  };
  const amount = parseRupees(form.amount);

  const save = async () => {
    const read = readPayment(form, today);
    if (!chosen) return setProblem(`Choose the ${kind}.`);
    if (!read.ok) return setProblem(read.text);
    setSaving(true);
    try {
      const saved = await api<{ number: string }>(w.api, { method: 'POST', idempotencyKey: key, body: { [w.idField]: chosen, ...read.body } });
      pushToast(w.done, `${money(read.body.amountPaise)} · ${saved.number}`, 'success');
      router.push(`${w.path}/${chosen}`);
    } catch (e) {
      setProblem(failureText(e));
      setSaving(false);
    }
  };

  return (
    <Page title={w.title} back={chosen ? { href: `${w.path}/${chosen}`, label: 'Back' } : { href: '/', label: 'Home' }}>
      <form
        noValidate
        className="grid max-w-[620px] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <PartyPicker mark={spot('party', chosen)} kind={kind} chosen={chosen} onPick={(p) => { setChosen(p.id); parties.reload(); }} />
        <Card>
          <div {...spot('amount')} className="flex items-end gap-3">
            <Field label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={(e) => put({ amount: e.target.value })} className="flex-1" />
            {owed > 0 && <Btn className="h-12" onClick={() => put({ amount: rupeesText(owed) })}>All {money(owed)}</Btn>}
          </div>
          {chosen && Boolean(amount) && <p role="status" className="m-0 mt-2 text-[15px] text-muted">{balanceAfter(kind, owed, amount!)}</p>}
          <div {...spot('mode', form.mode)} className="mt-4">
            <p className="m-0 mb-1.5 text-[15px] font-medium">{kind === 'customer' ? 'Received by' : 'Paid by'}</p>
            <Pills label="Payment mode" options={PAYMENT_MODES.map((m) => [m, PAYMENT_LABELS[m]] as const)} value={form.mode} onChange={(mode) => put({ mode })} />
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Date" type="date" max={today} value={form.date || today} onChange={(e) => put({ date: e.target.value })} />
            {form.mode !== 'CASH' && <Field label="Reference number (if any)" value={form.reference} maxLength={120} onChange={(e) => put({ reference: e.target.value })} />}
          </div>
        </Card>
        {problem && <Notice look="problem">{problem}</Notice>}
        <Btn type="submit" {...spot('save')} look="primary" big disabled={saving}>{saving ? 'Saving…' : kind === 'customer' ? 'Save payment' : 'Save payment to supplier'}</Btn>
      </form>
    </Page>
  );
}
