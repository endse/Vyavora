import { describe, expect, it } from 'vitest';
import { DRAWINGS, countUp, drawing, entryTitle, greeting, type DrawingName } from '../src/index.js';

describe('the greeting', () => {
  it.each([
    ['2026-12-25T22:29:00Z', 'Good evening · 26 Dec'], // 3:59
    ['2026-12-25T22:30:00Z', 'Good morning · 26 Dec'], // 4:00
    ['2026-12-26T06:29:00Z', 'Good morning · 26 Dec'], // 11:59
    ['2026-12-26T06:30:00Z', 'Good afternoon · 26 Dec'], // 12:00
    ['2026-12-26T11:30:00Z', 'Good evening · 26 Dec'], // 17:00
    ['2026-12-26T18:30:00Z', 'Good evening · 27 Dec'], // midnight
  ])('at %s says %s', (at, text) => expect(greeting(new Date(at))).toBe(text));
});

describe('a total that counts up', () => {
  it('starts where it was, passes whole rupees and ends on the exact amount', () => {
    expect(countUp(0, 166550, 0)).toBe(0);
    expect(countUp(0, 166550, 0.5) % 100).toBe(0);
    expect(countUp(0, 166550, 1)).toBe(166550);
    expect(countUp(0, 166550, 1.4)).toBe(166550);
    expect(countUp(50000, 20000, 0.5)).toBeLessThan(50000);
    expect(countUp(50000, 20000, 0.5)).toBeGreaterThan(20000);
    // The first frame can be a moment before the start.
    expect(countUp(0, 166550, -0.1)).toBe(0);
  });
});

it('names an entry in plain words, and falls back to what was written', () => {
  expect(entryTitle({ sourceType: 'SALE', description: 'POS sale INV/1' })).toBe('Bill');
  expect(entryTitle({ sourceType: 'SOMETHING_NEW', description: 'What it was' })).toBe('What it was');
});

it('has only clean paths in its drawings', () => {
  for (const name of Object.keys(DRAWINGS) as DrawingName[]) {
    for (const { d } of drawing(name)) expect(d, name).toMatch(/^M[\d\s.a-zA-Z-]+$/);
  }
});
