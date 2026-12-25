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
  const sale = {
    saleDate: todayIso(),
    lines: [{ variantId: session.defaultVariantId, quantity: qty.toFixed(6), unitPricePaise, discountPaise: 0 }],
  };
  // The server knows the item's tax rate, so it works out what the customer pays.
  const quote = await apiReq<{ totalPaise: number }>(baseUrl, 'POST', '/api/v1/commerce/sales/quote', session, sale);
  return apiReq<{ invoiceNumber: string; totalPaise: number }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/sales',
    session,
    { ...sale, tenders: [{ tenderType: 'CASH', amountPaise: quote.totalPaise }] },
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
  emailOrPhone: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
  totpCode?: string,
): Promise<MobileSession> {
  const identity = emailOrPhone.includes('@') ? { email: emailOrPhone.trim() } : { phone: emailOrPhone };
  const login = await apiReq<{ accessToken: string; user: { email: string } }>(
    baseUrl,
    'POST',
    '/api/v1/auth/login',
    undefined,
    { ...identity, password, ...(totpCode ? { totpCode } : {}) },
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
  reference = 'UPI',
) {
  const cbRes = await apiReq<{ cashBankAccounts?: Array<{ id: string }>; accounts?: Array<{ id: string }> }>(
    baseUrl,
    'GET',
    '/api/v1/accounting/cash-bank-accounts',
    session,
  );
  let cashBankAccountId = (cbRes.cashBankAccounts ?? cbRes.accounts ?? [])[0]?.id;
  if (!cashBankAccountId) {
    const coa = await apiReq<
      | Array<{ id: string; code: string }>
      | { accounts: Array<{ id: string; code: string }> }
    >(baseUrl, 'GET', '/api/v1/accounting/accounts', session);
    const accList = Array.isArray(coa) ? coa : coa.accounts ?? [];
    const cashGl = accList.find((a) => a.code === '1010') ?? accList.find((a) => a.code === '1020');
    if (!cashGl) throw new Error('Cash/Bank GL account (1010/1020) not found');
    const created = await apiReq<{ id: string }>(
      baseUrl,
      'POST',
      '/api/v1/accounting/cash-bank-accounts',
      session,
      { name: 'Main Cash Till', kind: 'CASH', accountId: cashGl.id },
    );
    cashBankAccountId = created.id;
  }
  return apiReq(
    baseUrl,
    'POST',
    '/api/v1/accounting/subledger/receipts',
    session,
    {
      customerId,
      cashBankAccountId,
      receiptDate: todayIso(),
      amountPaise,
      allocations: [],
      reference,
    },
    `mob-rcpt-${nonce()}`,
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
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/v1/businesses`, {
    method: 'POST',
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      displayName,
      legalName: `${displayName} Pvt Ltd`,
      baseCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      fiscalYearStartMonth: 4,
    }),
  });
  if (!res.ok) throw new Error(`Create business failed (${res.status})`);
  return unwrapApiData<{ business: { id: string; displayName: string } }>(await res.json());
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
    { returnDate: todayIso(), reason: 'Mobile customer return', lines: [{ saleLineId, quantity: qty }] },
    `mob-sret-${nonce()}`,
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
    { supplierId, orderDate: todayIso(), lines: [{ variantId, quantity: `${qty}.000000`, unitCostPaise }] },
  );
}

export async function createBlindStocktakeMobile(baseUrl: string, session: MobileSession, variantId: string) {
  return apiReq<{ id: string; stocktakeNumber: string }>(
    baseUrl,
    'POST',
    '/api/v1/commerce/stocktakes',
    session,
    { stocktakeDate: todayIso(), blindCount: true, variantIds: [variantId] },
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
