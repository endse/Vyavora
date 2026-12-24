import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const TEST_APP_DB_URL =
  process.env['DATABASE_TEST_URL'] ??
  'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
const TEST_MIGRATION_DB_URL =
  process.env['DATABASE_TEST_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test';

describe('Commerce Core M2 E2E (Catalog, FIFO Inventory, POS Sales, Procurement, Stocktake, Expenses)', () => {
  let app: INestApplication;
  let db: DatabaseService;

  let tokenA: string;
  let tokenB: string;
  let cashierToken: string;
  let bizAId: string;
  let bizBId: string;

  let pcsUomId: string;
  let boxUomId: string;
  let productId: string;
  let variantId: string;
  let barcode: string;
  let customerId: string;
  let supplierId: string;
  let poId: string;
  let poLineId: string;
  let grn1Id: string;
  let grn2Id: string;
  let billId: string;
  let saleId: string;
  let saleLineId: string;
  let expenseCategoryId: string;

  const authA = (extra?: Record<string, string>) => ({
    authorization: `Bearer ${tokenA}`,
    'x-business-id': bizAId,
    ...extra,
  });

  const authB = () => ({
    authorization: `Bearer ${tokenB}`,
    'x-business-id': bizBId,
  });

  const authCashier = (extra?: Record<string, string>) => ({
    authorization: `Bearer ${cashierToken}`,
    'x-business-id': bizAId,
    ...extra,
  });

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    await runMigrations(TEST_MIGRATION_DB_URL);

    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();
    db = app.get(DatabaseService);

    const nonce = crypto.randomUUID().slice(0, 8);
    barcode = `890${Math.floor(1000000000 + Math.random() * 8999999999)}`;

    // Register Owner A, Owner B, and Cashier
    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `m2-owner-a-${nonce}@vyavora.test`, fullName: 'Owner A', password: 'StrongPassword#123' })
      .expect(201);
    tokenA = regA.body.data.accessToken as string;

    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `m2-owner-b-${nonce}@vyavora.test`, fullName: 'Owner B', password: 'StrongPassword#123' })
      .expect(201);
    tokenB = regB.body.data.accessToken as string;

    const cashierEmail = `m2-cashier-${nonce}@vyavora.test`;
    const regC = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: cashierEmail, fullName: 'Cashier A', password: 'StrongPassword#123' })
      .expect(201);
    cashierToken = regC.body.data.accessToken as string;

    const bizARes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${tokenA}`)
      .send({ legalName: 'Kirana Mart Pvt Ltd', displayName: 'Kirana Mart', timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 })
      .expect(201);
    bizAId = bizARes.body.data.business.id as string;

    const bizBRes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${tokenB}`)
      .send({ legalName: 'Other Shop LLP', displayName: 'Other Shop', timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 })
      .expect(201);
    bizBId = bizBRes.body.data.business.id as string;

    // Invite Cashier to Business A
    const rolesRes = await request(app.getHttpServer())
      .get(`/api/v1/businesses/${bizAId}/roles`)
      .set('authorization', `Bearer ${tokenA}`)
      .expect(200);
    const cashierRole = (rolesRes.body.data.roles as Array<{ id: string; name: string }>).find((r) => r.name === 'CASHIER');
    await request(app.getHttpServer())
      .post(`/api/v1/businesses/${bizAId}/members/invite`)
      .set('authorization', `Bearer ${tokenA}`)
      .send({ email: cashierEmail, roleId: cashierRole!.id })
      .expect(201);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('1. Creates UOMs, conversions (1 BOX = 12 PCS), unpublished product (PD-045), barcode lookup & default location', async () => {
    const pcs = await request(app.getHttpServer())
      .post('/api/v1/commerce/uoms')
      .set(authA())
      .send({ code: 'PCS', name: 'Pieces', dimension: 'COUNT', isBase: true })
      .expect(201);
    pcsUomId = pcs.body.data.id as string;

    const box = await request(app.getHttpServer())
      .post('/api/v1/commerce/uoms')
      .set(authA())
      .send({ code: 'BOX', name: 'Box of 12', dimension: 'COUNT', isBase: false })
      .expect(201);
    boxUomId = box.body.data.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/commerce/uoms/conversions')
      .set(authA())
      .send({ fromUomId: boxUomId, toUomId: pcsUomId, factor: '12.000000' })
      .expect(201);

    const prod = await request(app.getHttpServer())
      .post('/api/v1/commerce/products')
      .set(authA())
      .send({
        name: 'Mustard Oil 1L',
        hsnSac: '1514',
        taxRatePercent: '18.0000',
        baseUomId: pcsUomId,
        stockMode: 'BASE',
        pickingPolicy: 'FIFO',
        variants: [
          {
            sku: 'OIL-1L',
            barcode,
            name: '1 Litre Bottle',
            sellingPricePaise: 20000, // ₹200
            purchasePricePaise: 10000, // ₹100
            maxDiscountPercent: '10.0000',
          },
        ],
      })
      .expect(201);

    productId = prod.body.data.id as string;
    variantId = prod.body.data.variants[0].id as string;
    expect(prod.body.data.isPublished).toBe(false);

    const lookup = await request(app.getHttpServer())
      .get(`/api/v1/commerce/variants/by-barcode/${barcode}`)
      .set(authA())
      .expect(200);
    expect(lookup.body.data.id).toBe(variantId);

    const loc = await request(app.getHttpServer())
      .get('/api/v1/commerce/locations')
      .set(authA())
      .expect(200);
    expect(loc.body.data.locations).toHaveLength(1);
    expect(loc.body.data.locations[0].isDefault).toBe(true);
  });

  it('2. Creates global-UUID customer/supplier with strict tenant isolation between Business A and B', async () => {
    const cust = await request(app.getHttpServer())
      .post('/api/v1/commerce/customers')
      .set(authA())
      .send({ displayName: 'Sita General Store', phone: '+919876543210', creditLimitPaise: 500000 })
      .expect(201);
    customerId = cust.body.data.id as string;
    expect(cust.body.data.customerAccountId).toBeTruthy();

    const found = await request(app.getHttpServer())
      .get('/api/v1/commerce/customers/lookup?phone=%2B919876543210')
      .set(authA())
      .expect(200);
    expect(found.body.data.id).toBe(customerId);

    const sup = await request(app.getHttpServer())
      .post('/api/v1/commerce/suppliers')
      .set(authA())
      .send({ displayName: 'Bharat Oil Mills', gstin: '27AAPFU0939F1ZV', creditTermsDays: 30 })
      .expect(201);
    supplierId = sup.body.data.id as string;
    expect(sup.body.data.supplierAccountId).toBeTruthy();

    // Business B MUST NOT see Business A's product, customer, or supplier
    const listB = await request(app.getHttpServer())
      .get('/api/v1/commerce/products')
      .set(authB())
      .expect(200);
    expect(listB.body.data.products).toHaveLength(0);

    const custB = await request(app.getHttpServer())
      .get('/api/v1/commerce/customers')
      .set(authB())
      .expect(200);
    expect(custB.body.data.customers).toHaveLength(0);
  });

  it('3. PO -> Partial GRN #1 (10 PCS @ ₹100) + Partial GRN #2 (10 PCS @ ₹120) creates FIFO layers & posts Dr Inventory / Cr GRNI', async () => {
    const po = await request(app.getHttpServer())
      .post('/api/v1/commerce/purchase-orders')
      .set(authA())
      .send({
        supplierId,
        orderDate: '2026-12-20',
        lines: [{ variantId, quantity: '20.000000', unitCostPaise: 10000 }],
      })
      .expect(201);
    poId = po.body.data.id as string;
    poLineId = po.body.data.lines[0].id as string;
    expect(po.body.data.status).toBe('OPEN');

    const grn1 = await request(app.getHttpServer())
      .post('/api/v1/commerce/goods-receipts')
      .set(authA({ 'idempotency-key': 'm2-grn-1' }))
      .send({
        poId,
        supplierId,
        receiptDate: '2026-12-20',
        lines: [{ poLineId, variantId, quantity: '10.000000', unitCostPaise: 10000, batchCode: 'B1' }],
      })
      .expect(201);
    grn1Id = grn1.body.data.id as string;
    expect(grn1.body.data.totalCostPaise).toBe(100000);

    const grn2 = await request(app.getHttpServer())
      .post('/api/v1/commerce/goods-receipts')
      .set(authA({ 'idempotency-key': 'm2-grn-2' }))
      .send({
        poId,
        supplierId,
        receiptDate: '2026-12-20',
        lines: [{ poLineId, variantId, quantity: '10.000000', unitCostPaise: 12000, batchCode: 'B2' }],
      })
      .expect(201);
    grn2Id = grn2.body.data.id as string;
    expect(grn2.body.data.totalCostPaise).toBe(120000);

    // Valuation should be 20 PCS = 220000 paise (₹2,200)
    const val = await request(app.getHttpServer())
      .get('/api/v1/commerce/inventory/valuation')
      .set(authA())
      .expect(200);
    expect(val.body.data.totalValuePaise).toBe(220000);
  });

  it('4. Supplier Bills clear 2150 GRNI to 0, post Input CGST/SGST, reject duplicates, and create AP payables', async () => {
    const bill1 = await request(app.getHttpServer())
      .post('/api/v1/commerce/supplier-bills')
      .set(authA({ 'idempotency-key': 'm2-bill-1' }))
      .send({
        supplierId,
        supplierInvoiceNumber: 'BOM-001',
        billDate: '2026-12-20',
        grnId: grn1Id,
        taxMode: 'INTRASTATE',
        subtotalPaise: 100000,
        taxPaise: 18000,
      })
      .expect(201);
    billId = bill1.body.data.id as string;
    expect(bill1.body.data.totalPaise).toBe(118000);

    // Duplicate supplier invoice number -> 409 CONFLICT
    const dup = await request(app.getHttpServer())
      .post('/api/v1/commerce/supplier-bills')
      .set(authA({ 'idempotency-key': 'm2-bill-1-dup' }))
      .send({
        supplierId,
        supplierInvoiceNumber: 'BOM-001',
        billDate: '2026-12-20',
        taxMode: 'INTRASTATE',
        subtotalPaise: 100000,
        taxPaise: 18000,
      })
      .expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');

    await request(app.getHttpServer())
      .post('/api/v1/commerce/supplier-bills')
      .set(authA({ 'idempotency-key': 'm2-bill-2' }))
      .send({
        supplierId,
        supplierInvoiceNumber: 'BOM-002',
        billDate: '2026-12-20',
        grnId: grn2Id,
        taxMode: 'INTRASTATE',
        subtotalPaise: 120000,
        taxPaise: 21600,
      })
      .expect(201);

    // GRNI (2150) MUST now be 0!
    const tb = await request(app.getHttpServer())
      .get('/api/v1/reports/trial-balance?asOf=2026-12-20')
      .set(authA())
      .expect(200);
    const grniRow = (
      tb.body.data.accounts as Array<{ code: string; debitBalancePaise: number; creditBalancePaise: number }>
    ).find((r) => r.code === '2150');
    expect((grniRow?.debitBalancePaise ?? 0) - (grniRow?.creditBalancePaise ?? 0)).toBe(0);
    expect(tb.body.data.isBalanced).toBe(true);
  });

  it('5. Enforces discount threshold for CASHIER and posts FIFO split-tender POS sale (15 PCS -> COGS ₹1,600)', async () => {
    // CASHIER exceeding 10% maxDiscountPercent -> 403 FORBIDDEN
    await request(app.getHttpServer())
      .post('/api/v1/commerce/sales')
      .set(authCashier({ 'idempotency-key': 'm2-disc-deny' }))
      .send({
        saleDate: '2026-12-20',
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '1.000000', unitPricePaise: 20000, discountPaise: 5000 }], // 25% > 10%
      })
      .expect(403);

    // Sell 15 PCS @ ₹200 = ₹3,000 + 18% GST ₹540 = ₹3,540 (354000 paise)
    // Split tender: Cash ₹1,540 (154000) + Credit ₹2,000 (200000)
    // FIFO COGS: 10 PCS @ ₹100 + 5 PCS @ ₹120 = ₹1,600 (160000 paise)
    const saleRes = await request(app.getHttpServer())
      .post('/api/v1/commerce/sales')
      .set(authCashier({ 'idempotency-key': 'm2-sale-1' }))
      .send({
        customerId,
        saleDate: '2026-12-20',
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '15.000000', unitPricePaise: 20000, discountPaise: 0 }],
        tenders: [
          { tenderType: 'CASH', amountPaise: 154000 },
          { tenderType: 'CREDIT', amountPaise: 200000 },
        ],
      })
      .expect(201);

    saleId = saleRes.body.data.id as string;
    saleLineId = saleRes.body.data.lines[0].id as string;
    expect(saleRes.body.data.totalPaise).toBe(354000);
    expect(saleRes.body.data.cgstPaise).toBe(27000);
    expect(saleRes.body.data.sgstPaise).toBe(27000);
    expect(saleRes.body.data.cogsPaise).toBe(160000);
    expect(saleRes.body.data.paidPaise).toBe(154000);
    expect(saleRes.body.data.creditPaise).toBe(200000);

    // Idempotent replay returns EXACT same sale without deducting stock again
    const replay = await request(app.getHttpServer())
      .post('/api/v1/commerce/sales')
      .set(authCashier({ 'idempotency-key': 'm2-sale-1' }))
      .send({
        customerId,
        saleDate: '2026-12-20',
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '15.000000', unitPricePaise: 20000, discountPaise: 0 }],
        tenders: [
          { tenderType: 'CASH', amountPaise: 154000 },
          { tenderType: 'CREDIT', amountPaise: 200000 },
        ],
      })
      .expect(201);
    expect(replay.body.data.id).toBe(saleId);

    // Remaining inventory: 5 PCS @ ₹120 = 60000 paise
    const val = await request(app.getHttpServer())
      .get('/api/v1/commerce/inventory/valuation')
      .set(authA())
      .expect(200);
    expect(val.body.data.totalValuePaise).toBe(60000);
  });

  it('6. Oversell preserves sale and records OPEN inventory shortage (does not silently invent cost)', async () => {
    // Only 5 PCS remain; sell 8 PCS -> consumes 5 PCS @ ₹120 (60000p COGS), records 3 PCS shortage
    const oversell = await request(app.getHttpServer())
      .post('/api/v1/commerce/sales')
      .set(authCashier({ 'idempotency-key': 'm2-sale-oversell' }))
      .send({
        saleDate: '2026-12-20',
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '8.000000', unitPricePaise: 20000, discountPaise: 0 }],
        tenders: [{ tenderType: 'CASH', amountPaise: 188800 }],
      })
      .expect(201);

    expect(oversell.body.data.cogsPaise).toBe(60000);

    const shortages = await request(app.getHttpServer())
      .get('/api/v1/commerce/inventory/shortages')
      .set(authA())
      .expect(200);
    expect(shortages.body.data.shortages.length).toBeGreaterThanOrEqual(1);
    expect(Number(shortages.body.data.shortages[0].shortageQty)).toBe(3);
    expect(shortages.body.data.shortages[0].status).toBe('OPEN');
  });

  it('7. Sales return restores stock & posts compensating journal; purchase return reduces FIFO layer', async () => {
    // Return 2 PCS from saleId (₹400 + ₹72 GST = ₹472; restores stock layer)
    const ret = await request(app.getHttpServer())
      .post(`/api/v1/commerce/sales/${saleId}/returns`)
      .set(authA({ 'idempotency-key': 'm2-sret-1' }))
      .send({
        returnDate: '2026-12-20',
        reason: 'Customer returned 2 sealed bottles',
        lines: [{ saleLineId, quantity: '2.000000' }],
      })
      .expect(201);
    expect(ret.body.data.totalPaise).toBe(47200);
    expect(ret.body.data.cogsReversedPaise).toBeGreaterThan(0);

    // Purchase return 1 PCS back to supplier
    const pr = await request(app.getHttpServer())
      .post('/api/v1/commerce/purchase-returns')
      .set(authA({ 'idempotency-key': 'm2-pret-1' }))
      .send({
        supplierId,
        billId,
        returnDate: '2026-12-20',
        reason: 'Damaged cap on 1 bottle',
        taxMode: 'INTRASTATE',
        taxPaise: 1800,
        lines: [{ variantId, quantity: '1.000000', unitCostPaise: 10000 }],
      })
      .expect(201);
    // Original GRN layers were fully consumed in tests 5 & 6; this consumes 1 PCS from the
    // 2 PCS sales-return layer restored at proportional COGS 21333p (10666.5p/unit -> 10667p),
    // leaving 10666p in the layer so GL 1200 stays reconciled to the exact paisa.
    expect(pr.body.data.totalCostPaise).toBe(10667);
  });

  it('8. Stocktake blind count -> CASHIER blocked (403) -> OWNER approves variance & posts shrinkage journal', async () => {
    const st = await request(app.getHttpServer())
      .post('/api/v1/commerce/stocktakes')
      .set(authA())
      .send({ stocktakeDate: '2026-12-20', blindCount: true, variantIds: [variantId] })
      .expect(201);
    const stId = st.body.data.id as string;
    // Blind count hides systemQty on creation
    expect(st.body.data.lines[0].systemQty).toBeUndefined();

    // Record count = 0 PCS (creates shrinkage variance)
    await request(app.getHttpServer())
      .post(`/api/v1/commerce/stocktakes/${stId}/count`)
      .set(authA())
      .send({ lines: [{ variantId, countedQty: '0.000000' }] })
      .expect(200);

    // CASHIER cannot approve stocktake
    await request(app.getHttpServer())
      .post(`/api/v1/commerce/stocktakes/${stId}/approve`)
      .set(authCashier())
      .send({ notes: 'Should fail' })
      .expect(403);

    const approved = await request(app.getHttpServer())
      .post(`/api/v1/commerce/stocktakes/${stId}/approve`)
      .set(authA({ 'idempotency-key': 'm2-st-approve' }))
      .send({ notes: 'Manager verified shrinkage' })
      .expect(200);
    expect(approved.body.data.status).toBe('APPROVED');
    expect(approved.body.data.adjustmentJournalId).toBeTruthy();
  });

  it('9. Posts PAID & UNPAID expenses with Input GST ITC and reconciles Trial Balance + Balance Sheet + Inventory GL', async () => {
    const cat = await request(app.getHttpServer())
      .post('/api/v1/commerce/expense-categories')
      .set(authA())
      .send({ code: 'UTIL', name: 'Utilities' })
      .expect(201);
    expenseCategoryId = cat.body.data.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/commerce/expenses')
      .set(authA({ 'idempotency-key': 'm2-exp-1' }))
      .send({
        expenseDate: '2026-12-20',
        categoryId: expenseCategoryId,
        description: 'Electricity bill',
        taxMode: 'EXEMPT',
        subtotalPaise: 50000,
        taxPaise: 0,
        paymentStatus: 'PAID',
        paymentMode: 'CASH',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/commerce/expenses')
      .set(authA({ 'idempotency-key': 'm2-exp-2' }))
      .send({
        expenseDate: '2026-12-20',
        categoryId: expenseCategoryId,
        supplierId,
        description: 'Internet service',
        taxMode: 'INTRASTATE',
        subtotalPaise: 10000,
        taxPaise: 1800,
        paymentStatus: 'UNPAID',
      })
      .expect(201);

    // Full mathematical accounting reconciliation across ALL M2 flows!
    const tb = await request(app.getHttpServer())
      .get('/api/v1/reports/trial-balance?asOf=2026-12-20')
      .set(authA())
      .expect(200);
    expect(tb.body.data.isBalanced).toBe(true);
    expect(tb.body.data.totalDebitsPaise).toBe(tb.body.data.totalCreditsPaise);

    const bs = await request(app.getHttpServer())
      .get('/api/v1/reports/balance-sheet?asOf=2026-12-20')
      .set(authA())
      .expect(200);
    expect(bs.body.data.isBalanced).toBe(true);

    // Verify FIFO valuation matches GL 1200 Inventory balance (both 0 after stocktake count 0!)
    const val = await request(app.getHttpServer())
      .get('/api/v1/commerce/inventory/valuation')
      .set(authA())
      .expect(200);
    const invGlRow = (
      tb.body.data.accounts as Array<{ code: string; debitBalancePaise: number; creditBalancePaise: number }>
    ).find((r) => r.code === '1200');
    expect((invGlRow?.debitBalancePaise ?? 0) - (invGlRow?.creditBalancePaise ?? 0)).toBe(
      val.body.data.totalValuePaise,
    );

    // Verify inventory_movements is strictly immutable under vyavora_app!
    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`UPDATE inventory_movements SET quantity = 999 WHERE business_id = ${bizAId}`);
      }),
    ).rejects.toThrow();

    await expect(
      db.withTenant(bizAId, async (tx) => {
        await tx.execute(sql`DELETE FROM inventory_movements WHERE business_id = ${bizAId}`);
      }),
    ).rejects.toThrow();

    // Verify dashboard & read-model endpoints return live PostgreSQL aggregates
    const dash = await request(app.getHttpServer())
      .get('/api/v1/commerce/dashboard')
      .set(authA())
      .expect(200);
    expect(dash.body.data.currency).toBe('INR');
    expect(dash.body.data.kpis.salesCount).toBeGreaterThanOrEqual(2);
    expect(dash.body.data.kpis.customerCount).toBe(1);
    expect(dash.body.data.kpis.supplierCount).toBe(1);
    expect(dash.body.data.dailyTrend).toHaveLength(7);

    const bills = await request(app.getHttpServer())
      .get('/api/v1/commerce/supplier-bills')
      .set(authA())
      .expect(200);
    expect(bills.body.data.bills.length).toBe(2);

    const grns = await request(app.getHttpServer())
      .get('/api/v1/commerce/goods-receipts')
      .set(authA())
      .expect(200);
    expect(grns.body.data.goodsReceipts.length).toBe(2);

    const sts = await request(app.getHttpServer())
      .get('/api/v1/commerce/stocktakes')
      .set(authA())
      .expect(200);
    expect(sts.body.data.stocktakes.length).toBe(1);

    const apps = await request(app.getHttpServer())
      .get('/api/v1/commerce/approvals')
      .set(authA())
      .expect(200);
    expect(apps.body.data.approvals.length).toBeGreaterThanOrEqual(2);
  });
});
