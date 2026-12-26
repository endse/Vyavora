import { Download, FileText, ImageIcon, Paperclip, X } from 'lucide-react';
import { countFiles, fileSize, filesLeft, inPageOrder, type BillFileInfo } from '@vyavora/contracts';
import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import { Btn, Card, Notice, type Spot } from './ui';
import { addUploads, dropUpload, isUnsent, sendAgain, useUploads, type FileOwner, type Upload } from './uploads';
import { errorText, useShop } from './use-shop';

const HINT = 'Photos of the paper bill or PDFs, up to 10 MB each.';

/** Files chosen for a bill that is not saved yet. They are sent once it is. */
export function DraftFiles({ draftKey }: { draftKey: string }) {
  const { businessId } = useShop();
  const files = useUploads(draftKey);
  const count = files.filter((u) => u.state !== 'REFUSED').length;
  return (
    <Card title="Photos and PDFs">
      <Uploads files={files} />
      <AddFiles left={filesLeft(count)} onAdd={(chosen) => addUploads({ owner: draftKey, to: 'DRAFT' }, businessId, chosen, count)} />
      <p className="m-0 mt-2 text-[14px] text-muted">{count > 0 ? 'These are added when you save the bill.' : HINT}</p>
    </Card>
  );
}

/** The files of a saved bill or a paper bill: add, open, remove. */
export function BillFiles({ of, saved, onChanged }: { of: FileOwner; saved: BillFileInfo[]; onChanged: () => void }) {
  const { api, businessId } = useShop();
  const uploads = useUploads(of.owner);
  const [open, setOpen] = useState<BillFileInfo | null>(null);
  const [removed, setRemoved] = useState<BillFileInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // A sent file is shown from here until the bill, loaded again, has it.
  const sent = uploads.filter((u) => u.state === 'SENT').map((u) => u.key).join();
  const reload = useRef(onChanged);
  reload.current = onChanged;
  useEffect(() => {
    if (sent) reload.current();
  }, [sent]);
  const onBill = new Set(saved.map((f) => f.id));
  useEffect(() => {
    uploads.filter((u) => u.sent && saved.some((f) => f.id === u.sent!.id)).forEach((u) => dropUpload(u.key));
  }, [uploads, saved]);
  const waiting = uploads.filter((u) => !(u.sent && onBill.has(u.sent.id)));
  const failed = waiting.filter((u) => u.state === 'FAILED');
  const count = saved.length + waiting.filter((u) => u.state !== 'REFUSED').length;

  const act = async (work: () => Promise<unknown>, after: () => void, problem: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      after();
      onChanged();
    } catch (e) {
      setError(`${problem} ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Photos and PDFs">
      {saved.length > 0 && (
        <ul aria-label="Files on this bill" className="m-0 mb-3 grid list-none gap-2 p-0">
          {saved.map((file) => (
            <li key={file.id} className="flex items-center gap-1 rounded-xl border border-linesoft">
              <button type="button" onClick={() => setOpen(file)} className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left hover:bg-surface2">
                <Thumb file={file} />
                <FileName name={file.fileName} note={fileSize(file.sizeBytes)} />
              </button>
              <IconBtn
                label={`Remove ${file.fileName}`}
                disabled={busy}
                onClick={() => void act(() => api(`/attachments/${file.id}`, { method: 'DELETE' }), () => setRemoved(file), 'The file was not removed.')}
              />
            </li>
          ))}
        </ul>
      )}
      <Uploads files={waiting} />
      {removed && !onBill.has(removed.id) && (
        <Notice className="mb-3 flex items-center justify-between gap-3">
          <span className="min-w-0 truncate">{removed.fileName} removed.</span>
          <Btn
            disabled={busy}
            onClick={() => void act(() => api(`/attachments/${removed.id}/restore`, { method: 'POST' }), () => setRemoved(null), 'The file was not put back.')}
          >
            Undo
          </Btn>
        </Notice>
      )}
      {error && <Notice look="problem" className="mb-3">{error}</Notice>}
      {failed.length > 0 && (
        <Notice look="problem" className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <span>
            {countFiles(failed.length)} not sent. {of.to === 'SALE' && 'The bill itself is saved. '}{failed[0]!.error}
          </span>
          <Btn onClick={() => sendAgain(of.owner)}>Try again</Btn>
        </Notice>
      )}
      <AddFiles left={filesLeft(count)} onAdd={(chosen) => addUploads(of, businessId, chosen, count)} />
      {count === 0 && <p className="m-0 mt-2 text-[14px] text-muted">{HINT}</p>}
      {open && <Viewer file={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

const NOTES: Record<Upload['state'], string> = {
  PREPARING: 'Getting ready…', READY: 'Waiting to be sent', SENDING: 'Sending…', FAILED: 'Not sent', REFUSED: '', SENT: 'Added',
};

/** Files that are not on the server yet. */
function Uploads({ files }: { files: Upload[] }) {
  if (files.length === 0) return null;
  return (
    <ul aria-label="Files being added" className="m-0 mb-3 grid list-none gap-2 p-0">
      {files.map((u) => (
        <li key={u.key} className="flex items-center gap-1 rounded-xl border border-dashed border-line">
          <span className="flex min-w-0 flex-1 items-center gap-3 p-2">
            <Preview file={u.file} />
            <FileName
              name={u.name}
              note={u.state === 'REFUSED' ? `Not added. ${u.error}` : `${fileSize(u.file.size)} · ${NOTES[u.state]}`}
              bad={u.state === 'REFUSED' || u.state === 'FAILED'}
            />
          </span>
          {u.state !== 'SENDING' && u.state !== 'SENT' && <IconBtn label={`Remove ${u.name}`} onClick={() => dropUpload(u.key)} />}
        </li>
      ))}
    </ul>
  );
}

export function AddFiles({ left, onAdd, label = 'Add photo or PDF', look, big, mark }: { left: number; onAdd: (files: File[]) => void; label?: string; look?: 'primary'; big?: boolean; mark?: Spot }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept="image/*,application/pdf"
        aria-label="Photos or PDFs to add"
        className="hidden"
        onChange={(e) => {
          onAdd(Array.from(e.target.files ?? []));
          // Lets the same file be chosen again.
          e.target.value = '';
        }}
      />
      <Btn {...mark} look={look} big={big} disabled={left === 0} onClick={() => input.current?.click()}>
        <Paperclip size={18} /> {left === 0 ? '10 files added, the most a bill can have' : label}
      </Btn>
    </>
  );
}

const FileName = ({ name, note, bad }: { name: string; note: string; bad?: boolean }) => (
  <span className="min-w-0">
    <span className="block truncate text-[15px] font-medium">{name}</span>
    <span className={`block text-[14px] ${bad ? 'text-danger' : 'text-muted'}`}>{note}</span>
  </span>
);

const IconBtn = ({ label, ...props }: { label: string; disabled?: boolean; onClick: () => void }) => (
  <button type="button" aria-label={label} title={label} {...props} className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-danger/10 hover:text-danger">
    <X size={18} />
  </button>
);

/** An address the page can show a file from, let go of when no longer needed. */
export function useFileUrl(blob: Blob | null): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) return setUrl('');
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  return url;
}

/** A file on a saved bill, fetched with the sign-in. */
export function useSavedFile(file: Pick<BillFileInfo, 'id'>) {
  const { file: fetchFile } = useShop();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    fetchFile(`/attachments/${file.id}/content`)
      .then((b) => current && setBlob(b))
      .catch((e: unknown) => current && setError(errorText(e)));
    return () => {
      current = false;
    };
  }, [fetchFile, file.id, round]);
  return { blob, error, retry: () => setRound((n) => n + 1) };
}

const frame = 'flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface2 text-muted';
export const Picture = ({ url, isPdf }: { url: string; isPdf: boolean }) => (
  <span className={frame}>
    {isPdf ? <FileText size={24} /> : url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={24} />}
  </span>
);
export const Preview = ({ file }: { file: File }) => {
  const url = useFileUrl(file.type.startsWith('image/') ? file : null);
  return <Picture url={url} isPdf={!file.type.startsWith('image/')} />;
};
export const Thumb = ({ file }: { file: BillFileInfo }) => (file.kind === 'pdf' ? <Picture url="" isPdf /> : <SavedPhoto file={file} />);
const SavedPhoto = ({ file }: { file: BillFileInfo }) => <Picture url={useFileUrl(useSavedFile(file).blob)} isPdf={false} />;

/** The photos of a paper bill, one at a time, beside the form it is typed into. */
export function PaperPhotos({ id, saved, className }: { id: string; saved: BillFileInfo[]; className?: string }) {
  const coming = useUploads(id).filter((u) => (isUnsent(u) || u.state === 'SENT') && !saved.some((f) => f.id === u.sent?.id));
  const pages = [...inPageOrder(saved).map((file) => ({ key: file.id, file })), ...coming.map((u) => ({ key: String(u.key), local: u.file }))];
  const [chosen, setChosen] = useState('');
  const page = pages.find((p) => p.key === chosen) ?? pages[0];
  return (
    <section aria-label="The paper bill" className={cn('flex flex-col overflow-hidden rounded-2xl border border-linesoft bg-surface2', className)}>
      {!page ? (
        <p className="m-0 p-5 text-[15px] text-muted">No photo on this paper bill yet.</p>
      ) : 'file' in page ? (
        <SavedPage key={page.key} file={page.file} />
      ) : (
        <PageView key={page.key} blob={page.local} name={page.local.name} />
      )}
      {pages.length > 1 && (
        <div role="group" aria-label="Pages" className="flex flex-wrap gap-2 border-t border-linesoft bg-surface p-2">
          {pages.map((p, i) => (
            <Btn key={p.key} aria-label={`Page ${i + 1}`} aria-pressed={p === page} look={p === page ? 'primary' : 'secondary'} onClick={() => setChosen(p.key)}>{i + 1}</Btn>
          ))}
        </div>
      )}
    </section>
  );
}

function SavedPage({ file }: { file: BillFileInfo }) {
  const { blob, error, retry } = useSavedFile(file);
  if (blob) return <PageView blob={blob} name={file.fileName} />;
  if (!error) return <p className="m-0 p-5 text-[15px] text-muted">Loading…</p>;
  return (
    <Notice look="problem" className="m-4 flex items-center justify-between gap-3">
      <span>The photo could not be shown. {error}</span>
      <Btn onClick={retry}>Try again</Btn>
    </Notice>
  );
}

/** A click makes the photo large enough to read small writing. */
function PageView({ blob, name }: { blob: Blob; name: string }) {
  const url = useFileUrl(blob);
  const [large, setLarge] = useState(false);
  if (!url) return null;
  if (!blob.type.startsWith('image/')) return <iframe src={url} title={name} className="min-h-0 w-full flex-1 border-0 bg-white" />;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <button type="button" aria-label={large ? 'Make the photo smaller' : 'Make the photo larger'} onClick={() => setLarge(!large)} className={cn('block border-0 bg-transparent p-0', large ? 'w-[220%] cursor-zoom-out' : 'w-full cursor-zoom-in')}>
        <img src={url} alt={name} className="block w-full" />
      </button>
    </div>
  );
}

export function Viewer({ file, onClose }: { file: BillFileInfo; onClose: () => void }) {
  const { blob, error, retry } = useSavedFile(file);
  const url = useFileUrl(blob);
  return (
    <Modal open onClose={onClose} title={file.fileName} width="max-w-4xl">
      <div className="p-4">
        {error ? (
          <Notice look="problem" className="flex items-center justify-between gap-3">
            <span>The file could not be opened. {error}</span>
            <Btn onClick={retry}>Try again</Btn>
          </Notice>
        ) : !url ? (
          <p className="m-0 text-[15px] text-muted">Loading…</p>
        ) : (
          <>
            {file.kind === 'pdf' ? (
              <iframe src={url} title={file.fileName} className="h-[70vh] w-full rounded-lg border-0 bg-white" />
            ) : (
              <img src={url} alt={file.fileName} className="mx-auto block max-w-full rounded-lg" />
            )}
            <a href={url} download={file.fileName} className="focus-ring mt-3 inline-flex h-11 items-center gap-2 rounded-xl border border-line px-4 text-[15px] font-semibold hover:bg-surface2">
              <Download size={18} /> Download
            </a>
          </>
        )}
      </div>
    </Modal>
  );
}
