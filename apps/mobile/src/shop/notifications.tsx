import { NOTIFICATION_WORDS, hourText, latestNews, summaryHour, whenAsked, type AppNotification, type NotificationList, type NotificationSettings } from '@vyavora/contracts';
import { Bell } from 'lucide-react-native';
import { useContext, useEffect, useRef, useState, type ReactElement } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SwitchRow } from '../components/form';
import { palette, themed } from '../theme';
import { InViewContext } from './motion';
import { HourChoice } from './reminders';
import { Btn, Card, Loading, Nothing, Notice, Page, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const EVERY_MS = 30_000;

/** The bell and how many are new. */
export function BellBtn(): ReactElement {
  const { go, changed } = useShop();
  const { data, reload } = useLoad<NotificationList>('/commerce/notifications');
  const inView = useContext(InViewContext);
  useEffect(() => {
    if (!inView) return;
    const timer = setInterval(() => AppState.currentState === 'active' && reload(), EVERY_MS);
    return () => clearInterval(timer);
  }, [inView, reload]);
  // Today's own list comes from the server too, so it loads again with the news.
  const news = data && latestNews(data);
  const known = useRef(news);
  useEffect(() => {
    if (news === null) return;
    if (known.current !== null && known.current !== news) changed();
    known.current = news;
  }, [news, changed]);
  const unread = data?.unread ?? 0;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'} hitSlop={4} style={styles.bell} onPress={() => go({ name: 'notifications' })}>
      <Bell size={21} color={palette.text} />
      {unread > 0 && <View style={styles.count}><Text style={styles.countText}>{unread > 9 ? '9+' : unread}</Text></View>}
    </Pressable>
  );
}

/** Opening an answer, from anywhere, reads what the bell said about it. */
export function useAnswerRead(answerId: string): void {
  const { api, changed } = useShop();
  useEffect(() => {
    api('/commerce/notifications/read', { method: 'POST', body: { answerId } }).then(changed, () => {});
  }, [api, answerId, changed]);
}

export function NotificationsScreen(): ReactElement {
  const { api, back, go, changed } = useShop();
  const { data, error, reload } = useLoad<NotificationList>('/commerce/notifications');
  const [problem, setProblem] = useState('');
  const markRead = (ids?: string[]) =>
    void api('/commerce/notifications/read', { method: 'POST', body: ids ? { ids } : {} }).then(changed, (e: unknown) => setProblem(errorText(e)));
  const open = (n: AppNotification) => {
    if (n.answerId) return go({ name: 'answer', id: n.answerId });
    if (!n.read) markRead([n.id]);
    go({ name: 'party', kind: 'customer', id: n.customerId });
  };
  return (
    <Page title="Notifications" onBack={back}>
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.notifications.length === 0 ? (
        <Nothing art="done">{NOTIFICATION_WORDS.none}</Nothing>
      ) : (
        <>
          {data.unread > 0 && <Btn label="Mark all as read" onPress={() => markRead()} />}
          <View style={ui.list}>
            {data.notifications.map((n, i) => (
              <Pressable key={n.id} accessibilityRole="button" accessibilityLabel={`${n.title}. ${n.body}${n.read ? '' : ' New.'}`} android_ripple={{ color: palette.surface2 }} style={[styles.line, i > 0 && styles.divided]} onPress={() => open(n)}>
                <View style={[styles.dot, !n.read && styles.dotNew]} />
                <View style={ui.fill}>
                  <Text style={[ui.rowTitle, n.read && styles.read]}>{n.title}</Text>
                  <Text style={ui.rowSub}>{n.body}</Text>
                  <Text style={ui.rowSub}>{whenAsked(n.createdAt)}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </Page>
  );
}

/** Settings: notifications on this person's phones. */
export function NotificationSettingsCard(): ReactElement {
  const { data, error, reload } = useLoad<NotificationSettings>('/commerce/notifications/settings');
  return <Card title="Notifications">{data ? <Form key={JSON.stringify(data)} saved={data} /> : <Loading error={error} onRetry={reload} />}</Card>;
}

function Form({ saved }: { saved: NotificationSettings }): ReactElement {
  const { api, toast, changed, push } = useShop();
  const [form, setForm] = useState(saved);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api('/commerce/notifications/settings', { method: 'PUT', body: form });
      toast('Notification settings saved');
      changed();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <SwitchRow label="Notify me on my phone" hint="When a customer says they paid or that an amount is wrong." value={form.pushOn} onChange={(pushOn) => setForm({ ...form, pushOn })} />
      {form.pushOn && <SwitchRow label={`Morning summary at ${hourText(summaryHour(form))}`} hint={NOTIFICATION_WORDS.summary} value={form.summaryOn} onChange={(summaryOn) => setForm({ ...form, summaryOn })} />}
      {form.pushOn && push === 'BLOCKED' && (
        <Notice look="careful">
          <Text style={ui.warnText}>This phone does not let Vyavora show notifications.</Text>
          <Btn label="Open the phone’s settings" onPress={() => void Linking.openSettings()} />
        </Notice>
      )}
      {form.pushOn && push === 'NOT_SET_UP' && <Notice look="careful">Notifications on the phone are not set up in this version of the app. The bell on Today still shows them.</Notice>}
      {form.pushOn && push === 'FAILED' && <Notice look="careful">This phone could not be reached for notifications. It tries again when the app is opened.</Notice>}
      <HourChoice label="Quiet from" value={form.quietFrom} onChange={(quietFrom) => setForm({ ...form, quietFrom })} />
      <HourChoice label="Quiet until" value={form.quietTo} onChange={(quietTo) => setForm({ ...form, quietTo })} />
      <Text style={ui.rowSub}>{NOTIFICATION_WORDS.quiet} The same hour twice means no quiet time.</Text>
      {error !== '' && <Notice look="problem">{error}</Notice>}
      <Btn label={saving ? 'Saving…' : 'Save notification settings'} look="primary" disabled={saving} onPress={() => void save()} />
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    bell: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
    count: { position: 'absolute', top: 4, right: 3, minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#B91C1C' },
    countText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    line: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
    divided: { borderTopWidth: 1, borderColor: palette.lineSoft },
    dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
    dotNew: { backgroundColor: palette.lime },
    read: { fontWeight: '500' },
  }),
);
