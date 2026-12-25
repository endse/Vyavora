import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { checkApiHealth } from '../api/health';
import { saveWebSession } from '../lib/api-client';

// Node's own localStorage is off in tests, so the page gets a plain one.
beforeEach(() => {
  const kept = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOT_ANSWERING = /The server is not answering/;
function openShop(apiStatus: 'ok' | 'degraded') {
  saveWebSession({ accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'Test Hardware' });
  // The pages' own data does not matter here.
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  render(createElement(App, { apiStatus }));
}

describe('Web app smoke E2E', () => {
  it('opens at sign-in, and shows a signed-in shop no warning while the server is healthy', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ status: 'ok', db: 'up', redis: 'up' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const health = await checkApiHealth('http://localhost:3000', mockFetch);
    expect(health.status).toBe('ok');
    expect(health.db).toBe('up');
    expect(health.redis).toBe('up');

    render(createElement(App, { apiStatus: health.status }));
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    cleanup();

    openShop('ok');
    expect(screen.getAllByText('Test Hardware').length).toBeGreaterThan(0);
    expect(screen.queryByText(NOT_ANSWERING)).toBeNull();
  });

  it('warns a signed-in shop when the API health endpoint fails', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ status: 'error' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });

    const health = await checkApiHealth('http://localhost:3000', mockFetch);
    expect(health.status).toBe('degraded');

    openShop('degraded');
    expect(screen.getByText(NOT_ANSWERING)).toBeTruthy();
  });
});
