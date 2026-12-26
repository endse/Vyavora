import { COUNT_MS, countUp } from '@vyavora/contracts';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Vibration } from 'react-native';

/** Nothing moves until the phone has said whether it is set to remove animations. */
let still = true;
export const isStill = (): boolean => still;

export function watchMotion(): () => void {
  const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduce) => {
    still = reduce;
  });
  AccessibilityInfo.isReduceMotionEnabled().then(
    (reduce) => {
      still = reduce;
    },
    () => {},
  );
  return () => sub.remove();
}

/** A light buzz: something was saved, or the + was pressed. */
export const buzz = (): void => Vibration.vibrate(20);

/** Whether a section's screen is the one in view. Sections stay loaded behind the others. */
export const InViewContext = createContext(true);

/** The amount last shown for each total, so opening the shop again does not count again. */
const lastShown = new Map<string, number>();

/** Counts from the amount seen before to this one, then stays on it. Waits while the screen is behind another. */
export function useCountUp(key: string, paise: number): number {
  const inView = useContext(InViewContext);
  const [shown, setShown] = useState(() => (still ? paise : (lastShown.get(key) ?? 0)));
  const now = useRef(shown);
  useEffect(() => {
    if (!inView) return;
    const from = now.current;
    const show = (value: number) => {
      now.current = value;
      setShown(value);
    };
    lastShown.set(key, paise);
    if (from === paise || still) {
      show(paise);
      return;
    }
    const start = Date.now();
    let frame = requestAnimationFrame(function step() {
      const part = (Date.now() - start) / COUNT_MS;
      show(countUp(from, paise, part));
      if (part < 1) frame = requestAnimationFrame(step);
    });
    // Whatever happens to the frames, the amount must end up right.
    const end = setTimeout(() => show(paise), COUNT_MS + 200);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(end);
    };
  }, [key, paise, inView]);
  return shown;
}
