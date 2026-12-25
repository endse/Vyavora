import { useRouter } from 'next/navigation';
import {
  REFUND_LABELS, REFUND_MODES, leftToReturn, qtyText, readReturn, saleReturnBody, unitLabel,
  type PurchaseDetail, type RefundMode, type ReturnDraft, type ReturnableLine,
} from '@vyavora/contracts';
import { useEffect, useState } from 'react';
import { newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { failureText } from './payments';
import { Pills } from './pickers';
import { Btn, Card, Field, Loading, Nothing, Notice, Page, money } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

interface SaleForReturn {
  invoiceNumber: string;
  buyerName: string | null;
  customerId: string | null;
  saleDate: string;
  lines: Array<{ id: string; description: string; unitCode: string; quantity: string; returnedBaseQty: string }>;
}
interface SaleReturnResult { creditNoteNumber: string; totalPaise: number; arAppliedPaise: number; refundPaise: number; warnings?: string[] }
interface PurchaseReturnResult { debitNoteNumber: string; totalPaise: number; taxPaise: number; billDuePaise: number }

/** Asks the server what the return would do, without saving it. */
function usePreview<T>(path: string, body: object | null) {
  const { api } = useShop();
  const text = JSON.stringify(body);
  const [answer, setAnswer] = useState<{ for: string; data: T | null; error: string } | null>(null);
  useEffect(() => {
    if (text === 'null') return;
    let current = true;
    const timer = window.setTimeout(() => {
      api<T>(path, { method: 'POST', body: JSON.parse(text) })
        .then((data) => current && setAnswer({ for: text, data, error: '' }))
        .catch((e: unknown) => current && setAnswer({ for: text, data: null, error: errorText(e) }));
    }, 300);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [api, path, text]);
  return answer?.for === text ? answer : null;
}

function ReturnLines({ lines, draft, onChange, askDamaged }: { lines: ReturnableLine[]; draft: ReturnDraft; onChange: (draft: ReturnDraft) => void; askDamaged?: boolean }) {
  return (
    <ul className="m-0 list-none divide-y divide-linesoft p-0">
      {lines.map((line) => {
        const left = leftToReturn(line);
        const typed = draft[line.id] ?? { qty: '', damaged: false };
        const put = (patch: Partial<typeof typed>) => onChange({ ...draft, [line.id]: { ...typed, ...patch } });
        return (
          <li key={line.id} aria-label={line.description} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-medium">{line.description}</span>
              <span className="text-[14px] text-muted">{Number(left) > 0 ? `${left} ${unitLabel(line.unitCode)} can go back` : 'All returned already'}</span>
            </span>
            {askDamaged && typed.qty.trim() && (
              <label className="flex items-center gap-2 text-[15px]">
                <input type="checkbox" checked={typed.damaged} onChange={(e) => put({ damaged: e.target.checked })} className="h-5 w-5 accent-lime" />
                Damaged, cannot be sold
              </label>
            )}
            {Number(left) > 0 && (
              <span className="flex items-center gap-2">
                <input aria-label={`Quantity of ${line.description} going back`} inputMode="decimal" placeholder="0" value={typed.qty} onChange={(e) => put({ qty: e.target.value })} className="h-12 w-24 rounded-xl border border-line bg-surface px-3 text-right text-[17px] font-semibold outline-none focus:border-lime focus:ring-2 focus:ring-lime/25" />
                <Btn onClick={() => put({ qty: left })}>All</Btn>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A customer brings items back. */
export function SaleReturnPage({ id }: { id: string }) {
  const { api, pushToast } = useShop();
  const router = useRouter();
  const { data: sale, error, reload } = useLoad<SaleForReturn>(`/commerce/sales/${id}`);
  const [draft, setDraft] = useState<ReturnDraft>({});
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<RefundMode>('CASH');
  const [key] = useState(newIdempotencyKey);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const lines: ReturnableLine[] = (sale?.lines ?? []).map((l) => ({ ...l, returnedQty: l.returnedBaseQty }));
  // The money is shown before the reason is typed.
  const shown = readReturn(lines, draft, reason || '-');
  const preview = usePreview<SaleReturnResult>(`/commerce/sales/${id}/returns/preview`, shown.ok ? saleReturnBody(shown, todayIst(), mode) : null);
  const read = readReturn(lines, draft, reason);
  const problem = read.ok ? (preview ? preview.error : 'Working out the refund…') : read.text;

  const save = async () => {
    if (!read.ok || problem || saving) return;
    setSaving(true);
    try {
      const done = await api<SaleReturnResult>(`/commerce/sales/${id}/returns`, { method: 'POST', idempotencyKey: key, body: saleReturnBody(read, todayIst(), mode) });
      pushToast('Return saved', done.refundPaise > 0 ? `${mode === 'STORE_CREDIT' ? 'Kept as advance' : 'Give back'} ${money(done.refundPaise)}` : done.creditNoteNumber, 'success');
      router.replace(`/bills/${id}`);
    } catch (e) {
      setFailure(failureText(e));
      setSaving(false);
    }
  };
  const result = preview?.data;
  return (
    <Page title="Take back items" back={{ href: `/bills/${id}`, label: sale ? `Bill ${sale.invoiceNumber}` : 'Bill' }}>
      {!sale ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4">
          <Card title={sale.buyerName ?? 'Walk-in customer'}>
            <ReturnLines lines={lines} draft={draft} onChange={(d) => { setDraft(d); setFailure(''); }} askDamaged />
          </Card>
          <Card>
            <Field label="Reason" value={reason} maxLength={500} placeholder="Wrong size, extra, broken…" onChange={(e) => setReason(e.target.value)} />
            <p className="m-0 mb-1.5 mt-4 text-[15px] font-medium">How the money goes back</p>
            <Pills label="Refund by" options={REFUND_MODES.filter((m) => m !== 'STORE_CREDIT' || sale.customerId).map((m) => [m, REFUND_LABELS[m]] as const)} value={mode} onChange={setMode} />
          </Card>
          {result && (
            <Card>
              {result.arAppliedPaise > 0 && <p className="m-0 text-[16px]">{money(result.arAppliedPaise)} comes off what they still owe.</p>}
              <p className="m-0 text-[22px] font-bold" data-testid="refund">
                {result.refundPaise > 0 ? `${mode === 'STORE_CREDIT' ? 'Keep as their advance' : 'Give back'} ${money(result.refundPaise)}` : 'No money to give back'}
              </p>
              {result.warnings?.map((w) => <Notice key={w} look="careful" className="mt-3">{w}</Notice>)}
            </Card>
          )}
          {(failure || preview?.error) && <Notice look="problem">{failure || preview?.error}</Notice>}
          <Btn look="primary" big disabled={Boolean(problem) || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save return'}</Btn>
          {problem && !preview?.error && <p role="status" className="m-0 text-center text-[15px] text-muted">{problem}</p>}
        </div>
      )}
    </Page>
  );
}

/** The shop sends items back to the supplier. */
export function PurchaseReturnPage({ id }: { id: string }) {
  const { api, pushToast } = useShop();
  const router = useRouter();
  const { data: bill, error, reload } = useLoad<PurchaseDetail>(`/commerce/purchases/${id}`);
  const [draft, setDraft] = useState<ReturnDraft>({});
  const [reason, setReason] = useState('');
  const [key] = useState(newIdempotencyKey);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const lines = bill?.lines ?? [];
  const bodyOf = (read: ReturnType<typeof readReturn>) =>
    read.ok ? { returnDate: todayIst(), reason: read.reason, lines: read.lines.map(({ lineId, quantity }) => ({ lineId, quantity })) } : null;
  const preview = usePreview<PurchaseReturnResult>(`/commerce/purchases/${id}/returns/preview`, bodyOf(readReturn(lines, draft, reason || '-')));
  const read = readReturn(lines, draft, reason);
  const problem = read.ok ? (preview ? preview.error : 'Working out the credit…') : read.text;

  const save = async () => {
    if (!read.ok || problem || saving) return;
    setSaving(true);
    try {
      const done = await api<PurchaseReturnResult>(`/commerce/purchases/${id}/returns`, { method: 'POST', idempotencyKey: key, body: bodyOf(read) });
      pushToast('Return saved', `${done.debitNoteNumber} · ${money(done.totalPaise)}`, 'success');
      router.replace(`/purchases/${id}`);
    } catch (e) {
      setFailure(failureText(e));
      setSaving(false);
    }
  };
  return (
    <Page title="Send items back" back={{ href: `/purchases/${id}`, label: bill ? `Bill ${bill.supplierInvoiceNumber}` : 'Purchase' }}>
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : lines.length === 0 ? (
        <Nothing>This bill was entered without its items, so they cannot be returned from here.</Nothing>
      ) : (
        <div className="grid gap-4">
          <Card title={bill.supplier.displayName}>
            <ReturnLines lines={lines.map((l) => ({ ...l, quantity: qtyText(l.quantity) }))} draft={draft} onChange={(d) => { setDraft(d); setFailure(''); }} />
          </Card>
          <Card>
            <Field label="Reason" value={reason} maxLength={500} placeholder="Damaged, wrong item…" onChange={(e) => setReason(e.target.value)} />
          </Card>
          {preview?.data && (
            <Card>
              <p className="m-0 text-[22px] font-bold" data-testid="credit">Credit from the supplier: {money(preview.data.totalPaise)}</p>
              <p className="m-0 text-[15px] text-muted">
                {preview.data.taxPaise > 0 && `GST ${money(preview.data.taxPaise)} included. `}
                {preview.data.billDuePaise > 0 ? `${money(preview.data.billDuePaise)} will be left to pay on this bill.` : 'It comes off what you owe them, or their next bill.'}
              </p>
            </Card>
          )}
          {(failure || preview?.error) && <Notice look="problem">{failure || preview?.error}</Notice>}
          <Btn look="primary" big disabled={Boolean(problem) || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save return'}</Btn>
          {problem && !preview?.error && <p role="status" className="m-0 text-center text-[15px] text-muted">{problem}</p>}
        </div>
      )}
    </Page>
  );
}
