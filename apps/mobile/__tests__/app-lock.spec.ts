import { describe, expect, it } from 'vitest';
import { LOCK_AFTER_MS, lockAfterAsking, mustLock } from '../src/lib/app-lock';

describe('app lock', () => {
  it('asks again only after a minute away, or when the clock was set back', () => {
    expect(mustLock(1_000, 1_000 + LOCK_AFTER_MS - 1)).toBe(false);
    expect(mustLock(1_000, 1_000 + LOCK_AFTER_MS)).toBe(true);
    expect(mustLock(1_000, 999)).toBe(true);
  });

  it('changes only for someone who can unlock the phone', () => {
    expect(lockAfterAsking(true, 'UNLOCKED')).toBe(true);
    expect(lockAfterAsking(false, 'UNLOCKED')).toBe(false);
    expect(lockAfterAsking(true, 'CANCELLED')).toBe(false);
    expect(lockAfterAsking(false, 'CANCELLED')).toBe(true);
  });

  it('never stays on without a phone lock, which would shut the owner out', () => {
    expect(lockAfterAsking(true, 'NO_PHONE_LOCK')).toBe(false);
    expect(lockAfterAsking(false, 'NO_PHONE_LOCK')).toBe(false);
  });
});
