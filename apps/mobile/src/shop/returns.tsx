import {
  REFUND_LABELS, REFUND_MODES, leftToReturn, readReturn, saleReturnBody, unitLabel,
  type PurchaseDetail, type RefundMode, type ReturnDraft, type ReturnableLine,
} from '@vyavora/contracts';
import { useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Field, SubmitButton, SwitchRow } from '../components/form';
import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import { failureText, useAnswer } from './pickers';
import { Btn, Card, Choices, Loading, Nothing, Notice, Page, money, styles as ui } from './ui';
import { useLoad, useShop } from './use-shop';

interface SaleForReturn {
  buyerName: string | null;
  customerId: string | null;
  lines: Array<{ id: string; description: string; unitCode: string; quantity: string; returnedBaseQty: string }>;
}
interface SaleReturnResult { arAppliedPaise: number; refundPaise: number; warnings?: string[] }
interface PurchaseReturnResult { totalPaise: number; taxPaise: number; billDuePaise: number }

function ReturnLines({ lines, draft, onChange, askDamaged }: { lines: ReturnableLine[]; draft: ReturnDraft; onChange: (draft: ReturnDraft) => void; askDamaged?: boolean }): ReactElement {
  return (
    <>
      {lines.map((line, i) => {
        const left = leftToReturn(line);
        const typed = draft[line.id] ?? { qty: '', damaged: false };
        const put = (patch: Partial<typeof typed>) => onChange({ ...draft, [line.id]: { ...typed, ...patch } });
        const some = Number(left) > 0;
        return (
          <View key={line.id} style={[styles.line, i === 0 && styles.first]}>
            <View style={styles.row}>
              <View style={ui.fill}>
                <Text style={ui.rowTitle}>{line.description}</Text>
                <Text style={ui.rowSub}>{some ? `${left} ${unitLabel(line.unitCode)} can go back` : 'All returned already'}</Text>
              </View>
              {some && (
                <>
                  <TextInput accessibilityLabel={`Quantity of ${line.description} going back`} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={palette.muted} selectTextOnFocus value={typed.qty} onChangeText={(qty) => put({ qty })} style={styles.box} />
                  <Btn label="All" accessibilityLabel={`All ${line.description}`} onPress={() => put({ qty: left })} />
                </>
              )}
            </View>
            {askDamaged && typed.qty.trim() !== '' && <SwitchRow label="Damaged, cannot be sold" value={typed.damaged} onChange={(damaged) => put({ damaged })} />}
          </View>
        );
      })}
    </>
  );
}

type ReadReturn = Extract<ReturnType<typeof readReturn>, { ok: true }>;

/** The parts both returns share: what goes back, why, what it comes to, and saving it once. */
function useReturn<T>(path: string, lines: ReturnableLine[], bodyOf: (read: ReadReturn) => object, done: (result: T) => string) {
  const { api, back, toast, changed } = useShop();
  const [draft, setDraft] = useState<ReturnDraft>({});
  const [reason, setReason] = useState('');
  const [key] = useState(newIdempotencyKey);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  // The money is shown before the reason is typed.
  const shown = readReturn(lines, draft, reason || '-');
  const preview = useAnswer<T>(`${path}/preview`, shown.ok ? bodyOf(shown) : null);
  const read = readReturn(lines, draft, reason);
  const problem = !read.ok ? read.text : preview.error || (preview.data ? '' : 'Working out the amount…');
  const save = async () => {
    if (!read.ok || problem || sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      toast(done(await api<T>(path, { method: 'POST', idempotencyKey: key, body: bodyOf(read) })));
      changed();
      back();
    } catch (e) {
      setFailure(failureText(e));
      sending.current = false;
      setSaving(false);
    }
  };
  return {
    draft,
    setDraft: (next: ReturnDraft) => {
      setDraft(next);
      setFailure('');
    },
    reasonField: <Field label="Reason" maxLength={500} placeholder="Wrong size, extra, broken…" value={reason} onChangeText={setReason} />,
    result: preview.data,
    saveButton: (
      <>
        {(failure || preview.error) !== '' && <Notice look="problem">{failure || preview.error}</Notice>}
        {problem !== '' && !preview.error && <Text accessibilityLiveRegion="polite" style={styles.next}>{problem}</Text>}
        <SubmitButton label="Save return" busy={saving} disabled={problem !== ''} onPress={() => void save()} />
      </>
    ),
  };
}

/** A customer brings items back. */
export function SaleReturnScreen({ id }: { id: string }): ReactElement {
  const { back } = useShop();
  const { data: sale, error, reload } = useLoad<SaleForReturn>(`/commerce/sales/${id}`);
  const [mode, setMode] = useState<RefundMode>('CASH');
  const lines = (sale?.lines ?? []).map((l) => ({ ...l, returnedQty: l.returnedBaseQty }));
  const form = useReturn<SaleReturnResult>(
    `/commerce/sales/${id}/returns`,
    lines,
    (read) => saleReturnBody(read, todayIst(), mode),
    (r) => (r.refundPaise > 0 ? `Return saved. ${mode === 'STORE_CREDIT' ? 'Kept as advance' : 'Give back'} ${money(r.refundPaise)}` : 'Return saved'),
  );
  return (
    <Page title="Take back items" onBack={back}>
      {!sale ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Card title={sale.buyerName ?? 'Walk-in customer'}>
            <ReturnLines lines={lines} draft={form.draft} onChange={form.setDraft} askDamaged />
          </Card>
          <Card>
            {form.reasonField}
            <Text style={styles.label}>How the money goes back</Text>
            <Choices label="Refund by" value={mode} options={REFUND_MODES.filter((m) => m !== 'STORE_CREDIT' || sale.customerId).map((m) => ({ value: m, label: REFUND_LABELS[m] }))} onChange={setMode} />
          </Card>
          {form.result && (
            <Card>
              {form.result.arAppliedPaise > 0 && <Text style={ui.rowTitle}>{money(form.result.arAppliedPaise)} comes off what they still owe.</Text>}
              <Text style={styles.figure}>
                {form.result.refundPaise > 0 ? `${mode === 'STORE_CREDIT' ? 'Keep as their advance' : 'Give back'} ${money(form.result.refundPaise)}` : 'No money to give back'}
              </Text>
              {form.result.warnings?.map((w) => <Notice key={w} look="careful">{w}</Notice>)}
            </Card>
          )}
          {form.saveButton}
        </>
      )}
    </Page>
  );
}

/** The shop sends items back to the supplier. */
export function PurchaseReturnScreen({ id }: { id: string }): ReactElement {
  const { back } = useShop();
  const { data: bill, error, reload } = useLoad<PurchaseDetail>(`/commerce/purchases/${id}`);
  const lines = bill?.lines ?? [];
  const form = useReturn<PurchaseReturnResult>(
    `/commerce/purchases/${id}/returns`,
    lines,
    (read) => ({ returnDate: todayIst(), reason: read.reason, lines: read.lines.map(({ lineId, quantity }) => ({ lineId, quantity })) }),
    () => 'Return saved',
  );
  return (
    <Page title="Send items back" onBack={back}>
      {!bill ? (
        <Loading error={error} onRetry={reload} />
      ) : lines.length === 0 ? (
        <Nothing>This bill was entered without its items, so they cannot be returned from here.</Nothing>
      ) : (
        <>
          <Card title={bill.supplier.displayName}>
            <ReturnLines lines={lines} draft={form.draft} onChange={form.setDraft} />
          </Card>
          <Card>{form.reasonField}</Card>
          {form.result && (
            <Card>
              <Text style={styles.figure}>Credit from the supplier: {money(form.result.totalPaise)}</Text>
              <Text style={ui.muted}>
                {form.result.taxPaise > 0 ? `GST ${money(form.result.taxPaise)} included. ` : ''}
                {form.result.billDuePaise > 0 ? `${money(form.result.billDuePaise)} will be left to pay on this bill.` : 'It comes off what you owe them, or their next bill.'}
              </Text>
            </Card>
          )}
          {form.saveButton}
        </>
      )}
    </Page>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    line: { gap: 6, paddingTop: 12, borderTopWidth: 1, borderColor: palette.lineSoft },
    first: { borderTopWidth: 0, paddingTop: 0 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    box: { width: 76, height: 50, textAlign: 'center', borderWidth: 1, borderColor: palette.line, borderRadius: 12, backgroundColor: palette.surface, color: palette.text, fontSize: 18, fontWeight: '600', paddingVertical: 0 },
    label: { color: palette.text, fontSize: 15, fontWeight: '500' },
    figure: { color: palette.text, fontSize: 20, fontWeight: '700' },
    next: { color: palette.amber, fontSize: 15, fontWeight: '500', textAlign: 'center' },
  }),
);
