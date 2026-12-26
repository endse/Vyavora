import { BookOpenText, Package, ReceiptText, Store, type LucideIcon } from 'lucide-react';

export interface Section {
  label: string;
  icon: LucideIcon;
  /** Its pages, in the order they are shown. The first one opens first. */
  pages: Array<{ href: string; label: string }>;
  /** Pages that belong here but have no link of their own. */
  also?: string[];
}

/** The four sections, the same as on the phone. They never move. */
export const SECTIONS: Section[] = [
  { label: 'Today', icon: Store, pages: [{ href: '/', label: 'Today' }] },
  {
    label: 'Sell',
    icon: ReceiptText,
    pages: [
      { href: '/bills', label: 'Bills' },
      { href: '/paper-bills', label: 'Paper bills' },
      { href: '/customers', label: 'Customers' },
      { href: '/collect', label: 'Collect dues' },
    ],
    also: ['/bill', '/payments/receive', '/payments/requests', '/answers'],
  },
  {
    label: 'Stock',
    icon: Package,
    pages: [
      { href: '/products', label: 'Products' },
      { href: '/stock', label: 'Stock' },
      { href: '/purchases', label: 'Purchases' },
      { href: '/suppliers', label: 'Suppliers' },
    ],
    also: ['/payments/pay'],
  },
  {
    label: 'Books',
    icon: BookOpenText,
    pages: [
      { href: '/expenses', label: 'Expenses' },
      { href: '/money', label: 'Cash and bank' },
      { href: '/day-end', label: 'Day end' },
      { href: '/reports', label: 'Reports' },
      { href: '/opening', label: 'Starting balances' },
      { href: '/accounts', label: 'For your CA' },
    ],
  },
];

/** Whether a page is this address or below it: /bills/9 is under /bills, /bill is not. */
export const isUnder = (pathname: string, href: string): boolean =>
  pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));

/** The section a page belongs to. Settings belongs to none. */
export const sectionOf = (pathname: string): Section | undefined =>
  SECTIONS.find((s) => [...s.pages.map((p) => p.href), ...(s.also ?? [])].some((href) => isUnder(pathname, href)));
