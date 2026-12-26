import { FileText, PauseCircle, PlayCircle, Send } from 'lucide-react';
import {
  CHANNEL_LABELS, MESSAGE_KIND_LABELS, MESSAGE_STATUS_LABELS, OFFERED_CHANNELS, REMINDER_WORDS, SENDER_LABELS, hourText, messageLine, payByDate, readRules, reminderStatusText, rulesForm,
  sentSummary, signInText, skipText, whenAsked,
  type CustomerMessage, type CustomerMessages, type ReminderReview, type ReminderRulesView, type RulesForm, type SentReminder,
} from '@vyavora/contracts';
import { useEffect, useId, useState } from 'react';
import { Modal } from '@/components/ui';
import { todayIst } from '@/lib/dates';
import { PdfFile } from './pdf-file';
import { Btn, Card, Choice, Field, Loading, Notice, money } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** What went to a customer, what goes next, and sending one now. */
export function MessagesCard({ customerId, name, owedPaise }: { customerId: string; name: string; owedPaise: number }) {
  const { api, pushToast } = useShop();
  const path = `/commerce/customers/${customerId}`;
  const { data, error, reload } = useLoad<CustomerMessages>(`${path}/messages`);
  const [open, setOpen] = useState<'SEND' | 'PAUSE' | 'PDF' | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async (method: string, where: string, body: object, done: string) => {
    setBusy(true);
    setProblem('');
    try {
      await api(`${path}${where}`, { method, body });
      pushToast(done, name, 'success');
      setOpen(null);
      reload();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const status = data?.status;
  return (
    <Card title="Messages">
      {!data || !status ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-3">
          <p className="m-0 text-[15px]">{reminderStatusText(status)}</p>
          {status.pause?.reason && <p className="m-0 text-[15px] text-muted">Reason: {status.pause.reason}</p>}
          {!status.byHand.send && status.auto.send === false && status.byHand.reason !== status.auto.reason && status.duePaise > 0 && (
            <p className="m-0 text-[15px] text-muted">Not possible to send now: {skipText(status.byHand)}</p>
          )}
          <div className="flex flex-wrap gap-2.5">
            {owedPaise > 0 && <Btn look="primary" disabled={!status.byHand.send} onClick={() => setOpen('SEND')}><Send size={18} /> Send now</Btn>}
            {status.pause ? (
              <Btn disabled={busy} onClick={() => void change('PUT', '/reminder-pause', { paused: false }, 'Reminders start again')}><PlayCircle size={18} /> Start again</Btn>
            ) : (
              <Btn onClick={() => setOpen('PAUSE')}><PauseCircle size={18} /> Pause</Btn>
            )}
            {owedPaise > 0 && <Btn onClick={() => setOpen('PDF')}><FileText size={18} /> Unpaid bills PDF</Btn>}
          </div>
          <p className="m-0 text-[15px] text-muted">{signInText(status.lastSignIn, whenAsked)}</p>
          {status.openLinks > 0 && (
            <div>
              <Btn look="quiet" disabled={busy} onClick={() => void change('POST', '/links/switch-off', {}, 'Payment links switched off')}>
                Switch off {status.openLinks} payment {status.openLinks === 1 ? 'link' : 'links'}
              </Btn>
              <p className="m-0 text-[14px] text-muted">{REMINDER_WORDS.linksOff}</p>
            </div>
          )}
          {problem && <Notice look="problem">{problem}</Notice>}
          {data.messages.length === 0 ? (
            <p className="m-0 text-[15px] text-muted">No message yet.</p>
          ) : (
            <ul aria-label="Messages" className="m-0 max-h-[420px] list-none divide-y divide-linesoft overflow-y-auto p-0">
              {data.messages.map((m) => <Message key={m.id} message={m} />)}
            </ul>
          )}
        </div>
      )}
      {open === 'SEND' && <SendWindow customerIds={[customerId]} onClose={() => setOpen(null)} onSent={reload} />}
      {open === 'PAUSE' && <PauseWindow busy={busy} onClose={() => setOpen(null)} onSave={(body) => void change('PUT', '/reminder-pause', body, 'Reminders paused')} />}
      <Modal open={open === 'PDF'} onClose={() => setOpen(null)} title="Unpaid bills">
        <div className="grid gap-4 p-5">
          <p className="m-0 text-[15px] text-muted">The first page adds up what is still due. Each unpaid bill follows.</p>
          <PdfFile path={`${path}/unpaid-bills.pdf`} name={`Unpaid bills ${name}`} what="unpaid bills" />
        </div>
      </Modal>
    </Card>
  );
}

function Message({ message: m }: { message: CustomerMessage }) {
  return (
    <li className="py-2.5 text-[15px]">
      <div className="flex justify-between gap-3">
        <span className="font-medium">{MESSAGE_KIND_LABELS[m.kind]} · {money(m.amountPaise)}</span>
        <span className="shrink-0 text-[14px] text-muted">{whenAsked(m.createdAt)}</span>
      </div>
      <p className={`m-0 text-[14px] ${m.status === 'FAILED' || m.status === 'UNKNOWN' ? 'text-warning' : 'text-muted'}`}>{messageLine(m)}{m.withPdf && ' · With PDF'}</p>
      {m.why && <p className="m-0 text-[14px] text-muted">{m.why}</p>}
      {m.status === 'UNKNOWN' && <p className="m-0 text-[14px] text-muted">{REMINDER_WORDS.unknown}</p>}
      {m.text && (
        <details className="text-[14px]">
          <summary className="focus-ring cursor-pointer rounded text-lime">What it said</summary>
          <p className="m-0 mt-1 whitespace-pre-line break-words">{m.text}</p>
        </details>
      )}
    </li>
  );
}

function PauseWindow({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (body: object) => void }) {
  const first = payByDate(todayIst(), 1);
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title="Pause reminders">
      <form noValidate className="grid gap-4 p-5" onSubmit={(e) => { e.preventDefault(); onSave({ paused: true, ...(until ? { until } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) }); }}>
        <Field label="Start again on" type="date" min={first} value={until} onChange={(e) => setUntil(e.target.value)} hint="Leave empty to pause until you start them again." />
        <Field label="Reason" value={reason} maxLength={300} placeholder="If any" onChange={(e) => setReason(e.target.value)} />
        <div className="flex gap-2.5">
          <Btn type="submit" look="primary" disabled={busy || (until !== '' && until < first)}>{busy ? 'Saving…' : 'Pause reminders'}</Btn>
          <Btn look="quiet" onClick={onClose}>Cancel</Btn>
        </div>
      </form>
    </Modal>
  );
}

/** Shows what each one would get before anything goes, then what became of it. */
export function SendWindow({ customerIds, onClose, onSent }: { customerIds: string[]; onClose: () => void; onSent: () => void }) {
  const { api } = useShop();
  const [list, setList] = useState<ReminderReview[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [withPdf, setWithPdf] = useState(false);
  const [sent, setSent] = useState<SentReminder[] | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const ids = customerIds.join();
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    api<{ reminders: ReminderReview[] }>('/commerce/reminders/review', { method: 'POST', body: { customerIds: ids.split(',') } }).then(
      ({ reminders }) => {
        if (!current) return;
        setList(reminders);
        setChosen(new Set(reminders.filter((r) => r.check.send).map((r) => r.customerId)));
      },
      (e: unknown) => current && setError(errorText(e)),
    );
    return () => {
      current = false;
    };
  }, [api, ids, round]);

  const send = async () => {
    setSending(true);
    setError('');
    try {
      const reply = await api<{ sent: SentReminder[] }>('/commerce/reminders/send', { method: 'POST', body: { customerIds: [...chosen], ...(withPdf ? { withPdf } : {}) } });
      setSent(reply.sent);
    } catch (e) {
      // Some may have gone. Sending again is safe: nobody gets two on one day.
      setError(errorText(e));
    } finally {
      setSending(false);
      onSent();
    }
  };
  const one = list?.length === 1;
  return (
    <Modal open onClose={onClose} title={sent ? sentSummary(sent) : one ? `Remind ${list[0]!.name}` : 'Send reminders'}>
      <div className="grid gap-4 p-5">
        {sent ? (
          <>
            <ul aria-label="Results" className="m-0 list-none divide-y divide-linesoft p-0">
              {sent.map((s) => (
                <li key={s.customerId} className="py-2 text-[15px]">
                  <span className="font-medium">{s.name}</span> <span className="text-muted">{MESSAGE_STATUS_LABELS[s.status]}{s.channel && ` · ${CHANNEL_LABELS[s.channel]}`}</span>
                  {s.why && <span className="block text-[14px] text-muted">{s.why}</span>}
                </li>
              ))}
            </ul>
            <Btn look="primary" onClick={onClose}>Close</Btn>
          </>
        ) : !list ? (
          <Loading error={error} onRetry={() => setRound((n) => n + 1)} />
        ) : (
          <>
            <ul aria-label="Who gets a reminder" className="m-0 max-h-[50vh] list-none divide-y divide-linesoft overflow-y-auto p-0">
              {list.map((r) => (
                <li key={r.customerId} className="py-2.5">
                  <label className="flex items-start gap-3">
                    {!one && (
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 shrink-0 accent-lime"
                        disabled={!r.check.send}
                        checked={chosen.has(r.customerId)}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(r.customerId);
                          else next.delete(r.customerId);
                          setChosen(next);
                        }}
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-3 text-[16px] font-medium"><span className="truncate">{r.name}</span><span>{money(r.duePaise)}</span></span>
                      <span className="block text-[14px] text-muted">{r.check.send ? `${CHANNEL_LABELS[r.channel!]} · ${r.contact}` : skipText(r.check)}</span>
                    </span>
                  </label>
                  {r.check.send && (one ? <p className="m-0 mt-2 whitespace-pre-line break-words rounded-xl bg-surface2 p-3 text-[15px]">{r.text}</p> : (
                    <details className="pl-8 text-[14px]"><summary className="focus-ring cursor-pointer rounded text-lime">What it says</summary><p className="m-0 mt-1 whitespace-pre-line break-words">{r.text}</p></details>
                  ))}
                </li>
              ))}
            </ul>
            {chosen.size > 0 && (
              <label className="flex min-h-11 items-center gap-3 text-[16px]">
                <input type="checkbox" checked={withPdf} onChange={(e) => setWithPdf(e.target.checked)} className="h-5 w-5 shrink-0 accent-lime" />
                <span>Add the PDF of unpaid bills<span className="block text-[14px] text-muted">The first reminder has it anyway.</span></span>
              </label>
            )}
            {error && <Notice look="problem">{error} Nobody gets two reminders on one day, so you can try again.</Notice>}
            <div className="flex gap-2.5">
              <Btn look="primary" disabled={sending || chosen.size === 0} onClick={() => void send()}><Send size={18} /> {sending ? 'Sending…' : one ? 'Send' : `Send ${chosen.size}`}</Btn>
              <Btn look="quiet" onClick={onClose}>Cancel</Btn>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Settings: when reminders go, and to whom while testing. */
export function ReminderRulesCard() {
  const { data, error, reload } = useLoad<ReminderRulesView>('/commerce/reminders/rules');
  return <Card title="Messages to customers">{data ? <Rules key={JSON.stringify(data.rules)} view={data} onSaved={reload} /> : <Loading error={error} onRetry={reload} />}</Card>;
}

const HOURS = Array.from({ length: 25 }, (_, hour) => hour);
export const HourChoice = ({ label, value, from = 0, to = 23, onChange }: { label: string; value: number; from?: number; to?: number; onChange: (hour: number) => void }) => (
  <Choice label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
    {HOURS.slice(from, to + 1).map((h) => <option key={h} value={h}>{hourText(h)}</option>)}
  </Choice>
);
export const Tick = ({ label, note, checked, onChange }: { label: string; note?: string; checked: boolean; onChange: (on: boolean) => void }) => (
  <label className="flex min-h-11 items-start gap-3 text-[16px]">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-lime" />
    <span>{label}{note && <span className="block text-[14px] text-muted">{note}</span>}</span>
  </label>
);

function Rules({ view, onSaved }: { view: ReminderRulesView; onSaved: () => void }) {
  const { api, pushToast } = useShop();
  const [form, setForm] = useState<RulesForm>(() => rulesForm(view.rules));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const listId = useId();
  const put = (part: Partial<RulesForm>) => {
    setForm({ ...form, ...part });
    setError('');
  };
  const text = (key: 'daysBefore' | 'daysAfter' | 'gapDays' | 'maxCount' | 'minDue' | 'minPart') => ({
    value: form[key], inputMode: key === 'minDue' || key === 'minPart' ? ('decimal' as const) : ('numeric' as const), onChange: (e: React.ChangeEvent<HTMLInputElement>) => put({ [key]: e.target.value }),
  });
  const save = async () => {
    const read = readRules(form);
    if (!read.ok) return setError(read.text);
    setSaving(true);
    try {
      await api('/commerce/reminders/rules', { method: 'PUT', body: read.rules });
      pushToast('Reminder rules saved', undefined, 'success');
      onSaved();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };
  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Tick label="Send reminders by themselves" note={REMINDER_WORDS.one} checked={form.on} onChange={(on) => put({ on })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Days before the pay-by date" {...text('daysBefore')} hint="Leave empty for no reminder before it." />
        <Field label="Days late before the first one" {...text('daysAfter')} />
        <Field label="Days between two reminders" {...text('gapDays')} />
        <Field label="Most reminders for one due" {...text('maxCount')} />
        <Field label="Smallest due to remind about (₹)" {...text('minDue')} />
        <Field label="Smallest part payment (₹)" {...text('minPart')} hint={REMINDER_WORDS.part} />
        <HourChoice label="Send from" value={form.fromHour} onChange={(fromHour) => put({ fromHour })} />
        <HourChoice label="Send until" value={form.toHour} from={1} to={24} onChange={(toHour) => put({ toHour })} />
      </div>
      <p className="m-0 text-[14px] text-muted">{REMINDER_WORDS.hours}</p>
      <Tick label="Send each new bill" note={REMINDER_WORDS.bills} checked={form.sendBills} onChange={(sendBills) => put({ sendBills })} />
      <Tick label="Say when a payment is recorded" note={REMINDER_WORDS.payments} checked={form.sendPayments} onChange={(sendPayments) => put({ sendPayments })} />
      <Tick label="Send to real customers" note={REMINDER_WORDS.live} checked={form.live} onChange={(live) => put({ live })} />
      {!form.live && (
        <div>
          <label htmlFor={listId} className="mb-1.5 block text-[15px] font-medium">Test list</label>
          <textarea id={listId} rows={3} value={form.testContacts} onChange={(e) => put({ testContacts: e.target.value })} placeholder="Phone number or email, one on each line" className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[16px] text-ink outline-none placeholder:text-faint focus:border-lime focus:ring-2 focus:ring-lime/25" />
        </div>
      )}
      <dl aria-label="Ways of sending" className="m-0 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-[15px]">
        {OFFERED_CHANNELS.map((c) => <div key={c} className="contents"><dt className="text-muted">{CHANNEL_LABELS[c]}</dt><dd className="m-0">{SENDER_LABELS[view.senders[c]]}</dd></div>)}
      </dl>
      {error && <Notice look="problem">{error}</Notice>}
      <Btn type="submit" look="primary" className="justify-self-start" disabled={saving}>{saving ? 'Saving…' : 'Save reminder rules'}</Btn>
    </form>
  );
}
