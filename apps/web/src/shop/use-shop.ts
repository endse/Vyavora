import { useCallback, useEffect, useRef, useState } from 'react';
import { useVyavora } from '@/components/vyavora-provider';
import { ApiClientError, apiFile, apiRequest } from '@/lib/api-client';

export interface CallOptions {
  method?: string;
  body?: unknown;
  idempotencyKey?: string;
}

/** Calls to the server for the shop that is open, always with the current sign-in. */
export function useShop() {
  const { session, activeBusinessId, pushToast } = useVyavora();
  const businessId = activeBusinessId || session?.businessId || '';
  const now = useRef({ token: session?.accessToken, businessId });
  now.current = { token: session?.accessToken, businessId };

  const api = useCallback(
    async <T,>(path: string, options: CallOptions = {}): Promise<T> =>
      (await apiRequest<T>(`/api/v1${path}`, { ...options, ...now.current })).data,
    [],
  );
  /** One page of a long list, and where the next page starts. */
  const page = useCallback(async <T,>(path: string): Promise<{ items: T[]; next: string | null }> => {
    const { data, meta } = await apiRequest<T[]>(`/api/v1${path}`, now.current);
    return { items: data, next: meta?.pagination?.nextCursor ?? null };
  }, []);
  const file = useCallback((path: string) => apiFile(`/api/v1${path}`, now.current), []);
  return { api, page, file, businessId, session, pushToast };
}

/** Loads one page's data. Shows the old data while a reload runs. */
export function useLoad<T>(path: string | null) {
  const { api, businessId } = useShop();
  const [state, setState] = useState<{ for: string; data: T | null; error: string }>({ for: '', data: null, error: '' });
  const [round, setRound] = useState(0);
  const want = `${businessId}${path}`;

  useEffect(() => {
    if (!path || !businessId) return;
    let current = true;
    api<T>(path)
      .then((data) => current && setState({ for: want, data, error: '' }))
      .catch((e: unknown) => {
        if (current) setState((s) => ({ for: want, data: s.for === want ? s.data : null, error: errorText(e) }));
      });
    return () => {
      current = false;
    };
  }, [api, path, businessId, want, round]);

  const fresh = state.for === want;
  return {
    data: fresh ? state.data : null,
    error: fresh ? state.error : '',
    reload: useCallback(() => setRound((n) => n + 1), []),
  };
}

export function errorText(e: unknown): string {
  if (e instanceof ApiClientError) return e.status >= 500 ? 'The server had a problem. Please try again.' : e.message;
  return 'The server cannot be reached. Check the internet connection and try again.';
}
