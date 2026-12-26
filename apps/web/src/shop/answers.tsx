import Link from 'next/link';
import { Check, ChevronRight, ImageIcon, Send } from 'lucide-react';
import {
  ANSWER_STATUS_LABELS, ANSWER_WORDS, SETTLE_LABELS, SETTLE_NOTES, answerFacts, answerTitle, canArrive, customerNumberText, settleWaysFor, whenAsked,
  type AnswerToCheck, type CustomerAnswer, type SentReminder, type SettleWay,
} from '@vyavora/contracts';
import { useState } from 'react';
import { Viewer, useFileUrl, useSavedFile } from './files';
import { useAnswerRead } from './notifications';
import { Btn, Card, LinkBtn, Loading, Nothing, Notice, Page, money, showDate } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** What customers said on the payment page, those to settle first. */
export function AnswersPage() {
  const { data, error, reload } = useLoad<{ answers: CustomerAnswer[] }>('/commerce/answers');
  const waiting = data?.answers.filter((a) => a.status === 'WAITING') ?? [];
  const settled = data?.answers.filter((a) => a.status !== 'WAITING') ?? [];
  return (
    <Page title="Customer answers" back={{ href: '/collect', label: 'Collect dues' }}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.answers.length === 0 ? (
        <Nothing art="done">No customer has answered yet. What they say on the payment page shows here.</Nothing>
      ) : (
        <>
          <List id="answers-waiting" title="To settle" rows={waiting} none="Nothing to settle." />
          {settled.length > 0 && <List id="answers-settled" title="Earlier" rows={settled} />}
        </>
      )}
    </Page>
  );
}

function List({ id, title, rows, none }: { id: string; title: string; rows: CustomerAnswer[]; none?: string }) {
  return (
    <section aria-labelledby={id} className="mb-6">
      <h2 id={id} className="m-0 mb-2.5 text-[17px] font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="m-0 text-[15px] text-muted">{none}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {rows.map((a) => (
            <li key={a.id}>
              <Link href={`/answers/${a.id}`} className="focus-ring flex items-center gap-3 px-5 py-3.5 hover:bg-surface2">
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold">{answerTitle(a)}</span>
                  <span className="block text-[14px] text-muted">
                    {[whenAsked(a.createdAt), customerNumberText(a.customerNumber), a.proofCount > 0 && 'Screenshot', a.upiReference && 'UPI number', a.status !== 'WAITING' && ANSWER_STATUS_LABELS[a.status]].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <ChevronRight size={19} className="shrink-0 text-faint" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One answer to check: what they said, their proof, and what they owe. A notification opens this. */
export function AnswerPage({ id }: { id: string }) {
  const { api, pushToast } = useShop();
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
      // Someone may have settled it on another device.
      reload();
    }
  };
  const settle = (as: SettleWay) =>
    run(async () => {
      await api(`/commerce/answers/${id}/settle`, { method: 'POST', body: { as } });
      pushToast(SETTLE_LABELS[as], answer!.customerName, 'success');
    });
  const tell = () =>
    run(async () => {
      const sent = await api<SentReminder>(`/commerce/answers/${id}/tell`, { method: 'POST' });
      if (sent.status === 'SENT') pushToast('Message sent', answer!.customerName, 'success');
      else setProblem(sent.why ?? 'The message was not sent.');
    });

  const back = { href: '/answers', label: 'Customer answers' };
  if (!answer) return <Page title="Customer answer" back={back}><Loading error={error} onRetry={reload} /></Page>;
  const waiting = answer.status === 'WAITING';
  const claim = answer.kind !== 'AMOUNT_WRONG';
  return (
    <Page title={answerTitle(answer)} back={back}>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <Card title="What they said">
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[16px]">
              {answerFacts(answer).map((f) => <Fact key={f.label} {...f} />)}
              <Fact label="Told you" value={whenAsked(answer.createdAt)} />
            </dl>
            {(answer.numberUsedBefore || answer.fileUsedBefore) && (
              <Notice look="careful" className="mt-3">
                {answer.numberUsedBefore && <p className="m-0">{ANSWER_WORDS.number}</p>}
                {answer.fileUsedBefore && <p className="m-0">{ANSWER_WORDS.file}</p>}
              </Notice>
            )}
            {answer.proofs.length > 0 && <Proofs proofs={answer.proofs} />}
            {claim && answer.proofs.length === 0 && !answer.upiReference && <p className="m-0 mt-3 text-[15px] text-muted">They added no screenshot or UPI number.</p>}
          </Card>
          {!waiting && (
            <p role="status" className="m-0 text-[17px] font-semibold">
              {ANSWER_STATUS_LABELS[answer.status]}{answer.receiptNumber && ` · ${answer.receiptNumber}`}
            </p>
          )}
          {problem && <Notice look="problem">{problem}</Notice>}
          {canArrive(answer) && (
            <>
              {waiting && <p className="m-0 text-[15px] text-muted">{ANSWER_WORDS.check}</p>}
              <LinkBtn href={`/answers/${id}/arrived`} look={waiting ? 'primary' : 'secondary'} big><Check size={20} /> Money arrived</LinkBtn>
            </>
          )}
          {waiting && (
            <>
              {settleWaysFor(answer.kind).map((as) => (
                <div key={as}>
                  <Btn disabled={busy} className="w-full" onClick={() => void settle(as)}>{SETTLE_LABELS[as]}</Btn>
                  <p className="m-0 mt-1 text-[14px] text-muted">{SETTLE_NOTES[as]}</p>
                </div>
              ))}
              <p className="m-0 text-[15px] text-muted">{ANSWER_WORDS.waits}</p>
            </>
          )}
          {answer.status === 'NOT_RECEIVED' && (answer.told ? (
            <p className="m-0 text-[15px] text-muted">You told them that the money has not come.</p>
          ) : (
            <div>
              <Btn disabled={busy} className="w-full" onClick={() => void tell()}><Send size={18} /> {busy ? 'Sending…' : 'Tell the customer'}</Btn>
              <p className="m-0 mt-1 text-[14px] text-muted">{ANSWER_WORDS.tell}</p>
            </div>
          ))}
        </div>
        <Card title="What they owe">
          <Link href={`/customers/${answer.customerId}`} className="focus-ring rounded text-[17px] font-semibold hover:text-lime">{answer.customerName} · {customerNumberText(answer.customerNumber)}</Link>
          <p className="m-0 text-[28px] font-bold">{money(Math.max(0, answer.duePaise))}</p>
          {answer.promisedOn && <p className="m-0 text-[15px] text-muted">Promised to pay on {showDate(answer.promisedOn)}</p>}
          {answer.unpaidBills.length > 0 && (
            <ul aria-label="Unpaid bills" className="m-0 mt-3 list-none divide-y divide-linesoft p-0">
              {answer.unpaidBills.map((b, i) => {
                const line = <><span className="min-w-0">{b.title} · {showDate(b.date)}</span><span className="font-semibold">{money(b.duePaise)}</span></>;
                const look = 'flex justify-between gap-3 py-2.5 text-[15px]';
                return <li key={b.saleId ?? i}>{b.saleId ? <Link href={`/bills/${b.saleId}`} className={`focus-ring ${look} hover:text-lime`}>{line}</Link> : <span className={look}>{line}</span>}</li>;
              })}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <><dt className="text-muted">{label}</dt><dd className="m-0 min-w-0 break-words font-medium">{value}</dd></>
);

function Proofs({ proofs }: { proofs: AnswerToCheck['proofs'] }) {
  const [open, setOpen] = useState<AnswerToCheck['proofs'][number] | null>(null);
  return (
    <div className="mt-4 flex flex-wrap gap-3">
      {proofs.map((p, i) => <Proof key={p.id} file={p} label={`Open screenshot ${i + 1}`} onOpen={() => setOpen(p)} />)}
      {open && <Viewer file={{ ...open, kind: 'image', sizeBytes: 0, createdAt: '' }} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Proof({ file, label, onOpen }: { file: { id: string }; label: string; onOpen: () => void }) {
  // Opening it says what went wrong, if it does not show here.
  const url = useFileUrl(useSavedFile(file).blob);
  return (
    <button type="button" aria-label={label} onClick={onOpen} className="focus-ring flex h-44 w-28 items-center justify-center overflow-hidden rounded-xl border border-line bg-surface2 text-muted">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={26} />}
    </button>
  );
}
