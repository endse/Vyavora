import { todayIst } from '../lib/dates';
import { newIdempotencyKey } from '../lib/input';
import { unwrapApiData } from './live-e2e-flow';

export interface MobileSession {
  accessToken: string;
  refreshToken?: string | undefined;
  businessId: string;
  businessName: string;
  email: string;
  pcsUomId?: string | undefined;
  defaultVariantId?: string | undefined;
  defaultSupplierId?: string | undefined;
  defaultExpenseCategoryId?: string | undefined;
}

export interface MobileDashboardKpis {
  salesPaise: number | null;
  cogsPaise: number | null;
  expensesPaise: number | null;
  profitPaise: number | null;
  receivablesPaise: number | null;
  payablesPaise: number | null;
  inventoryValuePaise: number | null;
  salesCount: number | null;
  expenseCount: number | null;
  customerCount: number;
  supplierCount: number;
  productCount: number;
  openShortageCount: number;
  pendingStocktakeCount: number;
}

export interface MobileSnapshot {
  kpis: MobileDashboardKpis;
  dailyTrend: Array<{ date: string; salesPaise: number | null; expensesPaise: number | null; profitPaise: number | null }>;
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

export class MobileApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'MobileApiError';
  }
}

let current: MobileSession | null = null;
let onChange: (session: MobileSession | null) => void = () => {};
let renewing: Promise<string | null> | null = null;

/** Tells this module who is signed in, so it can renew the sign-in when it expires. */
export function setCurrentSession(session: MobileSession | null): void {
  current = session;
}

/** The newest sign-in. A copy held since before a request may have expired tokens. */
export function getCurrentSession(): MobileSession | null {
  return current;
}

/** Called when the sign-in is renewed, or ends because it can no longer be renewed. */
export function onSessionChange(listener: (session: MobileSession | null) => void): () => void {
  onChange = listener;
  return () => {
    onChange = () => {};
  };
}

/**
 * Access tokens last 15 minutes. Swaps an expired one for a new one and returns it, or null when
 * the person has to sign in again. A refresh token works once, and using it twice signs the person
 * out everywhere, so requests sent together share one renewal.
 */
function renewToken(baseUrl: string, expired: MobileSession, fetchImpl: typeof fetch): Promise<string | null> {
  const session = current;
  if (!session || session.email !== expired.email) return Promise.resolve(null);
  if (session.accessToken !== expired.accessToken) return Promise.resolve(session.accessToken);
  const { refreshToken } = session;
  if (!refreshToken) return Promise.resolve(null);
  renewing ??= (async () => {
    // Signing out while the renewal is on its way must stay signed out.
    const stillSignedIn = () => current?.refreshToken === refreshToken;
    try {
      const tokens = await sendReq<{ accessToken: string; refreshToken: string }>(
        baseUrl, 'POST', '/api/v1/auth/refresh', undefined, { refreshToken }, undefined, fetchImpl,
      );
      if (!current || !stillSignedIn()) return null;
      current = { ...current, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
      onChange(current);
      return tokens.accessToken;
    } catch (e) {
      if (!(e instanceof MobileApiError) || e.status !== 401) throw e;
      if (stillSignedIn()) {
        current = null;
        onChange(null);
      }
      return null;
    } finally {
      renewing = null;
    }
  })();
  return renewing;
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
  try {
    return await sendReq<T>(baseUrl, method, path, session, body, idemKey, fetchImpl);
  } catch (e) {
    if (!session || !(e instanceof MobileApiError) || e.status !== 401) throw e;
    const accessToken = await renewToken(baseUrl, session, fetchImpl);
    if (!accessToken) throw e;
    return sendReq<T>(baseUrl, method, path, { ...session, accessToken }, body, idemKey, fetchImpl);
  }
}

async function sendReq<T>(
  baseUrl: string,
  method: string,
  path: string,
  session: MobileSession | undefined,
  body: unknown,
  idemKey: string | undefined,
  fetchImpl: typeof fetch,
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (session) {
    headers.authorization = `Bearer ${session.accessToken}`;
    if (session.businessId) headers['x-business-id'] = session.businessId;
  }
  if (idemKey) headers['idempotency-key'] = idemKey;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}${path}`, init);
  } catch {
    throw new MobileApiError(0, 'NETWORK', 'Could not reach Vyavora. Check the internet connection and try again.');
  }
  if (!res.ok) throw await readError(res);
  return unwrapApiData<T>(await res.json());
}

async function readError(res: Response): Promise<MobileApiError> {
  let error: { code?: string; message?: string } | undefined;
  try {
    error = ((await res.json()) as { error?: typeof error }).error;
  } catch {
    // Not a Vyavora reply, for example a proxy's own error page.
  }
  const code = error?.code ?? 'UNKNOWN';
  if (code === 'IDEMPOTENCY_CONFLICT') {
    return new MobileApiError(
      res.status,
      code,
      'This may already be saved with the earlier details. Close this form and check the list before saving it again.',
    );
  }
  return new MobileApiError(res.status, code, error?.message ?? `The server could not do this (error ${res.status}). Try again.`);
}

/** Ends the sign-in on the server too. The phone signs out even when this cannot reach it. */
export async function logoutMobile(baseUrl: string, session: MobileSession, fetchImpl: typeof fetch = fetch): Promise<void> {
  const logout = (accessToken: string) =>
    sendReq(baseUrl, 'POST', '/api/v1/auth/logout', { ...session, accessToken }, undefined, undefined, fetchImpl);
  try {
    await logout(session.accessToken);
  } catch (e) {
    if (!(e instanceof MobileApiError) || e.status !== 401 || !session.refreshToken) throw e;
    const { accessToken } = await sendReq<{ accessToken: string }>(
      baseUrl, 'POST', '/api/v1/auth/refresh', undefined, { refreshToken: session.refreshToken }, undefined, fetchImpl,
    );
    await logout(accessToken);
  }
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
      refreshToken?: string;
      user: { email: string };
      business: { id: string; displayName: string };
    }>(await seedRes.json());
    const session: MobileSession = {
      accessToken: seeded.accessToken,
      refreshToken: seeded.refreshToken,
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
  const date = todayIst();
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

export async function createQuickSale(baseUrl: string, session: MobileSession, quantity: string, unitPricePaise: number, key: string) {
  if (!session.defaultVariantId) throw new Error('Choosing an item on the phone is not ready yet. Record this sale on the web.');
  const sale = {
    saleDate: todayIst(),
    lines: [{ variantId: session.defaultVariantId, quantity, unitPricePaise, discountPaise: 0 }],
  };
  // The server knows the item's tax rate, so it works out what the customer pays.
  const quote = await apiReq<{ totalPaise: number }>(baseUrl, 'POST', '/api/v1/commerce/sales/quote', session, sale);
  return apiReq<{ invoiceNumber: string; totalPaise: number }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/sales',
    session,
    { ...sale, tenders: [{ tenderType: 'CASH', amountPaise: quote.totalPaise }] },
    key,
  );
}

export async function createQuickGrn(baseUrl: string, session: MobileSession, quantity: string, unitCostPaise: number, key: string) {
  if (!session.defaultVariantId || !session.defaultSupplierId) throw new Error('Choosing an item and supplier on the phone is not ready yet. Record this on the web.');
  return apiReq<{ grnNumber: string; totalCostPaise: number }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/goods-receipts',
    session,
    {
      supplierId: session.defaultSupplierId,
      receiptDate: todayIst(),
      lines: [{ variantId: session.defaultVariantId, quantity, unitCostPaise }],
    },
    key,
  );
}

export async function createQuickExpense(baseUrl: string, session: MobileSession, description: string, amountPaise: number, key: string) {
  if (!session.defaultExpenseCategoryId) throw new Error('Choosing an expense category on the phone is not ready yet. Record this on the web.');
  return apiReq<{ expenseNumber: string }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/expenses',
    session,
    {
      expenseDate: todayIst(),
      categoryId: session.defaultExpenseCategoryId,
      description,
      taxMode: 'EXEMPT',
      subtotalPaise: amountPaise,
      taxPaise: 0,
      paymentStatus: 'PAID',
      paymentMode: 'CASH',
    },
    key,
  );
}

export async function createQuickCustomer(baseUrl: string, session: MobileSession, displayName: string, phone: string) {
  return apiReq<{ id: string }>(baseUrl, 'POST', '/api/v1/commerce/customers', session, {
    displayName,
    phone: phone.trim() || undefined,
  });
}

export async function approveQuickStocktake(baseUrl: string, session: MobileSession, stocktakeId: string) {
  return apiReq<{ status: string }>(
    baseUrl,
    'POST',
    `/api/v1/commerce/stocktakes/${stocktakeId}/approve`,
    session,
    { notes: 'Approved from Vyavora Android' },
    newIdempotencyKey(),
  );
}

export async function loginLiveMobileStore(
  baseUrl: string,
  emailOrPhone: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
  totpCode?: string,
): Promise<MobileSession> {
  const identity = emailOrPhone.includes('@') ? { email: emailOrPhone.trim() } : { phone: emailOrPhone };
  const login = await apiReq<{ accessToken: string; refreshToken?: string; user: { email: string } }>(
    baseUrl,
    'POST',
    '/api/v1/auth/login',
    undefined,
    { ...identity, password, ...(totpCode ? { totpCode } : {}) },
    undefined,
    fetchImpl,
  );
  const signedIn: MobileSession = {
    accessToken: login.accessToken,
    refreshToken: login.refreshToken,
    businessId: '',
    businessName: '',
    email: login.user.email,
  };
  const { businesses } = await apiReq<{ businesses: Array<{ id: string; displayName: string }> }>(
    baseUrl, 'GET', '/api/v1/businesses', signedIn, undefined, undefined, fetchImpl,
  );
  const biz = businesses[0];
  if (!biz) throw new Error('No business linked to this account');
  return { ...signedIn, businessId: biz.id, businessName: biz.displayName };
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

/** Records cash received from a customer. */
export async function recordQuickPayment(
  baseUrl: string,
  session: MobileSession,
  customerId: string,
  amountPaise: number,
  key: string,
  fetchImpl: typeof fetch = fetch,
) {
  const tills = await apiReq<Array<{ id: string; accountKind: string; isActive: boolean }>>(
    baseUrl, 'GET', '/api/v1/accounting/cash-bank-accounts', session, undefined, undefined, fetchImpl,
  );
  let till = tills.find((t) => t.accountKind === 'CASH' && t.isActive);
  if (!till) {
    const accounts = await apiReq<Array<{ id: string; code: string }>>(
      baseUrl, 'GET', '/api/v1/accounting/accounts', session, undefined, undefined, fetchImpl,
    );
    const cash = accounts.find((a) => a.code === '1010');
    if (!cash) throw new Error('The cash account (1010) is missing from the accounts list.');
    till = await apiReq<{ id: string; accountKind: string; isActive: boolean }>(
      baseUrl,
      'POST',
      '/api/v1/accounting/cash-bank-accounts',
      session,
      { type: 'CASH', name: 'Cash', ledgerAccountId: cash.id },
      undefined,
      fetchImpl,
    );
  }
  return apiReq(
    baseUrl,
    'POST',
    '/api/v1/accounting/subledger/receipts',
    session,
    { customerId, cashBankAccountId: till.id, receiptDate: todayIst(), amountPaise, allocations: [], reference: 'Cash' },
    key,
    fetchImpl,
  );
}

export async function listUserBusinessesMobile(baseUrl: string, session: MobileSession) {
  return apiReq<{ businesses: Array<{ id: string; displayName: string; legalName: string }> }>(
    baseUrl,
    'GET',
    '/api/v1/businesses',
    session,
  );
}

export async function createNewBusinessMobile(baseUrl: string, session: MobileSession, displayName: string) {
  return apiReq<{ business: { id: string; displayName: string } }>(baseUrl, 'POST', '/api/v1/businesses', session, {
    displayName,
    legalName: displayName,
    baseCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    fiscalYearStartMonth: 4,
  });
}

/** The shop's own details. All of them are printed on its bills. */
export interface ShopDetails {
  displayName: string;
  legalName: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  billTrialCopy: boolean;
}

export async function getShopDetailsMobile(baseUrl: string, session: MobileSession, fetchImpl: typeof fetch = fetch) {
  const { business } = await apiReq<{ business: ShopDetails }>(
    baseUrl, 'GET', `/api/v1/businesses/${session.businessId}`, session, undefined, undefined, fetchImpl,
  );
  return business;
}

export async function saveShopDetailsMobile(
  baseUrl: string,
  session: MobileSession,
  details: Omit<ShopDetails, 'gstin'> & { gstin?: string },
  fetchImpl: typeof fetch = fetch,
) {
  const { business } = await apiReq<{ business: ShopDetails }>(
    baseUrl, 'PATCH', `/api/v1/businesses/${session.businessId}`, session, details, undefined, fetchImpl,
  );
  return business;
}

export async function getCustomerDetailMobile(baseUrl: string, session: MobileSession, customerId: string) {
  return apiReq<{
    customer: { id: string; displayName: string; phone?: string | null; email?: string | null; creditLimitPaise: number; outstandingPaise: number };
    purchases: Array<{ id: string; invoiceNumber: string; saleDate: string; totalPaise: number; status: string }>;
    ledger: Array<{ id: string; docType: string; docNumber: string; docDate: string; totalPaise: number }>;
  }>(baseUrl, 'GET', `/api/v1/commerce/customers/${customerId}`, session);
}

export async function getSaleDetailMobile(baseUrl: string, session: MobileSession, saleId: string) {
  return apiReq<{
    id: string;
    invoiceNumber: string;
    saleDate: string;
    totalPaise: number;
    paidPaise: number;
    creditPaise: number;
    status: string;
    lines: Array<{ id: string; variantId: string; quantity: string; returnedBaseQty: string; lineTotalPaise: number }>;
    tenders: Array<{ id: string; tenderType: string; amountPaise: number }>;
    returns: Array<{ id: string; creditNoteNumber: string; totalPaise: number }>;
    attachments: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
  }>(baseUrl, 'GET', `/api/v1/commerce/sales/${saleId}`, session);
}

export async function createSalesReturnMobile(baseUrl: string, session: MobileSession, saleId: string, saleLineId: string, qty = '1.000000') {
  return apiReq<{ creditNoteNumber: string; totalPaise: number }>(
    baseUrl,
    'POST',
    `/api/v1/commerce/sales/${saleId}/returns`,
    session,
    { returnDate: todayIst(), reason: 'Mobile customer return', lines: [{ saleLineId, quantity: qty }] },
    newIdempotencyKey(),
  );
}

export async function getSupplierDetailMobile(baseUrl: string, session: MobileSession, supplierId: string) {
  return apiReq<{
    supplier: { id: string; displayName: string; gstin?: string | null; creditTermsDays: number; totalBilledPaise: number };
    bills: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; billDate: string; totalPaise: number; reviewStatus: string }>;
    purchaseOrders: Array<{ id: string; poNumber: string; status: string; expectedTotalPaise: number }>;
  }>(baseUrl, 'GET', `/api/v1/commerce/suppliers/${supplierId}`, session);
}

export async function listSupplierBillsMobile(baseUrl: string, session: MobileSession) {
  return apiReq<{
    bills: Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; supplierId: string; billDate: string; totalPaise: number; reviewStatus?: string }>;
  }>(baseUrl, 'GET', '/api/v1/commerce/supplier-bills', session);
}

export async function getSupplierBillDetailMobile(baseUrl: string, session: MobileSession, billId: string) {
  return apiReq<{
    id: string;
    billNumber: string;
    supplierInvoiceNumber: string;
    totalPaise: number;
    subtotalPaise: number;
    reviewStatus: string;
    attachments: Array<{ id: string; fileName: string; sizeBytes: number }>;
  }>(baseUrl, 'GET', `/api/v1/commerce/supplier-bills/${billId}`, session);
}

export async function updateBillReviewMobile(baseUrl: string, session: MobileSession, billId: string, reviewStatus: 'REVIEW' | 'APPROVED' | 'CORRECTION') {
  return apiReq<{ id: string; reviewStatus: string }>(
    baseUrl,
    'PATCH',
    `/api/v1/commerce/supplier-bills/${billId}/review-status`,
    session,
    { reviewStatus },
  );
}

export async function createPurchaseOrderMobile(baseUrl: string, session: MobileSession, supplierId: string, variantId: string, qty: number, unitCostPaise: number) {
  return apiReq<{ id: string; poNumber: string }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/purchase-orders',
    session,
    { supplierId, orderDate: todayIst(), lines: [{ variantId, quantity: `${qty}.000000`, unitCostPaise }] },
  );
}

export async function createBlindStocktakeMobile(baseUrl: string, session: MobileSession, variantId: string) {
  return apiReq<{ id: string; stocktakeNumber: string }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/stocktakes',
    session,
    { stocktakeDate: todayIst(), blindCount: true, variantIds: [variantId] },
  );
}

export async function submitStocktakeCountMobile(baseUrl: string, session: MobileSession, stocktakeId: string, variantId: string, countedQty: string) {
  return apiReq<{ id: string; status: string }>(
    baseUrl,
    'POST',
    `/api/v1/commerce/stocktakes/${stocktakeId}/count`,
    session,
    { lines: [{ variantId, countedQty }] },
  );
}

export async function listCoaAccountsMobile(baseUrl: string, session: MobileSession) {
  const res = await apiReq<
    | Array<{ id: string; code: string; name: string; accountType: string }>
    | { accounts?: Array<{ id: string; code: string; name: string; accountType: string }> }
  >(baseUrl, 'GET', '/api/v1/accounting/accounts', session);
  const accounts = Array.isArray(res) ? res : Array.isArray(res?.accounts) ? res.accounts : [];
  return { accounts };
}

export async function listAssistantThreadsMobile(baseUrl: string, session: MobileSession) {
  return apiReq<{ threads: Array<{ id: string; title: string; channel: string; updatedAt: string }> }>(
    baseUrl,
    'GET',
    '/api/v1/assistant/threads',
    session,
  );
}

export async function uploadSampleBillAttachmentMobile(baseUrl: string, session: MobileSession, entityType: 'SALE' | 'SUPPLIER_BILL', entityId: string, fileName: string, textBody: string) {
  // Pure JS base64 encode (works in Hermes without Node Buffer)
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let base64 = '';
  let i = 0;
  while (i < textBody.length) {
    const a = textBody.charCodeAt(i++);
    const b = i < textBody.length ? textBody.charCodeAt(i++) : NaN;
    const c = i < textBody.length ? textBody.charCodeAt(i++) : NaN;
    base64 += chars[a >> 2];
    base64 += chars[((a & 3) << 4) | (Number.isNaN(b) ? 0 : b >> 4)];
    base64 += Number.isNaN(b) ? '=' : chars[((b & 15) << 2) | (Number.isNaN(c) ? 0 : c >> 6)];
    base64 += Number.isNaN(c) ? '=' : chars[c & 63];
  }
  return apiReq<{ id: string; fileName: string; sha256Hex: string }>(
    baseUrl,
    'POST',
    '/api/v1/attachments',
    session,
    { entityType, entityId, fileName, mimeType: 'text/plain', contentBase64: base64 },
  );
}



export interface MobileAgentAction {
  id: string;
  status: string;
  preview: { title: string; rows: Array<{ label: string; value: string }>; warnings: string[] };
  payloadHash: string;
  needsSecondApprover: boolean;
}

export async function listAgentActionsMobile(baseUrl: string, session: MobileSession, fetchImpl: typeof fetch = fetch) {
  return apiReq<{ actions: MobileAgentAction[] }>(
    baseUrl, 'GET', '/api/v1/assistant/actions', session, undefined, undefined, fetchImpl,
  );
}

/** Approval sends back the fingerprint of the card the person saw. */
export async function decideAgentActionMobile(
  baseUrl: string,
  session: MobileSession,
  action: MobileAgentAction,
  decision: 'approve' | 'reject',
  fetchImpl: typeof fetch = fetch,
) {
  return apiReq<MobileAgentAction>(
    baseUrl,
    'POST',
    `/api/v1/assistant/actions/${action.id}/${decision}`,
    session,
    decision === 'approve' ? { payloadHash: action.payloadHash } : {},
    undefined,
    fetchImpl,
  );
}
