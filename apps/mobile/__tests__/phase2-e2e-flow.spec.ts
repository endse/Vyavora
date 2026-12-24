import { describe, expect, it } from 'vitest';
import {
  PHASE2_ACTION_COUNT,
  runLivePhase2CommerceFlow,
} from '../src/api/phase2-e2e-flow';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Mobile Live Phase 2 Commerce Core E2E flow (all 30 actions)', () => {
  it('executes every single CommerceController route (30/30) and reconciles TB, BS, GRNI=0, and GL1200=FIFO', async () => {
    const seenRoutes = new Set<string>();
    const billInvoices = new Set<string>();
    const saleKeys = new Map<string, unknown>();

    const mockFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const url = new URL(urlStr);
      const method = (init?.method ?? 'GET').toUpperCase();
      const route = `${method} ${url.pathname}`;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const headers = new Headers(init?.headers);

      if (route.startsWith(`${method} /api/v1/commerce/`)) {
        // Normalize dynamic path params for route coverage assertion
        const normalized = route
          .replace(/\/variants\/by-barcode\/[^/]+$/, '/variants/by-barcode/:barcode')
          .replace(/\/sales\/[^/]+\/returns$/, '/sales/:saleId/returns')
          .replace(/\/stocktakes\/[^/]+\/count$/, '/stocktakes/:stocktakeId/count')
          .replace(/\/stocktakes\/[^/]+\/approve$/, '/stocktakes/:stocktakeId/approve');
        seenRoutes.add(normalized);
      }

      if (route === 'GET /api/v1/health') {
        return json({ status: 'ok', db: 'up', redis: 'up' });
      }
      if (route === 'POST /api/v1/auth/register') {
        return json({ accessToken: 'tok-p2', user: { id: 'u-1' } }, 201);
      }
      if (route === 'POST /api/v1/businesses') {
        return json({ business: { id: 'b-p2', displayName: 'P2 Shop' } }, 201);
      }

      // Counterparties
      if (route === 'POST /api/v1/commerce/customers') {
        return json({ id: 'cust-1', customerAccountId: 'ca-1', displayName: body.displayName }, 201);
      }
      if (route === 'GET /api/v1/commerce/customers') {
        return json({ customers: [{ id: 'cust-1' }] });
      }
      if (route === 'GET /api/v1/commerce/customers/lookup') {
        return json({ id: 'cust-1', phone: url.searchParams.get('phone') });
      }
      if (route === 'POST /api/v1/commerce/suppliers') {
        return json({ id: 'sup-1', supplierAccountId: 'sa-1', displayName: body.displayName }, 201);
      }
      if (route === 'GET /api/v1/commerce/suppliers') {
        return json({ suppliers: [{ id: 'sup-1' }] });
      }

      // Catalog
      if (route === 'POST /api/v1/commerce/uoms') {
        const isBase = Boolean(body.isBase);
        return json({ id: isBase ? 'uom-pcs' : 'uom-box', code: body.code, isBase }, 201);
      }
      if (route === 'GET /api/v1/commerce/uoms') {
        return json({ uoms: [{ id: 'uom-pcs' }, { id: 'uom-box' }] });
      }
      if (route === 'POST /api/v1/commerce/uoms/conversions') {
        return json({ id: 'conv-1', factor: body.factor }, 201);
      }
      if (route === 'GET /api/v1/commerce/locations') {
        return json({ locations: [{ id: 'loc-main', code: 'MAIN', isDefault: true }] });
      }
      if (route === 'POST /api/v1/commerce/products') {
        return json(
          {
            id: 'prod-1',
            isPublished: false,
            variants: [
              { id: 'var-1l', sku: 'OIL-1L' },
              { id: 'var-500ml', sku: 'OIL-500ML' },
            ],
          },
          201,
        );
      }
      if (route === 'GET /api/v1/commerce/products') {
        return json({ products: [{ id: 'prod-1', isPublished: false }] });
      }
      if (route.startsWith('GET /api/v1/commerce/variants/by-barcode/')) {
        return json({ id: 'var-1l', sku: 'OIL-1L' });
      }

      // Procurement
      if (route === 'POST /api/v1/commerce/purchase-orders') {
        return json(
          {
            id: 'po-1',
            poNumber: 'PO/2026-27/000001',
            status: 'OPEN',
            lines: [{ id: 'po-line-1', variantId: 'var-1l' }],
          },
          201,
        );
      }
      if (route === 'GET /api/v1/commerce/purchase-orders') {
        return json({ purchaseOrders: [{ id: 'po-1' }] });
      }
      if (route === 'POST /api/v1/commerce/goods-receipts') {
        const key = headers.get('idempotency-key') ?? '';
        return json(
          {
            id: key.includes('grn-1') ? 'grn-1' : 'grn-2',
            grnNumber: key.includes('grn-1') ? 'GRN/2026-27/000001' : 'GRN/2026-27/000002',
            totalCostPaise: key.includes('grn-1') ? 100000 : 120000,
          },
          201,
        );
      }
      if (route === 'POST /api/v1/commerce/supplier-bills') {
        const inv = String(body.supplierInvoiceNumber ?? '');
        if (billInvoices.has(inv)) {
          return json({ error: { code: 'CONFLICT', message: 'Duplicate invoice' } }, 409);
        }
        billInvoices.add(inv);
        return json({ id: `bill-${billInvoices.size}`, supplierInvoiceNumber: inv }, 201);
      }
      if (route === 'POST /api/v1/commerce/purchase-returns') {
        return json({ id: 'pr-1', debitNoteNumber: 'DN/2026-27/000001', totalCostPaise: 10000 }, 201);
      }

      // Inventory
      if (route === 'POST /api/v1/commerce/inventory/repack') {
        return json(
          {
            jobId: 'repack-1',
            sourceVariantId: body.sourceVariantId,
            targetVariantId: body.targetVariantId,
            transferredCostPaise: 10000,
          },
          201,
        );
      }
      if (route === 'GET /api/v1/commerce/inventory/valuation') {
        const afterStocktake = seenRoutes.has('POST /api/v1/commerce/stocktakes/:stocktakeId/approve');
        return json({
          totalValuePaise: afterStocktake ? 0 : 10000,
          valuationMethod: 'FIFO',
        });
      }
      if (route === 'GET /api/v1/commerce/inventory/shortages') {
        return json({
          shortages: [{ id: 'sh-1', shortageQty: '1.000000', status: 'OPEN' }],
        });
      }
      if (route === 'POST /api/v1/commerce/stocktakes') {
        return json(
          {
            id: 'st-1',
            stocktakeNumber: 'ST/2026-27/000001',
            blindCount: true,
            status: 'OPEN',
            lines: [{ id: 'stl-1', variantId: 'var-500ml' }], // systemQty hidden!
          },
          201,
        );
      }
      if (route === 'POST /api/v1/commerce/stocktakes/st-1/count') {
        return json({ id: 'st-1', status: 'COUNTED' });
      }
      if (route === 'POST /api/v1/commerce/stocktakes/st-1/approve') {
        return json({ id: 'st-1', status: 'APPROVED', adjustmentJournalId: 'jrn-st-1' });
      }

      // Sales
      if (route === 'POST /api/v1/commerce/sales') {
        const key = headers.get('idempotency-key') ?? '';
        if (saleKeys.has(key)) {
          return json(saleKeys.get(key), 201);
        }
        const isOversell = key.includes('oversell');
        const resp = {
          id: isOversell ? 'sale-2' : 'sale-1',
          invoiceNumber: isOversell ? 'INV/2026-27/000002' : 'INV/2026-27/000001',
          totalPaise: isOversell ? 141600 : 354000,
          cogsPaise: isOversell ? 57867 : 164000,
          paidPaise: isOversell ? 141600 : 154000,
          creditPaise: isOversell ? 0 : 200000,
          lines: [{ id: isOversell ? 'sl-2' : 'sl-1', variantId: 'var-1l' }],
        };
        saleKeys.set(key, resp);
        return json(resp, 201);
      }
      if (route === 'GET /api/v1/commerce/sales') {
        return json({ sales: [{ id: 'sale-1' }] });
      }
      if (route === 'POST /api/v1/commerce/sales/sale-1/returns') {
        return json(
          {
            id: 'sret-1',
            creditNoteNumber: 'CN/2026-27/000001',
            totalPaise: 47200,
            cogsReversedPaise: 21867,
          },
          201,
        );
      }

      // Expenses
      if (route === 'POST /api/v1/commerce/expense-categories') {
        return json({ id: 'ec-1', code: body.code }, 201);
      }
      if (route === 'GET /api/v1/commerce/expense-categories') {
        return json({ categories: [{ id: 'ec-1' }] });
      }
      if (route === 'POST /api/v1/commerce/expenses') {
        return json({ id: `exp-${Math.random()}`, expenseNumber: 'EXP/2026-27/000001' }, 201);
      }
      if (route === 'GET /api/v1/commerce/expenses') {
        return json({ expenses: [{ id: 'exp-1' }, { id: 'exp-2' }] });
      }

      // Reports
      if (route === 'GET /api/v1/reports/trial-balance') {
        return json({
          isBalanced: true,
          totalDebitsPaise: 1000000,
          totalCreditsPaise: 1000000,
          accounts: [
            { code: '2150', debitBalancePaise: 0, creditBalancePaise: 0 },
            { code: '1200', debitBalancePaise: 0, creditBalancePaise: 0 },
          ],
        });
      }
      if (route === 'GET /api/v1/reports/balance-sheet') {
        return json({ isBalanced: true });
      }

      return json({ error: { code: 'NOT_FOUND', message: `Unmocked route: ${route}` } }, 404);
    };

    const result = await runLivePhase2CommerceFlow('http://127.0.0.1:3000', mockFetch);
    expect(result.ok).toBe(true);
    expect(result.totalActions).toBe(PHASE2_ACTION_COUNT);
    expect(result.passedActions).toBe(PHASE2_ACTION_COUNT);
    expect(result.actions).toHaveLength(PHASE2_ACTION_COUNT);
    expect(result.actions.every((a) => a.ok)).toBe(true);
    expect(result.grniBalancePaise).toBe(0);
    expect(result.inventoryGlPaise).toBe(result.finalValuationPaise);
    expect(result.trialBalanceBalanced).toBe(true);
    expect(result.balanceSheetBalanced).toBe(true);
    expect(seenRoutes.size).toBe(PHASE2_ACTION_COUNT);
  });

  it('fails fast with clear action label when duplicate supplier invoice guard fails to return 409', async () => {
    const brokenFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/health')) return json({ status: 'ok', db: 'up', redis: 'up' });
      if (url.endsWith('/auth/register')) return json({ accessToken: 't' }, 201);
      if (url.endsWith('/businesses')) return json({ business: { id: 'b' } }, 201);
      return json({ id: 'x', variants: [{ id: 'v1' }, { id: 'v2' }], customers: [{}], suppliers: [{}], uoms: [{}, {}], locations: [{ isDefault: true }], products: [{ isPublished: false }], purchaseOrders: [{}], lines: [{ id: 'l1' }] }, 201);
    };
    await expect(
      runLivePhase2CommerceFlow('http://127.0.0.1:3000', brokenFetch),
    ).rejects.toThrow();
  });
});
