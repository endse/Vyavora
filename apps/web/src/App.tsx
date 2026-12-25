import { useEffect, useState, type ReactElement } from 'react';
import { checkApiHealth, type ApiHealthStatus } from './api/health';
import { AndroidPrototype } from './components/android/android-prototype';
import { AgentWorkspace } from './components/agent-workspace';
import { AuthModal } from './components/auth/AuthModal';
import { CommandCenter } from './components/command-center';
import { ConceptExplorer } from './components/concept-explorer';
import { VoiceAssistant } from './components/voice-assistant';
import { VyavoraProvider, useVyavora } from './components/vyavora-provider';
import { apiRequest } from './lib/api-client';
import { showDemo } from './lib/demo';
import { navigateTo, usePathname } from './lib/next-navigation-shim';

export interface AppProps {
  apiStatus?: ApiHealthStatus;
}

function LiveBackendBar({
  status,
  onOpenAuth,
}: {
  status: ApiHealthStatus;
  onOpenAuth: () => void;
}) {
  const { session, setSession, activeBusiness, toasts, dismissToast } = useVyavora();
  const pathname = usePathname();

  // Ends the sign-in on the server too. The browser signs out even when that cannot be reached.
  const signOut = () => {
    void apiRequest('/api/v1/auth/logout', { method: 'POST', token: session?.accessToken })
      .catch(() => {})
      .finally(() => setSession(null));
  };

  const links = [
    ...(showDemo ? [{ href: '/', label: 'Concepts', active: pathname === '/' }] : []),
    { href: '/command', label: 'Command', active: pathname.startsWith('/command') || (!showDemo && pathname === '/') },
    { href: '/workspace', label: 'Agent', active: pathname.startsWith('/workspace') },
    { href: '/voice', label: 'Voice', active: pathname.startsWith('/voice') },
    ...(showDemo ? [{ href: '/android', label: 'Android', active: pathname.startsWith('/android') }] : []),
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-linesoft bg-surface/95 px-4 py-1.5 text-[11.5px] text-muted backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="display-type m-0 text-[12.5px] font-bold tracking-[-0.02em] text-ink">
            Vyavora AI Workspace
          </h1>
          <span className="rounded-full border border-lime/35 bg-lime/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-lime">
            INR Only
          </span>
          <span
            data-testid="api-status"
            className="inline-flex items-center gap-1.5 font-mono text-[10.5px]"
            style={{
              color: status === 'ok' ? 'var(--green)' : status === 'degraded' ? 'var(--red)' : 'var(--amber)',
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor:
                  status === 'ok' ? 'var(--green)' : status === 'degraded' ? 'var(--red)' : 'var(--amber)',
              }}
            />
            {status === 'ok' ? 'API Online' : status === 'degraded' ? 'API Degraded / Offline' : 'API Checking...'}
          </span>
          {session && (
            <span className="hidden font-mono text-[10.5px] text-lime sm:inline">
              Live PG · {activeBusiness.name} · {session.userEmail}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <nav className="os-well inline-flex items-center gap-0.5 rounded-lg p-0.5">
            {links.map((item) => (
              <button
                key={item.href}
                type="button"
                onClick={() => navigateTo(item.href)}
                className={
                  item.active
                    ? 'rounded-md bg-surface2 px-2.5 py-1 text-[11px] font-semibold text-lime shadow-xs transition-colors'
                    : 'rounded-md px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:text-ink'
                }
              >
                {item.label}
              </button>
            ))}
          </nav>
          {session ? (
            <button
              type="button"
              onClick={signOut}
              className="rounded-lg border border-lime/35 bg-lime/12 px-2.5 py-1 text-[11px] font-semibold text-lime transition-colors hover:bg-lime/20"
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-lime px-3 py-1 text-[11px] font-semibold text-limeink transition-opacity hover:opacity-90"
            >
              {showDemo ? 'Sign In / Demo Store' : 'Sign In'}
            </button>
          )}
        </div>
      </div>

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[180] flex flex-col gap-2">
          {toasts.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => dismissToast(t.id)}
              className="os-elevated animate-slide-up flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-[12px] text-ink"
              style={{
                borderColor:
                  t.tone === 'success' ? 'var(--green)' : t.tone === 'warning' ? 'var(--amber)' : 'var(--line)',
              }}
            >
              <span
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor:
                    t.tone === 'success' ? 'var(--green)' : t.tone === 'warning' ? 'var(--amber)' : 'var(--lime)',
                }}
              />
              <div>
                <div className="font-semibold">{t.title}</div>
                {t.detail && <div className="mt-0.5 text-[11px] text-muted">{t.detail}</div>}
              </div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function RoutedWorkspace(): ReactElement {
  const pathname = usePathname();
  if (pathname.startsWith('/command')) return <CommandCenter />;
  if (pathname.startsWith('/workspace')) return <AgentWorkspace />;
  if (pathname.startsWith('/voice')) return <VoiceAssistant />;
  if (!showDemo) return <CommandCenter />;
  if (pathname.startsWith('/android')) return <AndroidPrototype />;
  return <ConceptExplorer />;
}

function AppShell({ apiStatus }: AppProps): ReactElement {
  const [status, setStatus] = useState<ApiHealthStatus>(apiStatus ?? 'checking');
  const [authOpen, setAuthOpen] = useState(false);
  const { setSession } = useVyavora();

  useEffect(() => {
    if (apiStatus !== undefined) {
      setStatus(apiStatus);
      return;
    }
    let active = true;
    void checkApiHealth().then((result) => {
      if (active) setStatus(result.status);
    });
    return () => {
      active = false;
    };
  }, [apiStatus]);

  return (
    <div
      data-testid="vyavora-shell"
      data-theme="dark-graphite"
      data-bg-canvas="#15191D"
      data-accent-primary="#A3E635"
      className="min-h-screen bg-canvas text-ink"
    >
      <LiveBackendBar status={status} onOpenAuth={() => setAuthOpen(true)} />
      <RoutedWorkspace />
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(s) => setSession(s)}
      />
    </div>
  );
}

export function App(props: AppProps): ReactElement {
  return (
    <VyavoraProvider>
      <AppShell {...props} />
    </VyavoraProvider>
  );
}
