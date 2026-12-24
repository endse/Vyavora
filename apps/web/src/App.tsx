import { useEffect, useState, type ReactElement } from 'react';
import { checkApiHealth, type ApiHealthStatus } from './api/health';
import { AndroidPrototype } from './components/android/android-prototype';
import { AgentWorkspace } from './components/agent-workspace';
import { AuthModal } from './components/auth/AuthModal';
import { CommandCenter } from './components/command-center';
import { ConceptExplorer } from './components/concept-explorer';
import { VoiceAssistant } from './components/voice-assistant';
import { VyavoraProvider, useVyavora } from './components/vyavora-provider';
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

  return (
    <>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '8px 16px',
          background: '#111519',
          borderBottom: '1px solid #262c32',
          fontSize: '12px',
          color: '#9ca3af',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <h1 style={{ fontSize: '13px', fontWeight: 700, color: '#f4f5f0', margin: 0 }}>
            Vyavora AI Workspace
          </h1>
          <span
            style={{
              border: '1px solid #a3e635',
              color: '#a3e635',
              borderRadius: '999px',
              padding: '1px 8px',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            INR Only
          </span>
          <span
            data-testid="api-status"
            style={{
              color: status === 'ok' ? '#4ade80' : status === 'degraded' ? '#f87171' : '#fbbf24',
            }}
          >
            {status === 'ok' ? 'API Online' : status === 'degraded' ? 'API Degraded / Offline' : 'API Checking...'}
          </span>
          {session && (
            <span style={{ color: '#a3e635' }}>
              Live PG • {activeBusiness.name} • {session.userEmail}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button type="button" onClick={() => navigateTo('/')} style={navBtnStyle}>
            Concepts
          </button>
          <button type="button" onClick={() => navigateTo('/command')} style={navBtnStyle}>
            Command
          </button>
          <button type="button" onClick={() => navigateTo('/workspace')} style={navBtnStyle}>
            Agent
          </button>
          <button type="button" onClick={() => navigateTo('/voice')} style={navBtnStyle}>
            Voice
          </button>
          <button type="button" onClick={() => navigateTo('/android')} style={navBtnStyle}>
            Android
          </button>
          {session ? (
            <button
              type="button"
              onClick={() => setSession(null)}
              style={{
                color: '#a3e635',
                background: '#1b2a18',
                border: '1px solid #a3e635',
                borderRadius: '6px',
                padding: '3px 8px',
              }}
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              style={{
                color: '#141d0b',
                background: '#a3e635',
                border: 'none',
                borderRadius: '6px',
                padding: '3px 10px',
                fontWeight: 700,
              }}
            >
              Sign In / Demo Store
            </button>
          )}
        </div>
      </div>

      {toasts.length > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: 16,
            right: 16,
            zIndex: 180,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {toasts.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => dismissToast(t.id)}
              style={{
                textAlign: 'left',
                padding: '10px 14px',
                borderRadius: 10,
                background: '#1d2329',
                border: `1px solid ${t.tone === 'success' ? '#4ade80' : t.tone === 'warning' ? '#fbbf24' : '#323940'}`,
                color: '#f4f5f0',
                fontSize: 12,
              }}
            >
              <div style={{ fontWeight: 700 }}>{t.title}</div>
              {t.detail && <div style={{ color: '#9ca3af', marginTop: 2 }}>{t.detail}</div>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const navBtnStyle = {
  color: '#f4f5f0',
  background: '#1d2329',
  border: '1px solid #323940',
  borderRadius: '6px',
  padding: '3px 8px',
};

function RoutedWorkspace(): ReactElement {
  const pathname = usePathname();
  if (pathname.startsWith('/command')) return <CommandCenter />;
  if (pathname.startsWith('/workspace')) return <AgentWorkspace />;
  if (pathname.startsWith('/voice')) return <VoiceAssistant />;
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
      style={{ minHeight: '100vh', background: '#15191D', color: '#f4f5f0' }}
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
