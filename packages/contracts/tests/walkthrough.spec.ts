import { describe, expect, it } from 'vitest';
import { GUIDES, boxAround, cardTop, moveWalk, stepDone, walkOf } from '../src/index';

describe('walkthrough', () => {
  it('shows only the steps that point at a control', () => {
    expect(walkOf('new-bill')?.steps.map((s) => s.spot)).toEqual(['item-search', 'bill-lines', 'customer', 'pay', 'save']);
    expect(walkOf('paper-bills')?.steps.map((s) => s.spot)).toEqual(['add-photos', 'paper-list', 'paper-list']);
    expect(walkOf('share-bill')).toBeNull();
    for (const g of GUIDES.filter((x) => x.walk)) expect(walkOf(g.id)?.place).toBe(g.walk);
  });

  it('goes forward and back, stays at the first step and is over after the last', () => {
    expect(moveWalk({ id: 'new-bill', at: 0 }, -1)).toEqual({ id: 'new-bill', at: 0 });
    expect(moveWalk({ id: 'new-bill', at: 1 }, -1)).toEqual({ id: 'new-bill', at: 0 });
    expect(moveWalk({ id: 'new-bill', at: 3 }, 1)).toEqual({ id: 'new-bill', at: 4 });
    expect(moveWalk({ id: 'new-bill', at: 4 }, 1)).toBeNull();
  });

  it('counts a step as done only when something new was chosen', () => {
    expect(stepDone('', 'CASH')).toBe(true);
    expect(stepDone('CASH', 'UPI')).toBe(true);
    expect(stepDone('CASH', 'CASH')).toBe(false);
    expect(stepDone('CASH', '')).toBe(false);
  });

  it('puts one box around controls that belong together, without the hidden ones', () => {
    expect(boxAround([{ left: 10, top: 20, width: 50, height: 10 }, { left: 40, top: 40, width: 60, height: 10 }, { left: 0, top: 0, width: 0, height: 0 }]))
      .toEqual({ left: 10, top: 20, width: 90, height: 30 });
    expect(boxAround([{ left: 0, top: 0, width: 0, height: 0 }])).toBeNull();
  });

  it('keeps the card on the screen and off the control', () => {
    // Under it, above it, and at the bottom when there is no control.
    expect(cardTop({ top: 100, height: 50 }, 200, 800)).toBe(164);
    expect(cardTop({ top: 700, height: 60 }, 200, 800)).toBe(486);
    expect(cardTop(null, 200, 800)).toBe(588);
    // A control as tall as the screen, and one scrolled out of view.
    expect(cardTop({ top: 20, height: 760 }, 200, 800)).toBe(588);
    expect(cardTop({ top: -500, height: 50 }, 200, 800)).toBe(588);
    expect(cardTop({ top: 1500, height: 50 }, 200, 800)).toBe(12);
    // A card taller than the screen still starts on it.
    expect(cardTop({ top: 100, height: 50 }, 900, 800)).toBe(12);
  });
});
