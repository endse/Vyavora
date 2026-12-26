import { dayBefore, parseTypedDate, partyLine, partyText, payByDate, saveFailure, searchByWords, typedDate } from '@vyavora/contracts';
import { Plus, Truck, UserRound } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MobileApiError } from '../api/mobile-store';
import { Field, Screen } from '../components/form';
import { todayIst } from '../lib/dates';
import { palette, themed } from '../theme';
import { PartyEditor, type Party, type PartyKind } from './parties';
import { Btn, Choices, Loading, Nothing, Row, SearchBox, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** The text to show when saving failed, whatever went wrong. */
export const failureText = (e: unknown): string =>
  e instanceof MobileApiError ? saveFailure(e.status || null, e.code, e.message) : saveFailure(null, undefined, '');

/** Asks the server to work something out shortly after `body` changes. Answers only for the body as it is now. */
export function useAnswer<T>(path: string, body: object | null) {
  const { api } = useShop();
  const text = JSON.stringify(body);
  const [answer, setAnswer] = useState<{ for: string; data: T | null; error: string } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (text === 'null') return;
    let current = true;
    const timer = setTimeout(() => {
      api<T>(path, { method: 'POST', body: JSON.parse(text) })
        .then((data) => current && setAnswer({ for: text, data, error: '' }))
        .catch((e: unknown) => current && setAnswer({ for: text, data: null, error: errorText(e) }));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, path, text, round]);
  const fresh = answer?.for === text ? answer : null;
  return { data: fresh?.data ?? null, error: fresh?.error ?? '', retry: () => setRound((n) => n + 1) };
}

/** Chooses a customer or supplier by name or phone, or adds a new one on the spot. */
export function PartyPicker({ kind, chosen, onPick, fixed }: { kind: PartyKind; chosen: string | null; onPick: (party: Party) => void; fixed?: boolean }): ReactElement {
  const { data, error, reload } = useLoad<Record<string, Party[]>>(`/commerce/${kind}s`);
  const all = data?.[`${kind}s`] ?? [];
  const [query, setQuery] = useState('');
  const [step, setStep] = useState<'closed' | 'choose' | 'add'>('closed');
  const party = all.find((p) => p.id === chosen);
  const found = searchByWords(all, query, partyText, 40);
  const Icon = kind === 'customer' ? UserRound : Truck;
  const title = kind === 'customer' ? 'Customer' : 'Supplier';
  const owed = party?.outstandingPaise ?? 0;
  const name = party?.displayName ?? (chosen ? error || 'Loading…' : `Choose the ${kind}`);
  const pick = (next: Party) => {
    onPick(next);
    setStep('closed');
    setQuery('');
  };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}: ${name}`} disabled={fixed} style={styles.party} onPress={() => setStep('choose')}>
        <Icon size={24} color={palette.muted} />
        <View style={ui.fill}>
          <Text style={ui.rowSub}>{title}</Text>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
          {owed > 0 && <Text style={styles.owed}>{kind === 'customer' ? 'Owes you' : 'You owe'} {money(owed)}</Text>}
        </View>
        {!fixed && <Text style={styles.change}>{chosen ? 'Change' : 'Choose'}</Text>}
      </Pressable>
      {step === 'choose' && (
        <Screen title={`Choose ${kind}`} onBack={() => setStep('closed')}>
          <SearchBox label="Name or phone" value={query} onChange={setQuery} />
          <Btn label={`New ${kind}`} icon={Plus} onPress={() => setStep('add')} />
          {!data ? (
            <Loading error={error} onRetry={reload} />
          ) : found.length === 0 ? (
            <Nothing art={query ? 'search' : 'people'}>{query ? `No ${kind} matches. Tap New ${kind} to add them.` : `No ${kind}s yet.`}</Nothing>
          ) : (
            <View style={ui.list}>
              {found.map((p) => (
                <View key={p.id}>
                  <Row
                    title={p.displayName}
                    sub={partyLine(p)}
                    {...((p.outstandingPaise ?? 0) > 0 ? { right: money(p.outstandingPaise!), rightSub: kind === 'customer' ? 'Owes you' : 'You owe', rightWarn: true } : {})}
                    onPress={() => pick(p)}
                  />
                  <View style={ui.line} />
                </View>
              ))}
            </View>
          )}
        </Screen>
      )}
      {step === 'add' && (
        <Screen title={`Add ${kind}`} onBack={() => setStep('choose')}>
          <PartyEditor
            kind={kind}
            startName={query.trim()}
            onExisting={(known) => pick(all.find((p) => p.id === known.id) ?? known)}
            onSaved={(saved) => {
              reload();
              pick(saved);
            }}
          />
        </Screen>
      )}
    </>
  );
}

/** Today, yesterday or a typed date. An empty value is today. `ok` is false while what is typed is not a usable date. */
export function DatePicker({ label, value, onChange }: { label: string; value: string; onChange: (date: string, ok: boolean) => void }): ReactElement {
  const today = todayIst();
  const yesterday = dayBefore(today);
  const at = value || today;
  const [typing, setTyping] = useState(at !== today && at !== yesterday);
  const [text, setText] = useState(typing ? typedDate(at) : '');
  const read = parseTypedDate(text, today);
  const choice = typing ? 'OTHER' : at === today ? 'TODAY' : 'YESTERDAY';
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <Choices
        label={label}
        value={choice}
        options={[{ value: 'TODAY', label: 'Today' }, { value: 'YESTERDAY', label: 'Yesterday' }, { value: 'OTHER', label: 'Other' }]}
        onChange={(next) => {
          setTyping(next === 'OTHER');
          setText('');
          if (next === 'OTHER') onChange(value, false);
          else onChange(next === 'TODAY' ? '' : yesterday, true);
        }}
      />
      {typing && (
        <Field
          label="Day/month/year"
          keyboardType="numbers-and-punctuation"
          placeholder={typedDate(today)}
          autoFocus={text === ''}
          value={text}
          onChangeText={(next) => {
            setText(next);
            const date = parseTypedDate(next, today);
            const ok = date !== null && date <= today;
            onChange(ok ? date : value, ok);
          }}
          hint={read && read <= today ? showDate(read) : 'Like 5/3 or 5/3/2026'}
          error={read && read > today ? 'This day has not come yet.' : undefined}
        />
      )}
    </View>
  );
}

/** A day still to come: some days after `from`, or a typed date. `onOk` says whether what is typed can be used. */
export function AheadPicker({ label, from, value, days, onChange, onOk }: {
  label: string;
  from: string;
  /** Empty while nothing is chosen. */
  value: string;
  days: ReadonlyArray<{ days: number; label: string }>;
  onChange: (date: string) => void;
  onOk: (ok: boolean) => void;
}): ReactElement {
  const quick = days.map((d) => ({ value: payByDate(from, d.days), label: d.label }));
  const isQuick = quick.some((d) => d.value === value);
  const [typing, setTyping] = useState(value !== '' && !isQuick);
  const [text, setText] = useState(typing ? typedDate(value) : '');
  // What was typed wrongly before is gone when this shows again.
  useEffect(() => onOk(true), [onOk]);
  const read = parseTypedDate(text, from, true);
  const usable = read !== null && read >= from;
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}{value !== '' && !typing ? `: ${showDate(value)}` : ''}</Text>
      <Choices
        label={label}
        value={typing ? 'OTHER' : isQuick ? value : null}
        options={[...quick, { value: 'OTHER', label: 'Other' }]}
        onChange={(next) => {
          setTyping(next === 'OTHER');
          setText('');
          onOk(next !== 'OTHER');
          if (next !== 'OTHER') onChange(next);
        }}
      />
      {typing && (
        <Field
          label="Day/month/year"
          keyboardType="numbers-and-punctuation"
          placeholder={typedDate(from)}
          autoFocus={text === ''}
          value={text}
          onChangeText={(next) => {
            setText(next);
            const date = parseTypedDate(next, from, true);
            const ok = date !== null && date >= from;
            onOk(ok);
            if (ok) onChange(date);
          }}
          hint={usable ? showDate(read) : 'Like 5/3 or 5/3/2027'}
          error={read && !usable ? `Choose ${showDate(from)} or later.` : undefined}
        />
      )}
    </View>
  );
}

export const Sum = ({ label, paise, strong }: { label: string; paise: number; strong?: boolean }): ReactElement => (
  <View accessible style={styles.sum}>
    <Text style={[strong ? styles.total : ui.muted, ui.fill]}>{label}</Text>
    <Text style={strong ? styles.total : styles.sumText}>{money(paise)}</Text>
  </View>
);

const styles = themed(() =>
  StyleSheet.create({
    party: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, paddingHorizontal: 14, paddingVertical: 10 },
    name: { color: palette.text, fontSize: 17, fontWeight: '600' },
    owed: { color: palette.amber, fontSize: 15, fontWeight: '600' },
    change: { color: palette.lime, fontSize: 16, fontWeight: '600' },
    group: { gap: 8 },
    label: { color: palette.text, fontSize: 15, fontWeight: '500' },
    sum: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    sumText: { color: palette.text, fontSize: 15 },
    total: { color: palette.text, fontSize: 20, fontWeight: '700' },
  }),
);
