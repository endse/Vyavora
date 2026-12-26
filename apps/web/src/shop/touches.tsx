import { COUNT_MS, countUp, drawing, type DrawingName } from '@vyavora/contracts';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** Whether this device asks for less movement. Also where that cannot be known. */
export const still = () => typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The amount last shown for each total, so coming back to a page does not count again. */
const lastShown = new Map<string, number>();

/** Counts from the amount shown before to this one, then stays on it. */
export function useCountUp(key: string, paise: number): number {
  const [shown, setShown] = useState(() => (still() ? paise : (lastShown.get(key) ?? 0)));
  const now = useRef(shown);
  useEffect(() => {
    const from = now.current;
    const show = (value: number) => {
      now.current = value;
      setShown(value);
    };
    lastShown.set(key, paise);
    if (from === paise || still()) {
      show(paise);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(at) {
      const part = (at - start) / COUNT_MS;
      show(countUp(from, paise, part));
      if (part < 1) frame = requestAnimationFrame(step);
    });
    // A page that is not being drawn gets no frames; the amount must still be right.
    const end = window.setTimeout(() => show(paise), COUNT_MS + 200);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(end);
    };
  }, [key, paise]);
  return shown;
}

/** A tick that draws itself when something was saved, with a light buzz where the device can. */
export function Tick({ size = 22, className }: { size?: number; className?: string }) {
  useEffect(() => {
    navigator.vibrate?.(20);
  }, []);
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className={cn('shrink-0', className)}>
      <circle cx="12" cy="12" r="10.5" strokeWidth={1.8} opacity={0.35} />
      <path d="M7 12.5l3.5 3.5L17 9" pathLength={1} className="draw-tick" />
    </svg>
  );
}

const FILLS = { lime: 'fill-limefill', pale: 'fill-limefill/25', page: 'fill-surface' };

/** A small picture for an empty page. */
export function Drawing({ name }: { name: DrawingName }) {
  return (
    <svg aria-hidden width={120} height={88} viewBox="0 0 120 88" fill="none" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="mx-auto mb-3 block stroke-muted">
      {drawing(name).map(({ d, fill, onLime }) => <path key={d} d={d} className={cn(fill && FILLS[fill], onLime && 'stroke-limeink')} />)}
    </svg>
  );
}
