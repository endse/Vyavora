import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell } from 'lucide-react';
import { NOTIFICATION_WORDS, hourText, latestNews, summaryHour, whenAsked, type AppNotification, type NotificationList, type NotificationSettings } from '@vyavora/contracts';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { HourChoice, Tick } from './reminders';
import { Btn, Card, Loading, Nothing, Notice, Page } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const EVERY_MS = 30_000;
const CHANGED = 'vyavora-notifications-read';
const NEWS = 'vyavora-notifications-new';

/** Loaded again on every page, now and then, and when some were read. */
function useNotifications() {
  const pathname = usePathname();
  const loaded = useLoad<NotificationList>('/commerce/notifications');
  const { reload } = loaded;
  const [first] = useState(pathname);
  useEffect(() => {
    if (pathname !== first) reload();
  }, [pathname, first, reload]);
  useEffect(() => {
    const look = () => document.visibilityState === 'visible' && reload();
    const timer = window.setInterval(look, EVERY_MS);
    document.addEventListener('visibilitychange', look);
    window.addEventListener(CHANGED, reload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener(CHANGED, reload);
    };
  }, [reload]);
  return loaded;
}

/** The bell and how many are new. */
export function BellLink({ className, label }: { className: string; label?: boolean }) {
  const { data } = useNotifications();
  const unread = data?.unread ?? 0;
  const news = data && latestNews(data);
  const known = useRef(news);
  useEffect(() => {
    if (news === null) return;
    if (known.current !== null && known.current !== news) window.dispatchEvent(new Event(NEWS));
    known.current = news;
  }, [news]);
  return (
    <Link href="/notifications" aria-label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'} className={className}>
      <span className="relative">
        <Bell size={label ? 19 : 22} />
        {unread > 0 && <span aria-hidden className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-danger px-1 text-center text-[12px] font-bold leading-[18px] text-white">{unread > 9 ? '9+' : unread}</span>}
      </span>
      {label && 'Notifications'}
    </Link>
  );
}

/** Loads a page's own data again when the bell has something new. */
export function useNews(reload: () => void) {
  useEffect(() => {
    window.addEventListener(NEWS, reload);
    return () => window.removeEventListener(NEWS, reload);
  }, [reload]);
}

/** Opening an answer, from anywhere, reads what the bell said about it. */
export function useAnswerRead(answerId: string) {
  const { api } = useShop();
  useEffect(() => {
    api('/commerce/notifications/read', { method: 'POST', body: { answerId } }).then(() => window.dispatchEvent(new Event(CHANGED)), () => {});
  }, [api, answerId]);
}

const pageOf = (n: AppNotification) => (n.answerId ? `/answers/${n.answerId}` : `/customers/${n.customerId}`);

export function NotificationsPage() {
  const { api } = useShop();
  const { data, error, reload } = useNotifications();
  const [problem, setProblem] = useState('');
  const markRead = (ids?: string[]) =>
    api('/commerce/notifications/read', { method: 'POST', body: ids ? { ids } : {} }).then(
      () => window.dispatchEvent(new Event(CHANGED)),
      (e: unknown) => setProblem(errorText(e)),
    );
  return (
    <Page title="Notifications" back={{ href: '/', label: 'Today' }} actions={(data?.unread ?? 0) > 0 && <Btn onClick={() => void markRead()}>Mark all as read</Btn>}>
      {problem && <Notice look="problem" className="mb-4">{problem}</Notice>}
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.notifications.length === 0 ? (
        <Nothing art="done">{NOTIFICATION_WORDS.none}</Nothing>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {data.notifications.map((n) => (
            <li key={n.id}>
              <Link href={pageOf(n)} onClick={() => !n.read && !n.answerId && void markRead([n.id])} className="focus-ring flex items-start gap-3 px-5 py-3.5 hover:bg-surface2">
                <span aria-hidden className={cn('mt-2 h-2.5 w-2.5 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-lime')} />
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-[16px]', !n.read && 'font-semibold')}>{n.title}{!n.read && <span className="sr-only"> (new)</span>}</span>
                  <span className="block text-[14px] text-muted">{n.body}</span>
                </span>
                <span className="shrink-0 text-[14px] text-muted">{whenAsked(n.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

/** Settings: notifications on this person's phones. */
export function NotificationSettingsCard() {
  const { data, error, reload } = useLoad<NotificationSettings>('/commerce/notifications/settings');
  return <Card title="Notifications on your phone">{data ? <Form key={JSON.stringify(data)} saved={data} onSaved={reload} /> : <Loading error={error} onRetry={reload} />}</Card>;
}

function Form({ saved, onSaved }: { saved: NotificationSettings; onSaved: () => void }) {
  const { api, pushToast } = useShop();
  const [form, setForm] = useState(saved);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api('/commerce/notifications/settings', { method: 'PUT', body: form });
      pushToast('Notification settings saved', undefined, 'success');
      onSaved();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="grid gap-4">
      <Tick label="Notify me on my phone" note="When a customer says they paid or that an amount is wrong. The Vyavora app must be signed in there." checked={form.pushOn} onChange={(pushOn) => setForm({ ...form, pushOn })} />
      {form.pushOn && <Tick label={`Morning summary at ${hourText(summaryHour(form))}`} note={NOTIFICATION_WORDS.summary} checked={form.summaryOn} onChange={(summaryOn) => setForm({ ...form, summaryOn })} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <HourChoice label="Quiet from" value={form.quietFrom} onChange={(quietFrom) => setForm({ ...form, quietFrom })} />
        <HourChoice label="Quiet until" value={form.quietTo} onChange={(quietTo) => setForm({ ...form, quietTo })} />
      </div>
      <p className="m-0 text-[14px] text-muted">{NOTIFICATION_WORDS.quiet} The same hour twice means no quiet time.</p>
      {error && <Notice look="problem">{error}</Notice>}
      <Btn look="primary" className="justify-self-start" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save notification settings'}</Btn>
    </div>
  );
}
