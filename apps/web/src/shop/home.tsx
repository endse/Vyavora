import Link from 'next/link';
import { greeting, needsYou, type Need, type TodayFigures } from '@vyavora/contracts';
import { CalendarCheck, CalendarX, Camera, ChevronRight, ClipboardList, Eye, EyeOff, HandCoins, IndianRupee, MessageCircleQuestion, MessageCircleX, PackageMinus, QrCode, ReceiptText, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { BillRows, type BillSummary } from './bills';
import { useHiddenAmounts } from './hide';
import { usePaperWaiting } from './paper-bills';
import { Btn, LinkBtn, Loading, Nothing, Page, spot } from './ui';
import { useNews } from './notifications';
import { useCountUp } from './touches';
import { useLoad, useShop } from './use-shop';
import { TourOffer } from './walkthrough';

const NEEDS: Record<Need['id'], { icon: LucideIcon; href: string }> = {
  answers: { icon: MessageCircleQuestion, href: '/answers' },
  paper: { icon: Camera, href: '/paper-bills' },
  collect: { icon: HandCoins, href: '/collect' },
  qr: { icon: QrCode, href: '/payments/requests' },
  day: { icon: CalendarCheck, href: '/day-end' },
  count: { icon: ClipboardList, href: '/stock/count' },
  missed: { icon: CalendarX, href: '/collect' },
  failed: { icon: MessageCircleX, href: '/collect' },
  low: { icon: PackageMinus, href: '/products/low' },
};

export function HomePage() {
  const { session } = useShop();
  const figures = useLoad<TodayFigures>('/commerce/dashboard');
  useNews(figures.reload);
  const bills = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const { hidden, toggle, show } = useHiddenAmounts();
  const paper = usePaperWaiting(figures.data?.kpis.photoBillsToCompleteCount ?? 0);
  const { today, moneyIn, kpis } = figures.data ?? {};
  const needs = needsYou(figures.data ?? { kpis: {} }, paper);

  return (
    <Page
      title={session?.businessName ?? 'Today'}
      actions={
        <Btn onClick={toggle} aria-label={hidden ? 'Show amounts' : 'Hide amounts'}>
          {hidden ? <Eye size={19} /> : <EyeOff size={19} />} <span className="hidden sm:inline">{hidden ? 'Show amounts' : 'Hide amounts'}</span>
        </Btn>
      }
    >
      <p className="-mt-3 mb-4 text-[16px] text-muted">{greeting()}</p>
      <TourOffer />
      {!figures.data ? (
        <div className="mb-5"><Loading error={figures.error} onRetry={figures.reload} /></div>
      ) : (
        (today || moneyIn) && (
          <div {...spot('today')} className="mb-4 grid auto-cols-fr grid-flow-col gap-3 sm:gap-4">
            {today && (
              <Figure href="/bills" label="Sold today" paise={today.totalPaise} show={show}>
                <span>{today.billCount} {today.billCount === 1 ? 'bill' : 'bills'}</span>
                {today.creditPaise > 0 && <span className="text-warning">{show(today.creditPaise)} on credit</span>}
              </Figure>
            )}
            {moneyIn && (
              <Figure href="/day-end" label="Money in" paise={moneyIn.totalPaise} show={show} green>
                <span>Cash {show(moneyIn.cashPaise)}</span>
                <span>UPI and bank {show(moneyIn.bankPaise)}</span>
              </Figure>
            )}
          </div>
        )
      )}

      <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
        {[
          { href: '/bill/new', label: 'New bill', icon: ReceiptText, main: true },
          { href: '/payments/receive', label: 'Receive', name: 'Receive payment', icon: IndianRupee },
          { href: '/paper-bills', label: 'Snap', name: 'Snap paper bills', icon: Camera },
        ].map(({ href, label, name, icon: Icon, main }) => (
          <Link
            key={href}
            href={href}
            aria-label={name}
            className={cn(
              'focus-ring flex h-24 flex-col items-center justify-center gap-1.5 rounded-2xl text-[17px] font-bold sm:h-20 sm:flex-row sm:gap-3 sm:text-[19px]',
              main ? 'bg-limefill text-limeink hover:brightness-105' : 'border border-line bg-surface text-ink hover:bg-surface2',
            )}
          >
            <Icon size={26} className={main ? '' : 'text-lime'} /> {label}
          </Link>
        ))}
      </div>

      {needs.length > 0 && (
        <section aria-labelledby="needs" className="mb-6">
          <h2 id="needs" className="m-0 mb-3 text-[19px] font-semibold">Needs you</h2>
          <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
            {needs.map((need) => {
              const { icon: Icon, href } = NEEDS[need.id];
              return (
                <li key={need.id}>
                  <Link href={need.id === 'day' ? `${href}/${need.date}` : need.id === 'answers' && need.answerId ? `${href}/${need.answerId}` : href} className="focus-ring flex min-h-14 items-center gap-3.5 px-5 py-2.5 text-[16px] font-semibold hover:bg-surface2">
                    <Icon size={21} className="shrink-0 text-warning" /> <span className="flex-1">{need.text}</span> <ChevronRight size={19} className="shrink-0 text-faint" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {kpis && (kpis.receivablesPaise != null || kpis.payablesPaise != null) && (
        <div className="mb-6 grid auto-cols-fr grid-flow-col gap-3 sm:gap-4">
          {kpis.receivablesPaise != null && <Figure small href="/customers" label="Customers owe you" paise={kpis.receivablesPaise} show={show} />}
          {kpis.payablesPaise != null && <Figure small href="/suppliers" label="You owe suppliers" paise={kpis.payablesPaise} show={show} />}
        </div>
      )}

      <div className="mb-3 flex items-center justify-between">
        <h2 className="m-0 text-[19px] font-semibold">Recent bills</h2>
        <LinkBtn href="/bills" look="quiet">All bills</LinkBtn>
      </div>
      {!bills.data ? (
        <Loading error={bills.error} onRetry={bills.reload} />
      ) : bills.data.sales.length === 0 ? (
        <Nothing art="bill">No bills yet. Press New bill to make the first one.</Nothing>
      ) : (
        <BillRows bills={bills.data.sales.slice(0, 6)} show={show} />
      )}
    </Page>
  );
}

function Figure({ href, label, paise, show, green, small, children }: { href: string; label: string; paise: number; show: (paise: number) => string; green?: boolean; small?: boolean; children?: ReactNode }) {
  const { businessId } = useShop();
  const counted = useCountUp(`${businessId} ${label}`, paise);
  return (
    <Link href={href} className="focus-ring block min-w-0 rounded-2xl border border-linesoft bg-surface p-4 hover:bg-surface2 sm:p-5">
      <span className="block text-[15px] text-muted">{label}</span>
      <span className={cn('block break-words font-bold leading-tight tracking-[-0.02em]', small ? 'text-[clamp(16px,5.2vw,19px)] sm:text-[24px]' : 'text-[clamp(17px,5.6vw,22px)] sm:text-[34px]', green && 'text-positive')}>{show(counted)}</span>
      {children && <span className="mt-1 flex flex-col text-[14px] text-muted sm:flex-row sm:gap-4 sm:text-[15px]">{children}</span>}
    </Link>
  );
}
