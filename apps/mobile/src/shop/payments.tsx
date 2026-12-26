import { PAYMENT_LABELS, PAYMENT_MODES, answerTitle, balanceAfter, emptyPayment, parseRupees, paymentFrom, readPayment, rupeesText, type AnswerToCheck, type CustomerPromise, type PaymentForm, type PaymentRequest } from '@vyavora/contracts';
import { useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Field, SubmitButton } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import type { Party, PartyKind } from './parties';
import { DatePicker, PartyPicker, failureText } from './pickers';
import { PromiseScreen } from './promise';
import { QrOnPayment } from './qr';
import { Spot } from './spots';
import { Btn, Card, Choices, Loading, Notice, Page, money, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

const words = {
  customer: { title: 'Receive payment', api: '/commerce/payments/received', idField: 'customerId', how: 'Received by', done: 'received' },
  supplier: { title: 'Pay supplier', api: '/commerce/payments/made', idField: 'supplierId', how: 'Paid by', done: 'paid' },
};

/** What the money came for: a QR, or something a customer said on the payment page. */
interface Arrived {
  name: string;
  line: string;
  form: PaymentForm;
  /** Money by a QR is always UPI. */
  byQr: boolean;
  ids: { paymentRequestId: string } | { answerId: string };
}

/** Money arrived: the usual form, filled in from the QR. What is saved is what really came. */
export function ArrivedScreen({ id }: { id: string }): ReactElement {
  const { back } = useShop();
  const { data, error, reload } = useLoad<PaymentRequest>(`/commerce/payment-requests/${id}`);
  if (!data) return <Page title="Receive payment" onBack={back}><Loading error={error} onRetry={reload} /></Page>;
  const arrived: Arrived = {
    name: data.customerName, line: `QR for ${money(data.amountPaise)} · ${data.reference}`,
    form: { ...emptyPayment, mode: 'UPI', amount: rupeesText(data.amountPaise) }, byQr: true, ids: { paymentRequestId: id },
  };
  return <PaymentScreen kind="customer" partyId={data.customerId} arrived={arrived} />;
}

/** The same, from what a customer said. */
export function AnswerArrivedScreen({ id }: { id: string }): ReactElement {
  const { back } = useShop();
  const { data, error, reload } = useLoad<AnswerToCheck>(`/commerce/answers/${id}`);
  if (!data) return <Page title="Receive payment" onBack={back}><Loading error={error} onRetry={reload} /></Page>;
  const arrived: Arrived = { name: data.customerName, line: answerTitle(data), form: paymentFrom(data), byQr: data.kind === 'PAID', ids: { answerId: id } };
  return <PaymentScreen kind="customer" partyId={data.customerId} arrived={arrived} />;
}

export function PaymentScreen({ kind, partyId, arrived }: { kind: PartyKind; partyId: string | null; arrived?: Arrived }): ReactElement {
  const w = words[kind];
  const { api, back, replace, toast, changed } = useShop();
  const parties = useLoad<Record<string, Party[]>>(`/commerce/${kind}s`);
  const [chosen, setChosen] = useState(partyId);
  const owed = parties.data?.[`${kind}s`]?.find((p) => p.id === chosen)?.outstandingPaise ?? 0;
  const [form, setForm] = useState<PaymentForm>(arrived?.form ?? emptyPayment);
  const [dateOk, setDateOk] = useState(true);
  const [key] = useState(newIdempotencyKey);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  /** Saved, with this much still owed and no date for it. */
  const [rest, setRest] = useState<number | null>(null);
  const amount = parseRupees(form.amount);
  const put = (patch: Partial<PaymentForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
  };

  const leave = () => (partyId === chosen ? back() : replace({ name: 'party', kind, id: chosen! }));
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
    const read = readPayment(form, todayIst());
    if (!chosen) return setProblem(`Choose the ${kind}.`);
    if (!read.ok) return setProblem(read.text);
    if (!dateOk) return setProblem('Check the date.');
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      const saved = await api<{ outstandingPaise?: number }>(w.api, {
        method: 'POST', idempotencyKey: key, body: { [w.idField]: chosen, ...read.body, ...arrived?.ids },
      });
      toast(`${money(read.body.amountPaise)} ${w.done}`);
      changed();
      if (kind === 'customer' && (saved.outstandingPaise ?? 0) > 0) await askForRest(saved.outstandingPaise!);
      else leave();
    } catch (e) {
      setProblem(failureText(e));
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <Page title={w.title} onBack={back}>
      {arrived ? (
        <Card>
          <Text style={ui.rowTitle}>{arrived.name}</Text>
          <Text style={ui.muted}>{arrived.line}</Text>
        </Card>
      ) : (
        <Spot name="party" done={chosen}><PartyPicker kind={kind} chosen={chosen} onPick={(p) => { setChosen(p.id); parties.reload(); setProblem(''); }} /></Spot>
      )}
      <Card>
        <Spot name="amount" style={styles.amount}>
          <Field label="Amount (₹)" keyboardType="decimal-pad" value={form.amount} onChangeText={(t) => put({ amount: t })} />
          {owed > 0 && <Btn label={`All ${money(owed)}`} onPress={() => put({ amount: rupeesText(owed) })} />}
        </Spot>
        {chosen !== null && Boolean(amount) && <Text accessibilityLiveRegion="polite" style={ui.muted}>{balanceAfter(kind, owed, amount!)}</Text>}
        {!arrived?.byQr && <Spot name="mode" done={form.mode} style={styles.group}>
          <Text style={styles.label}>{w.how}</Text>
          <Choices label={w.how} even value={form.mode} options={PAYMENT_MODES.map((m) => ({ value: m, label: PAYMENT_LABELS[m] }))} onChange={(mode) => put({ mode })} />
        </Spot>}
        {form.mode !== 'CASH' && <Field label="Reference number (if any)" maxLength={120} autoCorrect={false} value={form.reference} onChangeText={(t) => put({ reference: t })} />}
        <DatePicker label="Date" value={form.date} onChange={(date, ok) => { put({ date }); setDateOk(ok); }} />
      </Card>
      {kind === 'customer' && !arrived && chosen && <QrOnPayment customerId={chosen} amountPaise={amount} owedPaise={owed} byUpi={form.mode === 'UPI'} onProblem={setProblem} />}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <Spot name="save"><SubmitButton label="Save payment" busy={saving} onPress={() => void save()} /></Spot>
      {rest !== null && <PromiseScreen customerId={chosen!} title={`${money(rest)} is still owed. When will they pay?`} owedPaise={rest} promise={null} onClose={leave} />}
    </Page>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    amount: { gap: 12 },
    group: { gap: 8 },
    label: { color: palette.text, fontSize: 15, fontWeight: '500' },
  }),
);
