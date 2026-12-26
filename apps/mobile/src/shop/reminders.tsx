import {
  CHANNEL_LABELS, MESSAGE_KIND_LABELS, MESSAGE_STATUS_LABELS, OFFERED_CHANNELS, REMINDER_WORDS, SENDER_LABELS, hourText, messageLine, payByDate, readRules, reminderStatusText, rulesForm,
  sentSummary, signInText, skipText, whenAsked,
  type CustomerMessage, type CustomerMessages, type ReminderReview, type ReminderRulesView, type RulesForm, type SentReminder,
} from '@vyavora/contracts';
import { ChevronDown, FileText, Pause, Play, Send } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Field, Screen, SubmitButton, SwitchRow } from '../components/form';
import { todayIst } from '../lib/dates';
import { palette, themed } from '../theme';
import { fetchUnpaidBills } from './bill-pdf';
import { PdfButtons } from './pdf-buttons';
import { AheadPicker } from './pickers';
import { Btn, Card, Loading, Notice, money, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** What went to a customer, what goes next, and sending one now. */
export function MessagesCard({ customerId, name, owedPaise }: { customerId: string; name: string; owedPaise: number }): ReactElement {
  const { api, toast, changed } = useShop();
  const path = `/commerce/customers/${customerId}`;
  const { data, error, reload } = useLoad<CustomerMessages>(`${path}/messages`);
  const [open, setOpen] = useState<'SEND' | 'PAUSE' | 'PDF' | 'ALL' | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => setOpen(null);
  const change = async (method: string, where: string, body: object, done: string) => {
    setBusy(true);
    setProblem('');
    try {
      await api(`${path}${where}`, { method, body });
      toast(done);
      close();
      changed();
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
        <>
          <Text style={styles.text}>{reminderStatusText(status)}</Text>
          {status.pause?.reason ? <Text style={ui.muted}>Reason: {status.pause.reason}</Text> : null}
          {!status.byHand.send && status.auto.send === false && status.byHand.reason !== status.auto.reason && status.duePaise > 0 && (
            <Text style={ui.muted}>Not possible to send now: {skipText(status.byHand)}</Text>
          )}
          <View style={ui.pair}>
            {owedPaise > 0 && <Btn label="Send now" icon={Send} look="primary" style={ui.fill} disabled={!status.byHand.send} onPress={() => setOpen('SEND')} />}
            {status.pause ? (
              <Btn label="Start again" accessibilityLabel="Start reminders again" icon={Play} style={ui.fill} disabled={busy} onPress={() => void change('PUT', '/reminder-pause', { paused: false }, 'Reminders start again')} />
            ) : (
              <Btn label="Pause" accessibilityLabel="Pause reminders" icon={Pause} style={ui.fill} onPress={() => setOpen('PAUSE')} />
            )}
          </View>
          {owedPaise > 0 && <Btn label="Unpaid bills PDF" icon={FileText} onPress={() => setOpen('PDF')} />}
          <Text style={ui.muted}>{signInText(status.lastSignIn, whenAsked)}</Text>
          {status.openLinks > 0 && (
            <View style={styles.tight}>
              <Btn label={`Switch off ${status.openLinks} payment ${status.openLinks === 1 ? 'link' : 'links'}`} look="quiet" disabled={busy} onPress={() => void change('POST', '/links/switch-off', {}, 'Payment links switched off')} />
              <Text style={ui.rowSub}>{REMINDER_WORDS.linksOff}</Text>
            </View>
          )}
          {problem !== '' && open !== 'PAUSE' && <Notice look="problem">{problem}</Notice>}
          {data.messages.length === 0 ? <Text style={ui.muted}>No message yet.</Text> : <Message message={data.messages[0]!} />}
          {data.messages.length > 1 && <Btn label={`All ${data.messages.length} messages`} onPress={() => setOpen('ALL')} />}
        </>
      )}
      {open === 'SEND' && <SendScreen customerIds={[customerId]} onClose={close} />}
      {open === 'PAUSE' && <PauseScreen busy={busy} problem={problem} onClose={close} onSave={(body) => void change('PUT', '/reminder-pause', body, 'Reminders paused')} />}
      {open === 'PDF' && (
        <Screen title="Unpaid bills" onBack={close}>
          <Text style={ui.muted}>The first page adds up what is still due. Each unpaid bill follows.</Text>
          <PdfButtons what="unpaid bills" fetch={(baseUrl, paper) => fetchUnpaidBills(baseUrl, customerId, name, paper)} />
        </Screen>
      )}
      {open === 'ALL' && (
        <Screen title={`Messages to ${name}`} onBack={close}>
          {data?.messages.map((m, i) => (
            <View key={m.id} style={i > 0 && styles.divided}><Message message={m} /></View>
          ))}
        </Screen>
      )}
    </Card>
  );
}

function Message({ message: m }: { message: CustomerMessage }): ReactElement {
  return (
    <View>
      <Text style={ui.rowTitle}>{MESSAGE_KIND_LABELS[m.kind]} · {money(m.amountPaise)}</Text>
      <Text style={ui.rowSub}>{whenAsked(m.createdAt)}</Text>
      <Text style={[ui.rowSub, (m.status === 'FAILED' || m.status === 'UNKNOWN') && { color: palette.amber }]}>{messageLine(m)}{m.withPdf && ' · With PDF'}</Text>
      {m.why ? <Text style={ui.rowSub}>{m.why}</Text> : null}
      {m.status === 'UNKNOWN' && <Text style={ui.rowSub}>{REMINDER_WORDS.unknown}</Text>}
      {m.text ? <Said label="What it said" text={m.text} /> : null}
    </View>
  );
}

/** The words of a message, shown when wanted. */
function Said({ label, text }: { label: string; text: string }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={label} style={styles.said} onPress={() => setOpen(!open)}>
        <Text style={styles.saidText}>{label}</Text>
        <ChevronDown size={17} color={palette.lime} style={open && styles.turned} />
      </Pressable>
      {open && <Text style={styles.words}>{text}</Text>}
    </>
  );
}

function PauseScreen({ busy, problem, onClose, onSave }: { busy: boolean; problem: string; onClose: () => void; onSave: (body: object) => void }): ReactElement {
  const today = todayIst();
  const [until, setUntil] = useState('');
  const [ok, setOk] = useState(true);
  const [reason, setReason] = useState('');
  return (
    <Screen title="Pause reminders" onBack={onClose}>
      <AheadPicker label="Start again on" from={payByDate(today, 1)} value={until} days={[{ days: 6, label: 'In 7 days' }, { days: 29, label: 'In 30 days' }]} onChange={setUntil} onOk={setOk} />
      <Text style={ui.rowSub}>Choose no day to pause until you start them again.</Text>
      <Field label="Reason (if any)" value={reason} maxLength={300} onChangeText={setReason} />
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <SubmitButton label="Pause reminders" busy={busy} disabled={!ok} onPress={() => onSave({ paused: true, ...(until ? { until } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) })} />
    </Screen>
  );
}

/** Shows what each one would get before anything goes, then what became of it. */
export function SendScreen({ customerIds, onClose }: { customerIds: string[]; onClose: () => void }): ReactElement {
  const { api, changed } = useShop();
  const [list, setList] = useState<ReminderReview[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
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
        setChosen(reminders.filter((r) => r.check.send).map((r) => r.customerId));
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
      const reply = await api<{ sent: SentReminder[] }>('/commerce/reminders/send', { method: 'POST', body: { customerIds: chosen, ...(withPdf ? { withPdf } : {}) } });
      setSent(reply.sent);
    } catch (e) {
      // Some may have gone. Sending again is safe: nobody gets two on one day.
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };
  // The lists under this screen load again only when it closes, or a customer sent to would leave the list shown here.
  const close = () => {
    if (sent || error) changed();
    onClose();
  };
  const one = list?.length === 1;
  return (
    <Screen title={sent ? sentSummary(sent) : one ? `Remind ${list[0]!.name}` : 'Send reminders'} onBack={close}>
      {sent ? (
        <>
          <View style={ui.list}>
            {sent.map((s, i) => (
              <View key={s.customerId} style={[styles.result, i > 0 && styles.line]}>
                <Text style={ui.rowTitle}>{s.name}</Text>
                <Text style={ui.rowSub}>{MESSAGE_STATUS_LABELS[s.status]}{s.channel && ` · ${CHANNEL_LABELS[s.channel]}`}</Text>
                {s.why ? <Text style={ui.rowSub}>{s.why}</Text> : null}
              </View>
            ))}
          </View>
          <Btn label="Close" look="primary" onPress={close} />
        </>
      ) : !list ? (
        <Loading error={error} onRetry={() => setRound((n) => n + 1)} />
      ) : (
        <>
          <View style={ui.list}>
            {list.map((r, i) => {
              const note = `${money(r.duePaise)}\n${r.check.send ? `${CHANNEL_LABELS[r.channel!]} · ${r.contact}` : skipText(r.check)}`;
              return (
                <View key={r.customerId} style={[styles.result, i > 0 && styles.line]}>
                  {!one && r.check.send ? (
                    <SwitchRow label={r.name} hint={note} value={chosen.includes(r.customerId)} onChange={(on) => setChosen(on ? [...chosen, r.customerId] : chosen.filter((id) => id !== r.customerId))} />
                  ) : (
                    <>
                      <Text style={ui.rowTitle}>{r.name}</Text>
                      <Text style={ui.rowSub}>{note}</Text>
                    </>
                  )}
                  {r.check.send && (one ? <Text style={styles.words}>{r.text}</Text> : <Said label="What it says" text={r.text ?? ''} />)}
                </View>
              );
            })}
          </View>
          {chosen.length > 0 && <SwitchRow label="Add the PDF of unpaid bills" hint="The first reminder has it anyway." value={withPdf} onChange={setWithPdf} />}
          {error !== '' && <Notice look="problem">{`${error} Nobody gets two reminders on one day, so you can try again.`}</Notice>}
          <SubmitButton label={one ? 'Send' : `Send ${chosen.length}`} busyLabel="Sending…" busy={sending} disabled={chosen.length === 0} onPress={() => void send()} />
        </>
      )}
    </Screen>
  );
}

/** Settings: when reminders go, and to whom while testing. */
export function ReminderRulesCard(): ReactElement {
  const { data, error, reload } = useLoad<ReminderRulesView>('/commerce/reminders/rules');
  const [open, setOpen] = useState(false);
  return (
    <Card title="Messages to customers">
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Text style={ui.muted}>
            {data.rules.on ? `Reminders are on, from ${hourText(data.rules.fromHour)} to ${hourText(data.rules.toHour)}.` : 'Reminders are off. You can still send one by hand.'}
            {` New bills: ${data.rules.sendBills ? 'sent' : 'not sent'}. Payments: ${data.rules.sendPayments ? 'sent' : 'not sent'}.`}
            {!data.rules.live && ' Only the test list gets anything.'}
          </Text>
          <Btn label="Change reminder rules" onPress={() => setOpen(true)} />
        </>
      )}
      {open && data && <Rules view={data} onClose={() => setOpen(false)} />}
    </Card>
  );
}

/** One hour of the day, chosen from a list. */
export function HourChoice({ label, value, from = 0, to = 23, onChange }: { label: string; value: number; from?: number; to?: number; onChange: (hour: number) => void }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${hourText(value)}`} style={styles.hour} onPress={() => setOpen(true)}>
        <Text style={[styles.text, ui.fill]}>{label}</Text>
        <Text style={ui.rowTitle}>{hourText(value)}</Text>
        <ChevronDown size={19} color={palette.muted} />
      </Pressable>
      {open && (
        <Screen title={label} onBack={() => setOpen(false)}>
          <View style={styles.hours}>
            {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((h) => (
              <Btn key={h} label={hourText(h)} accessibilityState={{ selected: h === value }} look={h === value ? 'primary' : 'secondary'} style={styles.oneHour} onPress={() => { onChange(h); setOpen(false); }} />
            ))}
          </View>
        </Screen>
      )}
    </>
  );
}

function Rules({ view, onClose }: { view: ReminderRulesView; onClose: () => void }): ReactElement {
  const { api, toast, changed } = useShop();
  const [form, setForm] = useState<RulesForm>(() => rulesForm(view.rules));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const put = (part: Partial<RulesForm>) => {
    setForm((f) => ({ ...f, ...part }));
    setError('');
  };
  const text = (key: 'daysBefore' | 'daysAfter' | 'gapDays' | 'maxCount' | 'minDue' | 'minPart') => ({
    value: form[key], keyboardType: key === 'minDue' || key === 'minPart' ? ('decimal-pad' as const) : ('number-pad' as const), onChangeText: (t: string) => put({ [key]: t }),
  });
  const save = async () => {
    const read = readRules(form);
    if (!read.ok) return setError(read.text);
    setSaving(true);
    try {
      await api('/commerce/reminders/rules', { method: 'PUT', body: read.rules });
      toast('Reminder rules saved');
      changed();
      onClose();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
      setSaving(false);
    }
  };
  return (
    <Screen title="Reminder rules" onBack={onClose}>
      <SwitchRow label="Send reminders by themselves" hint={REMINDER_WORDS.one} value={form.on} onChange={(on) => put({ on })} />
      <Field label="Days before the pay-by date" {...text('daysBefore')} hint="Leave empty for no reminder before it." />
      <Field label="Days late before the first one" {...text('daysAfter')} />
      <Field label="Days between two reminders" {...text('gapDays')} />
      <Field label="Most reminders for one due" {...text('maxCount')} />
      <Field label="Smallest due to remind about (₹)" {...text('minDue')} />
      <Field label="Smallest part payment (₹)" {...text('minPart')} hint={REMINDER_WORDS.part} />
      <HourChoice label="Send from" value={form.fromHour} onChange={(fromHour) => put({ fromHour })} />
      <HourChoice label="Send until" value={form.toHour} from={1} to={24} onChange={(toHour) => put({ toHour })} />
      <Text style={ui.rowSub}>{REMINDER_WORDS.hours}</Text>
      <SwitchRow label="Send each new bill" hint={REMINDER_WORDS.bills} value={form.sendBills} onChange={(sendBills) => put({ sendBills })} />
      <SwitchRow label="Say when a payment is recorded" hint={REMINDER_WORDS.payments} value={form.sendPayments} onChange={(sendPayments) => put({ sendPayments })} />
      <SwitchRow label="Send to real customers" hint={REMINDER_WORDS.live} value={form.live} onChange={(live) => put({ live })} />
      {!form.live && <Field label="Test list" multiline autoCapitalize="none" autoCorrect={false} hint="Phone number or email, one on each line." value={form.testContacts} onChangeText={(testContacts) => put({ testContacts })} />}
      <View style={styles.tight}>
        {OFFERED_CHANNELS.map((c) => (
          <View key={c} accessible style={ui.sumRow}>
            <Text style={ui.muted}>{CHANNEL_LABELS[c]}</Text>
            <Text style={ui.sumText}>{SENDER_LABELS[view.senders[c]]}</Text>
          </View>
        ))}
      </View>
      {error !== '' && <Notice look="problem">{error}</Notice>}
      <SubmitButton label="Save reminder rules" busy={saving} onPress={() => void save()} />
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    text: { color: palette.text, fontSize: 16, lineHeight: 23 },
    tight: { gap: 4 },
    line: { borderTopWidth: 1, borderColor: palette.lineSoft },
    divided: { borderTopWidth: 1, borderColor: palette.lineSoft, paddingTop: 14 },
    result: { paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
    said: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, alignSelf: 'flex-start' },
    saidText: { color: palette.lime, fontSize: 15, fontWeight: '600' },
    turned: { transform: [{ rotate: '180deg' }] },
    words: { color: palette.text, fontSize: 15, lineHeight: 22, padding: 12, borderRadius: 12, backgroundColor: palette.surface2 },
    hour: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 14, borderWidth: 1, borderColor: palette.line, borderRadius: 12, backgroundColor: palette.surface },
    hours: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    oneHour: { flexGrow: 1, flexBasis: '30%' },
  }),
);
