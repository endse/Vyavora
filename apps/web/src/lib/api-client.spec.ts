import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiClientError, apiRequest, loadWebSession, onSessionChange, saveWebSession } from './api-client';

const session = {
  accessToken: 'old', refreshToken: 'r1', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b', businessName: 'B',
};
let refreshes: string[];
let refreshReply: () => Response;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const unauthorized = () => json(401, { success: false, error: { code: 'UNAUTHENTICATED', message: 'expired', correlationId: 'c', retryable: false } });

const fetchImpl = (async (path: string, init: RequestInit) => {
  if (path === '/api/v1/auth/refresh') {
    refreshes.push(JSON.parse(String(init.body)).refreshToken);
    return refreshReply();
  }
  return (init.headers as Record<string, string>).authorization === 'Bearer new' ? json(200, { success: true, data: 'ok' }) : unauthorized();
}) as typeof fetch;

const stored = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
});

beforeEach(() => {
  refreshes = [];
  refreshReply = () => json(200, { success: true, data: { accessToken: 'new', refreshToken: 'r2' } });
  saveWebSession(session);
});
afterEach(() => saveWebSession(null));

describe('an expired sign-in', () => {
  it('is renewed once for requests made together, and each request still succeeds', async () => {
    const seen: unknown[] = [];
    const stop = onSessionChange((s) => seen.push(s?.accessToken));
    const get = () => apiRequest('/api/v1/x', { token: 'old', fetchImpl });
    const results = await Promise.all([get(), get(), get()]);
    expect(results.map((r) => r.data)).toEqual(['ok', 'ok', 'ok']);
    // A screen still holding the old token uses the renewed one.
    await get();
    expect(refreshes).toEqual(['r1']);
    expect(seen).toEqual(['new']);
    expect(loadWebSession()).toMatchObject({ accessToken: 'new', refreshToken: 'r2' });
    stop();
  });

  it('signs out when it cannot be renewed', async () => {
    refreshReply = unauthorized;
    await expect(apiRequest('/api/v1/x', { token: 'old', fetchImpl })).rejects.toBeInstanceOf(ApiClientError);
    expect(loadWebSession()).toBeNull();
  });

  it('stays signed in when the server cannot be reached', async () => {
    refreshReply = () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(apiRequest('/api/v1/x', { token: 'old', fetchImpl })).rejects.toThrow('Failed to fetch');
    expect(loadWebSession()).toMatchObject({ refreshToken: 'r1' });
  });
});
