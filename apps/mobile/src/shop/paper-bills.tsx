import { countFiles, countPaperBills, inPageOrder, paperBill, showWhen, type BillDraft, type BillFileInfo, type PhotoBill } from '@vyavora/contracts';
import { Camera, ChevronRight, Images, X } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { newIdempotencyKey } from '../lib/input';
import { palette, themed } from '../theme';
import { keepDraft, loadDraft } from './drafts';
import { PhotoView, SavedThumb, Thumb } from './files';
import { BillForm } from './new-bill';
import { pickFiles } from './pick-files';
import { Spot } from './spots';
import { Btn, Header, IconBtn, Loading, Nothing, Notice, Page, styles as ui } from './ui';
import { addPaperBills, billSaved, dropUploadsOf, isWaiting, sendAgain, setChoosing, uriOf, useUnsentPaper, type Upload } from './uploads';
import { errorText, useLoad, useShop } from './use-shop';

/** The most the server gives at once. */
const AT_ONCE = 100;

/** Takes photos of paper bills, each one a bill of its own. The camera opens again until the person goes back. */
export function usePhotographPaper() {
  const { go } = useShop();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async (from: 'camera' | 'gallery') => {
    if (busy) return;
    setBusy(true);
    setError('');
    let added = 0;
    try {
      // In case Android closes the app while the camera is open.
      await setChoosing({ owner: '', to: 'NEW_PHOTO_BILL' });
      for (;;) {
        const photos = await pickFiles(from, 10);
        await addPaperBills(photos);
        added += photos.length;
        if (from === 'gallery' || photos.length === 0) break;
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      await setChoosing(null);
      setBusy(false);
    }
    if (added > 0) go({ name: 'paper-bills' });
  };
  return { add, busy, error };
}

type PaperFile = BillFileInfo & { entityId: string };
const ownersOf = (uploads: Upload[]): string[] => [...new Set(uploads.map((u) => u.owner))];

/** Paper bills not typed in yet: on the server, and those only this phone has. */
export function usePaperWaiting(onServer: number): number {
  return onServer + ownersOf(useUnsentPaper().filter((u) => u.to === 'NEW_PHOTO_BILL' && isWaiting(u))).length;
}
export function usePaperCount(): number {
  const { data } = useLoad<{ kpis: { photoBillsToCompleteCount?: number | null } }>('/commerce/dashboard');
  return usePaperWaiting(data?.kpis.photoBillsToCompleteCount ?? 0);
}

/** The way to the paper bills not typed in yet. Nothing when there are none. */
export function PaperWaiting({ style }: { style?: StyleProp<ViewStyle> }): ReactElement | null {
  return <WaitingRow count={usePaperCount()} style={style} />;
}

function WaitingRow({ count, style }: { count: number; style?: StyleProp<ViewStyle> }): ReactElement | null {
  const { go } = useShop();
  if (count === 0) return null;
  return (
    <Pressable accessibilityRole="button" style={[styles.waiting, style]} onPress={() => go({ name: 'paper-bills' })}>
      <Camera size={22} color={palette.amber} />
      <Text style={[ui.rowTitle, ui.fill]}>{countPaperBills(count)} to complete</Text>
      <ChevronRight size={20} color={palette.faint} />
    </Pressable>
  );
}

export function PaperBillsScreen(): ReactElement {
  const { back, go } = useShop();
  const list = useLoad<PhotoBill[]>(`/commerce/photo-bills?limit=${AT_ONCE}`);
  const files = useLoad<{ attachments: PaperFile[] }>('/attachments?entityType=PHOTO_BILL');
  const unsent = useUnsentPaper();
  const camera = usePhotographPaper();
  const [showRemoved, setShowRemoved] = useState(false);
  const bills = list.data ?? [];
  const onList = new Set(bills.map((b) => b.id));
  const onlyHere = ownersOf(unsent.filter((u) => !onList.has(u.owner))).map((owner) => unsent.filter((u) => u.owner === owner));
  const failed = unsent.find((u) => u.state === 'FAILED');
  return (
    <Page
      title="Paper bills"
      onBack={back}
      footer={
        <View style={styles.footer}>
          <Spot name="add-photos" done={String(unsent.length || '')} style={ui.fill}><Btn label={camera.busy ? 'One moment…' : 'Take photos'} icon={Camera} look="primary" big disabled={camera.busy} onPress={() => void camera.add('camera')} /></Spot>
          <Btn label="Gallery" icon={Images} big disabled={camera.busy} onPress={() => void camera.add('gallery')} />
        </View>
      }
    >
      {camera.error !== '' && <Notice look="problem">{camera.error}</Notice>}
      <Text style={ui.muted}>Tap a bill to type it in. Until it is saved, it changes no stock, GST or money owed.</Text>
      {failed && (
        <Notice look="careful">
          <Text style={ui.warnText}>{countFiles(unsent.filter(isWaiting).length)} waiting to be sent. This phone keeps them until the server has them.</Text>
          {!list.error && (
            <>
              <Text style={ui.rowSub}>{failed.error}</Text>
              <Btn label="Try again" onPress={sendAgain} />
            </>
          )}
        </Notice>
      )}
      {onlyHere.length > 0 && (
        <View style={ui.list}>
          {onlyHere.map((photos, i) => (
            <View key={photos[0]!.owner}>
              {i > 0 && <View style={ui.line} />}
              <UnsentRow photos={photos} />
            </View>
          ))}
        </View>
      )}
      {!list.data ? (
        <Loading error={list.error} onRetry={() => { list.reload(); sendAgain(); }} />
      ) : bills.length > 0 ? (
        <Spot name="paper-list" style={ui.list}>
          {bills.map((bill, i) => {
            const waiting = unsent.filter((u) => u.owner === bill.id && isWaiting(u)).length;
            return (
              <View key={bill.id}>
                {i > 0 && <View style={ui.line} />}
                <Pressable accessibilityRole="button" android_ripple={{ color: palette.surface2 }} style={styles.row} onPress={() => go({ name: 'paper-bill', id: bill.id })}>
                  <BillThumb id={bill.id} files={files.data?.attachments ?? []} />
                  <BillWords bill={bill} waiting={waiting} />
                  <ChevronRight size={20} color={palette.faint} />
                </Pressable>
              </View>
            );
          })}
        </Spot>
      ) : (
        onlyHere.length === 0 && <Nothing art="camera">No paper bills to type in. Photograph them in a rush, and type them in when there is time.</Nothing>
      )}
      {bills.length === AT_ONCE && <Text style={ui.muted}>These are the newest {AT_ONCE}. Older ones show as you finish these.</Text>}
      {showRemoved ? <Removed files={files.data?.attachments ?? []} /> : <Btn label="Show removed bills" look="quiet" onPress={() => setShowRemoved(true)} />}
    </Page>
  );
}

function BillThumb({ id, files }: { id: string; files: PaperFile[] }): ReactElement {
  const [file] = inPageOrder(files.filter((f) => f.entityId === id));
  return file ? <SavedThumb file={file} /> : <Thumb uri="" isPdf={false} />;
}

function BillWords({ bill, waiting = 0 }: { bill: PhotoBill; waiting?: number }): ReactElement {
  return (
    <View style={ui.fill}>
      <Text style={ui.rowTitle}>{bill.customerName ?? (bill.paperBillNumber ? `Paper bill ${bill.paperBillNumber}` : 'Paper bill')}</Text>
      <Text style={ui.rowSub}>Added {showWhen(bill.createdAt)}{bill.fileCount > 1 ? ` · ${countFiles(bill.fileCount)}` : ''}</Text>
      {waiting > 0 && <Text style={[ui.rowSub, { color: palette.amber }]}>{countFiles(waiting)} waiting to be sent</Text>}
    </View>
  );
}

/** A paper bill the server's list does not show yet. */
function UnsentRow({ photos }: { photos: Upload[] }): ReactElement {
  const [open, setOpen] = useState(false);
  const photo = photos[0]!;
  const refused = photo.state === 'REFUSED';
  const canShow = !refused && photo.state !== 'PREPARING';
  const remove = () => {
    if (refused) return dropUploadsOf(photo.owner);
    Alert.alert('Remove this paper bill?', 'It is only on this phone, so it cannot be put back.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => dropUploadsOf(photo.owner) },
    ]);
  };
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="See the photo" disabled={!canShow} style={styles.open} onPress={() => setOpen(true)}>
        <Thumb uri={canShow ? uriOf(photo) : ''} isPdf={false} />
        <View style={ui.fill}>
          <Text style={ui.rowTitle}>Paper bill</Text>
          <Text style={[ui.rowSub, { color: refused ? palette.red : palette.amber }]}>
            {refused ? `Not added. ${photo.error}` : photo.state === 'SENDING' ? 'Sending…' : photo.state === 'PREPARING' ? 'Getting ready…' : 'On this phone, waiting to be sent'}
          </Text>
        </View>
      </Pressable>
      {(refused || (photo.to === 'NEW_PHOTO_BILL' && photo.state !== 'SENDING')) && <IconBtn icon={X} label="Remove this paper bill" onPress={remove} />}
      {open && <PhotoView uri={uriOf(photo)} name="Paper bill" onClose={() => setOpen(false)} />}
    </View>
  );
}

function Removed({ files }: { files: PaperFile[] }): ReactElement {
  const { api, changed } = useShop();
  const { data, error, reload } = useLoad<PhotoBill[]>(`/commerce/photo-bills?status=DISCARDED&limit=${AT_ONCE}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const putBack = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      await api(`/commerce/photo-bills/${id}/restore`, { method: 'POST' });
      changed();
    } catch (e) {
      setProblem(`The bill was not put back. ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Text style={ui.heading}>Removed</Text>
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <Text style={ui.muted}>None.</Text>
      ) : (
        <View style={ui.list}>
          {data.map((bill, i) => (
            <View key={bill.id}>
              {i > 0 && <View style={ui.line} />}
              <View style={styles.row}>
                <BillThumb id={bill.id} files={files} />
                <BillWords bill={bill} />
                <Btn label="Put back" disabled={busy} onPress={() => void putBack(bill.id)} />
              </View>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

/** Types in one photographed bill. */
export function PaperBillScreen({ id }: { id: string }): ReactElement {
  const { api, businessId, back, replace, changed, toast } = useShop();
  const { data: photo, error, reload } = useLoad<PhotoBill>(`/commerce/photo-bills/${id}`);
  const files = useLoad<{ attachments: BillFileInfo[] }>(`/attachments?entityType=PHOTO_BILL&entityId=${id}`);
  const [kept, setKept] = useState<{ draft: BillDraft | null } | null>(null);
  const [key] = useState(newIdempotencyKey);
  useEffect(() => {
    let current = true;
    void loadDraft(businessId, id).then((draft) => current && setKept({ draft }));
    return () => {
      current = false;
    };
  }, [businessId, id]);

  // Finished elsewhere: what was typed here is of no use, and unsent pages belong on the saved bill.
  const saleId = photo?.saleId;
  useEffect(() => {
    if (!saleId) return;
    void keepDraft(businessId, null, id);
    void billSaved(id, saleId);
  }, [saleId, businessId, id]);

  const setRemoved = async (removed: boolean) => {
    try {
      await api(`/commerce/photo-bills/${id}/${removed ? 'discard' : 'restore'}`, { method: 'POST' });
      changed();
      if (!removed) return;
      toast('Removed. You can put it back from the bottom of the list.');
      back();
    } catch (e) {
      Alert.alert(removed ? 'The bill was not removed' : 'The bill was not put back', errorText(e));
      reload();
    }
  };

  if (photo?.status === 'PENDING' && kept) {
    return (
      <BillForm
        start={kept.draft ?? paperBill(key, photo)}
        paper={{ photo, files: files.data?.attachments ?? [], recheck: reload, onRemove: () => void setRemoved(true) }}
      />
    );
  }
  return (
    <View style={ui.page}>
      <Header title="Paper bill" onBack={back} />
      <View style={styles.body}>
        {!photo || !kept ? (
          <Loading error={error} onRetry={reload} />
        ) : photo.status === 'COMPLETED' ? (
          <>
            <Notice look="good">This paper bill is already typed in and saved.</Notice>
            <Btn label="Open the bill" look="primary" big onPress={() => replace({ name: 'bill', id: photo.saleId! })} />
          </>
        ) : (
          <>
            <Notice look="careful">This paper bill was removed from the list.</Notice>
            <Btn label="Put it back" big onPress={() => void setRemoved(false)} />
          </>
        )}
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    body: { padding: 16, gap: 14 },
    waiting: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: palette.amber, backgroundColor: palette.surface },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: palette.surface },
    open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
    footer: { flexDirection: 'row', gap: 10, padding: 12, backgroundColor: palette.surface, borderTopWidth: 1, borderColor: palette.line },
  }),
);
