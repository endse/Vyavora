import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { askMobileAssistant, updateMobilePreferences } from '../api/mobile-store';
import { AgentActionCards } from '../components/AgentActionCards';
import { PulseChart, type PulseInput } from '../components/PulseChart';
import { VoiceOverlay } from '../components/VoiceOverlay';
import { newIdempotencyKey } from '../lib/input';
import { todayIst } from '../lib/dates';
import { getRuntimeBridges } from '../native/runtime-bridges';
import type { VoiceState } from '../native/voice-engine';
import { formatInrFromPaise, palette, themed } from '../theme';
import { TestTools } from './test-tools';
import { Btn, Card, Choices, Loading, Nothing, Notice, Page, Row, showDate, styles as ui } from './ui';
import { errorText, useLoad, useShop, type Route } from './use-shop';

/** Screens from the first version that wait for their turn to be rebuilt. */
export function EarlierScreen({ show }: { show: Extract<Route, { name: 'earlier' }>['show'] }): ReactElement {
  const { back } = useShop();
  const [title, Body] = {
    insights: ['Charts', Charts] as const,
    accounting: ['Accounts', Accounts] as const,
    approvals: ['Approvals', Approvals] as const,
    invoice: ['Supplier bills', SupplierBills] as const,
    assistant: ['Ask Vyavora', Assistant] as const,
    tests: ['Test tools', TestTools] as const,
  }[show];
  return (
    <Page title={title} onBack={back}>
      <Body />
    </Page>
  );
}

const Figure = ({ label, value }: { label: string; value: string }) => (
  <View accessible style={styles.figure}>
    <Text style={ui.rowSub}>{label}</Text>
    <Text style={styles.figureText}>{value}</Text>
  </View>
);

function Charts(): ReactElement {
  const { data, error, reload } = useLoad<{
    kpis: { salesPaise: number | null; profitPaise: number | null; receivablesPaise: number | null; inventoryValuePaise: number | null };
    dailyTrend: PulseInput[];
  }>('/commerce/dashboard');
  const spent = useLoad<{ expenses: Array<{ id: string; description: string; expenseDate: string; totalPaise: number }> }>('/commerce/expenses');
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { kpis } = data;
  return (
    <>
      <View style={styles.figures}>
        <Figure label="Sales" value={formatInrFromPaise(kpis.salesPaise)} />
        <Figure label="Profit" value={formatInrFromPaise(kpis.profitPaise)} />
        <Figure label="Customers owe you" value={formatInrFromPaise(kpis.receivablesPaise)} />
        <Figure label="Stock value" value={formatInrFromPaise(kpis.inventoryValuePaise)} />
      </View>
      <Card title="Sales and expenses, last 7 days">
        <PulseChart data={data.dailyTrend} height={176} />
      </Card>
      <Text style={ui.heading}>Expenses</Text>
      {!spent.data ? (
        <Loading error={spent.error} onRetry={spent.reload} />
      ) : spent.data.expenses.length === 0 ? (
        <Nothing>No expenses yet.</Nothing>
      ) : (
        <View style={ui.list}>
          {spent.data.expenses.slice(0, 10).map((e) => <Row key={e.id} title={e.description} sub={showDate(e.expenseDate)} right={formatInrFromPaise(e.totalPaise)} />)}
        </View>
      )}
    </>
  );
}

function Accounts(): ReactElement {
  const today = todayIst();
  const trial = useLoad<{ isBalanced: boolean; totalDebitsPaise: number }>(`/reports/trial-balance?asOf=${today}`);
  const sheet = useLoad<{ isBalanced: boolean }>(`/reports/balance-sheet?asOf=${today}`);
  const accounts = useLoad<Array<{ id: string; code: string; name: string; accountType: string }>>('/accounting/accounts');
  const says = (r: { isBalanced: boolean } | null) => (r ? (r.isBalanced ? 'Balances' : 'Does not balance') : '…');
  return (
    <>
      <View style={styles.figures}>
        <Figure label="Trial balance" value={says(trial.data)} />
        <Figure label="Balance sheet" value={says(sheet.data)} />
      </View>
      {(trial.error || sheet.error) !== '' && <Notice look="problem">{trial.error || sheet.error}</Notice>}
      <Text style={ui.heading}>Accounts list</Text>
      {!accounts.data ? (
        <Loading error={accounts.error} onRetry={accounts.reload} />
      ) : (
        <View style={ui.list}>
          {accounts.data.map((a) => <Row key={a.id} title={a.name} sub={a.accountType.toLowerCase()} right={a.code} />)}
        </View>
      )}
    </>
  );
}

function Approvals(): ReactElement {
  const { api, apiBaseUrl, session, toast, changed } = useShop();
  const { data, error, reload } = useLoad<{ approvals: Array<{ id: string; kind: string; title: string; detail: string; status: string; entityId: string }> }>('/commerce/approvals');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const approve = (stocktakeId: string) => {
    setBusy(true);
    setProblem('');
    api(`/commerce/stocktakes/${stocktakeId}/approve`, { method: 'POST', body: { notes: 'Approved on the phone' }, idempotencyKey: newIdempotencyKey() })
      .then(() => {
        toast('Stock count approved');
        changed();
      })
      .catch((e: unknown) => setProblem(`Not approved. ${errorText(e)}`))
      .finally(() => setBusy(false));
  };
  const waiting = (data?.approvals ?? []).filter((a) => a.status === 'pending');
  return (
    <>
      <AgentActionCards apiBaseUrl={apiBaseUrl} session={session} onChanged={changed} />
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : waiting.length === 0 ? (
        <Nothing>No stock count or supplier bill is waiting for you.</Nothing>
      ) : (
        waiting.map((a) => (
          <Card key={a.id} title={a.title}>
            <Text style={ui.muted}>{a.detail}</Text>
            {a.kind === 'STOCKTAKE' && <Btn label="Approve" look="primary" disabled={busy} onPress={() => approve(a.entityId)} />}
          </Card>
        ))
      )}
    </>
  );
}

const REVIEW = { REVIEW: 'To check', APPROVED: 'Approved', CORRECTION: 'Needs correction' } as Record<string, string>;

function SupplierBills(): ReactElement {
  const { api, toast, changed } = useShop();
  const { data, error, reload } = useLoad<{ bills: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number; reviewStatus?: string }> }>('/commerce/supplier-bills');
  const [openId, setOpenId] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const mark = (id: string, reviewStatus: string) => {
    setProblem('');
    api(`/commerce/supplier-bills/${id}/review-status`, { method: 'PATCH', body: { reviewStatus } })
      .then(() => {
        toast(`Marked: ${REVIEW[reviewStatus]}`);
        changed();
      })
      .catch((e: unknown) => setProblem(`Not saved. ${errorText(e)}`));
  };
  if (!data) return <Loading error={error} onRetry={reload} />;
  if (data.bills.length === 0) return <Nothing>No supplier bills yet.</Nothing>;
  return (
    <>
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      <View style={ui.list}>
        {data.bills.map((b) => (
          <View key={b.id}>
            <Row
              title={b.supplierInvoiceNumber || b.billNumber}
              sub={showDate(b.billDate)}
              right={formatInrFromPaise(b.totalPaise)}
              rightSub={REVIEW[b.reviewStatus ?? 'REVIEW'] ?? b.reviewStatus}
              onPress={() => setOpenId(openId === b.id ? null : b.id)}
            />
            {openId === b.id && (
              <View style={styles.choices}>
                <Btn label="Approve" look="primary" style={ui.fill} onPress={() => mark(b.id, 'APPROVED')} />
                <Btn label="Needs correction" style={ui.fill} onPress={() => mark(b.id, 'CORRECTION')} />
              </View>
            )}
            <View style={ui.line} />
          </View>
        ))}
      </View>
    </>
  );
}

const LANGUAGES = ['English (India)', 'Hinglish', 'Hindi'] as const;

function Assistant(): ReactElement {
  const { apiBaseUrl, session, go } = useShop();
  const [bridges] = useState(getRuntimeBridges);
  const threads = useLoad<{ threads: Array<{ id: string; title: string; channel: string }> }>('/assistant/threads');
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [voiceState, setVoiceState] = useState<VoiceState>(() => bridges.voiceEngine.getState());
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]>('English (India)');
  const [asked, setAsked] = useState('');
  const [answer, setAnswer] = useState('');

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const listen = () => {
    const engine = bridges.voiceEngine;
    if (['ERROR', 'ENDED'].includes(engine.getState())) engine.transition('RESET');
    if (engine.getState() === 'STANDBY') {
      engine.transition('WAKE');
      engine.transition('SESSION_START');
    }
    setVoiceState(engine.getState());
  };
  const ask = (text: string) => {
    setAsked(text);
    setAnswer('Checking your books…');
    askMobileAssistant(apiBaseUrl, session, text, language)
      .then((reply) => setAnswer(reply.message.text))
      .catch((e: unknown) => setAnswer(`Could not answer. ${errorText(e)}`));
  };
  const end = () => {
    setOpen(false);
    setRunning(false);
    setSeconds(0);
    setAsked('');
    setAnswer('');
    threads.reload();
  };

  return (
    <>
      <Btn
        label={running ? 'Continue' : 'Ask a question'}
        look="primary"
        big
        onPress={() => {
          listen();
          setRunning(true);
          setOpen(true);
        }}
      />
      <Card title="Language">
        <Choices
          label="Language"
          value={language}
          options={LANGUAGES.map((l) => ({ value: l, label: l }))}
          onChange={(next) => {
            setLanguage(next);
            updateMobilePreferences(apiBaseUrl, session, { voiceLanguage: next }).catch(() => {});
          }}
        />
      </Card>
      <Text style={ui.heading}>Earlier questions</Text>
      {!threads.data ? (
        <Loading error={threads.error} onRetry={threads.reload} />
      ) : threads.data.threads.length === 0 ? (
        <Nothing>Nothing asked yet.</Nothing>
      ) : (
        <View style={ui.list}>{threads.data.threads.map((t) => <Row key={t.id} title={t.title} />)}</View>
      )}
      <VoiceOverlay
        visible={open}
        voiceState={voiceState}
        nativeBacked={bridges.nativeBacked}
        businessName={session.businessName}
        voiceLanguage={language}
        transcript={asked}
        response={answer}
        elapsedSec={seconds}
        onMinimize={() => setOpen(false)}
        onEnd={end}
        onCycleVoice={listen}
        onQuickPrompt={ask}
        onOpenBusiness={() => {
          setOpen(false);
          go({ name: 'settings' });
        }}
        onOpenLanguage={() => setOpen(false)}
        onOpenSession={() => setOpen(false)}
      />
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    figures: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    figure: { flexGrow: 1, flexBasis: '45%', borderRadius: 14, borderWidth: 1, borderColor: palette.lineSoft, backgroundColor: palette.surface, padding: 13 },
    figureText: { color: palette.text, fontSize: 19, fontWeight: '700' },
    choices: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingBottom: 14 },
  }),
);
