import { PAGE_SESSION_HEADER } from '@vyavora/contracts';

export interface ResponseMeta {
  correlationId: string;
  timestamp: string;
  pagination?: {
    limit: number;
    nextCursor: string | null;
    hasMore: boolean;
  };
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ResponseMeta;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  correlationId: string;
  retryable: boolean;
  details?: Record<string, unknown>;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: ApiErrorBody,
  ) {
    super(error.message);
    this.name = 'ApiClientError';
  }
}

export interface WebAuthSession {
  accessToken: string;
  refreshToken?: string;
  userEmail: string;
  userName: string;
  businessId: string;
  businessName: string;
}

const SESSION_KEY = 'vyavora_web_session_v2';

export function loadWebSession(): WebAuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WebAuthSession;
  } catch {
    return null;
  }
}

export function saveWebSession(session: WebAuthSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_KEY);
    } else {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function unwrapEnvelope<T>(payload: unknown): T {
  if (
    payload &&
    typeof payload === 'object' &&
    'success' in payload &&
    (payload as { success?: unknown }).success === true &&
    'data' in payload
  ) {
    return (payload as ApiSuccessEnvelope<T>).data;
  }
  return payload as T;
}

interface ApiRequestOptions {
  method?: string;
  token?: string;
  businessId?: string;
  body?: unknown;
  idempotencyKey?: string;
  /** A customer's own page. Never sent together with `token`, so it can never use the owner's sign-in. */
  pageSession?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const sessionListeners = new Set<(session: WebAuthSession | null) => void>();

/** Called when the sign-in is renewed, or ends because it can no longer be renewed. */
export function onSessionChange(listener: (session: WebAuthSession | null) => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

function changeSession(session: WebAuthSession | null) {
  saveWebSession(session);
  sessionListeners.forEach((listener) => listener(session));
}

let renewing: Promise<string | null> | null = null;

/**
 * Access tokens last 15 minutes. Swaps an expired one for a new one and returns it, or null when
 * the person has to sign in again. A refresh token works once, and using it twice signs the person
 * out everywhere, so requests in this tab share one renewal and other tabs wait for it.
 */
function renewToken(expired: string, options: ApiRequestOptions): Promise<string | null> {
  const renew = async (): Promise<string | null> => {
    const session = loadWebSession();
    if (!session) return null;
    if (session.accessToken !== expired) return session.accessToken;
    if (!session.refreshToken) return null;
    try {
      const { data } = await sendRequest<{ accessToken: string; refreshToken: string }>('/api/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken: session.refreshToken },
        baseUrl: options.baseUrl,
        fetchImpl: options.fetchImpl,
      });
      changeSession({ ...session, accessToken: data.accessToken, refreshToken: data.refreshToken });
      return data.accessToken;
    } catch (e) {
      if (!(e instanceof ApiClientError) || e.status !== 401) throw e;
      changeSession(null);
      return null;
    }
  };
  if (renewing) return renewing;
  const started = (async () => {
    try {
      return navigator.locks ? await navigator.locks.request('vyavora-renew-session', renew) : await renew();
    } finally {
      renewing = null;
    }
  })();
  renewing = started;
  return started;
}

/** Identifies one thing the user is saving, so sending it again cannot save it twice. */
export function newIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ data: T; meta?: ResponseMeta }> {
  return withRenewal(options, (current) => sendRequest<T>(path, current));
}

/** Fetches a file, such as a bill PDF. */
export function apiFile(path: string, options: ApiRequestOptions = {}): Promise<Blob> {
  return withRenewal(options, async (current) => (await sendRaw(path, current)).blob());
}

async function withRenewal<R>(options: ApiRequestOptions, send: (options: ApiRequestOptions) => Promise<R>): Promise<R> {
  try {
    return await send(options);
  } catch (e) {
    if (!options.token || !(e instanceof ApiClientError) || e.status !== 401) throw e;
    const token = await renewToken(options.token, options);
    if (!token) throw e;
    return send({ ...options, token });
  }
}

async function sendRaw(path: string, options: ApiRequestOptions): Promise<Response> {
  const base = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.businessId) headers['x-business-id'] = options.businessId;
  if (options.pageSession) headers[PAGE_SESSION_HEADER] = options.pageSession;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  // The browser itself writes the content type of a form with files.
  const isForm = options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers['content-type'] = 'application/json';

  const res = await fetchImpl(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: isForm ? (options.body as FormData) : JSON.stringify(options.body) } : {}),
  });

  if (!res.ok) {
    const text = await res.text();
    const json = readJson(text);
    const errObj =
      json && typeof json === 'object' && 'error' in json
        ? (json as { error: ApiErrorBody }).error
        : {
            code: 'INTERNAL_ERROR',
            message: `HTTP ${res.status}: ${text.slice(0, 160)}`,
            correlationId: res.headers.get('x-correlation-id') ?? 'unknown',
            retryable: res.status >= 500,
          };
    throw new ApiClientError(res.status, errObj);
  }
  return res;
}

function readJson(text: string): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function sendRequest<T>(path: string, options: ApiRequestOptions): Promise<{ data: T; meta?: ResponseMeta }> {
  const json = readJson(await (await sendRaw(path, options)).text());
  if (
    json &&
    typeof json === 'object' &&
    'success' in json &&
    (json as { success?: unknown }).success === true &&
    'data' in json
  ) {
    const env = json as ApiSuccessEnvelope<T>;
    return { data: env.data, meta: env.meta };
  }
  return { data: json as T };
}

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}
