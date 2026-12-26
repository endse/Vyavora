import { requireOptionalNativeModule } from 'expo';
import type { UnlockResult } from '../lib/app-lock';

interface NativeLock {
  hasPhoneLock(): boolean;
  unlock(title: string): Promise<UnlockResult>;
  hideInRecents(hide: boolean): Promise<void>;
}

const native = requireOptionalNativeModule<NativeLock>('VyavoraBiometrics');

/** Whether the phone itself has a PIN, pattern or password. */
export const hasPhoneLock = (): boolean => native?.hasPhoneLock() ?? false;

/** Asks for the fingerprint, face or phone PIN. */
export async function unlockWithPhone(title: string): Promise<UnlockResult> {
  if (!hasPhoneLock()) return 'NO_PHONE_LOCK';
  return native!.unlock(title).catch(() => 'CANCELLED' as const);
}

/** Keeps the shop's figures out of the list of recent apps. Android 13 and later. */
export const hideInRecents = (hide: boolean): void => void native?.hideInRecents(hide).catch(() => {});
