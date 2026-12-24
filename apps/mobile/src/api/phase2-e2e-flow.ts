import { fetchApiHealth, unwrapApiData } from './live-e2e-flow';

export const PHASE2_ACTION_COUNT = 30;

export interface Phase2ActionResult {
  index: number;
  label: string;
  route: string;
  ok: boolean;
  detail: string;
  elapsedMs: number;
}

export interface Phase2E2eResult {
  ok: boolean;
  businessId: string;
  totalActions: number;
  passedActions: number;
  actions: Phase2ActionResult[];
  grniBalancePaise: number;
  finalValuationPaise: number;
  inventoryGlPaise: number;
  trialBalanceBalanced: boolean;
  balanceSheetBalanced: boolean;
  elapsedMs: number;
}

function makeUuidLike(): string {
  const hex = '0123456789abcdef';
  const seg = (len: number) =>
    Array.from({ length: len }, () => hex[Math.floor(Math.random() * 16)]).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-a${seg(3)}-${seg(12)}`;
}

function makePhone(): string {
  const digits = Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)).join('');
  return `+9198${digits}`;
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function runLivePhase2CommerceFlow(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
  onProgress?: (action: Phase2ActionResult) => void,
): Promise<Phase2E2eResult> {
  const startedAt = Date.now();
  const root = baseUrl.replace(/\/$/, '');
  const nonce = makeUuidLike().slice(0, 8);
  const date = todayIsoDate();
  const actions: Phase2ActionResult[] = [];

  async function req<T>(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: unknown,
    expectedStatus?: number,
  ): Promise<{ status: number; data: T }> {
    const init: RequestInit = {
      method,
      headers: {
        ...headers,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    };
    const res = await fetchImpl(`${root}${path}`, init);
    const text = await res.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }
    if (expectedStatus !== undefined) {
      if (res.status !== expectedStatus) {
        throw new Error(`${method} ${path} expected HTTP ${expectedStatus}, got ${res.status}: ${text.slice(0, 180)}`);
      }
    } else if (!res.ok) {
      throw new Error(`${method} ${path} failed (${res.status}): ${text.slice(0, 180)}`);
    }
    return { status: res.status, data: unwrapApiData<T>(parsed) };
  }

  async function step(
    label: string,
    route: string,
    fn: () => Promise<string>,
  ): Promise<void> {
    const t0 = Date.now();
    try {
      const detail = await fn();
      const entry: Phase2ActionResult = {
        index: actions.length + 1,
        label,
        route,
        ok: true,
        detail,
        elapsedMs: Date.now() - t0,
      };
      actions.push(entry);
      onProgress?.(entry);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const entry: Phase2ActionResult = {
        index: actions.length + 1,
        label,
        route,
        ok: false,
        detail,
        elapsedMs: Date.now() - t0,
      };
      actions.push(entry);
      onProgress?.(entry);
      throw new Error(`Phase 2 action "${label}" (${route}) failed: ${detail}`);
    }
  }

  // Prerequisites: Health + Register + Business
  const health = await fetchApiHealth(root, fetchImpl);
  if (health.status !== 'ok') {
    throw new Error(`API unhealthy: ${JSON.stringify(health)}`);
  }

  const reg = await req<{ accessToken?: string }>('POST', '/api/v1/auth/register', {}, {
    email: `android-p2-${nonce}@vyavora.test`,
    fullName: 'OnePlus Phase2 Owner',
    password: 'StrongPassword#2026',
  });
  if (!reg.data.accessToken) {
    throw new Error('Register response missing accessToken');
  }
  const authHeader = { authorization: `Bearer ${reg.data.accessToken}` };

  const biz = await req<{ business?: { id?: string } }>('POST', '/api/v1/businesses', authHeader, {
    legalName: `OnePlus Commerce ${nonce} Pvt Ltd`,
    displayName: `OnePlus Commerce ${nonce}`,
    baseCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    fiscalYearStartMonth: 4,
  });
  const businessId = biz.data.business?.id;
  if (!businessId) {
    throw new Error('Create business response missing business.id');
  }
  const h = { ...authHeader, 'x-business-id': businessId };
  const idem = (tag: string) => ({ ...h, 'idempotency-key': `p2-${nonce}-${tag}` });

  // Shared state across the 30 CommerceController actions
  const phone = makePhone();
  const barcode = `890${nonce.replace(/[^0-9]/g, '1').padEnd(10, '7').slice(0, 10)}`;
  let customerId = '';
  let supplierId = '';
  let pcsUomId = '';
  let boxUomId = '';
  let variant1LId = '';
  let variant500mlId = '';
  let poId = '';
  let poLineId = '';
  let grn1Id = '';
  let grn2Id = '';
  let bill1Id = '';
  let sale1Id = '';
  let sale1LineId = '';
  let stocktakeId = '';
  let expenseCategoryId = '';

  // --- 1..5 Counterparties ---
  await step('Create Customer', 'POST /commerce/customers', async () => {
    const res = await req<{ id: string; customerAccountId?: string }>(
      'POST',
      '/api/v1/commerce/customers',
      h,
      { displayName: 'Sita Store', phone, creditLimitPaise: 500000 },
    );
    customerId = res.data.id;
    return `id=${customerId.slice(0, 8)}`;
  });

  await step('List Customers', 'GET /commerce/customers', async () => {
    const res = await req<{ customers: Array<{ id: string }> }>('GET', '/api/v1/commerce/customers', h);
    if (res.data.customers.length < 1) throw new Error('Expected at least 1 customer');
    return `count=${res.data.customers.length}`;
  });

  await step('Lookup Customer Phone', 'GET /commerce/customers/lookup', async () => {
    const res = await req<{ id: string }>(
      'GET',
      `/api/v1/commerce/customers/lookup?phone=${encodeURIComponent(phone)}`,
      h,
    );
    if (res.data.id !== customerId) throw new Error('Phone lookup returned wrong customer');
    return `matched=${res.data.id.slice(0, 8)}`;
  });

  await step('Create Supplier', 'POST /commerce/suppliers', async () => {
    const res = await req<{ id: string; supplierAccountId?: string }>(
      'POST',
      '/api/v1/commerce/suppliers',
      h,
      { displayName: 'Bharat Mills', gstin: '27AAPFU0939F1ZV', creditTermsDays: 30 },
    );
    supplierId = res.data.id;
    return `id=${supplierId.slice(0, 8)}`;
  });

  await step('List Suppliers', 'GET /commerce/suppliers', async () => {
    const res = await req<{ suppliers: Array<{ id: string }> }>('GET', '/api/v1/commerce/suppliers', h);
    if (res.data.suppliers.length < 1) throw new Error('Expected at least 1 supplier');
    return `count=${res.data.suppliers.length}`;
  });

  // --- 6..12 UOMs, Locations & Catalog ---
  await step('Create UOMs', 'POST /commerce/uoms', async () => {
    const pcs = await req<{ id: string }>('POST', '/api/v1/commerce/uoms', h, {
      code: 'PCS',
      name: 'Pieces',
      dimension: 'COUNT',
      isBase: true,
    });
    const box = await req<{ id: string }>('POST', '/api/v1/commerce/uoms', h, {
      code: 'BOX',
      name: 'Box of 12',
      dimension: 'COUNT',
      isBase: false,
    });
    pcsUomId = pcs.data.id;
    boxUomId = box.data.id;
    return 'PCS + BOX';
  });

  await step('List UOMs', 'GET /commerce/uoms', async () => {
    const res = await req<{ uoms: Array<unknown> }>('GET', '/api/v1/commerce/uoms', h);
    if (res.data.uoms.length < 2) throw new Error('Expected 2 UOMs');
    return `count=${res.data.uoms.length}`;
  });

  await step('Create UOM Conversion', 'POST /commerce/uoms/conversions', async () => {
    await req('POST', '/api/v1/commerce/uoms/conversions', h, {
      fromUomId: boxUomId,
      toUomId: pcsUomId,
      factor: '12.000000',
    });
    return '1 BOX = 12 PCS';
  });

  await step('List Default Location', 'GET /commerce/locations', async () => {
    const res = await req<{ locations: Array<{ isDefault: boolean }> }>(
      'GET',
      '/api/v1/commerce/locations',
      h,
    );
    if (res.data.locations.length !== 1 || !res.data.locations[0]?.isDefault) {
      throw new Error('Expected single default MAIN location');
    }
    return 'MAIN (default)';
  });

  await step('Create Product + 2 Variants', 'POST /commerce/products', async () => {
    const res = await req<{ isPublished?: boolean; variants: Array<{ id: string }> }>(
      'POST',
      '/api/v1/commerce/products',
      h,
      {
        name: 'Mustard Oil',
        hsnSac: '1514',
        taxRatePercent: '18.0000',
        baseUomId: pcsUomId,
        stockMode: 'BASE',
        pickingPolicy: 'FIFO',
        variants: [
          {
            sku: `OIL-1L-${nonce}`,
            barcode,
            name: '1L Bottle',
            sellingPricePaise: 20000,
            purchasePricePaise: 10000,
            maxDiscountPercent: '10.0000',
          },
          {
            sku: `OIL-500ML-${nonce}`,
            name: '500ml Pouch',
            sellingPricePaise: 11000,
            purchasePricePaise: 5000,
            maxDiscountPercent: '10.0000',
          },
        ],
      },
    );
    if (res.data.isPublished !== false) throw new Error('PD-045: product must default unpublished');
    variant1LId = res.data.variants[0]!.id;
    variant500mlId = res.data.variants[1]!.id;
    return '2 variants (unpublished)';
  });

  await step('List Products', 'GET /commerce/products', async () => {
    const res = await req<{ products: Array<unknown> }>('GET', '/api/v1/commerce/products', h);
    if (res.data.products.length < 1) throw new Error('Expected at least 1 product');
    return `count=${res.data.products.length}`;
  });

  await step('Barcode Lookup', 'GET /commerce/variants/by-barcode/:barcode', async () => {
    const res = await req<{ id: string }>(
      'GET',
      `/api/v1/commerce/variants/by-barcode/${encodeURIComponent(barcode)}`,
      h,
    );
    if (res.data.id !== variant1LId) throw new Error('Barcode lookup returned wrong variant');
    return `sku=OIL-1L`;
  });

  // --- 13..17 Procurement ---
  await step('Create Purchase Order', 'POST /commerce/purchase-orders', async () => {
    const res = await req<{ id: string; poNumber?: string; lines: Array<{ id: string }> }>(
      'POST',
      '/api/v1/commerce/purchase-orders',
      h,
      {
        supplierId,
        orderDate: date,
        lines: [{ variantId: variant1LId, quantity: '20.000000', unitCostPaise: 10000 }],
      },
    );
    poId = res.data.id;
    poLineId = res.data.lines[0]!.id;
    return res.data.poNumber ?? 'PO OK';
  });

  await step('List Purchase Orders', 'GET /commerce/purchase-orders', async () => {
    const res = await req<{ purchaseOrders: Array<unknown> }>(
      'GET',
      '/api/v1/commerce/purchase-orders',
      h,
    );
    if (res.data.purchaseOrders.length < 1) throw new Error('Expected at least 1 PO');
    return `count=${res.data.purchaseOrders.length}`;
  });

  await step('Create Partial GRNs (2x)', 'POST /commerce/goods-receipts', async () => {
    const g1 = await req<{ id: string; totalCostPaise: number }>(
      'POST',
      '/api/v1/commerce/goods-receipts',
      idem('grn-1'),
      {
        poId,
        supplierId,
        receiptDate: date,
        lines: [{ poLineId, variantId: variant1LId, quantity: '10.000000', unitCostPaise: 10000, batchCode: 'B1' }],
      },
    );
    const g2 = await req<{ id: string; totalCostPaise: number }>(
      'POST',
      '/api/v1/commerce/goods-receipts',
      idem('grn-2'),
      {
        poId,
        supplierId,
        receiptDate: date,
        lines: [{ poLineId, variantId: variant1LId, quantity: '10.000000', unitCostPaise: 12000, batchCode: 'B2' }],
      },
    );
    grn1Id = g1.data.id;
    grn2Id = g2.data.id;
    return `cost=${g1.data.totalCostPaise + g2.data.totalCostPaise}p`;
  });

  await step('Supplier Bills + Dup 409', 'POST /commerce/supplier-bills', async () => {
    const b1 = await req<{ id: string }>('POST', '/api/v1/commerce/supplier-bills', idem('bill-1'), {
      supplierId,
      supplierInvoiceNumber: `BOM-${nonce}-1`,
      billDate: date,
      grnId: grn1Id,
      taxMode: 'INTRASTATE',
      subtotalPaise: 100000,
      taxPaise: 18000,
    });
    bill1Id = b1.data.id;

    // Duplicate supplier invoice must be rejected with 409
    await req(
      'POST',
      '/api/v1/commerce/supplier-bills',
      idem('bill-1-dup'),
      {
        supplierId,
        supplierInvoiceNumber: `BOM-${nonce}-1`,
        billDate: date,
        taxMode: 'INTRASTATE',
        subtotalPaise: 100000,
        taxPaise: 18000,
      },
      409,
    );

    await req('POST', '/api/v1/commerce/supplier-bills', idem('bill-2'), {
      supplierId,
      supplierInvoiceNumber: `BOM-${nonce}-2`,
      billDate: date,
      grnId: grn2Id,
      taxMode: 'INTRASTATE',
      subtotalPaise: 120000,
      taxPaise: 21600,
    });
    return '2 bills + dup 409';
  });

  await step('Purchase Return (1 PCS)', 'POST /commerce/purchase-returns', async () => {
    const pr = await req<{ totalCostPaise: number; debitNoteNumber?: string }>(
      'POST',
      '/api/v1/commerce/purchase-returns',
      idem('pret-1'),
      {
        supplierId,
        billId: bill1Id,
        returnDate: date,
        reason: 'Damaged cap',
        taxMode: 'INTRASTATE',
        taxPaise: 1800,
        lines: [{ variantId: variant1LId, quantity: '1.000000', unitCostPaise: 10000 }],
      },
    );
    if (pr.data.totalCostPaise !== 10000) {
      throw new Error(`Expected 10000p purchase return cost, got ${pr.data.totalCostPaise}`);
    }
    return pr.data.debitNoteNumber ?? '10000p';
  });

  // --- 18 Repack ---
  await step('Repack 1L -> 2x500ml', 'POST /commerce/inventory/repack', async () => {
    const rp = await req<{ transferredCostPaise: number }>(
      'POST',
      '/api/v1/commerce/inventory/repack',
      h,
      {
        jobDate: date,
        sourceVariantId: variant1LId,
        sourceQty: '1.000000',
        targetVariantId: variant500mlId,
        targetQty: '2.000000',
        notes: 'Break bulk bottle into 2 pouches',
      },
    );
    if (rp.data.transferredCostPaise !== 10000) {
      throw new Error(`Expected 10000p repack cost, got ${rp.data.transferredCostPaise}`);
    }
    return `xfer=${rp.data.transferredCostPaise}p`;
  });

  // --- 19..21 Sales, Replay, List & Return ---
  await step('Split-Tender Sale + Replay', 'POST /commerce/sales', async () => {
    const payload = {
      customerId,
      saleDate: date,
      taxMode: 'INTRASTATE',
      lines: [{ variantId: variant1LId, quantity: '15.000000', unitPricePaise: 20000, discountPaise: 0 }],
      tenders: [
        { tenderType: 'CASH', amountPaise: 154000 },
        { tenderType: 'CREDIT', amountPaise: 200000 },
      ],
    };
    const s1 = await req<{ id: string; cogsPaise: number; lines: Array<{ id: string }> }>(
      'POST',
      '/api/v1/commerce/sales',
      idem('sale-1'),
      payload,
    );
    const replay = await req<{ id: string }>(
      'POST',
      '/api/v1/commerce/sales',
      idem('sale-1'),
      payload,
    );
    if (replay.data.id !== s1.data.id) throw new Error('Idempotent sale replay returned different ID');
    sale1Id = s1.data.id;
    sale1LineId = s1.data.lines[0]!.id;
    if (s1.data.cogsPaise !== 164000) {
      throw new Error(`Expected FIFO COGS 164000p, got ${s1.data.cogsPaise}`);
    }
    return `cogs=${s1.data.cogsPaise}p replay=OK`;
  });

  await step('List Sales', 'GET /commerce/sales', async () => {
    const res = await req<{ sales: Array<unknown> }>('GET', '/api/v1/commerce/sales', h);
    if (res.data.sales.length < 1) throw new Error('Expected at least 1 sale');
    return `count=${res.data.sales.length}`;
  });

  await step('Sales Return (2 PCS)', 'POST /commerce/sales/:saleId/returns', async () => {
    const ret = await req<{ totalPaise: number; cogsReversedPaise: number }>(
      'POST',
      `/api/v1/commerce/sales/${sale1Id}/returns`,
      idem('sret-1'),
      {
        returnDate: date,
        reason: 'Customer returned 2 sealed bottles',
        lines: [{ saleLineId: sale1LineId, quantity: '2.000000' }],
      },
    );
    if (ret.data.totalPaise !== 47200) {
      throw new Error(`Expected 47200p refund, got ${ret.data.totalPaise}`);
    }
    // Trigger oversell (6 PCS when 5 remain -> 1 PCS OPEN shortage)
    await req('POST', '/api/v1/commerce/sales', idem('sale-oversell'), {
      saleDate: date,
      taxMode: 'INTRASTATE',
      lines: [{ variantId: variant1LId, quantity: '6.000000', unitPricePaise: 20000, discountPaise: 0 }],
      tenders: [{ tenderType: 'CASH', amountPaise: 141600 }],
    });
    return `rev=${ret.data.cogsReversedPaise}p + oversell`;
  });

  // --- 22..26 Inventory Valuation, Shortages & Blind Stocktake ---
  await step('Inventory FIFO Valuation', 'GET /commerce/inventory/valuation', async () => {
    const val = await req<{ totalValuePaise: number }>(
      'GET',
      '/api/v1/commerce/inventory/valuation',
      h,
    );
    if (val.data.totalValuePaise !== 10000) {
      throw new Error(`Expected 10000p remaining (2x500ml), got ${val.data.totalValuePaise}`);
    }
    return `val=${val.data.totalValuePaise}p`;
  });

  await step('List Open Shortages', 'GET /commerce/inventory/shortages', async () => {
    const res = await req<{ shortages: Array<{ status: string; shortageQty: string }> }>(
      'GET',
      '/api/v1/commerce/inventory/shortages',
      h,
    );
    if (res.data.shortages.length < 1 || res.data.shortages[0]?.status !== 'OPEN') {
      throw new Error('Expected OPEN inventory shortage from oversell');
    }
    return `open=${res.data.shortages.length}`;
  });

  await step('Create Blind Stocktake', 'POST /commerce/stocktakes', async () => {
    const st = await req<{ id: string; lines: Array<{ systemQty?: string }> }>(
      'POST',
      '/api/v1/commerce/stocktakes',
      h,
      { stocktakeDate: date, blindCount: true, variantIds: [variant500mlId] },
    );
    if (st.data.lines[0]?.systemQty !== undefined) {
      throw new Error('Blind stocktake leaked systemQty');
    }
    stocktakeId = st.data.id;
    return 'blind=OK';
  });

  await step('Submit Blind Count', 'POST /commerce/stocktakes/:stocktakeId/count', async () => {
    const res = await req<{ status: string }>(
      'POST',
      `/api/v1/commerce/stocktakes/${stocktakeId}/count`,
      h,
      { lines: [{ variantId: variant500mlId, countedQty: '0.000000' }] },
    );
    return res.data.status;
  });

  await step('Approve Stocktake Variance', 'POST /commerce/stocktakes/:stocktakeId/approve', async () => {
    const res = await req<{ status: string; adjustmentJournalId?: string }>(
      'POST',
      `/api/v1/commerce/stocktakes/${stocktakeId}/approve`,
      idem('st-approve'),
      { notes: 'Verified on mobile E2E' },
    );
    if (res.data.status !== 'APPROVED' || !res.data.adjustmentJournalId) {
      throw new Error('Stocktake approve missing journal');
    }
    return 'APPROVED';
  });

  // --- 27..30 Expenses ---
  await step('Create Expense Category', 'POST /commerce/expense-categories', async () => {
    const res = await req<{ id: string }>('POST', '/api/v1/commerce/expense-categories', h, {
      code: 'UTIL',
      name: 'Utilities',
    });
    expenseCategoryId = res.data.id;
    return 'UTIL';
  });

  await step('List Expense Categories', 'GET /commerce/expense-categories', async () => {
    const res = await req<{ categories: Array<unknown> }>(
      'GET',
      '/api/v1/commerce/expense-categories',
      h,
    );
    if (res.data.categories.length < 1) throw new Error('Expected at least 1 category');
    return `count=${res.data.categories.length}`;
  });

  await step('Post PAID & UNPAID Expenses', 'POST /commerce/expenses', async () => {
    await req('POST', '/api/v1/commerce/expenses', idem('exp-1'), {
      expenseDate: date,
      categoryId: expenseCategoryId,
      description: 'Electricity bill',
      taxMode: 'EXEMPT',
      subtotalPaise: 50000,
      taxPaise: 0,
      paymentStatus: 'PAID',
      paymentMode: 'CASH',
    });
    await req('POST', '/api/v1/commerce/expenses', idem('exp-2'), {
      expenseDate: date,
      categoryId: expenseCategoryId,
      supplierId,
      description: 'Internet service',
      taxMode: 'INTRASTATE',
      subtotalPaise: 10000,
      taxPaise: 1800,
      paymentStatus: 'UNPAID',
    });
    return 'PAID + UNPAID';
  });

  await step('List Expenses', 'GET /commerce/expenses', async () => {
    const res = await req<{ expenses: Array<unknown> }>('GET', '/api/v1/commerce/expenses', h);
    if (res.data.expenses.length < 2) throw new Error('Expected 2 expenses');
    return `count=${res.data.expenses.length}`;
  });

  // Final accounting reconciliation (TB, BS, GRNI 2150 === 0, GL 1200 === FIFO Valuation)
  const finalVal = await req<{ totalValuePaise: number }>(
    'GET',
    '/api/v1/commerce/inventory/valuation',
    h,
  );
  const tb = await req<{
    isBalanced: boolean;
    accounts: Array<{ code: string; debitBalancePaise: number; creditBalancePaise: number }>;
  }>('GET', `/api/v1/reports/trial-balance?asOf=${encodeURIComponent(date)}`, h);
  const bs = await req<{ isBalanced: boolean }>(
    'GET',
    `/api/v1/reports/balance-sheet?asOf=${encodeURIComponent(date)}`,
    h,
  );

  const grniRow = tb.data.accounts.find((a) => a.code === '2150');
  const grniBalancePaise = (grniRow?.debitBalancePaise ?? 0) - (grniRow?.creditBalancePaise ?? 0);
  const invRow = tb.data.accounts.find((a) => a.code === '1200');
  const inventoryGlPaise = (invRow?.debitBalancePaise ?? 0) - (invRow?.creditBalancePaise ?? 0);

  if (!tb.data.isBalanced) throw new Error('Trial balance is NOT balanced!');
  if (!bs.data.isBalanced) throw new Error('Balance sheet is NOT balanced!');
  if (grniBalancePaise !== 0) throw new Error(`GRNI 2150 not cleared: ${grniBalancePaise}p`);
  if (inventoryGlPaise !== finalVal.data.totalValuePaise) {
    throw new Error(`GL 1200 (${inventoryGlPaise}p) != FIFO (${finalVal.data.totalValuePaise}p)`);
  }

  return {
    ok: true,
    businessId,
    totalActions: PHASE2_ACTION_COUNT,
    passedActions: actions.filter((a) => a.ok).length,
    actions,
    grniBalancePaise,
    finalValuationPaise: finalVal.data.totalValuePaise,
    inventoryGlPaise,
    trialBalanceBalanced: tb.data.isBalanced,
    balanceSheetBalanced: bs.data.isBalanced,
    elapsedMs: Date.now() - startedAt,
  };
}
