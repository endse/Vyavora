import type { Route, Tab } from './use-shop';

/** The lists inside a section, in the order they are shown. The first one opens first. */
export const LISTS = {
  sell: [
    { id: 'bills', label: 'Bills' },
    { id: 'paper-bills', label: 'Paper bills' },
    { id: 'customers', label: 'Customers' },
    { id: 'collect', label: 'Collect dues' },
  ],
  stock: [
    { id: 'products', label: 'Products' },
    { id: 'stock-now', label: 'Stock' },
    { id: 'purchases', label: 'Purchases' },
    { id: 'suppliers', label: 'Suppliers' },
  ],
} as const;
export type List = (typeof LISTS)[keyof typeof LISTS][number]['id'];
/** What fills the screen under the opened screens. */
export type View = 'today' | List | 'books';

/** Where the person is: a tab, and the screens opened over it. */
export interface Place {
  tab: Tab;
  /** The list last used in each section. */
  lists: { sell: List; stock: List };
  stack: Array<{ key: number; route: Route }>;
  nextKey: number;
}

export const START: Place = { tab: 'today', lists: { sell: 'bills', stock: 'products' }, stack: [], nextKey: 1 };

export const viewOf = ({ tab, lists }: Place): View => (tab === 'sell' || tab === 'stock' ? lists[tab] : tab);

/** Opens a section where it was left. */
export const openTab = (place: Place, tab: Tab): Place => ({ ...place, tab, stack: [] });

/** Opens one list, in whichever section it lives. */
export function openList(place: Place, list: List): Place {
  const tab = LISTS.sell.some((l) => l.id === list) ? 'sell' : 'stock';
  return { ...place, tab, lists: { ...place.lists, [tab]: list }, stack: [] };
}

export function openRoute(place: Place, route: Route): Place {
  const top = place.stack.at(-1);
  // A double tap must not open the same screen twice.
  if (top && JSON.stringify(top.route) === JSON.stringify(route)) return place;
  return { ...place, stack: [...place.stack, { key: place.nextKey, route }], nextKey: place.nextKey + 1 };
}

/** Opens a screen in place of the top one. */
export const swapTop = (place: Place, route: Route): Place => openRoute({ ...place, stack: place.stack.slice(0, -1) }, route);

/** One step back: the top screen, then Today. Null when there is nowhere left, so the app closes. */
export function closeTop(place: Place): Place | null {
  if (place.stack.length > 0) return { ...place, stack: place.stack.slice(0, -1) };
  return place.tab === 'today' ? null : { ...place, tab: 'today' };
}
