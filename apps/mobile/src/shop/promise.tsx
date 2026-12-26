import { parseRupees, rupeesText, type CustomerPromise } from '@vyavora/contracts';
import { useState, type ReactElement } from 'react';
import { Text } from 'react-native';
import { Field, Screen, SubmitButton } from '../components/form';
import { todayIst } from '../lib/dates';
import { AheadPicker } from './pickers';
import { Btn, Card, Loading, Notice, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** When this customer said they will pay. Nothing shows while they owe nothing. */
export function PromiseCard({ customerId, owedPaise }: { customerId: string; owedPaise: number }): ReactElement | null {
  const { data, error, reload } = useLoad<{ promise: CustomerPromise | null }>(`/commerce/customers/${customerId}/promise`);
  const [editing, setEditing] = useState(false);
  if (owedPaise <= 0) return null;
  const promise = data?.promise && data.promise.state !== 'KEPT' ? data.promise : null;
  return (
    <Card title="Promised to pay on">
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          {promise ? (
            <>
              <Text style={ui.rowTitle}>{showDate(promise.promisedOn)} · {money(promise.amountPaise)}</Text>
              {promise.state === 'MISSED' && <Text style={ui.warnText}>Promise missed</Text>}
              {promise.note && <Text style={ui.muted}>{promise.note}</Text>}
            </>
          ) : (
            <Text style={ui.muted}>No date yet.</Text>
          )}
          <Btn label={promise ? 'Change date' : 'Set a date'} onPress={() => setEditing(true)} />
        </>
      )}
      {editing && <PromiseScreen customerId={customerId} owedPaise={owedPaise} promise={promise} onClose={() => setEditing(false)} />}
    </Card>
  );
}

/** Asks for the date, and if they named one, the amount. */
export function PromiseScreen({ customerId, name, title, owedPaise, promise, onClose }: {
  customerId: string;
  name?: string;
  title?: string;
  owedPaise: number;
  promise: CustomerPromise | null;
  onClose: () => void;
}): ReactElement {
  const { api, toast, changed } = useShop();
  const today = todayIst();
  const [date, setDate] = useState(promise && promise.promisedOn >= today ? promise.promisedOn : '');
  const [dateOk, setDateOk] = useState(true);
  const [amount, setAmount] = useState(promise && promise.amountPaise < owedPaise ? rupeesText(promise.amountPaise) : '');
  const [note, setNote] = useState(promise?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const send = async (body: object, done: string) => {
    setSaving(true);
    setError('');
    try {
      await api(`/commerce/customers/${customerId}/promise`, { method: 'PUT', body });
      toast(done);
      changed();
      onClose();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
      setSaving(false);
    }
  };
  const save = () => {
    const amountPaise = amount.trim() ? parseRupees(amount) : null;
    if (!date || !dateOk || date < today) return setError('Choose today or a later day.');
    if (amount.trim() && !amountPaise) return setError('Enter the amount in rupees, like 500.');
    if (amountPaise && amountPaise > owedPaise) return setError(`They owe ${money(owedPaise)}. Enter that much or less.`);
    void send({ promisedOn: date, ...(amountPaise ? { amountPaise } : {}), ...(note.trim() ? { note: note.trim() } : {}) }, 'Date saved');
  };

  return (
    <Screen title={title ?? (name ? `${name} will pay on` : 'Promised to pay on')} onBack={onClose}>
      <AheadPicker
        label="Date they promised"
        from={today}
        value={date}
        days={[{ days: 0, label: 'Today' }, { days: 1, label: 'Tomorrow' }, { days: 7, label: 'In 7 days' }]}
        onChange={(next) => {
          setDate(next);
          setError('');
        }}
        onOk={setDateOk}
      />
      <Field label="Amount (₹)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} hint={`Leave empty for all of ${money(owedPaise)}.`} />
      <Field label="Note (if any)" value={note} onChangeText={setNote} maxLength={300} />
      {error !== '' && <Notice look="problem">{error}</Notice>}
      <SubmitButton label="Save date" busy={saving} onPress={save} />
      {promise && <Btn label="Remove date" disabled={saving} onPress={() => void send({ promisedOn: null }, 'Date removed')} />}
    </Screen>
  );
}
