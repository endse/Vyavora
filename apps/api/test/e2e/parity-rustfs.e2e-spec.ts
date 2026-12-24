import crypto from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

describe('Parity, Envelope, Pagination, RustFS S3 & Assistant E2E', () => {
  let app: INestApplication;
  let accessToken = '';
  let businessId = '';
  let customerId1 = '';
  let customerId2 = '';
  let supplierId = '';
  let productId = '';
  let variantId = '';
  let saleId = '';
  let billId = '';

  const auth = (extra: Record<string, string> = {}) => ({
    Authorization: `Bearer ${accessToken}`,
    'X-Business-Id': businessId,
    ...extra,
  });

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();

    const nonce = crypto.randomBytes(4).toString('hex');
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `parity-${nonce}@vyavora.test`,
        fullName: 'Parity E2E Owner',
        password: 'StrongPassword#2026',
      })
      .expect(201);
    expect(reg.body.success).toBe(true);
    expect(reg.body.meta.correlationId).toBeTruthy();
    expect(reg.body.meta.timestamp).toBeTruthy();
    accessToken = reg.body.data.accessToken as string;

    const biz = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set({ Authorization: `Bearer ${accessToken}` })
      .send({
        displayName: `Parity Store ${nonce}`,
        legalName: `Parity Store ${nonce} Pvt Ltd`,
        baseCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        fiscalYearStartMonth: 4,
      })
      .expect(201);
    businessId = biz.body.data.business.id as string;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('1. Enforces global { success: false, error } envelope on errors', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/commerce/dashboard')
      .expect(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(res.body.error.correlationId).toBeTruthy();
  });

  it('2. Supports cursor pagination, detail views, and PATCH updates on customers, suppliers, products, sales & bills', async () => {
    const c1 = await request(app.getHttpServer())
      .post('/api/v1/commerce/customers')
      .set(auth())
      .send({ displayName: 'Alpha Traders', phone: '+919800000001', creditLimitPaise: 100000 })
      .expect(201);
    customerId1 = c1.body.data.id as string;

    const c2 = await request(app.getHttpServer())
      .post('/api/v1/commerce/customers')
      .set(auth())
      .send({ displayName: 'Beta Mart', phone: '+919800000002', creditLimitPaise: 200000 })
      .expect(201);
    customerId2 = c2.body.data.id as string;

    // Cursor pagination limit=1 -> page 1 + page 2 have distinct IDs
    const page1 = await request(app.getHttpServer())
      .get('/api/v1/commerce/customers/paginated?limit=1')
      .set(auth())
      .expect(200);
    expect(page1.body.success).toBe(true);
    expect(page1.body.data.customers).toHaveLength(1);
    expect(page1.body.meta.pagination.hasMore).toBe(true);
    expect(page1.body.meta.pagination.nextCursor).toBeTruthy();

    const page2 = await request(app.getHttpServer())
      .get(`/api/v1/commerce/customers/paginated?limit=1&cursor=${encodeURIComponent(page1.body.meta.pagination.nextCursor as string)}`)
      .set(auth())
      .expect(200);
    expect(page2.body.data.customers).toHaveLength(1);
    expect(page2.body.data.customers[0].id).not.toBe(page1.body.data.customers[0].id);

    // PATCH + GET detail customer
    await request(app.getHttpServer())
      .patch(`/api/v1/commerce/customers/${customerId1}`)
      .set(auth())
      .send({ creditLimitPaise: 350000 })
      .expect(200);
    const cDetail = await request(app.getHttpServer())
      .get(`/api/v1/commerce/customers/${customerId1}`)
      .set(auth())
      .expect(200);
    expect(cDetail.body.data.customer.creditLimitPaise).toBe(350000);

    // Supplier + Product + GRN + Bill + Sale
    const sup = await request(app.getHttpServer())
      .post('/api/v1/commerce/suppliers')
      .set(auth())
      .send({ displayName: 'Gamma Wholesalers', gstin: '27AAPFU0939F1ZV', creditTermsDays: 15 })
      .expect(201);
    supplierId = sup.body.data.id as string;
    await request(app.getHttpServer())
      .patch(`/api/v1/commerce/suppliers/${supplierId}`)
      .set(auth())
      .send({ creditTermsDays: 45 })
      .expect(200);

    const uom = await request(app.getHttpServer())
      .post('/api/v1/commerce/uoms')
      .set(auth())
      .send({ code: 'PCS', name: 'Pieces', dimension: 'COUNT', isBase: true })
      .expect(201);

    const prod = await request(app.getHttpServer())
      .post('/api/v1/commerce/products')
      .set(auth())
      .send({
        name: 'Sugar 1kg',
        hsnSac: '1701',
        taxRatePercent: '5.0000',
        baseUomId: uom.body.data.id,
        variants: [{ sku: 'SUG-1K', name: '1kg Pack', sellingPricePaise: 5000, purchasePricePaise: 4000 }],
      })
      .expect(201);
    productId = prod.body.data.id as string;
    variantId = prod.body.data.variants[0].id as string;

    await request(app.getHttpServer())
      .patch(`/api/v1/commerce/products/${productId}`)
      .set(auth())
      .send({ reorderLevel: '10.000000', isPublished: true })
      .expect(200);
    const pDetail = await request(app.getHttpServer())
      .get(`/api/v1/commerce/products/${productId}`)
      .set(auth())
      .expect(200);
    expect(pDetail.body.data.isPublished).toBe(true);
    expect(Number(pDetail.body.data.reorderLevel)).toBe(10);

    const grn = await request(app.getHttpServer())
      .post('/api/v1/commerce/goods-receipts')
      .set(auth({ 'idempotency-key': 'par-grn-1' }))
      .send({
        supplierId,
        receiptDate: '2026-12-24',
        lines: [{ variantId, quantity: '10.000000', unitCostPaise: 4000 }],
      })
      .expect(201);

    const bill = await request(app.getHttpServer())
      .post('/api/v1/commerce/supplier-bills')
      .set(auth({ 'idempotency-key': 'par-bill-1' }))
      .send({
        supplierId,
        supplierInvoiceNumber: 'GW-101',
        billDate: '2026-12-24',
        grnId: grn.body.data.id,
        taxMode: 'INTRASTATE',
        subtotalPaise: 40000,
        taxPaise: 2000,
      })
      .expect(201);
    billId = bill.body.data.id as string;

    const sale = await request(app.getHttpServer())
      .post('/api/v1/commerce/sales')
      .set(auth({ 'idempotency-key': 'par-sale-1' }))
      .send({
        customerId: customerId2,
        saleDate: '2026-12-24',
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '2.000000', unitPricePaise: 5000, discountPaise: 0 }],
        tenders: [{ tenderType: 'CASH', amountPaise: 10500 }],
      })
      .expect(201);
    saleId = sale.body.data.id as string;

    const sDetail = await request(app.getHttpServer())
      .get(`/api/v1/commerce/sales/${saleId}`)
      .set(auth())
      .expect(200);
    expect(sDetail.body.data.lines).toHaveLength(1);
    expect(sDetail.body.data.tenders).toHaveLength(1);

    const supDetail = await request(app.getHttpServer())
      .get(`/api/v1/commerce/suppliers/${supplierId}`)
      .set(auth())
      .expect(200);
    expect(supDetail.body.data.bills).toHaveLength(1);

    // Resolve INVOICE_REVIEW approval
    const resolved = await request(app.getHttpServer())
      .post(`/api/v1/commerce/approvals/INVOICE_REVIEW/${billId}/resolve`)
      .set(auth())
      .send({ decision: 'APPROVE', notes: 'Matched GRN cleanly' })
      .expect(200);
    expect(resolved.body.data.reviewStatus).toBe('APPROVED');
  });

  it('3. Uploads, lists, downloads byte-for-byte, and deletes attachment via real RustFS S3', async () => {
    const sampleBytes = Buffer.from('%PDF-1.4 Vyavora RustFS E2E Invoice Content', 'utf8');
    const expectedSha = crypto.createHash('sha256').update(sampleBytes).digest('hex');

    const up = await request(app.getHttpServer())
      .post('/api/v1/attachments')
      .set(auth())
      .send({
        entityType: 'SUPPLIER_BILL',
        entityId: billId,
        fileName: 'invoice-gw-101.pdf',
        mimeType: 'application/pdf',
        contentBase64: sampleBytes.toString('base64'),
      })
      .expect(201);
    const attId = up.body.data.id as string;
    expect(up.body.data.sha256Hex).toBe(expectedSha);
    expect(up.body.data.downloadUrl).toContain('9000');

    const list = await request(app.getHttpServer())
      .get(`/api/v1/attachments?entityType=SUPPLIER_BILL&entityId=${billId}`)
      .set(auth())
      .expect(200);
    expect(list.body.data.attachments).toHaveLength(1);

    const dl = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attId}/content`)
      .set(auth())
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect((dl.body as Buffer).toString('utf8')).toBe(sampleBytes.toString('utf8'));

    await request(app.getHttpServer())
      .delete(`/api/v1/attachments/${attId}`)
      .set(auth())
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attId}/content`)
      .set(auth())
      .expect(404);
  });

  it('4. Persists AI Assistant threads/messages returning typed AG-UI component registry cards', async () => {
    const msg = await request(app.getHttpServer())
      .post('/api/v1/assistant/messages')
      .set(auth())
      .send({ text: 'Show low stock alerts', channel: 'WEB' })
      .expect(201);
    const threadId = msg.body.data.threadId as string;
    expect(msg.body.data.message.componentId).toBe('StockAlert');
    expect(msg.body.data.message.activitySteps.length).toBeGreaterThanOrEqual(3);

    const history = await request(app.getHttpServer())
      .get(`/api/v1/assistant/threads/${threadId}/messages`)
      .set(auth())
      .expect(200);
    expect(history.body.data.messages).toHaveLength(2);
  });

  it('5. Persists user preferences and seeds a real demo store via dev endpoint', async () => {
    await request(app.getHttpServer())
      .put('/api/v1/commerce/preferences')
      .set(auth())
      .send({ theme: 'light', voiceLanguage: 'Hinglish', dashboardMode: 'operations' })
      .expect(200);

    const prefs = await request(app.getHttpServer())
      .get('/api/v1/commerce/preferences')
      .set(auth())
      .expect(200);
    expect(prefs.body.data.theme).toBe('light');
    expect(prefs.body.data.voiceLanguage).toBe('Hinglish');
    expect(prefs.body.data.dashboardMode).toBe('operations');

    const demo = await request(app.getHttpServer())
      .post('/api/v1/dev/seed-demo-store')
      .expect(201);
    expect(demo.body.data.accessToken).toBeTruthy();
    expect(demo.body.data.business.displayName).toBe('Sharma General Store');
  });
});
