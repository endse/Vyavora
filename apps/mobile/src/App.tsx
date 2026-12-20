import type { ReactElement } from 'react';
import type { VoiceState } from './native/voice-engine';

export interface MobileAppShellProps {
  voiceState?: VoiceState;
  pendingCommandCount?: number;
  currency?: 'INR';
}

export function App({
  voiceState = 'STANDBY',
  pendingCommandCount = 0,
  currency = 'INR',
}: MobileAppShellProps): ReactElement {
  return (
    <main data-testid="vyavora-mobile-shell" data-theme="dark-graphite">
      <header>
        <h1>Vyavora Mobile</h1>
        <span>{currency} Only</span>
      </header>
      <section>
        <p data-testid="voice-state">Voice: {voiceState}</p>
        <p data-testid="offline-pending-count">Pending Offline: {pendingCommandCount}</p>
      </section>
    </main>
  );
}
