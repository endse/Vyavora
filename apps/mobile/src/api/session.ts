import * as SecureStore from 'expo-secure-store';
import type { MobileSession } from './mobile-store';

const KEY = 'vyavora.session';

/** Reads the sign-in kept in the phone's secure storage. */
export async function loadSession(): Promise<MobileSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? (JSON.parse(raw) as MobileSession) : null;
  } catch {
    // Unreadable, for example after the phone's lock was reset: the person signs in again.
    return null;
  }
}

let lastWrite: Promise<unknown> = Promise.resolve();

/** Writes one after another, so an older sign-in can never be stored over a newer one. */
export function storeSession(session: MobileSession | null): Promise<void> {
  const write = lastWrite.then(() =>
    session ? SecureStore.setItemAsync(KEY, JSON.stringify(session)) : SecureStore.deleteItemAsync(KEY),
  );
  lastWrite = write.catch(() => {});
  return write;
}
