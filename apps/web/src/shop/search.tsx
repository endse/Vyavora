import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ClipboardList, CornerDownLeft, Package, ReceiptText, Truck, UserRound, type LucideIcon } from 'lucide-react';
import { quickSearch, shopItems, type QuickFound, type QuickPage, type ShopProduct } from '@vyavora/contracts';
import { useEffect, useId, useMemo, useState } from 'react';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { BillSummary } from './bills';
import type { Party } from './parties';
import { Btn, Notice, SearchBox } from './ui';
import { useLoad } from './use-shop';

const PAGES: Record<QuickPage, string> = {
  'new-bill': '/bill/new', receive: '/payments/receive', collect: '/collect', 'qr-payments': '/payments/requests', answers: '/answers', 'new-purchase': '/purchases/new', 'new-expense': '/expenses/new',
  'day-end': '/day-end', pay: '/payments/pay', 'new-customer': '/customers/new', 'new-supplier': '/suppliers/new', 'new-item': '/products/new',
  bills: '/bills', 'paper-bills': '/paper-bills', customers: '/customers', products: '/products', 'running-low': '/products/low',
  stock: '/stock', count: '/stock/count', purchases: '/purchases', suppliers: '/suppliers', expenses: '/expenses', money: '/money',
  reports: '/reports', opening: '/opening', accounts: '/accounts', 'business-card': '/business-card', settings: '/settings',
};
const KINDS: Record<QuickFound['kind'], { icon: LucideIcon; href: (id: string) => string }> = {
  customer: { icon: UserRound, href: (id) => `/customers/${id}` },
  supplier: { icon: Truck, href: (id) => `/suppliers/${id}` },
  item: { icon: Package, href: (id) => `/products/${id}` },
  bill: { icon: ReceiptText, href: (id) => `/bills/${id}` },
  page: { icon: ClipboardList, href: (id) => PAGES[id as QuickPage] },
};
const addressOf = (found: QuickFound) => KINDS[found.kind].href(found.id);

/** Ctrl+K, or Cmd+K on a Mac, from anywhere except another open window. */
export function useSearchKey(open: () => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      if (!document.querySelector('[role="dialog"]')) open();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);
}

/** Finds a customer, supplier, item, bill or page. Its lists load when it opens. */
export function QuickSearch({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const customers = useLoad<{ customers: Party[] }>('/commerce/customers');
  const suppliers = useLoad<{ suppliers: Party[] }>('/commerce/suppliers');
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const bills = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const loads = [customers, suppliers, products, bills];
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const groups = useMemo(
    () => quickSearch({ customers: customers.data?.customers ?? [], suppliers: suppliers.data?.suppliers ?? [], items, bills: bills.data?.sales ?? [] }, query),
    [customers.data, suppliers.data, items, bills.data, query],
  );
  const all = groups.flatMap((g) => g.found);
  const chosen = Math.min(at, all.length - 1);
  const optionId = (i: number) => `${listId}-${i}`;
  useEffect(() => {
    // In braces: new browsers return a promise here, which React would take for a clean-up.
    document.getElementById(`${listId}-${chosen}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [listId, chosen]);

  const failed = loads.filter((l) => l.error);
  const loading = loads.some((l) => !l.data && !l.error);
  return (
    <Modal open onClose={onClose} title="Search" width="max-w-xl">
      <div className="min-h-[60vh] p-4 sm:min-h-[420px]">
        <SearchBox
          label="Customer, supplier, item, bill or page"
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={chosen >= 0 ? optionId(chosen) : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || all.length === 0) return;
            if (e.key === 'ArrowDown') setAt((chosen + 1) % all.length);
            else if (e.key === 'ArrowUp') setAt((chosen - 1 + all.length) % all.length);
            else if (e.key === 'Enter') {
              onClose();
              router.push(addressOf(all[chosen]!));
            } else return;
            e.preventDefault();
          }}
        />
        {failed.length > 0 && (
          <Notice look="problem" className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <span>Some of the shop could not be loaded, so something may be missing here.</span>
            <Btn onClick={() => failed.forEach((l) => l.reload())}>Try again</Btn>
          </Notice>
        )}
        <div id={listId} role="listbox" aria-label="Found" className="mt-3">
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="mb-3">
              <p aria-hidden className="m-0 px-3 py-1 text-[14px] font-semibold text-muted">{group.label}</p>
              {group.found.map((found) => {
                const i = all.indexOf(found);
                const { icon: Icon } = KINDS[found.kind];
                return (
                  <Link
                    key={`${found.kind}${found.id}`}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === chosen}
                    tabIndex={-1}
                    href={addressOf(found)}
                    onClick={onClose}
                    onMouseMove={() => i !== at && setAt(i)}
                    className={cn('flex min-h-12 items-center gap-3.5 rounded-xl px-3 py-2 text-ink', i === chosen && 'bg-surface2')}
                  >
                    <Icon size={20} className="shrink-0 text-lime" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-medium">{found.title}</span>
                      {found.sub && <span className="block truncate text-[14px] text-muted">{found.sub}</span>}
                    </span>
                    {i === chosen && <CornerDownLeft size={17} className="shrink-0 text-faint" />}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
        {all.length === 0 && <p role="status" className="m-0 px-3 py-6 text-center text-[15px] text-muted">{loading ? 'Loading…' : 'Nothing matches. Try part of a name, a phone number, a customer number or a bill number.'}</p>}
      </div>
    </Modal>
  );
}
