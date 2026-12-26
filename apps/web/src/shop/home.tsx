import Link from 'next/link';
import { CalendarCheck, IndianRupee, Package, Plus, ShoppingCart, UserPlus, WalletCards } from 'lucide-react';
import { BillRows, type BillSummary } from './bills';
import { PaperWaitingRow } from './paper-bills';
import { Card, LinkBtn, Loading, Nothing, Page, money } from './ui';
import { useLoad, useShop } from './use-shop';

interface Dashboard {
  kpis: { receivablesPaise?: number; payablesPaise?: number; photoBillsToCompleteCount?: number };
  today?: { billCount: number; totalPaise: number; cashPaise: number; upiPaise: number; cardPaise: number; bankPaise: number; creditPaise: number };
}

export function HomePage() {
  const { session } = useShop();
  const figures = useLoad<Dashboard>('/commerce/dashboard');
  const bills = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const today = figures.data?.today;

  return (
    <Page title={session?.businessName ?? 'Home'}>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/bill/new"
          className="focus-ring flex h-20 items-center justify-center gap-3 rounded-2xl bg-limefill text-[22px] font-bold text-limeink hover:brightness-110 sm:col-span-2 lg:col-span-3"
        >
          <Plus size={28} /> New bill
        </Link>
        {[
          { href: '/payments/receive', label: 'Receive payment', icon: IndianRupee },
          { href: '/purchases/new', label: 'Add purchase', icon: ShoppingCart },
          { href: '/expenses/new', label: 'Add expense', icon: WalletCards },
          { href: '/customers/new', label: 'Add customer', icon: UserPlus },
          { href: '/products/new', label: 'Add item', icon: Package },
          { href: '/day-end', label: 'Close the day', icon: CalendarCheck },
        ].map(({ href, label, icon: Icon }) => (
          <LinkBtn key={href} href={href} big>
            <Icon size={21} className="text-lime" /> {label}
          </LinkBtn>
        ))}
      </div>

      <PaperWaitingRow onServer={figures.data?.kpis.photoBillsToCompleteCount ?? 0} />
      {!figures.data ? (
        <Loading error={figures.error} onRetry={figures.reload} />
      ) : (
        <div className="mb-6 grid gap-4 md:grid-cols-[2fr_1fr]">
          {today && (
            <Card title="Today">
              <p className="m-0 text-[34px] font-bold leading-tight tracking-[-0.02em]">{money(today.totalPaise)}</p>
              <p className="m-0 mb-4 text-[15px] text-muted">
                {today.billCount} {today.billCount === 1 ? 'bill' : 'bills'}
              </p>
              <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">
                {[
                  ['Cash', today.cashPaise],
                  ['UPI', today.upiPaise],
                  ['On credit', today.creditPaise],
                  // Only old bills were paid by card.
                  ['Card or bank', today.cardPaise + today.bankPaise],
                ].filter(([label, paise]) => label !== 'Card or bank' || paise !== 0).map(([label, paise]) => (
                  <div key={label} className="rounded-xl bg-surface2 px-3.5 py-2.5">
                    <dt className="text-[14px] text-muted">{label}</dt>
                    <dd className="m-0 text-[17px] font-semibold">{money(paise as number)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          <Card title="Dues">
            <Link href="/customers" className="focus-ring block rounded-xl py-1.5 hover:bg-surface2">
              <span className="block text-[14px] text-muted">Customers owe you</span>
              <span className="text-[22px] font-bold">{money(figures.data.kpis.receivablesPaise ?? 0)}</span>
            </Link>
            <Link href="/suppliers" className="focus-ring mt-2 block rounded-xl py-1.5 hover:bg-surface2">
              <span className="block text-[14px] text-muted">You owe suppliers</span>
              <span className="text-[22px] font-bold">{money(figures.data.kpis.payablesPaise ?? 0)}</span>
            </Link>
          </Card>
        </div>
      )}

      <div className="mb-3 flex items-center justify-between">
        <h2 className="m-0 text-[19px] font-semibold">Recent bills</h2>
        <LinkBtn href="/bills" look="quiet">All bills</LinkBtn>
      </div>
      {!bills.data ? (
        <Loading error={bills.error} onRetry={bills.reload} />
      ) : bills.data.sales.length === 0 ? (
        <Nothing>No bills yet. Press New bill to make the first one.</Nothing>
      ) : (
        <BillRows bills={bills.data.sales.slice(0, 6)} />
      )}
    </Page>
  );
}
