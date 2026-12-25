import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, CalendarCheck, Camera, Home, Landmark, LayoutGrid, Menu, Package, Plus, ReceiptText, Settings, ShoppingCart, Sparkles, Truck, Users, WalletCards, Warehouse, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Logo, Toasts } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useFailedUploads } from './uploads';
import { useShop } from './use-shop';

const PLACES = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/bills', label: 'Bills', icon: ReceiptText },
  { href: '/paper-bills', label: 'Paper bills', icon: Camera },
  { href: '/customers', label: 'Customers', icon: Users },
  { href: '/purchases', label: 'Purchases', icon: ShoppingCart },
  { href: '/suppliers', label: 'Suppliers', icon: Truck },
  { href: '/products', label: 'Products', icon: Package },
  { href: '/stock', label: 'Stock', icon: Warehouse },
  { href: '/expenses', label: 'Expenses', icon: WalletCards },
  { href: '/money', label: 'Cash and bank', icon: Landmark },
  { href: '/day-end', label: 'Day end', icon: CalendarCheck },
  { href: '/reports', label: 'Reports', icon: BarChart3 },
  { href: '/workspace', label: 'Assistant', icon: Sparkles },
  { href: '/more', label: 'More', icon: LayoutGrid },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function ShopLayout({ children, offline }: { children: ReactNode; offline: boolean }) {
  const pathname = usePathname();
  const { session } = useShop();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  // The bill's own page says this itself.
  const unsent = useFailedUploads()
    .map((u) => (u.to === 'SALE' ? `/bills/${u.owner}` : '/paper-bills'))
    .find((href) => !pathname.startsWith(href));

  const menu = (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
      <Link
        href="/bill/new"
        className="focus-ring mb-3 flex h-13 items-center justify-center gap-2 rounded-xl bg-lime text-[17px] font-semibold text-limeink hover:brightness-110"
      >
        <Plus size={21} /> New bill
      </Link>
      {PLACES.map(({ href, label, icon: Icon }) => {
        const here = href === '/' ? pathname === '/' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={here ? 'page' : undefined}
            className={cn(
              'focus-ring flex h-11 items-center gap-3 rounded-xl px-3.5 text-[16px]',
              here ? 'bg-lime/12 font-semibold text-lime' : 'font-medium text-muted hover:bg-surface2 hover:text-ink',
            )}
          >
            <Icon size={20} /> {label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-[236px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-linesoft bg-surface lg:flex">
        <div className="border-b border-linesoft px-5 py-4">
          <Logo />
          <p className="m-0 mt-2 truncate text-[14px] text-muted">{session?.businessName}</p>
        </div>
        {menu}
      </aside>
      <header className="sticky top-0 z-30 flex h-15 items-center justify-between border-b border-linesoft bg-surface px-4 lg:hidden">
        <span className="truncate text-[17px] font-semibold">{session?.businessName}</span>
        <button type="button" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="focus-ring flex h-11 w-11 items-center justify-center rounded-xl">
          {open ? <X size={23} /> : <Menu size={23} />}
        </button>
      </header>
      {open && <div className="fixed inset-x-0 bottom-0 top-15 z-30 flex bg-surface lg:hidden">{menu}</div>}
      {offline && (
        <p role="status" className="m-0 border-b border-warning/40 bg-warning/10 px-5 py-2.5 text-[15px] text-warning">
          The server is not answering. Nothing can be saved until it is back.
        </p>
      )}
      {unsent && (
        <p role="status" className="m-0 border-b border-warning/40 bg-warning/10 px-5 py-2.5 text-[15px] text-warning">
          Some photos were not sent. Keep this page open and <Link href={unsent} className="font-semibold underline">open their page</Link> to try again.
        </p>
      )}
      {children}
      <Toasts />
    </div>
  );
}
