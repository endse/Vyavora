import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Camera, ChevronRight, X } from 'lucide-react';
import { countFiles, countPaperBills, inPageOrder, showWhen, type BillFileInfo, type PhotoBill } from '@vyavora/contracts';
import { useEffect, useState } from 'react';
import { AddFiles, Picture, Preview, Thumb } from './files';
import { NewBillPage, forgetDraft } from './new-bill';
import { Btn, LinkBtn, Loading, Nothing, Notice, Page, spot } from './ui';
import { addPaperBills, billSaved, dropUploadsOf, isUnsent, sendAgain, useUnsentPaper, type Upload } from './uploads';
import { errorText, useLoad, useShop } from './use-shop';

/** The most the server gives at once. */
const AT_ONCE = 100;

type PaperFile = BillFileInfo & { entityId: string };
const ownersOf = (uploads: Upload[]) => [...new Set(uploads.map((u) => u.owner))];

/** Paper bills not typed in yet: those on the server, and those only this page has. */
export const usePaperWaiting = (onServer: number) => onServer + ownersOf(useUnsentPaper().filter((u) => u.to === 'NEW_PHOTO_BILL' && isUnsent(u))).length;
export function usePaperCount() {
  const { data } = useLoad<{ kpis: { photoBillsToCompleteCount?: number } }>('/commerce/dashboard');
  return usePaperWaiting(data?.kpis.photoBillsToCompleteCount ?? 0);
}

/** The way to the paper bills not typed in yet. Nothing when there are none. */
export const PaperWaiting = () => <WaitingRow count={usePaperCount()} />;

const WaitingRow = ({ count }: { count: number }) =>
  count > 0 && (
    <Link href="/paper-bills" className="focus-ring mb-4 flex h-14 items-center gap-3 rounded-2xl border border-warning/40 bg-warning/8 px-5 text-[16px] font-semibold hover:brightness-105">
      <Camera size={21} className="text-warning" /> <span className="flex-1">{countPaperBills(count)} to complete</span> <ChevronRight size={19} className="text-faint" />
    </Link>
  );

export function PaperBillsPage() {
  const { businessId } = useShop();
  const list = useLoad<PhotoBill[]>(`/commerce/photo-bills?limit=${AT_ONCE}`);
  const files = useLoad<{ attachments: PaperFile[] }>('/attachments?entityType=PHOTO_BILL');
  const unsent = useUnsentPaper();
  const [showRemoved, setShowRemoved] = useState(false);

  // The server has one more bill or photo each time this changes.
  const progress = unsent.map((u) => `${u.key}${u.to}`).join();
  const { reload } = list;
  const reloadFiles = files.reload;
  useEffect(() => {
    reload();
    reloadFiles();
  }, [progress, reload, reloadFiles]);

  const bills = list.data ?? [];
  const onlyHere = unsent.filter((u) => !bills.some((b) => b.id === u.owner));
  const failed = unsent.filter((u) => u.state === 'FAILED');
  return (
    <Page title="Paper bills" actions={<AddFiles mark={spot('add-photos', String(unsent.length || ''))} left={AT_ONCE} look="primary" label="Add photos of bills" onAdd={(chosen) => addPaperBills(businessId, chosen)} />}>
      <p className="m-0 mb-4 text-[15px] text-muted">
        Each photo becomes a bill of its own. Open one to type it in. Until it is saved, it changes no stock, GST or money owed.
      </p>
      {failed.length > 0 && (
        <Notice look="problem" className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <span>{countFiles(failed.length)} not sent. Keep this page open. {failed[0]!.error}</span>
          <Btn onClick={() => sendAgain()}>Try again</Btn>
        </Notice>
      )}
      {onlyHere.length > 0 && (
        <ul aria-label="Paper bills being added" className="m-0 mb-4 grid list-none gap-2 p-0">
          {onlyHere.map((u) => (
            <li key={u.key} className="flex items-center gap-3 rounded-2xl border border-dashed border-line p-2">
              <Preview file={u.file} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-semibold">{u.name}</span>
                <span className={u.state === 'REFUSED' || u.state === 'FAILED' ? 'text-[14px] text-danger' : 'text-[14px] text-muted'}>
                  {u.state === 'REFUSED' ? `Not added. ${u.error}` : u.state === 'FAILED' ? 'Not sent' : 'Sending…'}
                </span>
              </span>
              {(u.state === 'REFUSED' || (u.to === 'NEW_PHOTO_BILL' && u.state !== 'SENDING')) && (
                <button type="button" aria-label={`Remove ${u.name}`} onClick={() => dropUploadsOf(u.owner)} className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted hover:text-danger"><X size={18} /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!list.data ? (
        <Loading error={list.error} onRetry={list.reload} />
      ) : bills.length > 0 ? (
        <ul aria-label="To complete" {...spot('paper-list')} className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {bills.map((bill) => (
            <li key={bill.id}>
              <Link href={`/paper-bills/${bill.id}`} className="focus-ring flex items-center gap-4 px-4 py-2.5 hover:bg-surface2">
                <BillWords bill={bill} files={files.data?.attachments ?? []} />
                <ChevronRight size={19} className="text-faint" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        onlyHere.length === 0 && <Nothing art="camera">No paper bills to type in. Photograph them on the phone in a rush, and type them in here when there is time.</Nothing>
      )}
      {bills.length === AT_ONCE && <p className="text-[15px] text-muted">These are the newest {AT_ONCE}. Older ones show as you finish these.</p>}
      <div className="mt-6">
        {showRemoved ? <Removed files={files.data?.attachments ?? []} onChanged={reload} /> : <Btn look="quiet" onClick={() => setShowRemoved(true)}>Show removed bills</Btn>}
      </div>
    </Page>
  );
}

function BillWords({ bill, files }: { bill: PhotoBill; files: PaperFile[] }) {
  const [file] = inPageOrder(files.filter((f) => f.entityId === bill.id));
  return (
    <>
      {file ? <Thumb file={file} /> : <Picture url="" isPdf={false} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold">{bill.customerName ?? (bill.paperBillNumber ? `Paper bill ${bill.paperBillNumber}` : 'Paper bill')}</span>
        <span className="text-[14px] text-muted">Added {showWhen(bill.createdAt)}{bill.fileCount > 1 && ` · ${countFiles(bill.fileCount)}`}</span>
      </span>
    </>
  );
}

function Removed({ files, onChanged }: { files: PaperFile[]; onChanged: () => void }) {
  const { api } = useShop();
  const { data, error, reload } = useLoad<PhotoBill[]>(`/commerce/photo-bills?status=DISCARDED&limit=${AT_ONCE}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const putBack = async (id: string) => {
    setBusy(true);
    setProblem('');
    try {
      await api(`/commerce/photo-bills/${id}/restore`, { method: 'POST' });
      onChanged();
      reload();
    } catch (e) {
      setProblem(`The bill was not put back. ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <h2 className="m-0 mb-3 text-[19px] font-semibold">Removed</h2>
      {problem && <Notice look="problem" className="mb-3">{problem}</Notice>}
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <p className="m-0 text-[15px] text-muted">None.</p>
      ) : (
        <ul aria-label="Removed" className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {data.map((bill) => (
            <li key={bill.id} className="flex items-center gap-4 px-4 py-2.5">
              <BillWords bill={bill} files={files} />
              <Btn disabled={busy} onClick={() => void putBack(bill.id)}>Put back</Btn>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Types in one photographed bill. */
export function PaperBillPage({ id, onSaved }: { id: string; onSaved: (saleId: string) => void }) {
  const { api, businessId, pushToast } = useShop();
  const router = useRouter();
  const { data: photo, error, reload } = useLoad<PhotoBill>(`/commerce/photo-bills/${id}`);
  const files = useLoad<{ attachments: BillFileInfo[] }>(`/attachments?entityType=PHOTO_BILL&entityId=${id}`);

  // Finished elsewhere: what was typed here is of no use, and unsent pages belong on the saved bill.
  const saleId = photo?.saleId;
  useEffect(() => {
    if (!saleId) return;
    forgetDraft(businessId, id);
    billSaved(id, saleId);
  }, [saleId, businessId, id]);

  const setRemoved = async (removed: boolean) => {
    try {
      await api(`/commerce/photo-bills/${id}/${removed ? 'discard' : 'restore'}`, { method: 'POST' });
      if (removed) {
        pushToast('Paper bill removed', 'You can put it back from the bottom of the list.', 'success');
        router.push('/paper-bills');
        return;
      }
    } catch (e) {
      pushToast(removed ? 'The bill was not removed' : 'The bill was not put back', errorText(e), 'warning');
    }
    reload();
  };

  if (photo?.status === 'PENDING') {
    return (
      <NewBillPage
        onSaved={onSaved}
        paper={{ photo, files: files.data?.attachments ?? [], onFilesChanged: files.reload, recheck: reload, onRemove: () => void setRemoved(true) }}
      />
    );
  }
  return (
    <Page title="Paper bill" back={{ href: '/paper-bills', label: 'All paper bills' }}>
      {!photo ? (
        <Loading error={error} onRetry={reload} />
      ) : photo.status === 'COMPLETED' ? (
        <Notice look="good" className="flex flex-wrap items-center justify-between gap-3">
          <span>This paper bill is already typed in and saved.</span>
          <LinkBtn href={`/bills/${photo.saleId}`}>Open the bill</LinkBtn>
        </Notice>
      ) : (
        <Notice look="careful" className="flex flex-wrap items-center justify-between gap-3">
          <span>This paper bill was removed from the list.</span>
          <Btn onClick={() => void setRemoved(false)}>Put it back</Btn>
        </Notice>
      )}
    </Page>
  );
}
