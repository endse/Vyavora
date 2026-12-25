import { expect, it } from 'vitest';
import { todayIst } from '../src/lib/dates';
import { newIdempotencyKey } from '../src/lib/input';

it('uses the date in India', () => {
  expect(todayIst(new Date('2026-12-24T18:29:00Z'))).toBe('2026-12-24');
  expect(todayIst(new Date('2026-12-24T18:30:00Z'))).toBe('2026-12-25');
});

it('makes a different key each time, in a form the server accepts', () => {
  const keys = new Set(Array.from({ length: 500 }, newIdempotencyKey));
  expect(keys.size).toBe(500);
  for (const key of keys) expect(key).toMatch(/^[\w-]{16,64}$/);
});
