export type ApiHealthStatus = 'ok' | 'degraded' | 'checking';

export interface ApiHealthResult {
  status: ApiHealthStatus;
  db?: string;
  redis?: string;
}

export async function checkApiHealth(
  baseUrl = '',
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ApiHealthResult> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  try {
    const response = await fetchImpl(`${normalizedBase}/api/v1/health`, {
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      return { status: 'degraded' };
    }
    const raw = (await response.json()) as {
      success?: unknown;
      data?: { status?: unknown; db?: unknown; redis?: unknown };
      status?: unknown;
      db?: unknown;
      redis?: unknown;
    };
    const data = raw.success === true && raw.data ? raw.data : raw;
    const isOk = data.status === 'ok';
    const result: ApiHealthResult = {
      status: isOk ? 'ok' : 'degraded',
    };
    if (typeof data.db === 'string') {
      result.db = data.db;
    }
    if (typeof data.redis === 'string') {
      result.redis = data.redis;
    }
    return result;
  } catch {
    return { status: 'degraded' };
  }
}
