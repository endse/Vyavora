import { CARD_WORDS } from '@vyavora/contracts';
import { BusinessDetailsForm } from '@/components/business-details-form';
import { useVyavora } from '@/components/vyavora-provider';
import { apiRequest } from '@/lib/api-client';
import { navigateTo } from '@/lib/next-navigation-shim';
import { cn } from '@/lib/utils';
import { HelpCard } from './help';
import { NotificationSettingsCard } from './notifications';
import { ShopQrCard } from './qr';
import { ReminderRulesCard } from './reminders';
import { Btn, Card, LinkBtn, Page } from './ui';
import { useLoad, useShop } from './use-shop';

export function SettingsPage() {
  const { theme, toggleTheme, session, setSession, setActiveBusinessId } = useVyavora();
  const { businessId } = useShop();
  const shops = useLoad<{ businesses: Array<{ id: string; displayName: string }> }>('/businesses');
  const others = (shops.data?.businesses ?? []).filter((b) => b.id !== businessId);
  const openShop = (shop: { id: string; displayName: string }) => {
    if (!session) return;
    setSession({ ...session, businessId: shop.id, businessName: shop.displayName });
    setActiveBusinessId(shop.id);
    navigateTo('/');
  };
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
        <ShopQrCard />
        <Card title="Business card">
          <p className="m-0 mb-3 text-[15px] text-muted">{CARD_WORDS.about}</p>
          <LinkBtn href="/business-card">See and share</LinkBtn>
        </Card>
        <ReminderRulesCard />
        <NotificationSettingsCard />
        {others.length > 0 && (
          <Card title="Your other shops">
            <ul className="m-0 list-none divide-y divide-linesoft p-0">
              {others.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate text-[16px] font-medium">{b.displayName}</span>
                  <Btn aria-label={`Open ${b.displayName}`} onClick={() => openShop(b)}>Open</Btn>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <HelpCard />
        <Card title="Signed in">
          <p className="m-0 mb-3 text-[15px] text-muted">{session?.userName} · {session?.userEmail}</p>
          <Btn look="danger" onClick={signOut}>Sign out</Btn>
        </Card>
      </div>
    </Page>
  );
}
