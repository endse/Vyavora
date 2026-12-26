/** Long enough to take a photo or look at a payment app without unlocking again. */
export const LOCK_AFTER_MS = 60_000;

/** Whether the app asks again after being away. A clock set back counts as away for long. */
export function mustLock(awaySince: number, now: number): boolean {
  const away = now - awaySince;
  return away < 0 || away >= LOCK_AFTER_MS;
}

/** What tapping the switch leads to. Without a phone lock it can only be switched off. */
export function lockAfterAsking(wanted: boolean, result: UnlockResult): boolean {
  if (result === 'UNLOCKED') return wanted;
  if (result === 'NO_PHONE_LOCK') return false;
  return !wanted;
}

export type UnlockResult = 'UNLOCKED' | 'CANCELLED' | 'NO_PHONE_LOCK';
