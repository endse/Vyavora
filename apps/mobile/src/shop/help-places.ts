import type { HelpPlace } from '@vyavora/contracts';
import type { View } from './navigation';
import type { Route } from './use-shop';

/** Which screen each section view is, for its help. */
export const VIEW_HELP: Record<View, HelpPlace> = {
  today: 'today', bills: 'bills', 'paper-bills': 'paper-bills', customers: 'customers', collect: 'collect', products: 'products',
  'stock-now': 'stock', purchases: 'purchases', suppliers: 'suppliers', books: 'books',
};

/** Which screen an opened route is, for its help. Help itself and the older screens have none. */
export function helpPlaceOf(route: Route): HelpPlace | null {
  switch (route.name) {
    case 'help': return null;
    case 'earlier': return route.show === 'accounting' ? 'accounts' : null;
    case 'party': return route.id === 'new' ? `new-${route.kind}` : route.kind;
    case 'product': return route.id === 'new' ? 'new-item' : 'item';
    case 'payment': return route.kind === 'customer' ? 'receive' : 'pay';
    case 'qr-payment': return 'qr-payments';
    case 'answer': return 'answers';
    // Money that came is entered on the same form as any payment.
    case 'qr-arrived':
    case 'answer-arrived': return 'receive';
    case 'new-purchase': return route.kind === 'GOODS' ? 'new-goods' : route.kind === 'ORDER' ? 'new-order' : 'new-purchase';
    case 'counts': return 'count';
    case 'report': return 'reports';
    default: return route.name;
  }
}
