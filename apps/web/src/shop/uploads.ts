import { PHOTO_MAX_SIDE, PHOTO_QUALITY, PHOTO_SMALL_BYTES, canSendAgain, fileProblem, filesLeft, type BillFileInfo } from '@vyavora/contracts';
import { useMemo, useSyncExternalStore } from 'react';
import { ApiClientError, apiRequest, loadWebSession } from '@/lib/api-client';
import { errorText } from './use-shop';

/**
 * Photos and PDFs on their way to the server. They are kept outside the pages, so sending goes on
 * when another page is opened, and a bill's files can be chosen before the bill is saved.
 */
export interface Upload {
  key: number;
  /** The draft's key until the bill is saved, then the bill's id. */
  owner: string;
  file: File;
  name: string;
  /** READY waits for the bill to be saved; REFUSED cannot be sent at all. */
  state: 'PREPARING' | 'READY' | 'SENDING' | 'FAILED' | 'REFUSED' | 'SENT';
  error: string;
  sent: BillFileInfo | null;
  businessId: string;
  userEmail: string;
}

let uploads: Upload[] = [];
let nextKey = 1;
let sending = false;
const listeners = new Set<() => void>();
/** Bills the server knows, so their files can go. */
const savedBills = new Set<string>();

const change = (next: Upload[]) => {
  uploads = next;
  listeners.forEach((tell) => tell());
};
const patch = (key: number, part: Partial<Upload>) => change(uploads.map((u) => (u.key === key ? { ...u, ...part } : u)));
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

const isUnsent = (u: Upload) => u.state === 'PREPARING' || u.state === 'READY' || u.state === 'SENDING' || u.state === 'FAILED';

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if (uploads.some(isUnsent)) event.preventDefault();
  });
}

export function useUploads(owner: string): Upload[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return useMemo(() => all.filter((u) => u.owner === owner), [all, owner]);
}

/** The saved bills that have files the server did not take yet. */
export function useFailedBills(): string[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return useMemo(() => [...new Set(all.filter((u) => u.state === 'FAILED').map((u) => u.owner))], [all]);
}

/** Adds chosen files to a draft or a saved bill that already has `count` files. */
export function addUploads(owner: string, businessId: string, chosen: File[], count: number): void {
  const room = filesLeft(count);
  const userEmail = loadWebSession()?.userEmail ?? '';
  const added = chosen.map((file, i): Upload => ({
    key: nextKey++, owner, file, name: file.name, businessId, userEmail, sent: null,
    ...(i < room ? { state: 'PREPARING', error: '' } : { state: 'REFUSED', error: 'A bill can have 10 files at most.' }),
  }));
  change([...uploads, ...added]);
  void (async () => {
    // One at a time: a phone's browser can run out of memory with several large photos open.
    for (const { key, file, state } of added) {
      if (state !== 'PREPARING') continue;
      const ready = await smaller(file);
      const error = fileProblem({ mimeType: ready.type, sizeBytes: ready.size });
      patch(key, error ? { state: 'REFUSED', error } : { state: 'READY', file: ready, name: ready.name });
      void sendNext();
    }
  })();
}

/** The draft was saved as this bill: its files can go now. */
export function billSaved(draftKey: string, saleId: string): void {
  change(uploads.filter((u) => u.owner !== draftKey || u.state !== 'REFUSED').map((u) => (u.owner === draftKey ? { ...u, owner: saleId } : u)));
  savedBills.add(saleId);
  void sendNext();
}

export const dropUpload = (key: number): void => change(uploads.filter((u) => u.key !== key));
export const dropUploadsOf = (owner: string): void => change(uploads.filter((u) => u.owner !== owner));

export function sendAgain(owner: string): void {
  change(uploads.map((u) => (u.owner === owner && u.state === 'FAILED' ? { ...u, state: 'READY', error: '' } : u)));
  void sendNext();
}

/** Lets a bill that is already saved send files as soon as they are ready. */
export function allowSending(saleId: string): void {
  savedBills.add(saleId);
  void sendNext();
}

async function sendNext(): Promise<void> {
  if (sending) return;
  const session = loadWebSession();
  // Someone else's files are not sent under this person's name.
  if (session && uploads.some((u) => u.userEmail !== session.userEmail)) change(uploads.filter((u) => u.userEmail === session.userEmail));
  const next = uploads.find((u) => u.state === 'READY' && savedBills.has(u.owner));
  if (!next) return;
  sending = true;
  patch(next.key, { state: 'SENDING', error: '' });
  try {
    const body = new FormData();
    body.append('entityType', 'SALE');
    body.append('entityId', next.owner);
    body.append('file', next.file, next.name);
    const { data } = await apiRequest<BillFileInfo>('/api/v1/attachments', {
      method: 'POST', body, token: session?.accessToken, businessId: next.businessId,
    });
    patch(next.key, { state: 'SENT', sent: data });
  } catch (e) {
    const again = canSendAgain(e instanceof ApiClientError ? e.status : null);
    patch(next.key, { state: again ? 'FAILED' : 'REFUSED', error: errorText(e) });
  } finally {
    sending = false;
  }
  void sendNext();
}

/** Makes a large photo lighter, and turns a photo type the server does not take into JPEG. Other files come back as they are. */
async function smaller(file: File): Promise<File> {
  const plain = fileProblem({ mimeType: file.type, sizeBytes: 1 }) === null;
  if (!file.type.startsWith('image/') || (plain && file.size <= PHOTO_SMALL_BYTES)) return file;
  let photo: ImageBitmap | null = null;
  try {
    photo = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(photo.width, photo.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(photo.width * scale);
    canvas.height = Math.round(photo.height * scale);
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = '#fff';
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.imageSmoothingQuality = 'high';
    draw.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', PHOTO_QUALITY));
    if (!blob || (plain && blob.size >= file.size)) return file;
    return new File([blob], `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`, { type: 'image/jpeg' });
  } catch {
    // The browser cannot open this photo; the check that follows says so if the server would not take it.
    return file;
  } finally {
    photo?.close();
  }
}
