import { HIDDEN_AMOUNT, formatPaiseToInr } from '@vyavora/contracts';
import { useState } from 'react';

const KEY = 'vyavora_hide_amounts';
const saved = () => {
  try {
    return window.localStorage.getItem(KEY) === 'yes';
  } catch {
    return false;
  }
};

/** Whether this browser hides the amounts on Today. They stay hidden until the eye is pressed again. */
export function useHiddenAmounts() {
  const [hidden, setHidden] = useState(saved);
  const toggle = () => {
    setHidden(!hidden);
    try {
      window.localStorage.setItem(KEY, hidden ? 'no' : 'yes');
    } catch {
      // Private browsing: it lasts as long as the page.
    }
  };
  return { hidden, toggle, show: (paise: number) => (hidden ? HIDDEN_AMOUNT : formatPaiseToInr(paise)) };
}
