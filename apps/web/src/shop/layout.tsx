import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Camera, ChevronRight, CircleHelp, IndianRupee, Plus, ReceiptText, Search, ShoppingCart, WalletCards } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { HELP_WORDS } from '@vyavora/contracts';
import { Logo, Toasts } from '@/components/ui';
import { cn } from '@/lib/utils';
import { BellLink } from './notifications';
import { QuickSearch, useSearchKey } from './search';
import { SECTIONS, isUnder, sectionOf } from './sections';
import { spot } from './ui';
import { useFailedUploads } from './uploads';
import { useShop } from './use-shop';

const JOBS = [
  { href: '/bill/new', label: 'New bill', icon: ReceiptText },
  { href: '/paper-bills', label: 'Add paper bills', icon: Camera },
  { href: '/payments/receive', label: 'Receive payment', icon: IndianRupee },
  { href: '/purchases/new', label: 'Add purchase', icon: ShoppingCart },
  { href: '/expenses/new', label: 'Add expense', icon: WalletCards },
];

/** The + button and the jobs done many times a day. */
function AddMenu({ buttonClass, listClass, children }: { buttonClass: string; listClass: string; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button ref={button} type="button" aria-label="Add" {...spot('add')} aria-expanded={open} onClick={() => setOpen(!open)} className={cn('springy focus-ring flex items-center justify-center gap-2 bg-limefill font-semibold text-limeink hover:brightness-105', buttonClass)}>
        {children}
      </button>
      {open && (
        <ul aria-label="Add" {...spot('add')} className={cn('pop-in absolute z-40 m-0 w-[260px] list-none rounded-2xl border border-line bg-surface p-2 shadow-[var(--shadow)]', listClass)}>
          {JOBS.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link href={href} onClick={() => setOpen(false)} className="focus-ring flex h-12 items-center gap-3.5 rounded-xl px-3.5 text-[16px] font-medium text-ink hover:bg-surface2">
                <Icon size={20} className="text-lime" /> {label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ShopLayout({ children, offline }: { children: ReactNode; offline: boolean }) {
  const pathname = usePathname();
  const { session } = useShop();
  const section = sectionOf(pathname);
  const pages = useRef<HTMLElement>(null);
  // Brings the open page's link into view when it is past the edge of a narrow screen.
  useEffect(() => {
    const row = pages.current;
    const here = row?.querySelector('[aria-current]');
    if (!row || !here) return;
    const past = here.getBoundingClientRect().right + 16 - row.getBoundingClientRect().right;
    if (past > 0) row.scrollLeft += past;
  }, [pathname]);
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  const closeSearch = useCallback(() => setSearching(false), []);
  useSearchKey(openSearch);
  // The bill's own page says this itself.
  const unsent = useFailedUploads()
    .map((u) => (u.to === 'SALE' ? `/bills/${u.owner}` : '/paper-bills'))
    .find((href) => !pathname.startsWith(href));

  const shopName = session?.businessName ?? '';
  const shopLink = (
    <Link href="/settings" aria-label={`${shopName}: settings and shops`} className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 hover:bg-surface2">
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-limefill text-[17px] font-extrabold text-limeink">
        {(Array.from(shopName.trim())[0] ?? 'V').toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 truncate text-[16px] font-semibold text-ink">{shopName}</span>
      <ChevronRight size={18} className="shrink-0 text-faint" />
    </Link>
  );

  return (
    <div className="min-h-screen pb-20 lg:pb-0 lg:pl-[236px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-linesoft bg-surface lg:flex">
        <div className="px-5 py-5"><Logo /></div>
        <div className="px-3 pb-4">
          <AddMenu buttonClass="h-13 w-full rounded-2xl text-[17px]" listClass="left-0 top-full mt-2 origin-top"><Plus size={21} /> Add</AddMenu>
          <button type="button" {...spot('search')} onClick={openSearch} className="focus-ring mt-2.5 flex h-12 w-full items-center gap-3 rounded-2xl border border-line px-4 text-[16px] text-muted hover:bg-surface2 hover:text-ink">
            <Search size={19} /> Search <kbd aria-hidden className="ml-auto font-sans text-[13px] text-faint">Ctrl K</kbd>
          </button>
          <BellLink label className="focus-ring mt-2.5 flex h-12 w-full items-center gap-3 rounded-2xl px-4 text-[16px] font-medium text-muted hover:bg-surface2 hover:text-ink" />
        </div>
        <nav aria-label="Main" className="flex-1 px-3">
          <div {...spot('sections')} className="flex flex-col gap-1.5">
          {SECTIONS.map((s) => {
            const here = s === section;
            return (
              <Link
                key={s.label}
                href={s.pages[0]!.href}
                aria-current={here ? 'true' : undefined}
                className={cn(
                  'focus-ring flex h-13 items-center gap-3.5 rounded-2xl px-4 text-[17px]',
                  here ? 'bg-limefill/25 font-semibold text-lime' : 'font-medium text-muted hover:bg-surface2 hover:text-ink',
                )}
              >
                <s.icon size={22} /> {s.label}
              </Link>
            );
          })}
          </div>
        </nav>
        <div className="px-3 pb-3">
          <Link href="/help" aria-current={isUnder(pathname, '/help') ? 'page' : undefined} className={cn('focus-ring flex h-12 items-center gap-3.5 rounded-2xl px-4 text-[16px] font-medium hover:bg-surface2 hover:text-ink', isUnder(pathname, '/help') ? 'text-lime' : 'text-muted')}>
            <CircleHelp size={21} /> {HELP_WORDS.title}
          </Link>
        </div>
        <div className="border-t border-linesoft p-3">{shopLink}</div>
      </aside>
      <header className="flex items-center border-b border-linesoft bg-surface px-2 py-1 lg:hidden">
        {shopLink}
        <BellLink className="focus-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-surface2" />
        <button type="button" aria-label="Search" {...spot('search')} onClick={openSearch} className="focus-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-surface2"><Search size={22} /></button>
      </header>
      {section && section.pages.length > 1 && (
        <nav ref={pages} aria-label={section.label} className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-4 sm:px-8">
          {section.pages.map(({ href, label }) => {
            const here = isUnder(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={here ? 'page' : undefined}
                className={cn('focus-ring flex h-11 shrink-0 items-center rounded-full px-4 text-[15px] font-semibold', here ? 'bg-ink text-canvas' : 'bg-surface2 text-muted hover:text-ink')}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      )}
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
      <nav aria-label="Sections" {...spot('sections')} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-line bg-surface py-1.5 lg:hidden">
        {SECTIONS.slice(0, 2).map((s) => <BottomLink key={s.label} section={s} here={s === section} />)}
        <div className="flex justify-center">
          <AddMenu buttonClass="h-14 w-14 rounded-[20px]" listClass="bottom-full left-1/2 mb-3 origin-bottom -translate-x-1/2"><Plus size={28} /></AddMenu>
        </div>
        {SECTIONS.slice(2).map((s) => <BottomLink key={s.label} section={s} here={s === section} />)}
      </nav>
      {searching && <QuickSearch onClose={closeSearch} />}
      <Toasts />
    </div>
  );
}

function BottomLink({ section, here }: { section: (typeof SECTIONS)[number]; here: boolean }) {
  return (
    <Link href={section.pages[0]!.href} aria-current={here ? 'true' : undefined} className={cn('focus-ring flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[13px]', here ? 'font-bold text-lime' : 'font-medium text-muted')}>
      <section.icon size={23} /> {section.label}
    </Link>
  );
}
