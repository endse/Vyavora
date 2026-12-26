import { describe, expect, it } from 'vitest';
import { GUIDES, GUIDES_FOR, GUIDE_GROUPS, guideOf, quickSearch, wordsFor, type Words } from '../src/index';

const both = (w: Words) => [wordsFor(w, 'web'), wordsFor(w, 'phone')];
const none = { customers: [], suppliers: [], items: [], bills: [] };
const howTo = (query: string) => quickSearch(none, query).find((g) => g.label === 'How to')?.found.map((f) => f.id) ?? [];

describe('guides', () => {
  it('have their own ids, and every group has some', () => {
    expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length);
    for (const group of GUIDE_GROUPS) expect(GUIDES.some((g) => g.group === group)).toBe(true);
  });

  it.each(GUIDES.map((g) => [g.id, g] as const))('%s has words, and a picture that shows where to look, in every step', (_, guide) => {
    expect(guide.steps.length).toBeGreaterThan(0);
    for (const step of guide.steps) {
      for (const say of both(step.say)) {
        expect(say.length).toBeGreaterThan(0);
        // Short enough to read at a glance.
        expect(say.length).toBeLessThanOrEqual(120);
      }
      expect(step.picture.blocks.some((b) => b.lit)).toBe(true);
      for (const block of step.picture.blocks) if (block.kind === 'choices' || block.kind === 'tabs') expect(block.options[block.on]).toBeTruthy();
    }
  });

  it('light up a real control in the walkthrough of each major job', () => {
    const walks = GUIDES.filter((g) => g.walk);
    expect(walks.map((g) => g.id).sort()).toEqual(['add-expense', 'add-item', 'add-purchase', 'day-end', 'new-bill', 'paper-bills', 'receive-payment', 'tour']);
    for (const g of walks) expect(g.steps.filter((s) => s.spot).length).toBeGreaterThan(1);
    for (const g of GUIDES.filter((x) => !x.walk)) expect(g.steps.some((s) => s.spot)).toBe(false);
  });

  it('can each be reached from a screen', () => {
    const shown = new Set(Object.values(GUIDES_FOR).flat());
    expect(GUIDES.filter((g) => !shown.has(g.id)).map((g) => g.id)).toEqual([]);
  });

  it('are found by everyday words, only once something is typed', () => {
    expect(howTo('')).toEqual([]);
    expect(howTo('udhaar')).toContain('credit-sale');
    expect(howTo('whatsapp')[0]).toBe('share-bill');
    expect(howTo('whatsapp')).toContain('remind-customer');
    expect(howTo('fingerprint')).toEqual(['app-lock']);
    expect(howTo('refund')).toEqual(['take-back']);
    expect(howTo('rent')).toContain('add-expense');
    expect(howTo('make a bill')[0]).toBe('new-bill');
    expect(guideOf('gone')).toBeUndefined();
  });
});
