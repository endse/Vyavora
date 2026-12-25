import { describe, expect, it } from 'vitest';
import { todayIst } from '../src/lib/dates';
import { newIdempotencyKey, parsePaise } from '../src/lib/input';

describe('typed amounts', () => {
  it.each([
    ['96.50', 9650],
    ['96.5', 9650],
    ['1,250', 125000],
    [' ₹ 19.99 ', 1999],
  ])('%s is %i paise', (text, paise) => expect(parsePaise(text)).toBe(paise));

  it.each(['', '0', '0.00', '-5', '1.234', 'abc', '1e3', '12.', '.5'])('"%s" is refused', (text) =>
    expect(parsePaise(text)).toBeNull(),
  );
});

it('uses the date in India', () => {
  expect(todayIst(new Date('2026-12-24T18:29:00Z'))).toBe('2026-12-24');
  expect(todayIst(new Date('2026-12-24T18:30:00Z'))).toBe('2026-12-25');
});

it('makes a different key each time, in a form the server accepts', () => {
  const keys = new Set(Array.from({ length: 500 }, newIdempotencyKey));
  expect(keys.size).toBe(500);
  for (const key of keys) expect(key).toMatch(/^[\w-]{16,64}$/);
});
