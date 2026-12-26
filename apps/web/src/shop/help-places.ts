import type { HelpPlace } from '@vyavora/contracts';

/** Which screen an address is, for its help. Help itself has none. */
export function helpPlaceOf(pathname: string): HelpPlace | null {
  const [, place = '', id, sub, subId] = pathname.split('/');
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
      return !id ? 'customers' : id === 'new' ? 'new-customer' : sub === 'statement' ? 'statement' : 'customer';
    case 'suppliers':
      return !id ? 'suppliers' : id === 'new' ? 'new-supplier' : sub === 'statement' ? 'statement' : 'supplier';
    case 'purchases':
      if (!id) return 'purchases';
      if (id === 'new') return sub === 'goods' || sub === 'po-goods' ? 'new-goods' : sub === 'order' ? 'new-order' : 'new-purchase';
      if (id === 'order') return 'order';
      return sub === 'return' ? 'purchase-return' : 'purchase';
    case 'payments':
      return id === 'pay' ? 'pay' : id === 'requests' && subId !== 'arrived' ? 'qr-payments' : 'receive';
    case 'answers':
      return sub === 'arrived' ? 'receive' : 'answers';
    case 'stock':
      return id === 'count' ? 'count' : 'stock';
    case 'products':
      return !id ? 'products' : id === 'new' ? 'new-item' : id === 'low' ? 'running-low' : id === 'import' ? 'import' : 'item';
    case 'expenses':
      return id === 'new' ? 'new-expense' : 'expenses';
    case 'money':
      return id === 'move' ? 'move-money' : 'money';
    case 'collect':
    case 'notifications':
    case 'business-card':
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
