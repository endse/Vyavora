import type { BillPaper } from '@vyavora/contracts';
import * as SecureStore from 'expo-secure-store';
import type { Look } from '../theme';

/** Choices kept on this phone. Read at once, so the app never opens in the wrong look. */
const read = (key: string): string | null => {
  try {
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => void SecureStore.setItemAsync(key, value).catch(() => {});

export const savedLook = (): Look => (read('vyavora.look') === 'dark' ? 'dark' : 'light');
export const keepLook = (look: Look) => write('vyavora.look', look);
/** Whether amounts on Today are hidden. They stay hidden until the eye is tapped again. */
export const savedHidden = (): boolean => read('vyavora.hideAmounts') === 'yes';
export const keepHidden = (hidden: boolean) => write('vyavora.hideAmounts', hidden ? 'yes' : 'no');
/** Whether the app asks for the phone's own lock. */
export const savedLock = (): boolean => read('vyavora.appLock') === 'yes';
export const keepLock = (on: boolean) => write('vyavora.appLock', on ? 'yes' : 'no');
/** Whether the tour offered on Today was answered. It is offered once. */
export const savedTour = (): boolean => read('vyavora.tour') === 'answered';
export const keepTour = () => write('vyavora.tour', 'answered');
export const savedPaper = (): BillPaper => (read('vyavora.paper') === 'A5' ? 'A5' : 'A4');
export const keepPaper = (paper: BillPaper) => write('vyavora.paper', paper);

let lastPush = read('vyavora.lastPush');
/** The notification tapped last, so one tap opens its page once. */
export const handledPush = (): string | null => lastPush;
export const keepHandledPush = (id: string) => {
  lastPush = id;
  write('vyavora.lastPush', id);
};
