import { parseRupees, rupeesText, type CustomerPromise } from '@vyavora/contracts';
import { useState } from 'react';
import { Modal } from '@/components/ui';
import { todayIst } from '@/lib/dates';
import { Btn, Card, Field, Loading, Notice, money, showDate } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** When this customer said they will pay. Nothing shows while they owe nothing. */
export function PromiseCard({ customerId, owedPaise }: { customerId: string; owedPaise: number }) {
  const { data, error, reload } = useLoad<{ promise: CustomerPromise | null }>(`/commerce/customers/${customerId}/promise`);
  const [editing, setEditing] = useState(false);
  if (owedPaise <= 0) return null;
  const promise = data?.promise && data.promise.state !== 'KEPT' ? data.promise : null;
  return (
    <Card title="Promised to pay on">
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {promise ? (
            <div>
              <p className="m-0 text-[17px] font-semibold">{showDate(promise.promisedOn)} · {money(promise.amountPaise)}</p>
              {promise.state === 'MISSED' && <p className="m-0 text-[15px] font-medium text-warning">Promise missed</p>}
              {promise.note && <p className="m-0 text-[15px] text-muted">{promise.note}</p>}
            </div>
          ) : (
            <p className="m-0 text-[15px] text-muted">No date yet.</p>
          )}
          <Btn onClick={() => setEditing(true)}>{promise ? 'Change' : 'Set a date'}</Btn>
        </div>
      )}
      {editing && (
        <PromiseWindow
          customerId={customerId}
          owedPaise={owedPaise}
          promise={promise}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </Card>
  );
}

/** Asks for the date, and if they named one, the amount. */
export function PromiseWindow({ customerId, name, title, owedPaise, promise, onClose, onSaved }: {
  customerId: string;
  name?: string;
  title?: string;
  owedPaise: number;
  promise: CustomerPromise | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { api, pushToast } = useShop();
  const today = todayIst();
  const [date, setDate] = useState(promise && promise.promisedOn >= today ? promise.promisedOn : '');
  const [amount, setAmount] = useState(promise && promise.amountPaise < owedPaise ? rupeesText(promise.amountPaise) : '');
  const [note, setNote] = useState(promise?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const send = async (body: object, done: string) => {
    setSaving(true);
    setError('');
    try {
      await api(`/commerce/customers/${customerId}/promise`, { method: 'PUT', body });
      pushToast(done, name, 'success');
      onSaved();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
      setSaving(false);
    }
  };
  const save = () => {
    const amountPaise = amount.trim() ? parseRupees(amount) : null;
    if (!date || date < today) return setError('Choose today or a later day.');
    if (amount.trim() && !amountPaise) return setError('Enter the amount in rupees, like 500.');
    if (amountPaise && amountPaise > owedPaise) return setError(`They owe ${money(owedPaise)}. Enter that much or less.`);
    void send({ promisedOn: date, ...(amountPaise ? { amountPaise } : {}), ...(note.trim() ? { note: note.trim() } : {}) }, 'Date saved');
  };

  return (
    <Modal open onClose={onClose} title={title ?? (name ? `${name} will pay on` : 'Promised to pay on')}>
      <form
        noValidate
        className="grid gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Date they promised" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
        <Field label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} hint={`Leave empty for all of ${money(owedPaise)}.`} />
        <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="If any" />
        {error && <Notice look="problem">{error}</Notice>}
        <div className="flex flex-wrap gap-2.5">
          <Btn type="submit" look="primary" disabled={saving}>{saving ? 'Saving…' : 'Save date'}</Btn>
          {promise && <Btn disabled={saving} onClick={() => void send({ promisedOn: null }, 'Date removed')}>Remove date</Btn>}
          <Btn look="quiet" onClick={onClose}>Cancel</Btn>
        </div>
      </form>
    </Modal>
  );
}
