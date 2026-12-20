import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { checkApiHealth } from '../api/health';

afterEach(() => {
  cleanup();
});

describe('Web app smoke E2E', () => {
  it('renders the workspace shell with live health status helper', async () => {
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
    expect(screen.getByRole('heading', { name: /Vyavora AI Workspace/i })).toBeTruthy();
    expect(screen.getByText(/INR Only/i)).toBeTruthy();
    expect(screen.getByTestId('api-status').textContent).toMatch(/online|ok/i);
  });

  it('reports degraded status when API health endpoint fails', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ status: 'error' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });

    const health = await checkApiHealth('http://localhost:3000', mockFetch);
    expect(health.status).toBe('degraded');
  });
});
