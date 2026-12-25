import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { startActivityAsync } from 'expo-intent-launcher';
import type { BillFileInfo } from '@vyavora/contracts';
import { withSignIn } from '../api/mobile-store';
import { safeName, type PickedFile } from './uploads';

export type FileSource = 'camera' | 'gallery' | 'pdf';

/** Opens the phone's camera, gallery or file list. Gives nothing when the person goes back. */
export async function pickFiles(from: FileSource, left: number): Promise<PickedFile[]> {
  if (from === 'pdf') {
    const picked = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: true, copyToCacheDirectory: true });
    return picked.canceled ? [] : picked.assets.map((a) => ({ uri: a.uri, name: a.name, mimeType: a.mimeType ?? 'application/pdf' }));
  }
  if (from === 'gallery') {
    return photosOf(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: left > 1, selectionLimit: left, quality: 1 }));
  }
  const allowed = await ImagePicker.requestCameraPermissionsAsync();
  if (!allowed.granted) {
    throw new Error(
      allowed.canAskAgain
        ? 'To take a photo, allow Vyavora to use the camera.'
        : 'Vyavora may not use the camera. Allow it in the phone’s Settings under Apps, Vyavora, Permissions.',
    );
  }
  // The photo goes to the app only, not to the gallery.
  return photosOf(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }));
}

/** Photos taken or chosen since then, just before Android closed the app to free memory. */
export async function photosLeftBehind(since: number): Promise<PickedFile[]> {
  const result = await ImagePicker.getPendingResultAsync();
  if (result && 'canceled' in result) return photosOf(result);
  // When the whole app was closed the answer of the camera is lost, but not the photo: it wrote it here. No photo leaves an empty file.
  const folder = `${FileSystem.cacheDirectory}ImagePicker/`;
  const names = await FileSystem.readDirectoryAsync(folder).catch(() => []);
  const assets: Array<{ uri: string; mimeType: string }> = [];
  for (const name of names) {
    const info = await FileSystem.getInfoAsync(folder + name);
    // The phone notes the time of a file in whole seconds.
    if (info.exists && info.size > 0 && info.modificationTime * 1000 > since - 1000) {
      assets.push({ uri: folder + name, mimeType: `image/${name.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg')}` });
    }
  }
  return named(assets);
}

function photosOf(result: ImagePicker.ImagePickerResult): PickedFile[] {
  return result.canceled ? [] : named(result.assets);
}

function named(assets: Array<{ uri: string; mimeType?: string }>): PickedFile[] {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return assets.map((a, i) => {
    const mimeType = a.mimeType ?? 'image/jpeg';
    return { uri: a.uri, mimeType, name: `Photo-${stamp}${i > 0 ? `-${i + 1}` : ''}.${mimeType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg'}` };
  });
}

const coming = new Map<string, Promise<string>>();

/** Where a bill's file is on the phone, fetched the first time it is wanted. */
export function savedFileUri(baseUrl: string, file: BillFileInfo): Promise<string> {
  let uri = coming.get(file.id);
  if (!uri) {
    uri = fetchSaved(baseUrl, file).finally(() => coming.delete(file.id));
    coming.set(file.id, uri);
  }
  return uri;
}

async function fetchSaved(baseUrl: string, file: BillFileInfo): Promise<string> {
  // Under its own name, which is what a PDF app shows.
  const folder = `${FileSystem.cacheDirectory}bill-files/${file.id}/`;
  const target = `${folder}${safeName(file.fileName)}`;
  if ((await FileSystem.getInfoAsync(target)).exists) return target;
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  // Named as finished only when it is, so half a file is never shown.
  const part = `${folder}part`;
  const { status } = await withSignIn(baseUrl, (headers) =>
    FileSystem.downloadAsync(`${baseUrl.replace(/\/+$/, '')}/api/v1/attachments/${file.id}/content`, part, { headers }).catch(() => {
      throw new Error('Could not reach Vyavora. Check the internet connection and try again.');
    }),
  );
  if (status !== 200) {
    await FileSystem.deleteAsync(part, { idempotent: true });
    throw new Error(`The server could not give this file (error ${status}).`);
  }
  await FileSystem.moveAsync({ from: part, to: target });
  return target;
}

const FLAG_GRANT_READ = 1;

/** Shows a PDF in the phone's own PDF app. */
export async function openPdf(uri: string): Promise<void> {
  const data = await FileSystem.getContentUriAsync(uri);
  try {
    await startActivityAsync('android.intent.action.VIEW', { data, type: 'application/pdf', flags: FLAG_GRANT_READ });
  } catch {
    throw new Error('This phone has no app that opens PDFs. Install one, such as Google Drive.');
  }
}
