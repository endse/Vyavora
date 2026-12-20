import { useEffect, useState, type ReactElement } from 'react';
import { checkApiHealth, type ApiHealthStatus } from './api/health';

export interface AppProps {
  apiStatus?: ApiHealthStatus;
  theme?: 'dark-graphite' | 'light';
}

const STATUS_LABELS: Record<ApiHealthStatus, string> = {
  ok: 'API Online (ok)',
  degraded: 'API Degraded / Offline',
  checking: 'API Checking...',
};

export function App({
  apiStatus: controlledStatus,
  theme = 'dark-graphite',
}: AppProps): ReactElement {
  const [polledStatus, setPolledStatus] = useState<ApiHealthStatus>('checking');

  useEffect(() => {
    if (controlledStatus !== undefined) {
      return;
    }
    let active = true;
    const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
    void checkApiHealth(baseUrl).then((result) => {
      if (active) {
        setPolledStatus(result.status);
      }
    });
    return () => {
      active = false;
    };
  }, [controlledStatus]);

  const effectiveStatus = controlledStatus ?? polledStatus;

  return (
    <div
      className="vyavora-shell"
      data-testid="vyavora-shell"
      data-theme={theme}
      data-bg-canvas="#15191D"
      data-accent-primary="#A3E635"
    >
      <header className="vyavora-header">
        <h1 className="vyavora-title">Vyavora AI Workspace</h1>
        <div className="vyavora-header-meta">
          <span className="vyavora-badge vyavora-badge-currency">INR Only</span>
          <span
            className="vyavora-badge vyavora-badge-status"
            data-testid="api-status"
            data-status={effectiveStatus}
          >
            {STATUS_LABELS[effectiveStatus]}
          </span>
        </div>
      </header>

      <main className="vyavora-main">
        <section className="vyavora-card">
          <h2>Foundation Ready</h2>
          <p className="vyavora-muted">
            Agent-first business operating system shell connected to typed @vyavora/contracts.
          </p>
        </section>
      </main>
    </div>
  );
}
