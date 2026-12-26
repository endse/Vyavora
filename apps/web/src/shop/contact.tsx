import Link from 'next/link';
import { ArrowUp } from 'lucide-react';
import {
  CHANNEL_LABELS, CONSENT_WAYS, CONSENT_WAY_LABELS, LANGUAGE_LABELS, MESSAGE_LANGUAGES, REMINDER_CHANNELS, channelNote, isOffered,
  type ConsentWay, type ContactSettings, type ReminderChannel,
} from '@vyavora/contracts';
import { useState } from 'react';
import { Pills } from './pickers';
import { Btn, Card, Choice, Loading, Notice } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** How the shop may reach a customer about dues. */
export function ContactCard({ customerId }: { customerId: string }) {
  const path = `/commerce/customers/${customerId}/contact-settings`;
  const { data, error, reload } = useLoad<ContactSettings>(path);
  return (
    <Card title="Reminders">
      {data ? <ContactForm key={JSON.stringify(data)} path={path} saved={data} onSaved={reload} /> : <Loading error={error} onRetry={reload} />}
    </Card>
  );
}

function ContactForm({ path, saved, onSaved }: { path: string; saved: ContactSettings; onSaved: () => void }) {
  const { api, pushToast } = useShop();
  // SMS is not offered yet. What was saved for it stays as it is.
  const [order, setOrder] = useState(() => saved.channels.map((c) => c.channel).filter(isOffered));
  const [allowed, setAllowed] = useState(() => Object.fromEntries(saved.channels.map((c) => [c.channel, c.allowed])) as Record<ReminderChannel, boolean>);
  const [remindersOn, setRemindersOn] = useState(saved.remindersOn);
  const [language, setLanguage] = useState(saved.language);
  const [how, setHow] = useState<ConsentWay | ''>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const newYes = saved.channels.some((c) => allowed[c.channel] && !c.allowed);
  const anyYes = order.some((c) => allowed[c]);

  const save = async () => {
    if (newYes && !how) return setError('Choose how they agreed.');
    setSaving(true);
    setError('');
    try {
      await api(path, { method: 'PUT', body: { remindersOn: remindersOn && anyYes, channelOrder: [...order, ...REMINDER_CHANNELS.filter((c) => !isOffered(c))], language, allowed, ...(newYes ? { how } : {}) } });
      pushToast('Reminder settings saved', undefined, 'success');
      onSaved();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4">
      <p className="m-0 text-[15px] text-muted">Reminders go only by the ways they agreed to, and follow the shop’s <Link href="/settings" className="focus-ring rounded font-semibold text-lime underline">reminder rules</Link>.</p>
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-1.5 p-0 text-[15px] font-medium">Where they agreed to get reminders, the first one to try on top</legend>
        {order.map((channel, i) => {
          const now = saved.channels.find((c) => c.channel === channel)!;
          return (
            <div key={channel} className="flex items-center gap-2 rounded-xl border border-linesoft py-1.5 pl-4 pr-1.5">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                <input
                  type="checkbox"
                  checked={allowed[channel]}
                  disabled={!now.contact}
                  onChange={(e) => setAllowed({ ...allowed, [channel]: e.target.checked })}
                  className="h-5 w-5 shrink-0 accent-lime"
                />
                <span className="min-w-0">
                  <span className="block text-[16px] font-medium">{CHANNEL_LABELS[channel]}</span>
                  <span className={now.askAgain ? 'block text-[14px] text-warning' : 'block text-[14px] text-muted'}>{channelNote(now)}</span>
                </span>
              </label>
              {i > 0 && (
                <Btn look="quiet" aria-label={`Try ${CHANNEL_LABELS[channel]} earlier`} className="w-11 px-0" onClick={() => setOrder([...order.slice(0, i - 1), channel, order[i - 1]!, ...order.slice(i + 1)])}>
                  <ArrowUp size={18} />
                </Btn>
              )}
            </div>
          );
        })}
      </fieldset>
      {newYes && (
        <Choice label="How did they agree?" value={how} onChange={(e) => setHow(e.target.value as ConsentWay)}>
          <option value="" disabled>Choose</option>
          {CONSENT_WAYS.map((w) => <option key={w} value={w}>{CONSENT_WAY_LABELS[w]}</option>)}
        </Choice>
      )}
      <label className="flex min-h-11 items-center gap-3 text-[16px]">
        <input type="checkbox" checked={remindersOn && anyYes} disabled={!anyYes} onChange={(e) => setRemindersOn(e.target.checked)} className="h-5 w-5 shrink-0 accent-lime" />
        <span>Remind this customer about dues{!anyYes && <span className="block text-[14px] text-muted">They must agree to at least one way first.</span>}</span>
      </label>
      <div>
        <p className="m-0 mb-1.5 text-[15px] font-medium">Language of messages</p>
        <Pills label="Language of messages" options={MESSAGE_LANGUAGES.map((l) => [l, LANGUAGE_LABELS[l]] as const)} value={language} onChange={setLanguage} />
      </div>
      {error && <Notice look="problem">{error}</Notice>}
      <Btn look="primary" className="justify-self-start" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save reminder settings'}</Btn>
    </div>
  );
}
