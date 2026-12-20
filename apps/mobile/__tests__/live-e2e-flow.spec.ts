import { describe, expect, it } from 'vitest';
import { runLiveApiSmokeFlow } from '../src/api/live-e2e-flow';
import { getRuntimeBridges } from '../src/native/runtime-bridges';

describe('Mobile Live Phase 1 E2E flow & native bridge detection', () => {
  it('runs Health -> Register -> Business -> CoA(21) -> Journal(118000p) -> Balanced TB', async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);

      if (url.endsWith('/api/v1/health')) {
        return new Response(JSON.stringify({ status: 'ok', db: 'up', redis: 'up' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/register')) {
        return new Response(
          JSON.stringify({
            user: { id: 'u-1', email: 'e2e@vyavora.test' },
            accessToken: 'jwt-test-token',
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/businesses') && method === 'POST') {
        return new Response(
          JSON.stringify({ business: { id: 'b-1', displayName: 'OnePlus E2E Shop' } }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/accounting/accounts')) {
        const accounts = Array.from({ length: 21 }, (_, idx) => ({
          id: `acc-${idx}`,
          code: idx === 0 ? '1100' : idx === 1 ? '4100' : idx === 2 ? '2150' : idx === 3 ? '2200' : `9${idx}`,
          name: `Account ${idx}`,
        }));
        return new Response(JSON.stringify({ accounts }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/accounting/journals') && method === 'POST') {
        const headers = new Headers(init?.headers);
        expect(headers.get('idempotency-key')).toBeTruthy();
        return new Response(
          JSON.stringify({
            entryNumber: 'JRN/2026-27/000001',
            status: 'POSTED',
            totalDebitPaise: 118000,
            totalCreditPaise: 118000,
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/reports/trial-balance')) {
        return new Response(
          JSON.stringify({
            isBalanced: true,
            totalDebitsPaise: 118000,
            totalCreditsPaise: 118000,
            currency: 'INR',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const result = await runLiveApiSmokeFlow('http://127.0.0.1:3000', mockFetch);
    expect(result.ok).toBe(true);
    expect(result.coaCount).toBe(21);
    expect(result.entryNumber).toBe('JRN/2026-27/000001');
    expect(result.totalDebitsPaise).toBe(118000);
    expect(result.trialBalanceBalanced).toBe(true);
    expect(calls).toHaveLength(6);
  });

  it('gracefully falls back when Expo native modules are unavailable in Node', () => {
    const bridges = getRuntimeBridges();
    expect(bridges.nativeBacked).toBe(false);
    expect(bridges.voiceEngine.getState()).toBe('STANDBY');
    expect(bridges.offlineStore.listPending()).toHaveLength(0);
  });
});
