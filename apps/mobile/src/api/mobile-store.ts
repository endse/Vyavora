import { unwrapApiData } from './live-e2e-flow';

export interface MobileSession {
  accessToken: string;
  businessId: string;
  businessName: string;
  email: string;
  pcsUomId?: string | undefined;
  defaultVariantId?: string | undefined;
  defaultSupplierId?: string | undefined;
  defaultExpenseCategoryId?: string | undefined;
}

export interface MobileDashboardKpis {
  salesPaise: number;
  cogsPaise: number;
  expensesPaise: number;
  profitPaise: number;
  receivablesPaise: number;
  payablesPaise: number;
  inventoryValuePaise: number;
  salesCount: number;
  expenseCount: number;
  customerCount: number;
  supplierCount: number;
  productCount: number;
  openShortageCount: number;
  pendingStocktakeCount: number;
}

export interface MobileSnapshot {
  kpis: MobileDashboardKpis;
  dailyTrend: Array<{ date: string; salesPaise: number; expensesPaise: number; profitPaise: number }>;
  customers: Array<{ id: string; displayName: string; phone?: string | null; creditLimitPaise: number }>;
  suppliers: Array<{ id: string; displayName: string; gstin?: string | null }>;
  products: Array<{
    id: string;
    name: string;
    variants?: Array<{ id: string; sku: string; name: string; sellingPricePaise: number; purchasePricePaise: number }>;
  }>;
  sales: Array<{ id: string; invoiceNumber: string; totalPaise: number; paidPaise: number; creditPaise: number; saleDate: string; status: string }>;
  expenses: Array<{ id: string; expenseNumber: string; description: string; totalPaise: number; expenseDate: string; paymentStatus: string }>;
  approvals: Array<{ id: string; kind: string; entityId: string; title: string; detail: string; status: string; date: string }>;
  trialBalanceBalanced: boolean;
  totalDebitsPaise: number;
  balanceSheetBalanced: boolean;
}

function nonce(): string {
  return Math.random().toString(16).slice(2, 10);
}

function todayIso(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

async function apiReq<T>(
  baseUrl: string,
  method: string,
  path: string,
  session?: MobileSession,
  body?: unknown,
  idemKey?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (session) {
    headers.authorization = `Bearer ${session.accessToken}`;
    headers['x-business-id'] = session.businessId;
  }
  if (idemKey) headers['idempotency-key'] = idemKey;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  const res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}${path}`, init);
  if (!res.ok) {
    throw new Error(`${method} ${path} failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
  }
  return unwrapApiData<T>(await res.json());
}

/**
 * Registers a fresh live owner business in PostgreSQL and seeds starter commerce
 * catalog items (UOM, product, supplier, expense category) for interactive mobile testing.
 */
export async function bootstrapLiveMobileStore(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MobileSession> {
  // Prefer the real backend demo-store seeder (registers owner, creates business, seeds PG rows).
  const root = baseUrl.replace(/\/+$/, '');
  const seedRes = await fetchImpl(`${root}/api/v1/dev/seed-demo-store`, { method: 'POST' });
  if (seedRes.ok) {
    const seeded = unwrapApiData<{
      accessToken: string;
      user: { email: string };
      business: { id: string; displayName: string };
    }>(await seedRes.json());
    const session: MobileSession = {
      accessToken: seeded.accessToken,
      businessId: seeded.business.id,
      businessName: seeded.business.displayName,
      email: seeded.user.email,
    };
    const [prods, sups, cats, uoms] = await Promise.all([
      apiReq<{ products: Array<{ variants?: Array<{ id: string }> }> }>(baseUrl, 'GET', '/api/v1/commerce/products', session, undefined, undefined, fetchImpl),
      apiReq<{ suppliers: Array<{ id: string }> }>(baseUrl, 'GET', '/api/v1/commerce/suppliers', session, undefined, undefined, fetchImpl),
      apiReq<{ categories: Array<{ id: string }> }>(baseUrl, 'GET', '/api/v1/commerce/expense-categories', session, undefined, undefined, fetchImpl),
      apiReq<{ uoms: Array<{ id: string; isBase?: boolean }> }>(baseUrl, 'GET', '/api/v1/commerce/uoms', session, undefined, undefined, fetchImpl),
    ]);
    return {
      ...session,
      pcsUomId: uoms.uoms.find((u) => u.isBase)?.id ?? uoms.uoms[0]?.id,
      defaultVariantId: prods.products[0]?.variants?.[0]?.id,
      defaultSupplierId: sups.suppliers[0]?.id,
      defaultExpenseCategoryId: cats.categories[0]?.id,
    };
  }
  throw new Error(`Demo store bootstrap failed (${seedRes.status})`);
}

export async function fetchMobileSnapshot(
  baseUrl: string,
  session: MobileSession,
  fetchImpl: typeof fetch = fetch,
): Promise<MobileSnapshot> {
  const date = todayIso();
  const [dash, cust, sup, prod, sales, exp, app, tb, bs] = await Promise.all([
    apiReq<{ kpis: MobileDashboardKpis; dailyTrend: MobileSnapshot['dailyTrend'] }>(baseUrl, 'GET', '/api/v1/commerce/dashboard', session, undefined, undefined, fetchImpl),
    apiReq<{ customers: MobileSnapshot['customers'] }>(baseUrl, 'GET', '/api/v1/commerce/customers', session, undefined, undefined, fetchImpl),
    apiReq<{ suppliers: MobileSnapshot['suppliers'] }>(baseUrl, 'GET', '/api/v1/commerce/suppliers', session, undefined, undefined, fetchImpl),
    apiReq<{ products: MobileSnapshot['products'] }>(baseUrl, 'GET', '/api/v1/commerce/products', session, undefined, undefined, fetchImpl),
    apiReq<{ sales: MobileSnapshot['sales'] }>(baseUrl, 'GET', '/api/v1/commerce/sales', session, undefined, undefined, fetchImpl),
    apiReq<{ expenses: MobileSnapshot['expenses'] }>(baseUrl, 'GET', '/api/v1/commerce/expenses', session, undefined, undefined, fetchImpl),
    apiReq<{ approvals: MobileSnapshot['approvals'] }>(baseUrl, 'GET', '/api/v1/commerce/approvals', session, undefined, undefined, fetchImpl),
    apiReq<{ isBalanced: boolean; totalDebitsPaise: number }>(baseUrl, 'GET', `/api/v1/reports/trial-balance?asOf=${encodeURIComponent(date)}`, session, undefined, undefined, fetchImpl),
    apiReq<{ isBalanced: boolean }>(baseUrl, 'GET', `/api/v1/reports/balance-sheet?asOf=${encodeURIComponent(date)}`, session, undefined, undefined, fetchImpl),
  ]);

  return {
    kpis: dash.kpis,
    dailyTrend: dash.dailyTrend,
    customers: cust.customers,
    suppliers: sup.suppliers,
    products: prod.products,
    sales: sales.sales,
    expenses: exp.expenses,
    approvals: app.approvals,
    trialBalanceBalanced: tb.isBalanced,
    totalDebitsPaise: tb.totalDebitsPaise,
    balanceSheetBalanced: bs.isBalanced,
  };
}

export async function createQuickSale(baseUrl: string, session: MobileSession, qty: number, unitPricePaise: number) {
  if (!session.defaultVariantId) throw new Error('No product variant ready');
  const subtotal = Math.round(qty * unitPricePaise);
  const tax = Math.round(subtotal * 0.18);
  const total = subtotal + tax;
  return apiReq<{ invoiceNumber: string; totalPaise: number }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/sales',
    session,
    {
      saleDate: todayIso(),
      taxMode: 'INTRASTATE',
      lines: [{ variantId: session.defaultVariantId, quantity: `${qty}.000000`, unitPricePaise, discountPaise: 0 }],
      tenders: [{ tenderType: 'CASH', amountPaise: total }],
    },
    `mob-sale-${nonce()}`,
  );
}

export async function createQuickGrn(baseUrl: string, session: MobileSession, qty: number, unitCostPaise: number) {
  if (!session.defaultVariantId || !session.defaultSupplierId) throw new Error('Missing supplier or variant');
  return apiReq<{ grnNumber: string; totalCostPaise: number }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/goods-receipts',
    session,
    {
      supplierId: session.defaultSupplierId,
      receiptDate: todayIso(),
      lines: [{ variantId: session.defaultVariantId, quantity: `${qty}.000000`, unitCostPaise }],
    },
    `mob-grn-${nonce()}`,
  );
}

export async function createQuickExpense(baseUrl: string, session: MobileSession, description: string, amountPaise: number) {
  if (!session.defaultExpenseCategoryId) throw new Error('Missing expense category');
  return apiReq<{ expenseNumber: string }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/expenses',
    session,
    {
      expenseDate: todayIso(),
      categoryId: session.defaultExpenseCategoryId,
      description,
      taxMode: 'EXEMPT',
      subtotalPaise: amountPaise,
      taxPaise: 0,
      paymentStatus: 'PAID',
      paymentMode: 'CASH',
    },
    `mob-exp-${nonce()}`,
  );
}

export async function createQuickCustomer(baseUrl: string, session: MobileSession, displayName: string, phone: string) {
  return apiReq<{ id: string }>(baseUrl, 'POST', '/api/v1/commerce/customers', session, {
    displayName,
    phone: phone.trim() || undefined,
    creditLimitPaise: 200000,
  });
}

export async function approveQuickStocktake(baseUrl: string, session: MobileSession, stocktakeId: string) {
  return apiReq<{ status: string }>(
    baseUrl,
    'POST',
    `/api/v1/commerce/stocktakes/${stocktakeId}/approve`,
    session,
    { notes: 'Approved from Vyavora Android' },
    `mob-st-app-${nonce()}`,
  );
}

export async function loginLiveMobileStore(
  baseUrl: string,
  email: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MobileSession> {
  const login = await apiReq<{ accessToken: string; user: { email: string } }>(
    baseUrl,
    'POST',
    '/api/v1/auth/login',
    undefined,
    { email, password },
    undefined,
    fetchImpl,
  );
  const root = baseUrl.replace(/\/+$/, '');
  const bizRes = await fetchImpl(`${root}/api/v1/businesses`, {
    headers: { authorization: `Bearer ${login.accessToken}` },
  });
  if (!bizRes.ok) throw new Error(`List businesses failed (${bizRes.status})`);
  const bizBody = unwrapApiData<{ businesses: Array<{ id: string; displayName: string }> }>(
    await bizRes.json(),
  );
  const biz = bizBody.businesses[0];
  if (!biz) throw new Error('No business linked to this account');
  return {
    accessToken: login.accessToken,
    businessId: biz.id,
    businessName: biz.displayName,
    email: login.user.email,
  };
}

export async function askMobileAssistant(
  baseUrl: string,
  session: MobileSession,
  text: string,
  language = 'English (India)',
  fetchImpl: typeof fetch = fetch,
) {
  return apiReq<{
    threadId: string;
    intent: string;
    routerSource: string;
    message: { text: string; componentId: string };
  }>(
    baseUrl,
    'POST',
    '/api/v1/assistant/messages',
    session,
    { text, channel: 'VOICE', language },
    undefined,
    fetchImpl,
  );
}

export async function updateMobilePreferences(
  baseUrl: string,
  session: MobileSession,
  prefs: { theme?: 'dark' | 'light'; voiceLanguage?: string; dashboardMode?: 'priority' | 'performance' | 'operations' },
) {
  return apiReq(baseUrl, 'PUT', '/api/v1/commerce/preferences', session, prefs);
}

export async function recordQuickPayment(
  baseUrl: string,
  session: MobileSession,
  customerId: string,
  amountPaise: number,
) {
  return apiReq(
    baseUrl,
    'POST',
    '/api/v1/accounting/subledger/receipts',
    session,
    {
      customerId,
      receiptDate: todayIso(),
      amountPaise,
      paymentMode: 'UPI',
    },
    `mob-rcpt-${nonce()}`,
  );
}

