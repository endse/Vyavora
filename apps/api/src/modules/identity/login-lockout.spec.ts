import { describe, expect, it } from 'vitest';
import { isLockedOut } from './login-lockout';

describe('isLockedOut', () => {
  const now = new Date('2026-12-24T10:00:00Z');
  it('locks only while the deadline is in the future', () => {
    expect(isLockedOut(null, now)).toBe(false);
    expect(isLockedOut(new Date('2026-12-24T10:00:01Z'), now)).toBe(true);
    expect(isLockedOut(now, now)).toBe(false);
  });
});
