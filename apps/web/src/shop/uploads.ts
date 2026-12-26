import { PHOTO_MAX_SIDE, PHOTO_QUALITY, PHOTO_SMALL_BYTES, canSendAgain, fileProblem, filesLeft, type BillFileInfo, type FilesOf, type PhotoBill } from '@vyavora/contracts';
import { useMemo, useSyncExternalStore } from 'react';
import { ApiClientError, apiRequest, loadWebSession, newIdempotencyKey } from '@/lib/api-client';
import { errorText, useShop } from './use-shop';

/**
 * Photos and PDFs on their way to the server. They are kept outside the pages, so sending goes on
 * when another page is opened, and a bill's files can be chosen before the bill is saved.
 */
export interface Upload {
  key: number;
  /** The draft's key until the bill is saved, then the bill's id. The same goes for a new paper bill. */
  owner: string;
  to: FilesOf;
  file: File;
  name: string;
  /** READY waits for the bill to be saved; REFUSED cannot be sent at all. */
  state: 'PREPARING' | 'READY' | 'SENDING' | 'FAILED' | 'REFUSED' | 'SENT';
  error: string;
  sent: BillFileInfo | null;
  businessId: string;
  userEmail: string;
}

/** Which bill files are added to. */
export type FileOwner = Pick<Upload, 'owner' | 'to'>;

let uploads: Upload[] = [];
let nextKey = 1;
let sending = false;
const listeners = new Set<() => void>();

const change = (next: Upload[]) => {
  uploads = next;
  listeners.forEach((tell) => tell());
};
const patch = (key: number, part: Partial<Upload>) => change(uploads.map((u) => (u.key === key ? { ...u, ...part } : u)));
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

export const isUnsent = (u: Upload) => u.state === 'PREPARING' || u.state === 'READY' || u.state === 'SENDING' || u.state === 'FAILED';

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if (uploads.some(isUnsent)) event.preventDefault();
  });
}

export function useUploads(owner: string): Upload[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return useMemo(() => all.filter((u) => u.owner === owner), [all, owner]);
}

/** Files the server did not take yet. */
export function useFailedUploads(): Upload[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return useMemo(() => all.filter((u) => u.state === 'FAILED'), [all]);
}

/** Photos of paper bills that are still only in this page, and those that could not be added. */
export function useUnsentPaper(): Upload[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  const { businessId } = useShop();
  return useMemo(
    () => all.filter((u) => (u.to === 'NEW_PHOTO_BILL' || u.to === 'PHOTO_BILL') && u.state !== 'SENT' && u.businessId === businessId),
    [all, businessId],
  );
}

/** Adds chosen files to a draft or a saved bill that already has `count` files. */
export function addUploads({ owner, to }: FileOwner, businessId: string, chosen: File[], count: number): void {
  const room = filesLeft(count);
  const userEmail = loadWebSession()?.userEmail ?? '';
  const added = chosen.map((file, i): Upload => ({
    key: nextKey++, owner, to, file, name: file.name, businessId, userEmail, sent: null,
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

/** Each photo or PDF becomes a paper bill of its own, to be typed in later. */
export function addPaperBills(businessId: string, chosen: File[]): void {
  chosen.forEach((file) => addUploads({ owner: newIdempotencyKey(), to: 'NEW_PHOTO_BILL' }, businessId, [file], 0));
}

/** The draft or paper bill was saved as this bill: its files go there now. */
export function billSaved(from: string, saleId: string): void {
  moveTo(from, { owner: saleId, to: 'SALE' });
  void sendNext();
}

const moveTo = (from: string, next: FileOwner) =>
  change(uploads.filter((u) => u.owner !== from || u.state !== 'REFUSED').map((u) => (u.owner === from ? { ...u, ...next } : u)));

export const dropUpload = (key: number): void => change(uploads.filter((u) => u.key !== key));
export const dropUploadsOf = (owner: string): void => change(uploads.filter((u) => u.owner !== owner));

/** Tries the files that did not go: one bill's, or all of them. */
export function sendAgain(owner?: string): void {
  change(uploads.map((u) => ((!owner || u.owner === owner) && u.state === 'FAILED' ? { ...u, state: 'READY', error: '' } : u)));
  void sendNext();
}

async function sendNext(): Promise<void> {
  if (sending) return;
  const session = loadWebSession();
  // Someone else's files are not sent under this person's name.
  if (session && uploads.some((u) => u.userEmail !== session.userEmail)) change(uploads.filter((u) => u.userEmail === session.userEmail));
  const next = uploads.find((u) => u.state === 'READY' && u.to !== 'DRAFT');
  if (!next) return;
  sending = true;
  patch(next.key, { state: 'SENDING', error: '' });
  const call = async <T>(path: string, options: { method?: string; body?: unknown; idempotencyKey?: string } = {}) =>
    (await apiRequest<T>(`/api/v1${path}`, { ...options, token: session?.accessToken, businessId: next.businessId })).data;
  /** Someone finished the paper bill before this page of it was sent: the page belongs on the saved bill. */
  const finishedMeanwhile = async (e: unknown): Promise<boolean> => {
    if (next.to !== 'PHOTO_BILL' || !(e instanceof ApiClientError) || e.status !== 409) return false;
    try {
      const { saleId } = await call<PhotoBill>(`/commerce/photo-bills/${next.owner}`);
      if (saleId) moveTo(next.owner, { owner: saleId, to: 'SALE' });
      return saleId !== null;
    } catch {
      // Asked again with the next try.
      return true;
    }
  };
  try {
    let of: FileOwner = next;
    if (next.to === 'NEW_PHOTO_BILL') {
      // The key stays the same for every try, so a lost reply cannot add the paper bill twice.
      const { id } = await call<PhotoBill>('/commerce/photo-bills', { method: 'POST', idempotencyKey: next.owner, body: {} });
      of = { owner: id, to: 'PHOTO_BILL' };
      moveTo(next.owner, of);
    }
    const body = new FormData();
    body.append('entityType', of.to);
    body.append('entityId', of.owner);
    body.append('file', next.file, next.name);
    patch(next.key, { state: 'SENT', sent: await call<BillFileInfo>('/attachments', { method: 'POST', body }) });
  } catch (e) {
    const again = (await finishedMeanwhile(e)) || canSendAgain(e instanceof ApiClientError ? e.status : null);
    patch(next.key, { state: again ? 'FAILED' : 'REFUSED', error: errorText(e) });
  } finally {
    sending = false;
  }
  void sendNext();
}

/** Makes a large photo lighter, and turns a photo type the server does not take into JPEG. Other files come back as they are. */
export async function smaller(file: File, taken?: readonly string[]): Promise<File> {
  const plain = taken ? taken.includes(file.type) : fileProblem({ mimeType: file.type, sizeBytes: 1 }) === null;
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
