import type { HelpPlace } from '@vyavora/contracts';

/** Which screen an address is, for its help. Help itself has none. */
export function helpPlaceOf(pathname: string): HelpPlace | null {
  const [, place = '', id, sub] = pathname.split('/');
  switch (place) {
    case 'help':
      return null;
    case 'bill':
      return 'new-bill';
    case 'bills':
      return !id ? 'bills' : sub === 'return' ? 'sale-return' : 'bill';
    case 'paper-bills':
      return id ? 'paper-bill' : 'paper-bills';
    case 'customers':
      return !id ? 'customers' : id === 'new' ? 'new-customer' : 'customer';
    case 'suppliers':
      return !id ? 'suppliers' : id === 'new' ? 'new-supplier' : 'supplier';
    case 'purchases':
      if (!id) return 'purchases';
      if (id === 'new') return sub === 'goods' || sub === 'po-goods' ? 'new-goods' : sub === 'order' ? 'new-order' : 'new-purchase';
      if (id === 'order') return 'order';
      return sub === 'return' ? 'purchase-return' : 'purchase';
    case 'payments':
      return id === 'pay' ? 'pay' : 'receive';
    case 'stock':
      return id === 'count' ? 'count' : 'stock';
    case 'products':
      return !id ? 'products' : id === 'new' ? 'new-item' : id === 'low' ? 'running-low' : id === 'import' ? 'import' : 'item';
    case 'expenses':
      return id === 'new' ? 'new-expense' : 'expenses';
    case 'money':
      return id === 'move' ? 'move-money' : 'money';
    case 'opening':
    case 'day-end':
    case 'reports':
    case 'accounts':
    case 'settings':
      return place;
    default:
      return 'today';
  }
}
