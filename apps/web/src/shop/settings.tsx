import Link from 'next/link';
import { BarChart3, BookOpenText, CheckCheck, ChevronRight, Flag } from 'lucide-react';
import { BusinessDetailsForm } from '@/components/business-details-form';
import { useVyavora } from '@/components/vyavora-provider';
import { apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { Btn, Card, Page } from './ui';

export function SettingsPage() {
  const { theme, toggleTheme, session, setSession } = useVyavora();
  // Ends the sign-in on the server too. The browser signs out even when that cannot be reached.
  const signOut = () => {
    void apiRequest('/api/v1/auth/logout', { method: 'POST', token: session?.accessToken })
      .catch(() => {})
      .finally(() => setSession(null));
  };
  return (
    <Page title="Settings">
      <div className="grid gap-4">
        <Card title="Look">
          <div role="group" aria-label="Look" className="flex gap-2.5">
            {(['light', 'dark'] as const).map((look) => (
              <button
                key={look}
                type="button"
                aria-pressed={theme === look}
                onClick={() => theme !== look && toggleTheme()}
                className={cn('focus-ring h-12 w-32 rounded-xl border text-[16px] font-semibold', theme === look ? 'border-lime bg-lime/12 text-lime' : 'border-line')}
              >
                {look === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </Card>
        <section className="rounded-2xl border border-linesoft bg-surface">
          <h2 className="m-0 px-5 pt-5 text-[17px] font-semibold sm:px-6">Shop details</h2>
          <BusinessDetailsForm />
        </section>
        <Card title="Signed in">
          <p className="m-0 mb-3 text-[15px] text-muted">{session?.userName} · {session?.userEmail}</p>
          <Btn look="danger" onClick={signOut}>Sign out</Btn>
        </Card>
      </div>
    </Page>
  );
}

const EARLIER = [
  { href: '/command/accounting', label: 'Accounts', icon: BookOpenText },
  { href: '/command/analytics', label: 'Charts', icon: BarChart3 },
  { href: '/command/approvals', label: 'Approvals', icon: CheckCheck },
];

export function MorePage() {
  return (
    <Page title="More">
      <Links links={[{ href: '/opening', label: 'Starting balances', icon: Flag }]} />
      <p className="mb-4 mt-6 text-[15px] text-muted">These open the earlier screens. They will get the new look as each one is rebuilt.</p>
      <Links links={EARLIER} />
    </Page>
  );
}

const Links = ({ links }: { links: typeof EARLIER }) => (
  <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
    {links.map(({ href, label, icon: Icon }) => (
      <li key={href}>
        <Link href={href} className="focus-ring flex h-14 items-center gap-3.5 px-5 text-[16px] font-medium hover:bg-surface2">
          <Icon size={20} className="text-lime" /> <span className="flex-1">{label}</span> <ChevronRight size={19} className="text-faint" />
        </Link>
      </li>
    ))}
  </ul>
);
