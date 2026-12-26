import { cleanup, fireEvent, render, screen, waitFor, type RenderResult } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { App } from '../App';
import { saveWebSession } from '../lib/api-client';

/** For the screen tests: the whole app, with a made-up server behind it. */

export const session = { accessToken: 't', refreshToken: 'r', userEmail: 'o@example.test', userName: 'Owner', businessId: 'b1', businessName: 'Test Hardware' };
export type Replies = Record<string, (body: any) => unknown>;

/** A reply that refuses, as the server words it. */
export class Refusal {
  constructor(readonly status: number, readonly code: string, readonly message: string, readonly details?: object) {}
}

const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

/** Starts each test with these replies and an empty list of calls. */
export function fakeServer(start: () => Replies) {
  const server = {
    calls: [] as Array<{ method: string; path: string; body: any; key?: string }>,
    replies: {} as Replies,
    sent: (path: string) => server.calls.filter((c) => c.method === 'POST' && c.path === path),
  };
  beforeEach(() => {
    server.calls = [];
    server.replies = { 'GET /health': () => ({ status: 'ok' }), ...start() };
    const kept = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    });
    window.scrollTo = () => {};
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const path = url.replace('/api/v1', '');
      const method = init.method ?? 'GET';
      const body = init.body instanceof FormData ? Object.fromEntries(init.body) : init.body ? JSON.parse(String(init.body)) : undefined;
      server.calls.push({ method, path, body, key: (init.headers as Record<string, string>)['idempotency-key'] });
      const reply = server.replies[`${method} ${path}`];
      const data = reply ? await reply(body) : new Refusal(404, 'NOT_FOUND', `no stub for ${method} ${path}`);
      if (!(data instanceof Refusal)) return answer({ success: true, data, meta: {} });
      return answer({ success: false, error: { code: data.code, message: data.message, details: data.details, correlationId: 'c', retryable: false } }, data.status);
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  return server;
}

export function open(path: string): RenderResult {
  window.history.replaceState(null, '', path);
  saveWebSession(session);
  return render(<App />);
}
export const button = (name: RegExp | string) => screen.getByRole('button', { name }) as HTMLButtonElement;
export const press = (name: RegExp | string) => fireEvent.click(button(name));
export const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const ready = (name: string) => waitFor(() => expect(button(name).disabled).toBe(false));
export async function pickSupplier(name: string) {
  fireEvent.change(await screen.findByLabelText('Search supplier by name or phone'), { target: { value: name } });
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
}
