import { Download, FileText, ImageIcon, Paperclip, X } from 'lucide-react';
import { countFiles, fileSize, filesLeft, type BillFileInfo } from '@vyavora/contracts';
import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui';
import { Btn, Card, Notice } from './ui';
import { addUploads, allowSending, dropUpload, sendAgain, useUploads, type Upload } from './uploads';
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
      <AddFiles left={filesLeft(count)} onAdd={(chosen) => addUploads(draftKey, businessId, chosen, count)} />
      <p className="m-0 mt-2 text-[14px] text-muted">{count > 0 ? 'These are added when you save the bill.' : HINT}</p>
    </Card>
  );
}

/** The files of a saved bill: add, open, remove. */
export function BillFiles({ saleId, saved, onChanged }: { saleId: string; saved: BillFileInfo[]; onChanged: () => void }) {
  const { api, businessId } = useShop();
  const uploads = useUploads(saleId);
  const [open, setOpen] = useState<BillFileInfo | null>(null);
  const [removed, setRemoved] = useState<BillFileInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => allowSending(saleId), [saleId]);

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
            {countFiles(failed.length)} not sent. The bill itself is saved. {failed[0]!.error}
          </span>
          <Btn onClick={() => sendAgain(saleId)}>Try again</Btn>
        </Notice>
      )}
      <AddFiles left={filesLeft(count)} onAdd={(chosen) => addUploads(saleId, businessId, chosen, count)} />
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

function AddFiles({ left, onAdd }: { left: number; onAdd: (files: File[]) => void }) {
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
      <Btn disabled={left === 0} onClick={() => input.current?.click()}>
        <Paperclip size={18} /> {left === 0 ? '10 files added, the most a bill can have' : 'Add photo or PDF'}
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
function useFileUrl(blob: Blob | null): string {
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
function useSavedFile(file: BillFileInfo) {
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
const Picture = ({ url, isPdf }: { url: string; isPdf: boolean }) => (
  <span className={frame}>
    {isPdf ? <FileText size={24} /> : url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={24} />}
  </span>
);
const Preview = ({ file }: { file: File }) => {
  const url = useFileUrl(file.type.startsWith('image/') ? file : null);
  return <Picture url={url} isPdf={!file.type.startsWith('image/')} />;
};
const Thumb = ({ file }: { file: BillFileInfo }) => (file.kind === 'pdf' ? <Picture url="" isPdf /> : <SavedPhoto file={file} />);
const SavedPhoto = ({ file }: { file: BillFileInfo }) => <Picture url={useFileUrl(useSavedFile(file).blob)} isPdf={false} />;

function Viewer({ file, onClose }: { file: BillFileInfo; onClose: () => void }) {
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
