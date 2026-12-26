import {
  PHOTO_MAX_SIDE, PHOTO_QUALITY, PHOTO_SMALL_BYTES, canSendAgain, fileProblem, filesLeft, type BillFileInfo, type FilesOf, type PhotoBill,
} from '@vyavora/contracts';
import * as FileSystem from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useMemo, useSyncExternalStore } from 'react';
import { MobileApiError, getCurrentSession, shopRequest, withSignIn } from '../api/mobile-store';
import { newIdempotencyKey } from '../lib/input';
import { errorText, useShop } from './use-shop';

/**
 * Photos and PDFs on their way to the server. The phone keeps its own copy of each until the server
 * has it, so a closed app or no internet loses nothing. They are sent again when the app is opened.
 */
export interface Upload {
  key: string;
  /** The draft's key until the bill is saved, then the bill's id. The same goes for a new paper bill. */
  owner: string;
  to: FilesOf;
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** READY waits for the bill to be saved; REFUSED cannot be sent at all. */
  state: 'PREPARING' | 'READY' | 'SENDING' | 'FAILED' | 'REFUSED' | 'SENT';
  error: string;
  sent: BillFileInfo | null;
  businessId: string;
  email: string;
}

/** Which bill files are being chosen for. */
export interface FileOwner {
  owner: string;
  to: FilesOf;
}

/** What a camera or gallery was opened for, and when. */
export interface Choosing extends FileOwner {
  since: number;
}

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
}

const RETRY_MS = 30_000;
const folder = () => `${FileSystem.documentDirectory}bill-files/`;
const indexFile = () => `${folder()}index.json`;
/** The server is told the name the file has on the phone, so each file gets a folder of its own. */
export const uriOf = (u: Pick<Upload, 'key' | 'name'>): string => `${folder()}${u.key}/${u.name}`;

let uploads: Upload[] = [];
/** The bill a camera or gallery was opened for, in case Android closes the app meanwhile. */
let choosingFor: Choosing | null = null;
let baseUrl = '';
let onSent: () => void = () => {};
let sending = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let loading: Promise<Choosing | null> | null = null;
let lastWrite: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

const change = (next: Upload[]) => {
  uploads = next;
  listeners.forEach((tell) => tell());
};
const patch = (key: string, part: Partial<Upload>) => change(uploads.map((u) => (u.key === key ? { ...u, ...part } : u)));
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** Writes the list one after another, so an older list never lands over a newer one. */
function keep(): Promise<unknown> {
  lastWrite = lastWrite
    .then(() => {
      const kept = uploads
        .filter((u) => u.state === 'READY' || u.state === 'SENDING' || u.state === 'FAILED')
        .map((u) => ({ ...u, state: 'READY', error: '' }));
      return FileSystem.writeAsStringAsync(indexFile(), JSON.stringify({ uploads: kept, choosingFor }));
    })
    .catch(() => {});
  return lastWrite;
}
const forget = (u: Upload) => void FileSystem.deleteAsync(`${folder()}${u.key}/`, { idempotent: true }).catch(() => {});

/** Reads what was kept when the app last ran. Gives the bill a photo was being taken for, if the app was closed then. */
function load(): Promise<Choosing | null> {
  loading ??= (async () => {
    await FileSystem.makeDirectoryAsync(folder(), { intermediates: true });
    let saved: { uploads: Upload[]; choosingFor: Choosing | null };
    try {
      saved = JSON.parse(await FileSystem.readAsStringAsync(indexFile()));
    } catch {
      return null;
    }
    change([...saved.uploads, ...uploads]);
    // Copies the list does not name were already sent or removed.
    const known = new Set(uploads.map((u) => u.key));
    for (const name of await FileSystem.readDirectoryAsync(folder())) {
      if (name !== 'index.json' && !known.has(name)) await FileSystem.deleteAsync(`${folder()}${name}`, { idempotent: true });
    }
    return saved.choosingFor;
  })().catch(() => null);
  return loading;
}

/** Starts sending for the shop that is open. `sent` is called each time a bill gets a file. */
export async function startUploads(url: string, sent: () => void): Promise<Choosing | null> {
  baseUrl = url;
  onSent = sent;
  const first = loading === null;
  const interrupted = await load();
  void sendNext();
  return first ? interrupted : null;
}

export function useUploads(owner: string): Upload[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return useMemo(() => all.filter((u) => u.owner === owner), [all, owner]);
}

/** Photos of paper bills that are still only on this phone, and those that could not be added. */
export function useUnsentPaper(): Upload[] {
  const all = useSyncExternalStore(subscribe, () => uploads);
  const { businessId, email } = useShop().session;
  return useMemo(
    () => all.filter((u) => (u.to === 'NEW_PHOTO_BILL' || u.to === 'PHOTO_BILL') && u.state !== 'SENT' && u.businessId === businessId && u.email === email),
    [all, businessId, email],
  );
}

export const isWaiting = (u: Upload): boolean => u.state === 'PREPARING' || u.state === 'READY' || u.state === 'SENDING' || u.state === 'FAILED';

export async function setChoosing(owner: FileOwner | null): Promise<void> {
  await load();
  choosingFor = owner && { owner: owner.owner, to: owner.to, since: Date.now() };
  await keep();
}

/** Adds chosen files to a draft or a saved bill that already has `count` files. */
export async function addUploads({ owner, to }: FileOwner, chosen: PickedFile[], count: number): Promise<void> {
  const session = getCurrentSession();
  if (!session) return;
  await load();
  const room = filesLeft(count);
  const added = chosen.map((file, i) => ({
    file,
    upload: {
      key: newIdempotencyKey(), owner, to, name: safeName(file.name), mimeType: file.mimeType, sizeBytes: 0,
      sent: null, businessId: session.businessId, email: session.email,
      ...(i < room ? { state: 'PREPARING', error: '' } : { state: 'REFUSED', error: 'A bill can have 10 files at most.' }),
    } as Upload,
  }));
  change([...uploads, ...added.map((a) => a.upload)]);
  // One at a time: several large photos open together can use up the phone's memory.
  for (const { file, upload } of added) {
    if (upload.state === 'PREPARING') {
      try {
        const ready = await store(upload, file);
        const error = fileProblem(ready);
        patch(upload.key, { ...ready, ...(error ? { state: 'REFUSED', error } : { state: 'READY' }) });
        if (error) forget(upload);
      } catch {
        patch(upload.key, { state: 'REFUSED', error: 'The phone could not read this file.' });
        forget(upload);
      }
    }
    // Removed while it was being prepared.
    if (!uploads.some((u) => u.key === upload.key)) forget(upload);
    await keep();
    // Only now is the camera's and pickers' own copy not needed any more.
    if (FileSystem.cacheDirectory && file.uri.startsWith(FileSystem.cacheDirectory)) {
      await FileSystem.deleteAsync(file.uri, { idempotent: true }).catch(() => {});
    }
    void sendNext();
  }
}

/** Each photo becomes a paper bill of its own, to be typed in later. */
export async function addPaperBills(photos: PickedFile[]): Promise<void> {
  for (const photo of photos) await addUploads({ owner: newIdempotencyKey(), to: 'NEW_PHOTO_BILL' }, [photo], 0);
}

/** Letters of any language stay; what a file address cannot hold goes. */
export const safeName = (name: string): string => name.replace(/[\\/:*?"<>|#%\s]+/g, '-').replace(/^[-.]+/, '').slice(-80) || 'file';

/** A lighter JPEG of a photo, upright. Gives where it was put. */
export async function lighter(uri: string): Promise<string> {
  const photo = await ImageManipulator.manipulate(uri).renderAsync();
  const upright = photo.width >= photo.height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE };
  const smaller = Math.max(photo.width, photo.height) > PHOTO_MAX_SIDE ? await ImageManipulator.manipulate(photo).resize(upright).renderAsync() : photo;
  return (await smaller.saveAsync({ compress: PHOTO_QUALITY, format: SaveFormat.JPEG })).uri;
}

/** Puts the phone's own copy in place, made lighter first when it is a large photo. */
async function store(upload: Upload, file: PickedFile): Promise<{ name: string; mimeType: string; sizeBytes: number }> {
  await FileSystem.makeDirectoryAsync(`${folder()}${upload.key}/`, { intermediates: true });
  const sizeOf = async (uri: string) => {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists ? info.size : 0;
  };
  const size = await sizeOf(file.uri);
  const accepted = fileProblem({ mimeType: file.mimeType, sizeBytes: 1 }) === null;
  if (file.mimeType.startsWith('image/') && (!accepted || size > PHOTO_SMALL_BYTES)) {
    const made = await lighter(file.uri);
    const name = `${upload.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`;
    await FileSystem.moveAsync({ from: made, to: uriOf({ key: upload.key, name }) });
    return { name, mimeType: 'image/jpeg', sizeBytes: await sizeOf(uriOf({ key: upload.key, name })) };
  }
  await FileSystem.copyAsync({ from: file.uri, to: uriOf(upload) });
  return { name: upload.name, mimeType: file.mimeType, sizeBytes: await sizeOf(uriOf(upload)) };
}

/** The draft or paper bill was saved as this bill: its files go there now. Settles once the phone has noted it. */
export async function billSaved(from: string, saleId: string): Promise<void> {
  await moveTo(from, { owner: saleId, to: 'SALE' });
  void sendNext();
}

function moveTo(from: string, next: FileOwner): Promise<unknown> {
  change(uploads.filter((u) => u.owner !== from || u.state !== 'REFUSED').map((u) => (u.owner === from ? { ...u, ...next } : u)));
  return keep();
}

export function dropUpload(key: string): void {
  uploads.filter((u) => u.key === key).forEach(forget);
  change(uploads.filter((u) => u.key !== key));
  void keep();
}

export function dropUploadsOf(owner: string): void {
  uploads.filter((u) => u.owner === owner).forEach(forget);
  change(uploads.filter((u) => u.owner !== owner));
  void keep();
}

/** Tries the files that did not go. */
export function sendAgain(): void {
  clearTimeout(timer);
  change(uploads.map((u) => (u.state === 'FAILED' ? { ...u, state: 'READY' } : u)));
  void sendNext();
}

async function sendNext(): Promise<void> {
  if (sending) return;
  const session = getCurrentSession();
  // Files of another shop or person wait until that one is open again.
  const next = session && uploads.find((u) => u.state === 'READY' && u.to !== 'DRAFT' && u.businessId === session.businessId && u.email === session.email);
  if (!next) return;
  sending = true;
  patch(next.key, { state: 'SENDING' });
  try {
    const file = next.to === 'NEW_PHOTO_BILL' ? await addPaperBill(next) : next;
    patch(next.key, { state: 'SENT', error: '', sent: await send(file) });
    onSent();
  } catch (e) {
    const again = (await finishedMeanwhile(next, e)) || canSendAgain(e instanceof MobileApiError ? e.status || null : null);
    patch(next.key, { state: again ? 'FAILED' : 'REFUSED', error: errorText(e) });
    if (again) {
      clearTimeout(timer);
      timer = setTimeout(sendAgain, RETRY_MS);
    }
  } finally {
    sending = false;
  }
  await keep();
  void sendNext();
}

/** Puts the paper bill on the server's list. Its key is the phone's own, so a lost reply cannot add it twice. */
async function addPaperBill(upload: Upload): Promise<Upload> {
  const { id } = await shopRequest<PhotoBill>(baseUrl, '/commerce/photo-bills', { method: 'POST', idempotencyKey: upload.owner, body: {} });
  const next: FileOwner = { owner: id, to: 'PHOTO_BILL' };
  await moveTo(upload.owner, next);
  onSent();
  return { ...upload, ...next };
}

/** Someone finished the paper bill before this page of it was sent: the page belongs on the saved bill. */
async function finishedMeanwhile(upload: Upload, e: unknown): Promise<boolean> {
  if (upload.to !== 'PHOTO_BILL' || !(e instanceof MobileApiError) || e.status !== 409) return false;
  try {
    const { saleId } = await shopRequest<PhotoBill>(baseUrl, `/commerce/photo-bills/${upload.owner}`);
    if (saleId) await moveTo(upload.owner, { owner: saleId, to: 'SALE' });
    return saleId !== null;
  } catch {
    // Asked again with the next try.
    return true;
  }
}

const send = (upload: Upload): Promise<BillFileInfo> =>
  sendFile(baseUrl, '/attachments', uriOf(upload), upload.mimeType, { entityType: upload.to, entityId: upload.owner });

/** Sends one file from the phone, and gives the server's answer. */
export async function sendFile<T>(baseUrl: string, path: string, uri: string, mimeType: string, parameters: Record<string, string> = {}): Promise<T> {
  const reply = await withSignIn(baseUrl, (headers) =>
    FileSystem.uploadAsync(`${baseUrl.replace(/\/+$/, '')}/api/v1${path}`, uri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType,
      parameters,
      headers,
    }).catch(() => {
      throw new MobileApiError(0, 'NETWORK', 'Could not reach Vyavora. Check the internet connection and try again.');
    }),
  );
  let body: { data?: T; error?: { code: string; message: string } } = {};
  try {
    body = JSON.parse(reply.body);
  } catch {
    // Not a Vyavora reply, for example a proxy's own error page.
  }
  if (reply.status >= 200 && reply.status < 300 && body.data) return body.data;
  throw new MobileApiError(reply.status, body.error?.code ?? 'UNKNOWN', body.error?.message ?? `The server could not take this file (error ${reply.status}).`);
}
