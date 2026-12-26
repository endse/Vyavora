import { guideOf, type GuideId, type GuideStep, type WalkPlace } from './guides.js';

/**
 * A walkthrough shows a guide on the real screen, one control at a time. It only points:
 * every control keeps working, and nothing is saved unless the person presses Save.
 */
export interface Walk {
  id: GuideId;
  /** The step shown now, counted from 0. */
  at: number;
}

/** Where a guide's walkthrough runs and the steps it shows. Null when the guide has none. */
export function walkOf(id: GuideId): { place: WalkPlace; steps: Array<GuideStep & { spot: string }> } | null {
  const guide = guideOf(id);
  if (!guide?.walk) return null;
  return { place: guide.walk, steps: guide.steps.flatMap((s) => (s.spot ? [{ ...s, spot: s.spot }] : [])) };
}

/** One step on or back. Null after the last step: it is over. */
export function moveWalk(walk: Walk, by: 1 | -1): Walk | null {
  const at = Math.max(0, walk.at + by);
  return at < (walkOf(walk.id)?.steps.length ?? 0) ? { ...walk, at } : null;
}

/**
 * Whether a step was just done. A control says what was chosen in it, and is empty before that.
 * `before` is what it said when the step began, so something chosen earlier can still be looked at.
 */
export const stepDone = (before: string, now: string): boolean => now !== '' && now !== before;

export interface Box { left: number; top: number; width: number; height: number }

/** One box around all of these, leaving out those that are not drawn. Null when none is. */
export function boxAround(boxes: readonly Box[]): Box | null {
  const drawn = boxes.filter((b) => b.width > 0 && b.height > 0);
  if (drawn.length === 0) return null;
  const left = Math.min(...drawn.map((b) => b.left));
  const top = Math.min(...drawn.map((b) => b.top));
  return {
    left, top,
    width: Math.max(...drawn.map((b) => b.left + b.width)) - left,
    height: Math.max(...drawn.map((b) => b.top + b.height)) - top,
  };
}

const GAP = 14;
const EDGE = 12;

/** How far from the top the card goes: under the control, else above it, else at the end with more room. */
export function cardTop(spot: Pick<Box, 'top' | 'height'> | null, card: number, view: number): number {
  const lowest = Math.max(EDGE, view - card - EDGE);
  if (!spot) return lowest;
  const under = spot.top + spot.height + GAP;
  if (under >= EDGE && under <= lowest) return under;
  const over = spot.top - GAP - card;
  if (over >= EDGE && over <= lowest) return over;
  return spot.top > view - (spot.top + spot.height) ? EDGE : lowest;
}
