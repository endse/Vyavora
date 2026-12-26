import {
  PAYMENT_REQUEST_LABELS, QR_WORDS, canStillArrive, customerNumberText, isToCheck, parseRupees, upiLimitNote, whenAsked,
  type PaymentQr, type PaymentRequest, type PaymentRequestWithQr, type ShopUpi, type ShopUpiDto,
} from '@vyavora/contracts';
import { Camera, Check, Images, QrCode } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Field, Screen } from '../components/form';
import { palette, themed } from '../theme';
import { pickFiles } from './pick-files';
import { Btn, Card, Loading, Nothing, Notice, Page, Row, money, showDate, styles as ui } from './ui';
import { lighter, sendFile } from './uploads';
import { errorText, useLoad, useShop } from './use-shop';

export const useUpi = () => useLoad<{ upi: ShopUpi | null }>('/commerce/upi');

/** Always on white, so it can be scanned in the dark look too. */
const Qr = ({ src, amountPaise }: { src: string; amountPaise: number }) => (
  <View style={styles.qr}>
    <Image accessible accessibilityRole="image" accessibilityLabel={`UPI QR for ${money(amountPaise)}`} source={{ uri: src }} resizeMode="contain" style={styles.picture} />
  </View>
);

function LimitNote({ paise }: { paise: number }): ReactElement | null {
  const note = upiLimitNote(paise);
  return note ? <Notice look="careful">{note}</Notice> : null;
}

/** Makes a customer's QR and opens it. Left without an amount, it asks for all that is owed. */
export function AskByQr({ customerId, saleId, amountPaise, label, disabled, instead, onProblem }: {
  customerId: string;
  saleId?: string;
  amountPaise?: number;
  label: string;
  disabled?: boolean;
  /** Opens in place of this screen, so a form for the same money is not left behind it. */
  instead?: boolean;
  onProblem: (text: string) => void;
}): ReactElement {
  const { api, go, replace, changed } = useShop();
  const [making, setMaking] = useState(false);
  const make = async () => {
    setMaking(true);
    onProblem('');
    try {
      const { id } = await api<PaymentRequestWithQr>('/commerce/payment-requests', { method: 'POST', body: { customerId, saleId, amountPaise } });
      changed();
      (instead ? replace : go)({ name: 'qr-payment', id });
    } catch (e) {
      onProblem(`No QR was made. ${errorText(e)}`);
    } finally {
      setMaking(false);
    }
  };
  return <Btn label={making ? 'Making the QR…' : label} icon={QrCode} disabled={disabled || making} onPress={() => void make()} />;
}

/** On a saved bill that is not paid in full. */
export function BillQr({ customerId, saleId, duePaise }: { customerId: string; saleId: string; duePaise: number }): ReactElement {
  const { go } = useShop();
  const ready = Boolean(useUpi().data?.upi?.checkedAt);
  const [problem, setProblem] = useState('');
  return (
    <Card title={`${money(duePaise)} still due on this bill`}>
      {ready && <AskByQr customerId={customerId} saleId={saleId} label="Show QR to pay" onProblem={setProblem} />}
      <Btn label="Receive payment" onPress={() => go({ name: 'payment', kind: 'customer', partyId: customerId })} />
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
    </Card>
  );
}

/** For the UPI part of a bill that is not saved yet. */
export function CounterQr({ amountPaise }: { amountPaise: number }): ReactElement | null {
  const { api } = useShop();
  const ready = Boolean(useUpi().data?.upi?.checkedAt);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<PaymentQr | null>(null);
  const [problem, setProblem] = useState('');
  if (!ready || amountPaise <= 0) return null;
  const show = () => {
    setOpen(true);
    setShown(null);
    setProblem('');
    api<PaymentQr>('/commerce/upi/qr', { method: 'POST', body: { amountPaise } }).then(setShown, (e: unknown) => setProblem(errorText(e)));
  };
  return (
    <>
      <Btn label={`Show QR for ${money(amountPaise)}`} icon={QrCode} onPress={show} />
      {open && (
        <Screen title={`Pay ${money(amountPaise)} by UPI`} onBack={() => setOpen(false)}>
          {shown ? <Qr src={shown.qr} amountPaise={shown.amountPaise} /> : <Loading error={problem} onRetry={show} />}
          <LimitNote paise={amountPaise} />
          <Text style={[ui.muted, styles.middle]}>{QR_WORDS.counter}</Text>
          <Btn label="Close" onPress={() => setOpen(false)} />
        </Screen>
      )}
    </>
  );
}

const nameOf = (r: PaymentRequest) => `${r.customerName} · ${customerNumberText(r.customerNumber)}`;

/** Every QR made for a customer, those nobody has checked yet first. */
export function QrPaymentsScreen(): ReactElement {
  const { back, go } = useShop();
  const { data, error, reload } = useLoad<{ requests: PaymentRequest[] }>('/commerce/payment-requests');
  const upi = useUpi();
  const waiting = data?.requests.filter((r) => isToCheck(r.status)) ?? [];
  const closed = data?.requests.filter((r) => !isToCheck(r.status)) ?? [];
  return (
    <Page title="QR payments" onBack={back}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.requests.length === 0 ? (
        <>
          <Nothing art="done">No QR has been made for a customer yet.</Nothing>
          {upi.data && !upi.data.upi?.checkedAt && <SetUpQr />}
        </>
      ) : (
        <>
          <Text accessibilityRole="header" style={ui.heading}>To check</Text>
          {waiting.length === 0 && <Text style={ui.muted}>Nothing to check.</Text>}
          {waiting.map((r) => (
            <View key={r.id} style={ui.list}>
              <Line request={r} />
              <Btn label="Money arrived" accessibilityLabel={`Money arrived from ${r.customerName}`} icon={Check} style={styles.inList} onPress={() => go({ name: 'qr-arrived', id: r.id })} />
            </View>
          ))}
          {closed.length > 0 && (
            <>
              <Text accessibilityRole="header" style={ui.heading}>Earlier</Text>
              <View style={ui.list}>
                {closed.map((r, i) => (
                  <View key={r.id}>
                    {i > 0 && <View style={ui.line} />}
                    <Line request={r} />
                  </View>
                ))}
              </View>
            </>
          )}
        </>
      )}
    </Page>
  );
}

function Line({ request: r }: { request: PaymentRequest }): ReactElement {
  const { go } = useShop();
  return (
    <Row
      title={nameOf(r)}
      sub={[whenAsked(r.createdAt), r.invoiceNumber, r.status !== 'WAITING' && PAYMENT_REQUEST_LABELS[r.status]].filter(Boolean).join(' · ')}
      right={money(r.amountPaise)}
      // What the customer sent with it shows on the answer's own page.
      onPress={() => go(r.status === 'SAID_PAID' && r.answerId ? { name: 'answer', id: r.answerId } : { name: 'qr-payment', id: r.id })}
    />
  );
}

/** One QR to show the customer, and what became of it. */
export function QrPaymentScreen({ id }: { id: string }): ReactElement {
  const { api, back, go, replace, changed } = useShop();
  const { data: request, error, reload } = useLoad<PaymentRequestWithQr>(`/commerce/payment-requests/${id}`);
  const [other, setOther] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
      changed();
    } catch (e) {
      setProblem(errorText(e));
      // It may have been settled on another device.
      reload();
    } finally {
      setBusy(false);
    }
  };
  const close = (as: 'NOT_RECEIVED' | 'CANCELLED') =>
    void run(async () => {
      await api(`/commerce/payment-requests/${id}/close`, { method: 'POST', body: { as } });
    });
  const change = () => {
    const amountPaise = parseRupees(other);
    if (!amountPaise) return setProblem('Enter the amount in rupees, like 500.');
    void run(async () => {
      const next = await api<PaymentRequestWithQr>('/commerce/payment-requests', {
        method: 'POST', body: { customerId: request!.customerId, saleId: request!.saleId ?? undefined, amountPaise },
      });
      replace({ name: 'qr-payment', id: next.id });
    });
  };
  const waiting = request?.status === 'WAITING';
  const toCheck = request !== null && isToCheck(request.status);

  return (
    <Page title="QR payment" onBack={back}>
      {!request ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <Card>
            <View>
              <Text style={[ui.rowTitle, styles.middle]}>{nameOf(request)}</Text>
              <Text style={[ui.figure, styles.middle]}>{money(request.amountPaise)}</Text>
              <Text style={[ui.rowSub, styles.middle]}>{request.reference} · {whenAsked(request.createdAt)}</Text>
              {!waiting && (
                <Text accessibilityLiveRegion="polite" style={[ui.heading, styles.middle, styles.state]}>
                  {PAYMENT_REQUEST_LABELS[request.status]}{request.receiptNumber && ` · ${request.receiptNumber}`}
                </Text>
              )}
            </View>
            {request.qr && <Qr src={request.qr} amountPaise={request.amountPaise} />}
            {waiting && !request.qr && <Notice look="careful">{QR_WORDS.old}</Notice>}
          </Card>
          {request.qr && <LimitNote paise={request.amountPaise} />}
          {problem !== '' && <Notice look="problem">{problem}</Notice>}
          {canStillArrive(request.status) && (
            <>
              <Btn label="Money arrived" icon={Check} look={toCheck ? 'primary' : 'secondary'} big onPress={() => go({ name: 'qr-arrived', id })} />
              <Text style={ui.muted}>{toCheck ? QR_WORDS.check : QR_WORDS.late}</Text>
            </>
          )}
          {request.status === 'SAID_PAID' && request.answerId && <Btn label="See what they sent" onPress={() => go({ name: 'answer', id: request.answerId! })} />}
          {waiting && (
            <>
              <View style={ui.pair}>
                <Btn label="Not received" style={ui.fill} disabled={busy} onPress={() => close('NOT_RECEIVED')} />
                <Btn label="Cancel this QR" look="quiet" style={ui.fill} disabled={busy} onPress={() => close('CANCELLED')} />
              </View>
              {request.qr && (
                <Card>
                  <Field label="Another amount (₹)" hint="The new QR takes the place of this one." keyboardType="decimal-pad" value={other} onChangeText={setOther} />
                  <Btn label="Make new QR" disabled={busy || !other.trim()} onPress={change} />
                </Card>
              )}
            </>
          )}
        </>
      )}
    </Page>
  );
}

function SetUpQr(): ReactElement {
  const { go } = useShop();
  return (
    <Card>
      <Text style={ui.muted}>{QR_WORDS.setUp}</Text>
      <Btn label="Open Settings" onPress={() => go({ name: 'settings' })} />
    </Card>
  );
}

/** On Receive payment: a QR for the amount typed, and any QR of theirs nobody has checked. */
export function QrOnPayment({ customerId, amountPaise, owedPaise, byUpi, onProblem }: {
  customerId: string;
  amountPaise: number | null;
  owedPaise: number;
  byUpi: boolean;
  onProblem: (text: string) => void;
}): ReactElement {
  const { replace } = useShop();
  const upi = useUpi();
  const waiting = useLoad<{ requests: PaymentRequest[] }>('/commerce/payment-requests?status=WAITING').data?.requests.find((r) => r.customerId === customerId);
  const ask = amountPaise ?? owedPaise;
  return (
    <>
      {waiting && (
        <Notice look="careful">
          <Text style={ui.warnText}>A QR for {money(waiting.amountPaise)} is waiting. If this money came by it, record it there.</Text>
          <Btn label="Open it" onPress={() => replace({ name: 'qr-payment', id: waiting.id })} />
        </Notice>
      )}
      {byUpi && upi.data && (!upi.data.upi?.checkedAt ? (
        <SetUpQr />
      ) : owedPaise > 0 && (
        <View style={ui.group}>
          <AskByQr
            instead
            customerId={customerId}
            {...(amountPaise ? { amountPaise } : {})}
            label={`Show QR for ${money(ask)}`}
            disabled={ask > owedPaise}
            onProblem={onProblem}
          />
          {ask > owedPaise && <Text style={ui.rowSub}>A QR can ask for {money(owedPaise)} at most, which is all they owe.</Text>}
        </View>
      ))}
    </>
  );
}

/** Settings: the shop's own QR, read from a photo and proved with a real ₹1. */
export function ShopQrCard(): ReactElement {
  const { api, apiBaseUrl, changed, toast } = useShop();
  const { data, error, reload } = useUpi();
  const [found, setFound] = useState<ShopUpiDto | null>(null);
  const [busy, setBusy] = useState<'' | 'read' | 'save' | 'check'>('');
  const [problem, setProblem] = useState('');
  const upi = data?.upi ?? null;

  const run = async (what: typeof busy, work: () => Promise<void>) => {
    setBusy(what);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy('');
    }
  };
  const read = (from: 'camera' | 'gallery') =>
    void run('read', async () => {
      const [photo] = await pickFiles(from, 1);
      if (photo) setFound(await sendFile<ShopUpiDto>(apiBaseUrl, '/commerce/upi/read-qr', await lighter(photo.uri), 'image/jpeg'));
    });
  const put = (next: ShopUpiDto | null) =>
    void run('save', async () => {
      await api('/commerce/upi', { method: 'PUT', body: { upi: next } });
      setFound(null);
      changed();
    });
  const arrived = () =>
    void run('check', async () => {
      await api('/commerce/upi/checked', { method: 'POST', body: { upiId: upi!.upiId } });
      toast('UPI QR is on');
      changed();
    });

  const choose = busy === 'read' ? (
    <Text accessibilityLiveRegion="polite" style={ui.muted}>Reading the QR…</Text>
  ) : (
    <View style={ui.pair}>
      <Btn label="Camera" accessibilityLabel="Take a photo of the shop’s QR" icon={Camera} style={ui.fill} disabled={busy !== ''} onPress={() => read('camera')} />
      <Btn label="Gallery" accessibilityLabel="Choose a picture of the shop’s QR" icon={Images} style={ui.fill} disabled={busy !== ''} onPress={() => read('gallery')} />
    </View>
  );
  return (
    <Card title="UPI QR">
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : found ? (
        <>
          <UpiFacts upi={found} />
          {!found.merchantCode && <Notice look="careful">{QR_WORDS.personal}</Notice>}
          <Btn label={busy === 'save' ? 'Saving…' : 'This is my shop’s QR'} look="primary" disabled={busy !== ''} onPress={() => put(found)} />
          <Btn label="Cancel" look="quiet" onPress={() => setFound(null)} />
        </>
      ) : !upi ? (
        <>
          <Text style={ui.muted}>{QR_WORDS.start}</Text>
          {choose}
        </>
      ) : (
        <>
          <UpiFacts upi={upi} />
          {upi.checkedAt ? <Text style={ui.muted}>{QR_WORDS.on}</Text> : <TestQr key={upi.upiId} busy={busy !== ''} onArrived={arrived} />}
          <Text style={ui.label}>Use another QR</Text>
          {choose}
          <Btn label="Remove" accessibilityLabel="Remove the shop’s QR" look="danger" disabled={busy !== ''} onPress={() => put(null)} />
        </>
      )}
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
    </Card>
  );
}

function UpiFacts({ upi }: { upi: ShopUpiDto | ShopUpi }): ReactElement {
  const facts = [
    ['UPI ID', upi.upiId],
    ['Name', upi.name],
    ['Shop code', upi.merchantCode ?? 'None'],
    ...('checkedAt' in upi && upi.checkedAt ? [['Tested on', showDate(upi.checkedAt.slice(0, 10))]] : []),
  ];
  return (
    <View style={styles.facts}>
      {facts.map(([label, value]) => (
        <View key={label} accessible style={ui.sumRow}>
          <Text style={ui.muted}>{label}</Text>
          <Text style={ui.sumText}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function TestQr({ busy, onArrived }: { busy: boolean; onArrived: () => void }): ReactElement {
  const { data, error, reload } = useLoad<PaymentQr>('/commerce/upi/test-qr');
  return (
    <>
      <Notice look="careful">Not on yet. Test it with a real ₹1 first.</Notice>
      <Text style={ui.muted}>{QR_WORDS.test}</Text>
      {data ? <Qr src={data.qr} amountPaise={data.amountPaise} /> : <Loading error={error} onRetry={reload} />}
      <Btn label="The ₹1 arrived" look="primary" big disabled={busy || !data} onPress={onArrived} />
      <Text style={ui.muted}>{QR_WORDS.testBooks}</Text>
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    qr: { alignSelf: 'center', width: '100%', maxWidth: 320, padding: 10, borderRadius: 16, backgroundColor: '#FFFFFF' },
    picture: { width: '100%', aspectRatio: 1 },
    middle: { textAlign: 'center' },
    state: { marginTop: 8, color: palette.text },
    inList: { marginHorizontal: 12, marginBottom: 12 },
    facts: { gap: 6 },
  }),
);
