import { FileDown, Mail, MessageCircle } from 'lucide-react';
import {
  MESSAGE_LANGUAGES, OFFERED_CHANNELS, PAGE_IDLE_MINUTES, customerNumberText,
  type CodeSent, type MyEntry, type MyHistory, type MyPage, type OfferedChannel, type PageSettings, type PayPage, type PayWord,
} from '@vyavora/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, apiFile, apiRequest } from '@/lib/api-client';
import { Pills } from './pickers';
import { Btn, Card, Field, Notice, money } from './ui';

type Say = (word: PayWord, values?: Record<string, string>) => string;

/** Each language as its own readers write it. */
const OWN_NAMES = { EN: 'English', HI: 'हिन्दी' } as const;

/** Kept for this tab only, and only for the link it belongs to. */
const KEY = 'vyavora_customer_page';
export function savedPageSession(token: string): string | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as { token: string; session: string } | null;
    return saved?.token === token ? saved.session : null;
  } catch {
    return null;
  }
}
function savePageSession(token: string, session: string | null) {
  try {
    if (session) window.sessionStorage.setItem(KEY, JSON.stringify({ token, session }));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // It then lasts until the page is loaded again.
  }
}

interface Props { token: string; ways: PayPage['signIn']; say: Say; failed: (e: unknown) => PayWord; onLanguage: () => void; onBack: () => void }

/** A customer's own page: a code first, then their bills, payments, papers and reminder settings. */
export function MyPageScreen(props: Props) {
  const { token, say, onBack } = props;
  const [session, setSession] = useState(() => savedPageSession(token));
  const [closed, setClosed] = useState(false);
  const change = useCallback(
    (next: string | null, wasClosed = false) => {
      savePageSession(token, next);
      setSession(next);
      setClosed(wasClosed);
    },
    [token],
  );
  const onClosed = useCallback(() => change(null, true), [change]);
  return session ? (
    <Inside {...props} session={session} onClosed={onClosed} onLeave={() => { change(null); onBack(); }} />
  ) : (
    <>
      {closed && <Notice className="mb-4">{say('closed')}</Notice>}
      <SignIn {...props} onOpen={(next) => change(next)} />
    </>
  );
}

function SignIn({ token, ways, say, failed, onBack, onOpen }: Props & { onOpen: (session: string) => void }) {
  const [sent, setSent] = useState<(CodeSent & { channel: OfferedChannel }) | null>(null);
  const [wait, setWait] = useState(0);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<PayWord | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setWait((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const post = async <T,>(path: string, body: object) => (await apiRequest<T>(`/api/v1/pay/${encodeURIComponent(token)}/my${path}`, { method: 'POST', body })).data;
  const run = async (work: () => Promise<void>, wordFor: (e: ApiClientError) => PayWord | null) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      const seconds = e instanceof ApiClientError && e.status === 429 ? Number(e.error.details?.['waitSeconds'] ?? 0) : 0;
      if (seconds > 0 && seconds <= 60) setWait(seconds);
      setProblem((e instanceof ApiClientError && (seconds > 60 ? 'codeSlow' : wordFor(e))) || failed(e));
    } finally {
      setBusy(false);
    }
  };
  const ask = (channel: OfferedChannel) =>
    run(async () => {
      const reply = await post<CodeSent>('/code', { channel });
      setWait(reply.waitSeconds);
      setCode('');
      if (reply.sent) setSent({ ...reply, channel });
      else setProblem('codeFailed');
    }, (e) => (e.status === 409 ? 'codeFailed' : null));
  const enter = () => {
    if (!/^\d{6}$/.test(code)) return setProblem('codeBad');
    void run(async () => onOpen((await post<{ session: string }>('/open', { code })).session), (e) => (e.status === 400 ? 'codeBad' : e.status === 409 ? 'codeOver' : null));
  };
  const askLabel = (label: string) => (waiting ? say('resendIn', { n: String(wait) }) : label);

  return (
    <Card title={say('mine')}>
      {problem && <Notice look="problem" className="mb-4">{say(problem)}</Notice>}
      {!sent ? (
        <div className="grid gap-2.5">
          <p className="m-0 text-[16px]">{say('whereCode')}</p>
          {ways.map(({ channel, shown }) => (
            <Btn key={channel} big disabled={busy || waiting} onClick={() => void ask(channel)}>
              {channel === 'EMAIL' ? <Mail size={20} /> : <MessageCircle size={20} />} <span className="min-w-0 truncate">{say(channel)} · {shown}</span>
            </Btn>
          ))}
          {waiting && <p className="m-0 text-[15px] text-muted">{askLabel('')}</p>}
          <p className="m-0 text-[14px] text-muted">{say('contactOld')}</p>
        </div>
      ) : (
        <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); enter(); }}>
          <p role="status" className="m-0 text-[16px]">{say('codeSent', { to: sent.shown })}</p>
          <Field label={say('code')} inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setProblem(null); }} />
          <Btn type="submit" look="primary" big disabled={busy || code.length < 6}>{say(busy ? 'sending' : 'enter')}</Btn>
          {ways.map(({ channel }) => (
            <Btn key={channel} look="quiet" disabled={busy || waiting} onClick={() => void ask(channel)}>
              {askLabel(ways.length > 1 ? `${say('resend')} · ${say(channel)}` : say('resend'))}
            </Btn>
          )).slice(0, waiting ? 1 : undefined)}
        </form>
      )}
      <Btn look="quiet" className="mt-2 w-full" disabled={busy} onClick={onBack}>{say('back')}</Btn>
    </Card>
  );
}

const showDate = (iso: string) => iso.split('-').reverse().join('/');

function Inside({ token, session, say, failed, onLanguage, onBack, onClosed, onLeave }: Props & { session: string; onClosed: () => void; onLeave: () => void }) {
  const [page, setPage] = useState<MyPage | null>(null);
  const [items, setItems] = useState<MyEntry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<PayWord | null>(null);
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dates, setDates] = useState({ from: '', to: '' });
  const base = `/api/v1/pay/${encodeURIComponent(token)}/my`;
  const call = useCallback(
    async <T,>(path: string, more: { method?: string; body?: unknown } = {}) => (await apiRequest<T>(`${base}${path}`, { ...more, pageSession: session })).data,
    [base, session],
  );
  const trouble = useCallback(
    (e: unknown, word?: PayWord) => {
      if (e instanceof ApiClientError && e.status === 403) onClosed();
      else setProblem(word && e instanceof ApiClientError && e.status !== 404 && e.status !== 429 ? word : failed(e));
    },
    [failed, onClosed],
  );

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const [mine, history] = await Promise.all([call<MyPage>('/page'), call<MyHistory>('/history')]);
      setPage(mine);
      setItems(history.items);
      setNext(history.next);
      setDates({ from: `${mine.today.slice(0, 8)}01`, to: mine.today });
    } catch (e) {
      trouble(e);
    }
  }, [call, trouble]);
  useEffect(() => void load(), [load]);

  // Nothing private stays on the screen of a phone that was put down.
  const usedAt = useRef(Date.now());
  useEffect(() => {
    const used = () => { usedAt.current = Date.now(); };
    const check = () => { if (Date.now() - usedAt.current > PAGE_IDLE_MINUTES * 60_000) onClosed(); };
    const timer = window.setInterval(check, 30_000);
    window.addEventListener('pointerdown', used);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', used);
      document.removeEventListener('visibilitychange', check);
    };
  }, [onClosed]);

  const older = async () => {
    setBusy(true);
    try {
      const history = await call<MyHistory>(`/history?cursor=${encodeURIComponent(next!)}`);
      setItems([...items!, ...history.items]);
      setNext(history.next);
    } catch (e) {
      trouble(e);
    } finally {
      setBusy(false);
    }
  };
  const download = async (path: string, name: string) => {
    setMaking(true);
    setProblem(null);
    try {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await apiFile(`${base}${path}`, { pageSession: session }));
      link.download = `${name.replace(/[\\/:*?"<>|]/g, '-')}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch (e) {
      trouble(e, 'pdfBad');
    } finally {
      setMaking(false);
    }
  };
  const save = async (settings: PageSettings) => {
    setBusy(true);
    setSaved(false);
    setProblem(null);
    try {
      setPage(await call<MyPage>('/settings', { method: 'PUT', body: settings }));
      setSaved(true);
      onLanguage();
    } catch (e) {
      trouble(e);
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    // Closed here in any case. The server closes it by itself when this does not reach it.
    void call('/leave', { method: 'POST' }).catch(() => undefined);
    onLeave();
  };

  if (!page || !items) {
    return (
      <div className="grid gap-4">
        {problem ? <><Notice look="problem">{say(problem)}</Notice><Btn big onClick={() => void load()}>{say('again')}</Btn></> : <p className="m-0 text-[16px] text-muted">{say('loading')}</p>}
        <Btn look="quiet" onClick={onBack}>{say('back')}</Btn>
      </div>
    );
  }
  const datesOk = dates.from !== '' && dates.to !== '' && dates.from <= dates.to && dates.to <= page.today;
  return (
    <div className="grid gap-4">
      {problem && <Notice look="problem">{say(problem)}</Notice>}
      {making && <Notice><span role="status">{say('making')}</span></Notice>}
      <Card title={say('hello', { name: page.name })}>
        <p className="m-0 text-[14px] text-muted">{customerNumberText(page.customerNumber)}</p>
        <p className="m-0 mt-2 text-[16px] text-muted">{say(page.duePaise > 0 ? 'due' : page.duePaise < 0 ? 'ahead' : 'nothing')}</p>
        {page.duePaise !== 0 && <p data-testid="my-due" className="m-0 text-[32px] font-bold">{money(Math.abs(page.duePaise))}</p>}
        <div className="mt-3 grid gap-2.5">
          {page.duePaise > 0 && <Btn look="primary" big onClick={onBack}>{say('pay', { amount: money(page.duePaise) })}</Btn>}
          {page.duePaise > 0 && <Btn disabled={making} onClick={() => void download('/unpaid-bills.pdf', say('unpaidPdf'))}><FileDown size={18} /> {say('unpaidPdf')}</Btn>}
        </div>
      </Card>

      <Card title={say('history')}>
        {items.length === 0 ? (
          <p className="m-0 text-[15px] text-muted">{say('noHistory')}</p>
        ) : (
          <ul aria-label={say('history')} className="m-0 list-none divide-y divide-linesoft p-0">
            {items.map((i) => (
              <li key={i.id} className="py-3">
                <div className="flex justify-between gap-3 text-[16px] font-medium">
                  <span className="min-w-0 break-words">{say(i.type)}{i.number && ` ${i.number}`}</span>
                  <span className="shrink-0">{money(i.amountPaise)}</span>
                </div>
                <p className="m-0 text-[14px] text-muted">{showDate(i.date)} · {say('balance', { amount: i.balancePaise < 0 ? `${money(0)} (${say('ahead')} ${money(-i.balancePaise)})` : money(i.balancePaise) })}</p>
                {i.type === 'BILL' && i.saleId && (
                  <Btn look="quiet" className="-ml-3" aria-label={`${say('bill')} ${i.number ?? ''}`} disabled={making} onClick={() => void download(`/bills/${i.saleId}.pdf`, i.number ?? say('BILL'))}><FileDown size={17} /> {say('bill')}</Btn>
                )}
              </li>
            ))}
          </ul>
        )}
        {next && <Btn className="mt-2 w-full" disabled={busy} onClick={() => void older()}>{say('older')}</Btn>}
      </Card>

      <Card title={say('statement')}>
        <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void download(`/statement.pdf?from=${dates.from}&to=${dates.to}`, `${say('statement')} ${dates.from} ${dates.to}`); }}>
          <div className="grid gap-3">
            <Field label={say('fromDate')} type="date" max={page.today} value={dates.from} onChange={(e) => setDates({ ...dates, from: e.target.value })} />
            <Field label={say('toDate')} type="date" max={page.today} value={dates.to} onChange={(e) => setDates({ ...dates, to: e.target.value })} />
          </div>
          <Btn type="submit" disabled={!datesOk || making}><FileDown size={18} /> {say('download')}</Btn>
        </form>
      </Card>

      <Settings key={JSON.stringify(page.settings)} page={page} busy={busy} saved={saved} say={say} onSave={(s) => void save(s)} />
      <Btn big onClick={leave}>{say('leave')}</Btn>
    </div>
  );
}

function Settings({ page, busy, saved, say, onSave }: { page: MyPage; busy: boolean; saved: boolean; say: Say; onSave: (settings: PageSettings) => void }) {
  const [form, setForm] = useState(page.settings);
  const any = OFFERED_CHANNELS.some((c) => form.allowed[c]);
  const tick = 'mt-0.5 h-5 w-5 shrink-0 accent-lime';
  return (
    <Card title={say('settings')}>
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...form, remindersOn: form.remindersOn && any }); }}>
        <fieldset className="m-0 grid gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-[15px] font-medium">{say('by')}</legend>
          {OFFERED_CHANNELS.map((c) => (
            <label key={c} className="flex min-h-11 items-start gap-3 text-[16px]">
              <input type="checkbox" className={tick} disabled={!page.contacts[c]} checked={form.allowed[c]} onChange={(e) => setForm({ ...form, allowed: { ...form.allowed, [c]: e.target.checked } })} />
              <span>{say(c)}<span className="block text-[14px] text-muted">{page.contacts[c] ?? say('noContact')}</span></span>
            </label>
          ))}
        </fieldset>
        {OFFERED_CHANNELS.every((c) => form.allowed[c]) && (
          <div>
            <p className="m-0 mb-1.5 text-[15px] font-medium">{say('first')}</p>
            <Pills label={say('first')} options={OFFERED_CHANNELS.map((c) => [c, say(c)] as const)} value={form.first} onChange={(first) => setForm({ ...form, first })} />
          </div>
        )}
        <label className="flex min-h-11 items-start gap-3 text-[16px]">
          <input type="checkbox" className={tick} disabled={!any} checked={form.remindersOn && any} onChange={(e) => setForm({ ...form, remindersOn: e.target.checked })} />
          <span>{say('remind')}{!any && <span className="block text-[14px] text-muted">{say('needOne')}</span>}</span>
        </label>
        <div>
          <p className="m-0 mb-1.5 text-[15px] font-medium">{say('language')}</p>
          <Pills label={say('language')} options={MESSAGE_LANGUAGES.map((l) => [l, OWN_NAMES[l]] as const)} value={form.language} onChange={(language) => setForm({ ...form, language })} />
        </div>
        {saved && <p role="status" className="m-0 text-[15px] font-medium text-positive">{say('saved')}</p>}
        <Btn type="submit" disabled={busy}>{say('saveSettings')}</Btn>
      </form>
    </Card>
  );
}
