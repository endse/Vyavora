import {
  CHANNEL_LABELS, CONSENT_WAYS, CONSENT_WAY_LABELS, LANGUAGE_LABELS, MESSAGE_LANGUAGES, REMINDER_CHANNELS, channelNote, isOffered, type ConsentWay, type ContactSettings, type ReminderChannel,
} from '@vyavora/contracts';
import { ArrowUp } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen, SubmitButton, SwitchRow } from '../components/form';
import { themed } from '../theme';
import { Btn, Card, Choices, IconBtn, Loading, Notice, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** How the shop may reach a customer about dues. */
export function ContactCard({ customerId }: { customerId: string }): ReactElement {
  const path = `/commerce/customers/${customerId}/contact-settings`;
  const { data, error, reload } = useLoad<ContactSettings>(path);
  const [editing, setEditing] = useState(false);
  const agreed = data?.channels.filter((c) => c.allowed && isOffered(c.channel)).map((c) => CHANNEL_LABELS[c.channel]) ?? [];
  return (
    <Card title="Reminders">
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Text style={ui.muted}>
            {agreed.length === 0 ? 'Off. This customer has not agreed to any yet.' : `${data.remindersOn ? 'On' : 'Off'}. Agreed to ${agreed.join(', then ')}, in ${LANGUAGE_LABELS[data.language]}.`}
          </Text>
          <Btn label="Change reminders" onPress={() => setEditing(true)} />
        </>
      )}
      {editing && data && <ContactForm path={path} saved={data} onClose={() => setEditing(false)} />}
    </Card>
  );
}

function ContactForm({ path, saved, onClose }: { path: string; saved: ContactSettings; onClose: () => void }): ReactElement {
  const { api, toast, changed } = useShop();
  // SMS is not offered yet. What was saved for it stays as it is.
  const [order, setOrder] = useState(() => saved.channels.map((c) => c.channel).filter(isOffered));
  const [allowed, setAllowed] = useState(() => Object.fromEntries(saved.channels.map((c) => [c.channel, c.allowed])) as Record<ReminderChannel, boolean>);
  const [remindersOn, setRemindersOn] = useState(saved.remindersOn);
  const [language, setLanguage] = useState(saved.language);
  const [how, setHow] = useState<ConsentWay | null>(null);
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
      toast('Reminder settings saved');
      changed();
      onClose();
    } catch (e) {
      setError(`Not saved. ${errorText(e)}`);
      setSaving(false);
    }
  };

  return (
    <Screen title="Reminders" onBack={onClose}>
      <Text style={ui.muted}>Reminders go only by the ways they agreed to, and follow the shop’s reminder rules in Settings.</Text>
      <Text style={ui.label}>Where they agreed to get reminders, the first one to try on top</Text>
      {order.map((channel, i) => {
        const now = saved.channels.find((c) => c.channel === channel)!;
        return (
          <View key={channel} style={styles.channel}>
            <View style={ui.fill}>
              {now.contact ? (
                <SwitchRow
                  label={CHANNEL_LABELS[channel]}
                  hint={channelNote(now)}
                  value={allowed[channel]}
                  onChange={(yes) => {
                    setAllowed((a) => ({ ...a, [channel]: yes }));
                    setError('');
                  }}
                />
              ) : (
                <>
                  <Text style={ui.rowTitle}>{CHANNEL_LABELS[channel]}</Text>
                  <Text style={ui.rowSub}>{channelNote(now)}</Text>
                </>
              )}
            </View>
            {i > 0 && <IconBtn icon={ArrowUp} label={`Try ${CHANNEL_LABELS[channel]} earlier`} onPress={() => setOrder([...order.slice(0, i - 1), channel, order[i - 1]!, ...order.slice(i + 1)])} />}
          </View>
        );
      })}
      {newYes && (
        <View style={ui.group}>
          <Text style={ui.label}>How did they agree?</Text>
          <Choices label="How did they agree?" value={how} options={CONSENT_WAYS.map((w) => ({ value: w, label: CONSENT_WAY_LABELS[w] }))} onChange={setHow} />
        </View>
      )}
      {anyYes ? <SwitchRow label="Remind this customer about dues" value={remindersOn} onChange={setRemindersOn} /> : <Text style={ui.muted}>They must agree to at least one way before reminders can be on.</Text>}
      <View style={ui.group}>
        <Text style={ui.label}>Language of messages</Text>
        <Choices label="Language of messages" value={language} options={MESSAGE_LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))} onChange={setLanguage} />
      </View>
      {error !== '' && <Notice look="problem">{error}</Notice>}
      <SubmitButton label="Save reminder settings" busy={saving} onPress={() => void save()} />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({ channel: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 60 } }));
