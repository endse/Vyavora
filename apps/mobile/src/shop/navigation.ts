import type { Route, Tab } from './use-shop';

/** Where the person is: a tab, and the screens opened over it. */
export interface Place {
  tab: Tab;
  stack: Array<{ key: number; route: Route }>;
  nextKey: number;
}

export const START: Place = { tab: 'home', stack: [], nextKey: 1 };

export function openRoute(place: Place, route: Route): Place {
  const top = place.stack.at(-1);
  // A double tap must not open the same screen twice.
  if (top && JSON.stringify(top.route) === JSON.stringify(route)) return place;
  return { ...place, stack: [...place.stack, { key: place.nextKey, route }], nextKey: place.nextKey + 1 };
}

/** Opens a screen in place of the top one. */
export const swapTop = (place: Place, route: Route): Place => openRoute({ ...place, stack: place.stack.slice(0, -1) }, route);

/** One step back: the top screen, then the home tab. Null when there is nowhere left, so the app closes. */
export function closeTop(place: Place): Place | null {
  if (place.stack.length > 0) return { ...place, stack: place.stack.slice(0, -1) };
  return place.tab === 'home' ? null : { ...place, tab: 'home' };
}
