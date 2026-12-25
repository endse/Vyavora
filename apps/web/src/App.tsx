import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import { checkApiHealth, type ApiHealthStatus } from './api/health';
import { AndroidPrototype } from './components/android/android-prototype';
import { AgentWorkspace } from './components/agent-workspace';
import { SignInPage } from './components/auth/sign-in';
import { CommandCenter } from './components/command-center';
import { ConceptExplorer } from './components/concept-explorer';
import { VoiceAssistant } from './components/voice-assistant';
import { VyavoraProvider, useVyavora } from './components/vyavora-provider';
import { showDemo } from './lib/demo';
import { usePathname } from './lib/next-navigation-shim';
import { BillPage, BillsPage } from './shop/bills';
import { HomePage } from './shop/home';
import { ImportProductsPage } from './shop/import-products';
import { ShopLayout } from './shop/layout';
import { NewBillPage } from './shop/new-bill';
import { PartiesPage, PartyPage } from './shop/parties';
import { NewProductPage, ProductsPage } from './shop/products';
import { MorePage, SettingsPage } from './shop/settings';

export interface AppProps {
  apiStatus?: ApiHealthStatus;
}

/** Screens from before the shop design. Each goes away when its job is rebuilt. */
const EARLIER = ['command', 'workspace', 'voice', ...(showDemo ? ['concepts', 'android'] : [])];
const section = (pathname: string) => pathname.split('/')[1] ?? '';

function EarlierScreen({ name }: { name: string }): ReactElement {
  return (
    <>
      <div className="border-b border-linesoft bg-surface px-4 py-2">
        <Link href="/" className="focus-ring inline-flex h-10 items-center gap-2 rounded-lg px-2 text-[15px] font-semibold text-lime">
          <ArrowLeft size={18} /> Back to the shop
        </Link>
      </div>
      {name === 'workspace' ? (
        <AgentWorkspace />
      ) : name === 'voice' ? (
        <VoiceAssistant />
      ) : name === 'concepts' ? (
        <ConceptExplorer />
      ) : name === 'android' ? (
        <AndroidPrototype />
      ) : (
        <CommandCenter />
      )}
    </>
  );
}

function ShopScreen({ pathname }: { pathname: string }): ReactElement {
  const [, place = '', id] = pathname.split('/');
  const [savedId, setSavedId] = useState('');
  switch (place) {
    case 'bill':
      return <NewBillPage onSaved={setSavedId} />;
    case 'bills':
      return id ? <BillPage key={id} id={id} justSaved={id === savedId} /> : <BillsPage />;
    case 'customers':
    case 'suppliers': {
      const kind = place === 'customers' ? 'customer' : 'supplier';
      return id ? <PartyPage key={id} kind={kind} id={id} /> : <PartiesPage key={kind} kind={kind} />;
    }
    case 'products':
      return id === 'import' ? <ImportProductsPage /> : id === 'new' ? <NewProductPage /> : <ProductsPage />;
    case 'more':
      return <MorePage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <HomePage />;
  }
}

function Screens({ apiStatus }: AppProps): ReactElement {
  const pathname = usePathname();
  const { session, setSession, activeBusinessId } = useVyavora();
  const [status, setStatus] = useState<ApiHealthStatus>(apiStatus ?? 'checking');

  useEffect(() => {
    if (apiStatus !== undefined) {
      setStatus(apiStatus);
      return;
    }
    let active = true;
    const check = () => void checkApiHealth().then((result) => active && setStatus(result.status));
    check();
    const timer = window.setInterval(check, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [apiStatus]);

  if (!session) return <SignInPage onAuthenticated={setSession} />;
  if (EARLIER.includes(section(pathname))) return <EarlierScreen name={section(pathname)} />;
  return (
    <ShopLayout offline={status === 'degraded'}>
      {/* Another shop starts every page afresh. */}
      <ShopScreen key={activeBusinessId || session.businessId} pathname={pathname} />
    </ShopLayout>
  );
}

export function App(props: AppProps): ReactElement {
  const pathname = usePathname();
  return (
    <VyavoraProvider loadAll={EARLIER.includes(section(pathname))}>
      <div data-testid="vyavora-shell" className="min-h-screen bg-canvas text-ink">
        <Screens {...props} />
      </div>
    </VyavoraProvider>
  );
}
