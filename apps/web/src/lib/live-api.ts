export interface LiveAuthSession {
  accessToken: string;
  userEmail: string;
  userName: string;
  businessId: string;
  businessName: string;
}

const SESSION_KEY = 'vyavora_live_session';

export function loadStoredSession(): LiveAuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LiveAuthSession;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: LiveAuthSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_KEY);
    } else {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export async function apiJson<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    businessId?: string;
    body?: unknown;
    idempotencyKey?: string;
    baseUrl?: string;
  } = {},
): Promise<T> {
  const base = (options.baseUrl ?? '').replace(/\/+$/, '');
  const headers: Record<string, string> = {
    accept: 'application/json',
  };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.businessId) headers['x-business-id'] = options.businessId;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  const res = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function fetchLiveBusinessSnapshot(session: LiveAuthSession) {
  const opts = { token: session.accessToken, businessId: session.businessId };
  const [dashboard, customers, suppliers, products, sales, bills, approvals, trialBalance] =
    await Promise.all([
      apiJson<{
        kpis: {
          salesPaise: number;
          cogsPaise: number;
          expensesPaise: number;
          profitPaise: number;
          receivablesPaise: number;
          payablesPaise: number;
          inventoryValuePaise: number;
          salesCount: number;
          openShortageCount: number;
          pendingStocktakeCount: number;
        };
        dailyTrend: Array<{ date: string; salesPaise: number; expensesPaise: number; profitPaise: number }>;
      }>('/api/v1/commerce/dashboard', opts),
      apiJson<{ customers: Array<{ id: string; displayName: string; phone?: string | null; email?: string | null; creditLimitPaise: number }> }>('/api/v1/commerce/customers', opts),
      apiJson<{ suppliers: Array<{ id: string; displayName: string; gstin?: string | null }> }>('/api/v1/commerce/suppliers', opts),
      apiJson<{ products: Array<{ id: string; name: string; variants?: Array<{ id: string; sku: string; sellingPricePaise: number; purchasePricePaise: number }> }> }>('/api/v1/commerce/products', opts),
      apiJson<{ sales: Array<{ id: string; invoiceNumber: string; totalPaise: number; paidPaise: number; creditPaise: number; saleDate: string; status: string }> }>('/api/v1/commerce/sales', opts),
      apiJson<{ bills: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number; subtotalPaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }> }>('/api/v1/commerce/supplier-bills', opts),
      apiJson<{ approvals: Array<{ id: string; kind: string; entityId: string; title: string; detail: string; status: string; date: string; amountPaise: number }> }>('/api/v1/commerce/approvals', opts),
      apiJson<{ isBalanced: boolean; totalDebitsPaise: number; totalCreditsPaise: number }>('/api/v1/reports/trial-balance', opts),
    ]);

  return { dashboard, customers, suppliers, products, sales, bills, approvals, trialBalance };
}
