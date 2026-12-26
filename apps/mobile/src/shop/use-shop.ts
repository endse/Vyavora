import type { GuideId, HelpPlace } from '@vyavora/contracts';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { MobileApiError, shopPage, shopRequest, type MobileSession } from '../api/mobile-store';
import type { PushState } from '../native/push';
import type { PurchaseSource } from './drafts';
import type { List } from './navigation';

/** The screens that open over the tabs. */
export type Route =
  | { name: 'new-bill' }
  | { name: 'bill'; id: string; justSaved?: boolean }
  | { name: 'paper-bills' }
  | { name: 'paper-bill'; id: string }
  | { name: 'party'; kind: 'customer' | 'supplier'; id: string | 'new' }
  | { name: 'statement'; kind: 'customer' | 'supplier'; id: string }
  | { name: 'suppliers' }
  | { name: 'product'; id: string | 'new' }
  | { name: 'running-low' }
  | { name: 'search' }
  | { name: 'settings' }
  | { name: 'business-card' }
  /** One guide, the guides of one screen, or all of them. */
  | { name: 'help'; guide?: GuideId; place?: HelpPlace }
  | { name: 'sale-return'; id: string }
  | { name: 'payment'; kind: 'customer' | 'supplier'; partyId?: string }
  | { name: 'qr-payments' }
  | { name: 'qr-payment'; id: string }
  /** The money for this QR came: the usual form, filled in. */
  | { name: 'qr-arrived'; id: string }
  | { name: 'answers' }
  /** What one customer said, to check. A notification opens this. */
  | { name: 'answer'; id: string }
  | { name: 'answer-arrived'; id: string }
  | { name: 'notifications' }
  | { name: 'purchases' }
  | ({ name: 'new-purchase' } & PurchaseSource)
  | { name: 'purchase'; id: string }
  | { name: 'purchase-return'; id: string }
  | { name: 'order'; id: string }
  | { name: 'stock' }
  | { name: 'counts' }
  | { name: 'count'; id: string }
  | { name: 'expenses' }
  | { name: 'new-expense' }
  | { name: 'money' }
  | { name: 'move-money' }
  | { name: 'opening' }
  | { name: 'day-end'; date?: string }
  | { name: 'reports' }
  | { name: 'report'; show: 'profit' | 'dues' | 'stock' | 'balance' | 'gst' }
  | { name: 'earlier'; show: 'insights' | 'approvals' | 'assistant' | 'accounting' | 'tests' };
/** The four sections. They never move. */
export type Tab = 'today' | 'sell' | 'stock' | 'books';

export interface CallOptions {
  method?: string;
  body?: unknown;
  idempotencyKey?: string;
}

export interface Shop {
  apiBaseUrl: string;
  session: MobileSession;
  go: (route: Route) => void;
  /** Opens a screen in place of this one, so going back does not return here. */
  replace: (route: Route) => void;
  back: () => void;
  goTab: (tab: Tab) => void;
  goList: (list: List) => void;
  /** A short word that something was saved. A problem shows without the tick. */
  toast: (text: string, problem?: boolean) => void;
  /** Goes up when something was saved; every open list then loads again. */
  version: number;
  changed: () => void;
  /** Whether notifications show on this phone. Null until that is known. */
  push: PushState | null;
}

export const ShopContext = createContext<Shop | null>(null);

/** Set around a section's own screens, so their header shows the shop and the section's lists. */
export const SectionContext = createContext<{ lists: ReadonlyArray<{ id: List; label: string }>; open: List | null } | null>(null);

/** Which screen this is, for the ? in its header. Null shows none. */
export const HelpContext = createContext<HelpPlace | null>(null);

/** Starts and ends a walkthrough on the real screens. */
export interface Walks {
  start: (id: GuideId) => void;
  /** Ends it, for a save that stays on its screen. */
  stop: () => void;
  /** Whether Today still offers the tour. */
  offered: boolean;
  answer: () => void;
}
export const WalkContext = createContext<Walks>({ start: () => {}, stop: () => {}, offered: false, answer: () => {} });
export const useWalk = (): Walks => useContext(WalkContext);

export function useShop() {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error('useShop needs the shop screens around it');
  const { apiBaseUrl } = shop;
  const api = useCallback(
    <T,>(path: string, options?: CallOptions): Promise<T> => shopRequest<T>(apiBaseUrl, path, options),
    [apiBaseUrl],
  );
  const page = useCallback(<T,>(path: string) => shopPage<T>(apiBaseUrl, path), [apiBaseUrl]);
  return { ...shop, api, page, businessId: shop.session.businessId };
}

/** Loads one screen's data. Shows the old data while a reload runs. */
export function useLoad<T>(path: string | null) {
  const { api, businessId, version } = useShop();
  const [state, setState] = useState<{ for: string; data: T | null; error: string }>({ for: '', data: null, error: '' });
  const [round, setRound] = useState(0);
  const want = `${businessId}${path}`;

  useEffect(() => {
    if (!path) return;
    let current = true;
    api<T>(path)
      .then((data) => current && setState({ for: want, data, error: '' }))
      .catch((e: unknown) => {
        if (current) setState((s) => ({ for: want, data: s.for === want ? s.data : null, error: errorText(e) }));
      });
    return () => {
      current = false;
    };
  }, [api, path, want, version, round]);

  const fresh = state.for === want;
  return {
    data: fresh ? state.data : null,
    error: fresh ? state.error : '',
    reload: useCallback(() => setRound((n) => n + 1), []),
  };
}

export function errorText(e: unknown): string {
  if (e instanceof MobileApiError && e.status >= 500) return 'The server had a problem. Please try again.';
  return e instanceof Error ? e.message : String(e);
}

/** Whether the on-screen keyboard is up. */
export function useKeyboard(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setUp(true));
    const gone = Keyboard.addListener('keyboardDidHide', () => setUp(false));
    return () => {
      shown.remove();
      gone.remove();
    };
  }, []);
  return up;
}
