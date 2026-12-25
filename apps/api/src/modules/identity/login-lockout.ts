export const MAX_FAILED_CREDENTIALS = 5;
export const LOCKOUT_MINUTES = 15;

export function isLockedOut(lockedUntil: Date | null, now: Date = new Date()): boolean {
  return lockedUntil !== null && lockedUntil > now;
}
