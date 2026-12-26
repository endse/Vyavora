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
import { AccountsPage } from './shop/accounts';
import { AnswerPage, AnswersPage } from './shop/answers';
import { BillPage, BillsPage } from './shop/bills';
import { CollectPage } from './shop/collect';
import { BusinessCardPage } from './shop/business-card';
import { DayEndPage } from './shop/day-end';
import { HelpPage } from './shop/help';
import { HomePage } from './shop/home';
import { ImportProductsPage } from './shop/import-products';
import { ShopLayout } from './shop/layout';
import { ExpensesPage, MoneyPage, MoveMoneyPage, NewExpensePage } from './shop/money';
import { NewBillPage } from './shop/new-bill';
import { OpeningPage } from './shop/opening';
import { NotificationsPage } from './shop/notifications';
import { PaperBillPage, PaperBillsPage } from './shop/paper-bills';
import { PartiesPage, PartyPage } from './shop/parties';
import { NewPurchasePage, type PurchaseSource } from './shop/new-purchase';
import { PayPageScreen } from './shop/pay-page';
import { AnswerArrivedPage, ArrivedPage, PaymentPage } from './shop/payments';
import { NewProductPage, ProductsPage } from './shop/products';
import { QrPaymentPage, QrPaymentsPage } from './shop/qr';
import { OrderPage, PurchasePage, PurchasesPage } from './shop/purchases';
import { ReportsPage } from './shop/reports';
import { PurchaseReturnPage, SaleReturnPage } from './shop/returns';
import { SettingsPage } from './shop/settings';
import { StatementPage } from './shop/statement';
import { CountPage, CountsPage, StockPage } from './shop/stock';
import { WalkProvider } from './shop/walkthrough';

export interface AppProps {
  apiStatus?: ApiHealthStatus;
}

/** Screens from before the shop design. Each goes away when its job is rebuilt. */
const EARLIER = ['command', 'workspace', 'voice', ...(showDemo ? ['concepts', 'android'] : [])];
const needsAll = (pathname: string) => EARLIER.includes(section(pathname));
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

/** /purchases/new, or /purchases/new/ goods, order, grn/<id>, po/<id> and po-goods/<id>. */
function purchaseSource(from?: string, id?: string): PurchaseSource {
  if (from === 'goods') return { kind: 'GOODS' };
  if (from === 'order') return { kind: 'ORDER' };
  if (from === 'grn') return { kind: 'BILL', grnId: id };
  if (from === 'po') return { kind: 'BILL', poId: id };
  if (from === 'po-goods') return { kind: 'GOODS', poId: id };
  return { kind: 'BILL' };
}

function ShopScreen({ pathname }: { pathname: string }): ReactElement {
  const [, place = '', id, sub, subId] = pathname.split('/');
  const [savedId, setSavedId] = useState('');
  switch (place) {
    case 'bill':
      return <NewBillPage onSaved={setSavedId} />;
    case 'bills':
      if (id && sub === 'return') return <SaleReturnPage key={id} id={id} />;
      return id ? <BillPage key={id} id={id} justSaved={id === savedId} /> : <BillsPage />;
    case 'paper-bills':
      return id ? <PaperBillPage key={id} id={id} onSaved={setSavedId} /> : <PaperBillsPage />;
    case 'customers':
    case 'suppliers': {
      const kind = place === 'customers' ? 'customer' : 'supplier';
      if (id && sub === 'statement') return <StatementPage key={id} kind={kind} id={id} />;
      return id ? <PartyPage key={id} kind={kind} id={id} /> : <PartiesPage key={kind} kind={kind} />;
    }
    case 'answers':
      if (!id) return <AnswersPage />;
      return sub === 'arrived' ? <AnswerArrivedPage key={id} id={id} /> : <AnswerPage key={id} id={id} />;
    case 'notifications':
      return <NotificationsPage />;
    case 'collect':
      return <CollectPage />;
    case 'purchases': {
      if (!id) return <PurchasesPage />;
      if (id === 'new') return <NewPurchasePage key={pathname} source={purchaseSource(sub, subId)} />;
      if (id === 'order' && sub) return <OrderPage key={sub} id={sub} />;
      return sub === 'return' ? <PurchaseReturnPage key={id} id={id} /> : <PurchasePage key={id} id={id} />;
    }
    case 'payments':
      if (id === 'requests') return !sub ? <QrPaymentsPage /> : subId === 'arrived' ? <ArrivedPage key={sub} id={sub} /> : <QrPaymentPage key={sub} id={sub} />;
      return <PaymentPage key={pathname} kind={id === 'pay' ? 'supplier' : 'customer'} partyId={sub} />;
    case 'stock':
      return id !== 'count' ? <StockPage /> : sub ? <CountPage key={sub} id={sub} /> : <CountsPage />;
    case 'products':
      return id === 'import' ? <ImportProductsPage /> : id === 'new' ? <NewProductPage /> : <ProductsPage key={id ?? ''} low={id === 'low'} openId={id === 'low' ? undefined : id} />;
    case 'expenses':
      return id === 'new' ? <NewExpensePage /> : <ExpensesPage />;
    case 'money':
      return id === 'move' ? <MoveMoneyPage /> : <MoneyPage />;
    case 'opening':
      return <OpeningPage />;
    case 'day-end':
      return <DayEndPage key={pathname} date={id && /^\d{4}-\d{2}-\d{2}$/.test(id) ? id : undefined} />;
    case 'reports':
      return <ReportsPage key={pathname} report={id} />;
    case 'accounts':
      return <AccountsPage />;
    case 'business-card':
      return <BusinessCardPage />;
    case 'help':
      return <HelpPage key={id ?? ''} id={id} />;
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
    <WalkProvider>
    <ShopLayout offline={status === 'degraded'}>
      {/* Another shop starts every page afresh. */}
      <ShopScreen key={activeBusinessId || session.businessId} pathname={pathname} />
    </ShopLayout>
    </WalkProvider>
  );
}

export function App(props: AppProps): ReactElement {
  const pathname = usePathname();
  // Customers open this one. It needs no sign-in and loads nothing of a shop.
  if (section(pathname) === 'pay') return <PayPageScreen key={pathname} token={pathname.split('/')[2] ?? ''} />;
  return (
    <VyavoraProvider loadAll={needsAll(pathname)}>
      <div data-testid="vyavora-shell" className="min-h-screen bg-canvas text-ink">
        <Screens {...props} />
      </div>
    </VyavoraProvider>
  );
}
