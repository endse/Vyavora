import {
  ANSWER_STATUS_LABELS, ANSWER_WORDS, SETTLE_LABELS, SETTLE_NOTES, answerFacts, answerTitle, canArrive, customerNumberText, settleWaysFor, whenAsked,
  type AnswerToCheck, type CustomerAnswer, type SentReminder, type SettleWay,
} from '@vyavora/contracts';
import { Check, ChevronRight, Send } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { themed } from '../theme';
import { PhotoView, SavedThumb } from './files';
import { useAnswerRead } from './notifications';
import { savedFileUri } from './pick-files';
import { Btn, Card, Loading, Nothing, Notice, Page, Row, money, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** What customers said on the payment page, those to settle first. */
export function AnswersScreen(): ReactElement {
  const { back } = useShop();
  const { data, error, reload } = useLoad<{ answers: CustomerAnswer[] }>('/commerce/answers');
  const waiting = data?.answers.filter((a) => a.status === 'WAITING') ?? [];
  const settled = data?.answers.filter((a) => a.status !== 'WAITING') ?? [];
  return (
    <Page title="Customer answers" onBack={back}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.answers.length === 0 ? (
        <Nothing art="done">No customer has answered yet. What they say on the payment page shows here.</Nothing>
      ) : (
        <>
          <Text accessibilityRole="header" style={ui.heading}>To settle</Text>
          {waiting.length === 0 ? <Text style={ui.muted}>Nothing to settle.</Text> : <Answers rows={waiting} />}
          {settled.length > 0 && (
            <>
              <Text accessibilityRole="header" style={ui.heading}>Earlier</Text>
              <Answers rows={settled} />
            </>
          )}
        </>
      )}
    </Page>
  );
}

function Answers({ rows }: { rows: CustomerAnswer[] }): ReactElement {
  const { go } = useShop();
  return (
    <View style={ui.list}>
      {rows.map((a, i) => (
        <View key={a.id}>
          {i > 0 && <View style={ui.line} />}
          <Row
            title={answerTitle(a)}
            sub={[whenAsked(a.createdAt), customerNumberText(a.customerNumber), a.proofCount > 0 && 'Screenshot', a.upiReference && 'UPI number', a.status !== 'WAITING' && ANSWER_STATUS_LABELS[a.status]].filter(Boolean).join(' · ')}
            end={ChevronRight}
            onPress={() => go({ name: 'answer', id: a.id })}
          />
        </View>
      ))}
    </View>
  );
}

/** One answer to check: what they said, their proof, and what they owe. A notification opens this. */
export function AnswerScreen({ id }: { id: string }): ReactElement {
  const { api, back, go, toast, changed } = useShop();
  const { data: answer, error, reload } = useLoad<AnswerToCheck>(`/commerce/answers/${id}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useAnswerRead(id);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
      // Also after a problem: someone may have settled it on another device.
      changed();
    }
  };
  const settle = (as: SettleWay) =>
    run(async () => {
      await api(`/commerce/answers/${id}/settle`, { method: 'POST', body: { as } });
      toast(SETTLE_LABELS[as]);
    });
  const tell = () =>
    run(async () => {
      const sent = await api<SentReminder>(`/commerce/answers/${id}/tell`, { method: 'POST' });
      if (sent.status === 'SENT') toast('Message sent');
      else setProblem(sent.why ?? 'The message was not sent.');
    });

  if (!answer) return <Page title="Customer answer" onBack={back}><Loading error={error} onRetry={reload} /></Page>;
  const waiting = answer.status === 'WAITING';
  return (
    <Page title="Customer answer" onBack={back}>
      <Text accessibilityRole="header" style={styles.title}>{answerTitle(answer)}</Text>
      <Card title="What they said">
        <View style={styles.facts}>
          {[...answerFacts(answer), { label: 'Told you', value: whenAsked(answer.createdAt) }].map(({ label, value }) => (
            <View key={label} accessible style={ui.sumRow}>
              <Text style={ui.muted}>{label}</Text>
              <Text style={ui.sumText}>{value}</Text>
            </View>
          ))}
        </View>
        {(answer.numberUsedBefore || answer.fileUsedBefore) && (
          <Notice look="careful">{[answer.numberUsedBefore && ANSWER_WORDS.number, answer.fileUsedBefore && ANSWER_WORDS.file].filter(Boolean).join('\n')}</Notice>
        )}
        {answer.proofs.length > 0 && <Proofs proofs={answer.proofs} onProblem={setProblem} />}
        {answer.kind !== 'AMOUNT_WRONG' && answer.proofs.length === 0 && !answer.upiReference && <Text style={ui.muted}>They added no screenshot or UPI number.</Text>}
      </Card>
      {!waiting && (
        <Text accessibilityLiveRegion="polite" style={ui.heading}>
          {ANSWER_STATUS_LABELS[answer.status]}{answer.receiptNumber && ` · ${answer.receiptNumber}`}
        </Text>
      )}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {canArrive(answer) && (
        <>
          {waiting && <Text style={ui.muted}>{ANSWER_WORDS.check}</Text>}
          <Btn label="Money arrived" icon={Check} look={waiting ? 'primary' : 'secondary'} big onPress={() => go({ name: 'answer-arrived', id })} />
        </>
      )}
      {waiting && (
        <>
          {settleWaysFor(answer.kind).map((as) => (
            <View key={as} style={styles.way}>
              <Btn label={SETTLE_LABELS[as]} disabled={busy} onPress={() => void settle(as)} />
              <Text style={ui.rowSub}>{SETTLE_NOTES[as]}</Text>
            </View>
          ))}
          <Text style={ui.muted}>{ANSWER_WORDS.waits}</Text>
        </>
      )}
      {answer.status === 'NOT_RECEIVED' && (answer.told ? (
        <Text style={ui.muted}>You told them that the money has not come.</Text>
      ) : (
        <View style={styles.way}>
          <Btn label={busy ? 'Sending…' : 'Tell the customer'} icon={Send} disabled={busy} onPress={() => void tell()} />
          <Text style={ui.rowSub}>{ANSWER_WORDS.tell}</Text>
        </View>
      ))}
      <Owes answer={answer} />
    </Page>
  );
}

function Owes({ answer }: { answer: AnswerToCheck }): ReactElement {
  const { go } = useShop();
  return (
    <>
      <Card title="What they owe">
        <View>
          <Text style={ui.figure}>{money(Math.max(0, answer.duePaise))}</Text>
          {answer.promisedOn && <Text style={ui.muted}>Promised to pay on {showDate(answer.promisedOn)}</Text>}
        </View>
        <Btn label={`${answer.customerName} · ${customerNumberText(answer.customerNumber)}`} onPress={() => go({ name: 'party', kind: 'customer', id: answer.customerId })} />
      </Card>
      {answer.unpaidBills.length > 0 && (
        <>
          <Text accessibilityRole="header" style={ui.heading}>Unpaid bills</Text>
          <View style={ui.list}>
            {answer.unpaidBills.map((b, i) => (
              <View key={b.saleId ?? i}>
                {i > 0 && <View style={ui.line} />}
                <Row title={b.title} sub={showDate(b.date)} right={money(b.duePaise)} {...(b.saleId ? { onPress: () => go({ name: 'bill', id: b.saleId! }) } : {})} />
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}

function Proofs({ proofs, onProblem }: { proofs: AnswerToCheck['proofs']; onProblem: (text: string) => void }): ReactElement {
  const { apiBaseUrl } = useShop();
  const [photo, setPhoto] = useState<{ uri: string; name: string } | null>(null);
  const files = proofs.map((p) => ({ ...p, kind: 'image' as const, sizeBytes: 0, createdAt: '' }));
  return (
    <View style={styles.proofs}>
      {files.map((file, i) => (
        <Pressable
          key={file.id}
          accessibilityRole="button"
          accessibilityLabel={`Open screenshot ${i + 1}`}
          onPress={() => void savedFileUri(apiBaseUrl, file).then((uri) => setPhoto({ uri, name: `Screenshot ${i + 1}` }), (e: unknown) => onProblem(`The screenshot could not be opened. ${errorText(e)}`))}
        >
          <SavedThumb file={file} large />
        </Pressable>
      ))}
      {photo && <PhotoView {...photo} onClose={() => setPhoto(null)} />}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    title: { ...ui.heading, fontSize: 22, fontWeight: '700' },
    facts: { gap: 6 },
    way: { gap: 4 },
    proofs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  }),
);
