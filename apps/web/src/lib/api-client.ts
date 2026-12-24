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

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    businessId?: string;
    body?: unknown;
    idempotencyKey?: string;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{ data: T; meta?: ResponseMeta }> {
  const base = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.businessId) headers['x-business-id'] = options.businessId;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  const res = await fetchImpl(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await res.text();
  let json: unknown = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
  }

  if (!res.ok) {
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
