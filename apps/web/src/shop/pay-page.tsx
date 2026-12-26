import { CheckCircle2, ImageUp, ReceiptText } from 'lucide-react';
import {
  MAX_ATTACHMENT_BYTES, MAX_PROOFS, PAID_WAYS, PROOF_MIME_TYPES, parseRupees, partProblem, payByDate, payWord,
  type PaidWay, type PayPage, type PayQr, type PayWord,
} from '@vyavora/contracts';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { MyPageScreen, savedPageSession } from './my-page';
import { Pills } from './pickers';
import { Btn, Card, Field, Notice, money } from './ui';
import { smaller } from './uploads';

/** `answerId` is the payment proof is for. */
type Step =
  | { at: 'HOME'; told?: PayWord }
  | { at: 'AMOUNT' | 'EARLIER' | 'WRONG' | 'MINE' }
  | { at: 'QR'; qr: PayQr }
  | { at: 'PROOF'; answerId: string }
  | { at: 'DATE'; rest: boolean };
interface Reply { page: PayPage; answerId: string | null }

const showDate = (iso: string) => iso.split('-').reverse().join('/');

/**
 * What a customer sees from a reminder. No sign-in: the private link in the address is all it needs. It
 * shows the shop and the amount, and can only ask for a QR or tell the shop something. Bills and history
 * are on their own page, behind a code.
 */
export function PayPageScreen({ token }: { token: string }) {
  const [page, setPage] = useState<PayPage | null>(null);
  const [step, setStep] = useState<Step>(() => (savedPageSession(token) ? { at: 'MINE' } : { at: 'HOME' }));
  const [problem, setProblem] = useState<PayWord | null>(null);
  const [busy, setBusy] = useState(false);
  const language = page?.language ?? 'EN';
  const say = (word: PayWord, values?: Record<string, string>) => payWord(language, word, values);

  const call = useCallback(
    async <T,>(path: string, body?: unknown): Promise<T> =>
      (await apiRequest<T>(`/api/v1/pay/${encodeURIComponent(token)}${path}`, body === undefined ? {} : { method: 'POST', body })).data,
    [token],
  );
  const load = useCallback(() => call<PayPage>('').then(setPage), [call]);
  const failed = useCallback((e: unknown): PayWord => {
    if (!(e instanceof ApiClientError)) return 'offline';
    return e.status === 404 ? 'gone' : e.status === 429 ? 'slow' : e.status >= 500 ? 'offline' : 'changed';
  }, []);
  const open = useCallback(() => {
    setProblem(null);
    load().catch((e: unknown) => setProblem(failed(e)));
  }, [load, failed]);
  useEffect(() => {
    open();
    const noIndex = document.createElement('meta');
    noIndex.name = 'robots';
    noIndex.content = 'noindex, nofollow';
    document.head.append(noIndex);
    return () => noIndex.remove();
  }, [open]);
  useEffect(() => {
    if (page) document.title = `${payWord(page.language, 'title')} · ${page.shopName}`;
  }, [page]);

  /** Runs one action. When the shop or another phone changed something first, the page shows it as it is now. */
  const run = async (work: () => Promise<void>, bad?: PayWord) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      const word = bad && e instanceof ApiClientError && (e.status === 400 || e.status === 413) ? bad : failed(e);
      if (word === 'changed') {
        await load().catch(() => {});
        setStep({ at: 'HOME' });
      }
      setProblem(word);
    } finally {
      setBusy(false);
    }
  };
  const go = (next: Step) => {
    setProblem(null);
    setStep(next);
  };
  const showQr = (amountPaise?: number) => run(async () => setStep({ at: 'QR', qr: await call<PayQr>('/qr', amountPaise ? { amountPaise } : {}) }));
  const tell = (path: string, body: object, next: (reply: Reply) => Step) =>
    run(async () => {
      const reply = await call<Reply>(path, body);
      setPage(reply.page);
      setStep(next(reply));
    });

  if (!page || problem === 'gone') {
    return (
      <Frame>
        {!problem ? (
          <p className="text-[16px] text-muted">{say('loading')}</p>
        ) : (
          <div className="grid gap-4">
            {/* Its language is not known when the page did not open. */}
            <Notice look="problem">{(page ? [language] : (['EN', 'HI'] as const)).map((l) => <p key={l} lang={l.toLowerCase()} className="m-0">{payWord(l, problem)}</p>)}</Notice>
            {problem !== 'gone' && <Btn big onClick={open}>{say('again')}</Btn>}
          </div>
        )}
      </Frame>
    );
  }

  /** After a payment: the rest, if some is left and a date can still be given. */
  const afterProof = (answerId: string): Step => {
    const paid = page.waiting.find((a) => a.id === answerId);
    return paid?.amountPaise && page.payablePaise > 0 && page.canSetDate ? { at: 'DATE', rest: true } : { at: 'HOME', told: 'toldPaid' };
  };
  const home = () => go({ at: 'HOME' });

  return (
    <Frame shop={page.shopName} language={language}>
      {problem && <Notice look="problem" className="mb-4">{say(problem)}</Notice>}
      {step.at === 'HOME' && <Home page={page} told={step.told} busy={busy} say={say} onPay={() => void showQr()} onGo={go} />}
      {step.at === 'MINE' && (
        <MyPageScreen
          token={token}
          ways={page.signIn}
          say={say}
          failed={failed}
          onLanguage={() => void load().catch(() => {})}
          onBack={() => {
            void load().catch(() => {});
            home();
          }}
        />
      )}
      {step.at === 'AMOUNT' && <Amount page={page} busy={busy} say={say} onNext={(paise) => void showQr(paise)} onBack={home} />}
      {step.at === 'QR' && (
        <Card>
          <p className="m-0 mb-3 text-center text-[32px] font-bold">{money(step.qr.amountPaise)}</p>
          <div className="mx-auto w-full max-w-[320px] rounded-2xl bg-white p-3"><img src={step.qr.qr} alt={`UPI QR ${money(step.qr.amountPaise)}`} className="block w-full" /></div>
          <p className="m-0 my-3 text-center text-[15px] text-muted">{say('scan')}</p>
          <div className="grid gap-2.5">
            <a href={step.qr.payText} className="focus-ring inline-flex h-14 items-center justify-center rounded-xl bg-limefill px-6 text-[17px] font-semibold text-limeink">{say('open')}</a>
            <Btn big disabled={busy} onClick={() => void tell('/paid', { paymentRequestId: step.qr.paymentRequestId }, (r) => ({ at: 'PROOF', answerId: r.answerId! }))}>{say('havePaid')}</Btn>
            <Btn look="quiet" disabled={busy} onClick={page.minPartPaise === null ? home : () => go({ at: 'AMOUNT' })}>{say(page.minPartPaise === null ? 'back' : 'change')}</Btn>
          </div>
        </Card>
      )}
      {step.at === 'PROOF' && (
        <Proof
          key={step.answerId}
          page={page}
          answerId={step.answerId}
          busy={busy}
          say={say}
          onNumber={(upiReference) => void tell(`/answers/${step.answerId}/number`, { upiReference }, () => step)}
          onPhoto={(photo) =>
            void run(async () => {
              const file = await smaller(photo, PROOF_MIME_TYPES);
              if (!(PROOF_MIME_TYPES as readonly string[]).includes(file.type) || file.size > MAX_ATTACHMENT_BYTES) return setProblem('photoBad');
              const body = new FormData();
              body.append('file', file, file.name);
              setPage((await call<Reply>(`/answers/${step.answerId}/photo`, body)).page);
            }, 'photoBad')
          }
          onDone={() => go(afterProof(step.answerId))}
        />
      )}
      {step.at === 'DATE' && (
        <PayDate
          page={page}
          rest={step.rest}
          busy={busy}
          say={say}
          onSave={(promisedOn) => void tell('/later', { promisedOn }, () => ({ at: 'HOME', told: 'toldLater' }))}
          onBack={() => go(step.rest ? { at: 'HOME', told: 'toldPaid' } : { at: 'HOME' })}
        />
      )}
      {step.at === 'EARLIER' && <Earlier page={page} busy={busy} say={say} onSend={(body) => void tell('/paid-earlier', body, (r) => ({ at: 'PROOF', answerId: r.answerId! }))} onBack={home} />}
      {step.at === 'WRONG' && <Wrong busy={busy} say={say} onSend={(body) => void tell('/wrong', body, () => ({ at: 'HOME', told: 'toldWrong' }))} onBack={home} />}
      {step.at !== 'MINE' && <p className="m-0 mt-5 text-center text-[14px] text-muted">{say('notes')}</p>}
    </Frame>
  );
}

type Say = (word: PayWord, values?: Record<string, string>) => string;

function Frame({ shop, language = 'EN', children }: { shop?: string; language?: 'EN' | 'HI'; children: ReactNode }) {
  return (
    <main lang={language.toLowerCase()} className="mx-auto min-h-screen w-full max-w-[480px] bg-canvas px-4 pb-10 pt-6 text-ink">
      {shop && <h1 className="m-0 mb-4 break-words text-center text-[22px] font-bold">{shop}</h1>}
      {children}
    </main>
  );
}

function Home({ page, told, busy, say, onPay, onGo }: { page: PayPage; told?: PayWord | undefined; busy: boolean; say: Say; onPay: () => void; onGo: (step: Step) => void }) {
  const claims = page.waiting.filter((a) => a.kind !== 'AMOUNT_WRONG');
  const has = (kind: PayPage['waiting'][number]['kind']) => page.waiting.some((a) => a.kind === kind);
  const canPay = page.payablePaise > 0 && page.canPay;
  return (
    <div className="grid gap-4">
      {told && <Notice look="good" className="flex items-center gap-2.5"><CheckCircle2 size={20} className="shrink-0" /> {say(told)}</Notice>}
      <Card className="text-center">
        {page.duePaise > 0 ? (
          <>
            <p className="m-0 text-[16px] text-muted">{say('due')}</p>
            <p data-testid="due" className="m-0 text-[38px] font-bold tracking-[-0.02em]">{money(page.duePaise)}</p>
          </>
        ) : (
          <p className="m-0 text-[18px] font-semibold">{say('nothing')}</p>
        )}
        {page.promisedOn && <p className="m-0 mt-1 text-[15px] text-muted">{say('promised', { date: showDate(page.promisedOn) })}</p>}
      </Card>
      {claims.map((a) => (
        <Notice key={a.id} className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0 flex-1">{a.amountPaise ? say('checking', { amount: money(a.amountPaise) }) : say('checkingAny')}</span>
          {(a.proofCount < MAX_PROOFS || !a.hasNumber) && <Btn onClick={() => onGo({ at: 'PROOF', answerId: a.id })}>{say('addProof')}</Btn>}
        </Notice>
      ))}
      {has('AMOUNT_WRONG') && !told && <Notice>{say('checkingAny')}</Notice>}
      {canPay && (
        <div className="grid gap-2.5">
          <Btn look="primary" big disabled={busy} onClick={onPay}>{say('pay', { amount: money(page.payablePaise) })}</Btn>
          {page.minPartPaise !== null && <Btn big disabled={busy} onClick={() => onGo({ at: 'AMOUNT' })}>{say('other')}</Btn>}
        </div>
      )}
      {page.payablePaise > 0 && !page.canPay && <Notice>{say('noQr')}</Notice>}
      {page.duePaise > 0 && (
        <div className="grid gap-1">
          {page.canSetDate && <Btn look="quiet" disabled={busy} onClick={() => onGo({ at: 'DATE', rest: false })}>{say('later')}</Btn>}
          {!has('PAID_EARLIER') && <Btn look="quiet" disabled={busy} onClick={() => onGo({ at: 'EARLIER' })}>{say('earlier')}</Btn>}
          {!has('AMOUNT_WRONG') && <Btn look="quiet" disabled={busy} onClick={() => onGo({ at: 'WRONG' })}>{say('wrong')}</Btn>}
        </div>
      )}
      {page.payablePaise > 0 && !page.canSetDate && !page.promisedOn && <p className="m-0 text-center text-[14px] text-muted">{say('dateUsed')}</p>}
      {page.signIn.length > 0 && <Btn big disabled={busy} onClick={() => onGo({ at: 'MINE' })}><ReceiptText size={20} /> {say('mine')}</Btn>}
    </div>
  );
}

function Form({ title, children, submit, ready = true, busy, say, onSubmit, onBack, back = 'back' }: {
  title: string; ready?: boolean; children: ReactNode; submit: PayWord; busy: boolean; say: Say; onSubmit: () => void; onBack: () => void; back?: PayWord;
}) {
  return (
    <Card title={title}>
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        {children}
        <Btn type="submit" look="primary" big disabled={busy || !ready}>{say(busy ? 'sending' : submit)}</Btn>
        <Btn look="quiet" disabled={busy} onClick={onBack}>{say(back)}</Btn>
      </form>
    </Card>
  );
}

function Amount({ page, busy, say, onNext, onBack }: { page: PayPage; busy: boolean; say: Say; onNext: (paise: number) => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const limits = { min: money(page.minPartPaise ?? page.payablePaise), max: money(page.payablePaise) };
  const next = () => {
    const paise = parseRupees(text);
    const problem = partProblem(page, paise);
    if (problem) return setError(say(problem === 'TYPE' ? 'type' : problem === 'SMALL' ? 'small' : 'big', limits));
    onNext(paise!);
  };
  return (
    <Form title={say('other')} submit="next" busy={busy} say={say} onSubmit={next} onBack={onBack}>
      <Field label={say('amount')} inputMode="decimal" autoFocus value={text} error={error} hint={say('from', limits)} onChange={(e) => { setText(e.target.value); setError(''); }} />
    </Form>
  );
}

function Proof({ page, answerId, busy, say, onNumber, onPhoto, onDone }: {
  page: PayPage; answerId: string; busy: boolean; say: Say; onNumber: (number: string) => void; onPhoto: (photo: File) => void; onDone: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [number, setNumber] = useState('');
  const [error, setError] = useState('');
  const claim = page.waiting.find((a) => a.id === answerId);
  const { proofCount = 0, hasNumber = false } = claim ?? {};
  return (
    <Card>
      <p className="m-0 mb-1 flex items-center gap-2.5 text-[17px] font-semibold"><CheckCircle2 size={21} className="shrink-0 text-positive" /> {say('toldPaid')}</p>
      <p className="m-0 mb-4 text-[15px] text-muted">{say('proof')}</p>
      <div className="grid gap-4">
        <input ref={input} type="file" accept="image/*" aria-label={say('photo')} className="hidden" onChange={(e) => { if (e.target.files?.[0]) onPhoto(e.target.files[0]); e.target.value = ''; }} />
        {proofCount > 0 && <p role="status" className="m-0 text-[15px] font-medium text-positive">{say('photoAdded')} ({proofCount})</p>}
        {proofCount < MAX_PROOFS && <Btn big disabled={busy} onClick={() => input.current?.click()}><ImageUp size={20} /> {say(busy ? 'sending' : 'photo')}</Btn>}
        {hasNumber ? (
          <p className="m-0 text-[15px] font-medium text-positive">{say('number')} ✓</p>
        ) : (
          <form
            noValidate
            className="flex items-start gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              const digits = number.replace(/\s/g, '');
              if (!/^\d{12}$/.test(digits)) return setError(say('numberBad'));
              onNumber(digits);
            }}
          >
            <Field label={say('number')} inputMode="numeric" maxLength={16} value={number} error={error} onChange={(e) => { setNumber(e.target.value); setError(''); }} className="min-w-0 flex-1" />
            <Btn type="submit" className="mt-[30px] h-12" disabled={busy || !number.trim()}>{say('send')}</Btn>
          </form>
        )}
        <Btn look="primary" big disabled={busy} onClick={onDone}>{say(proofCount > 0 || hasNumber ? 'done' : 'skip')}</Btn>
      </div>
    </Card>
  );
}

function PayDate({ page, rest, busy, say, onSave, onBack }: { page: PayPage; rest: boolean; busy: boolean; say: Say; onSave: (date: string) => void; onBack: () => void }) {
  const [date, setDate] = useState('');
  const first = payByDate(page.today, 1);
  return (
    <Form title={rest ? say('rest', { amount: money(page.payablePaise) }) : say('when')} submit="save" ready={date >= first && date <= page.latestDate} busy={busy} say={say} onSubmit={() => onSave(date)} onBack={onBack} back={rest ? 'skip' : 'back'}>
      <Field label={say('date')} type="date" min={first} max={page.latestDate} value={date} hint={say('dateOnce')} onChange={(e) => setDate(e.target.value)} />
    </Form>
  );
}

function Earlier({ page, busy, say, onSend, onBack }: { page: PayPage; busy: boolean; say: Say; onSend: (body: object) => void; onBack: () => void }) {
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [paidHow, setPaidHow] = useState<PaidWay | ''>('');
  const [error, setError] = useState('');
  const send = () => {
    const amountPaise = amount.trim() ? parseRupees(amount) : null;
    if (amount.trim() && !amountPaise) return setError(say('type'));
    onSend({ ...(amountPaise ? { amountPaise } : {}), ...(paidOn ? { paidOn } : {}), ...(paidHow ? { paidHow } : {}) });
  };
  return (
    <Form title={say('earlier')} submit="send" busy={busy} say={say} onSubmit={send} onBack={onBack}>
      <Field label={say('amount')} inputMode="decimal" value={amount} error={error} onChange={(e) => { setAmount(e.target.value); setError(''); }} />
      <Field label={say('paidWhen')} type="date" max={page.today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      <div>
        <p className="m-0 mb-1.5 text-[15px] font-medium">{say('paidHow')}</p>
        <Pills label={say('paidHow')} options={PAID_WAYS.map((w) => [w, say(w)] as const)} value={paidHow as PaidWay} onChange={setPaidHow} />
      </div>
    </Form>
  );
}

function Wrong({ busy, say, onSend, onBack }: { busy: boolean; say: Say; onSend: (body: object) => void; onBack: () => void }) {
  const [note, setNote] = useState('');
  return (
    <Form title={say('wrong')} submit="send" busy={busy} say={say} onSubmit={() => onSend(note.trim() ? { note: note.trim() } : {})} onBack={onBack}>
      <Field label={say('note')} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
    </Form>
  );
}
