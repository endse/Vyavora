import { describe, expect, it } from 'vitest';
import { todayIst } from './dates';

describe('todayIst', () => {
  it('uses the Indian date between midnight and 5:30 am, when UTC is still on yesterday', () => {
    expect(todayIst(new Date('2026-04-30T18:29:59Z'))).toBe('2026-04-30');
    expect(todayIst(new Date('2026-04-30T18:30:00Z'))).toBe('2026-05-01');
    expect(todayIst(new Date('2026-05-01T00:00:00Z'))).toBe('2026-05-01');
  });
});
