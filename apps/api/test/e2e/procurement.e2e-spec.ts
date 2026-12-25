import 'reflect-metadata';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { runMigrations } from '../../src/database/migrate';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const TEST_APP_DB_URL =
  process.env['DATABASE_TEST_URL'] ??
  'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
const TEST_MIGRATION_DB_URL =
  process.env['DATABASE_TEST_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test';

const DAY = '2026-12-20';

describe('Purchasing E2E (orders, receipts, bills, returns)', () => {
  let app: INestApplication;
  let token: string;
  let businessId: string;
  let supplierId: string;
  let pcsUomId: string;

  const auth = (extra?: Record<string, string>) => ({
    authorization: `Bearer ${token}`,
    'x-business-id': businessId,
    ...extra,
  });
  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object, status = 201) =>
    http()
      .post(`/api/v1/commerce/${url}`)
      .set(auth({ 'idempotency-key': crypto.randomUUID() }))
      .send(body)
      .expect(status);
  const get = async (url: string) => (await http().get(`/api/v1/${url}`).set(auth()).expect(200)).body.data;

  async function newVariant(extra: object = {}): Promise<string> {
    const res = await post('products', {
      name: `Item ${crypto.randomUUID().slice(0, 6)}`,
      taxRatePercent: '18.0000',
      baseUomId: pcsUomId,
      variants: [{ sku: crypto.randomUUID().slice(0, 12), name: 'Each', sellingPricePaise: 20000 }],
      ...extra,
    });
    return res.body.data.variants[0].id as string;
  }

  const receive = (variantId: string, quantity: string, unitCostPaise: number, extra: object = {}, status = 201) =>
    post(
      'goods-receipts',
      { supplierId, receiptDate: DAY, lines: [{ variantId, quantity, unitCostPaise }], ...extra },
      status,
    );

  const bill = (body: object, status = 201) =>
    post(
      'supplier-bills',
      { supplierId, supplierInvoiceNumber: crypto.randomUUID().slice(0, 12), billDate: DAY, ...body },
      status,
    );

  const sell = (variantId: string, quantity: string, total: number) =>
    post('sales', {
      saleDate: DAY,
      taxMode: 'INTRASTATE',
      lines: [{ variantId, quantity, unitPricePaise: 20000 }],
      tenders: [{ tenderType: 'CASH', amountPaise: total }],
    });

  /** Net debit balance of an account. */
  async function balance(code: string): Promise<number> {
    const tb = await get(`reports/trial-balance?asOf=${DAY}`);
    expect(tb.isBalanced).toBe(true);
    const row = (tb.accounts as Array<{ code: string; debitBalancePaise: number; creditBalancePaise: number }>).find(
      (r) => r.code === code,
    );
    return (row?.debitBalancePaise ?? 0) - (row?.creditBalancePaise ?? 0);
  }

  async function expectStockMatchesLedger() {
    const valuation = await get('commerce/inventory/valuation');
    expect(await balance('1200')).toBe(valuation.totalValuePaise);
  }

  beforeAll(async () => {
    process.env['DATABASE_URL'] = TEST_APP_DB_URL;
    await runMigrations(TEST_MIGRATION_DB_URL);
    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();

    const reg = await http()
      .post('/api/v1/auth/register')
      .send({
        email: `proc-${crypto.randomUUID().slice(0, 8)}@vyavora.test`,
        fullName: 'Owner',
        password: 'StrongPassword#123',
      })
      .expect(201);
    token = reg.body.data.accessToken as string;
    const biz = await http()
      .post('/api/v1/businesses')
      .set('authorization', `Bearer ${token}`)
      .send({ legalName: 'Buy Co', displayName: 'Buy Co', timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 })
      .expect(201);
    businessId = biz.body.data.business.id as string;

    pcsUomId = (await post('uoms', { code: 'PCS', name: 'Pieces', dimension: 'COUNT', isBase: true })).body.data.id;
    supplierId = (await post('suppliers', { displayName: 'Mills', creditTermsDays: 15 })).body.data.id;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('limits receipts to the order, and closes rather than cancels a part-received order', async () => {
    const variantId = await newVariant();
    const po = (await post('purchase-orders', {
      supplierId,
      orderDate: DAY,
      lines: [{ variantId, quantity: '10.000000', unitCostPaise: 1000 }],
    })).body.data;

    await post(`purchase-orders/${po.id}/accept`, { acceptedVia: 'VERBAL', evidence: 'Phoned Ravi' }, 200);
    await receive(variantId, '11.000000', 1000, { poId: po.id }, 409);
    await receive(variantId, '4.000000', 1000, { poId: po.id });
    await post(`purchase-orders/${po.id}/cancel`, { reason: 'Changed mind' }, 409);

    let detail = await get(`commerce/purchase-orders/${po.id}`);
    expect(detail.status).toBe('PARTIALLY_RECEIVED');
    expect(detail.lines[0].receivedBaseQty).toBe('4.000000');

    await post(`purchase-orders/${po.id}/close`, { reason: 'Supplier out of stock' }, 200);
    await receive(variantId, '1.000000', 1000, { poId: po.id }, 409);
    detail = await get(`commerce/purchase-orders/${po.id}`);
    expect(detail.status).toBe('CLOSED');
    await expectStockMatchesLedger();
  });

  it('requires batch and expiry for items tracked by them', async () => {
    const variantId = await newVariant({ trackBatch: true, trackExpiry: true });
    await receive(variantId, '1.000000', 1000, {}, 400);
  });

  it('splits a price difference between stock on hand and units already sold', async () => {
    const variantId = await newVariant();
    const grn = (await receive(variantId, '10.000000', 1000)).body.data;
    await sell(variantId, '4.000000', 94400);
    const cogsBefore = await balance('5100');

    await bill({ grnId: grn.id, subtotalPaise: 11000 }, 400); // difference without a reason
    const posted = (await bill({ grnId: grn.id, subtotalPaise: 11000, varianceReason: 'Rate revised' })).body.data;

    expect(posted.priceVariancePaise).toBe(1000);
    expect(posted.dueDate).toBe('2027-01-04');
    expect((await balance('5100')) - cogsBefore).toBe(400);
    await expectStockMatchesLedger();
  });

  it('matches goods that arrive after their bill', async () => {
    const variantId = await newVariant();
    const grniBefore = await balance('2150');
    const early = (await bill({ subtotalPaise: 5000 })).body.data;
    expect((await balance('2150')) - grniBefore).toBe(5000);

    await receive(variantId, '6.000000', 1000, { billId: early.id }, 409);
    await receive(variantId, '2.000000', 1000, { billId: early.id });
    await receive(variantId, '3.000000', 1000, { billId: early.id });
    await receive(variantId, '1.000000', 1000, { billId: early.id }, 409);
    expect(await balance('2150')).toBe(grniBefore);

    // Returning billed goods draws on every receipt behind the bill.
    const back = (await post('purchase-returns', {
      supplierId,
      billId: early.id,
      returnDate: DAY,
      reason: 'Wrong item',
      lines: [{ variantId, quantity: '4.000000', unitCostPaise: 1000 }],
    })).body.data;
    expect(back.totalCostPaise).toBe(4000);
    await expectStockMatchesLedger();
  });

  it('rejects the same supplier invoice written differently', async () => {
    await bill({ supplierInvoiceNumber: 'AB 100', subtotalPaise: 100 });
    await bill({ supplierInvoiceNumber: 'ab100', subtotalPaise: 100 }, 409);
  });

  it('settles oversold units when the goods arrive', async () => {
    const variantId = await newVariant();
    await sell(variantId, '2.000000', 47200);
    const cogsBefore = await balance('5100');
    await receive(variantId, '5.000000', 1000);
    expect((await balance('5100')) - cogsBefore).toBe(2000);
    const shortages = await get('commerce/inventory/shortages');
    expect(
      (shortages.shortages as Array<{ variantId: string; status: string }>).filter(
        (s) => s.variantId === variantId && s.status === 'OPEN',
      ),
    ).toHaveLength(0);
    await expectStockMatchesLedger();
  });

  it('returns unbilled goods without tax, and never more than were received', async () => {
    const variantId = await newVariant();
    const grniBefore = await balance('2150');
    const grn = (await receive(variantId, '3.000000', 1000)).body.data;
    const back = (quantity: string, extra: object = {}, status = 201) =>
      post(
        'purchase-returns',
        {
          supplierId,
          grnId: grn.id,
          returnDate: DAY,
          reason: 'Damaged',
          lines: [{ variantId, quantity, unitCostPaise: 1000 }],
          ...extra,
        },
        status,
      );

    await back('1.000000', { taxPaise: 180 }, 400);
    await back('4.000000', {}, 409);
    expect((await back('3.000000')).body.data.totalPaise).toBe(3000);
    await back('1.000000', {}, 409);
    expect(await balance('2150')).toBe(grniBefore);
    // Nothing is left to bill.
    await bill({ grnId: grn.id, subtotalPaise: 3000 }, 409);
    await expectStockMatchesLedger();
  });

  it('raises a debit note that reduces what is owed, including when the bill is already paid', async () => {
    const variantId = await newVariant();
    const own = (await post('suppliers', { displayName: 'Paid Up Traders' })).body.data.id as string;
    const receipt = (await post('goods-receipts', {
      supplierId: own,
      receiptDate: DAY,
      lines: [{ variantId, quantity: '2.000000', unitCostPaise: 1000 }],
    })).body.data;
    const first = (await bill({ supplierId: own, grnId: receipt.id, subtotalPaise: 2000, taxPaise: 360 })).body.data;
    const chart = await get('accounting/accounts');
    const accounts = (Array.isArray(chart) ? chart : chart.accounts) as Array<{ id: string; code: string }>;
    const bank = (await http()
      .post('/api/v1/accounting/cash-bank-accounts')
      .set(auth())
      .send({
        type: 'BANK',
        name: 'Current Account',
        ledgerAccountId: accounts.find((a) => a.code === '1020')!.id,
        currency: 'INR',
        bankName: 'HDFC Bank',
        accountNumberLast4: '4321',
        ifscCode: 'HDFC0001234',
      })
      .expect(201)).body.data as { id: string };
    const pay = (billDocId: string, amountPaise: number, status: number) =>
      http()
        .post('/api/v1/accounting/subledger/payments')
        .set(auth({ 'idempotency-key': crypto.randomUUID() }))
        .send({
          supplierId: own,
          cashBankAccountId: bank.id,
          paymentDate: DAY,
          amountPaise,
          allocations: [{ invoiceId: billDocId, amountPaise }],
        })
        .expect(status);
    await pay(first.apDocumentId, 2360, 201);

    const payableBefore = await balance('2100');
    await post('purchase-returns', {
      supplierId: own,
      billId: first.id,
      returnDate: DAY,
      reason: 'Leaking',
      taxPaise: 180,
      lines: [{ variantId, quantity: '1.000000', unitCostPaise: 1000 }],
    });
    expect((await balance('2100')) - payableBefore).toBe(1180);

    // The unused credit is set against the supplier's next bill, so only the rest can be paid.
    const next = (await bill({ supplierId: own, subtotalPaise: 2000 })).body.data;
    await pay(next.apDocumentId, 2000, 409);
    await pay(next.apDocumentId, 820, 201);
    await expectStockMatchesLedger();
  });

  it('records the GST credit to review on written-off stock and warns at period close', async () => {
    const variantId = await newVariant();
    const grn = (await receive(variantId, '10.000000', 1000)).body.data;
    await bill({ grnId: grn.id, subtotalPaise: 10000, taxPaise: 500 });
    const periods = await get('accounting/periods');
    const list = (Array.isArray(periods) ? periods : periods.periods) as Array<{
      id: string;
      startDate: string;
      endDate: string;
    }>;
    const period = list.find((p) => p.startDate <= DAY && p.endDate >= DAY)!;
    const estimate = async () => {
      const checklist = await get(`accounting/periods/${period.id}/close-checklist`);
      const check = (checklist.checks as Array<{ code: string; details?: { estimatedItcPaise: number } }>).find(
        (c) => c.code === 'STOCK_LOSS_GST_CREDIT',
      );
      return check!.details!.estimatedItcPaise;
    };
    const writeOff = async (countedQty: string, reason: string) => {
      const st = (await post('stocktakes', { stocktakeDate: DAY, variantIds: [variantId] })).body.data;
      await post(`stocktakes/${st.id}/count`, { lines: [{ variantId, countedQty }] }, 200);
      await post(`stocktakes/${st.id}/approve`, { lossReasons: [{ variantId, reason }] }, 200);
    };

    const before = await estimate();
    await writeOff('8.000000', 'EXPIRED'); // 2000 paise of stock bought at 5% GST
    expect((await estimate()) - before).toBe(100);
    await writeOff('7.000000', 'MISCOUNT');
    expect((await estimate()) - before).toBe(100);
    await expectStockMatchesLedger();
  });

  it('keeps earlier tax rates when a product rate changes', async () => {
    const product = (await post('products', {
      name: 'Rated item',
      taxRatePercent: '18.0000',
      baseUomId: pcsUomId,
      variants: [{ sku: 'RATED-1', name: 'Each', sellingPricePaise: 10000 }],
    })).body.data;
    await http()
      .patch(`/api/v1/commerce/products/${product.id}`)
      .set(auth())
      .send({ taxRatePercent: '5.0000', taxEffectiveFrom: DAY })
      .expect(200);
    const tax = async (saleDate: string) => {
      const res = await post(
        'sales/quote',
        { saleDate, taxMode: 'INTRASTATE', lines: [{ variantId: product.variants[0].id, quantity: '1.000000' }] },
        200,
      );
      return res.body.data.cgstPaise + res.body.data.sgstPaise;
    };
    expect(await tax('2026-12-19')).toBe(1800);
    expect(await tax(DAY)).toBe(500);
  });

  it('posts the cost of a shortage approved from the queue', async () => {
    const variantId = await newVariant({
      variants: [{ sku: 'SHORT-1', name: 'Each', sellingPricePaise: 20000, purchasePricePaise: 900 }],
    });
    await sell(variantId, '1.000000', 23600);
    const open = async () => {
      const rows = (await get('commerce/inventory/shortages')).shortages as Array<{
        id: string;
        variantId: string;
        status: string;
      }>;
      return rows.filter((s) => s.variantId === variantId && s.status === 'OPEN');
    };
    const [shortage] = await open();
    await post(`approvals/SHORTAGE/${shortage!.id}/resolve`, { decision: 'APPROVE', notes: 'Written off' }, 200);
    expect(await open()).toHaveLength(0);
    await expectStockMatchesLedger();
  });

  it('asks before posting a likely duplicate expense and needs a supplier for unpaid ones', async () => {
    const category = (await post('expense-categories', { code: 'RENT', name: 'Rent' })).body.data.id as string;
    const expense = { expenseDate: DAY, categoryId: category, description: 'Shop rent', subtotalPaise: 900000 };
    await post('expenses', { ...expense, paymentStatus: 'UNPAID' }, 400);
    await post('expenses', expense);
    await post('expenses', expense, 409);
    await post('expenses', { ...expense, confirmDuplicate: true });
    const dashboard = await get('commerce/dashboard');
    expect(dashboard.kpis.expensesPaise).toBe(1800000);
    expect(dashboard.kpis.payablesPaise).toBe(-(await balance('2100')));
  });

  const returnSale = (saleId: string, saleLineId: string, quantity: string, disposition = 'RESTOCK') =>
    post(`sales/${saleId}/returns`, {
      returnDate: DAY,
      reason: 'Customer return',
      lines: [{ saleLineId, quantity, disposition }],
    });

  it('returns a line in three parts that add up to the sale', async () => {
    const variantId = await newVariant();
    await receive(variantId, '3.000000', 333);
    const sale = (await post('sales', {
      saleDate: DAY,
      taxMode: 'INTRASTATE',
      lines: [{ variantId, quantity: '3.000000', unitPricePaise: 333 }],
      tenders: [{ tenderType: 'CASH', amountPaise: 1179 }],
    })).body.data;
    let refunded = 0;
    for (let i = 0; i < 3; i += 1) {
      refunded += (await returnSale(sale.id, sale.lines[0].id, '1.000000')).body.data.totalPaise;
    }
    expect(refunded).toBe(sale.totalPaise);
    await expectStockMatchesLedger();
  });

  it('creates no cost when an oversold line is returned', async () => {
    const variantId = await newVariant();
    await receive(variantId, '1.000000', 1000);
    const sale = (await sell(variantId, '3.000000', 70800)).body.data;
    await returnSale(sale.id, sale.lines[0].id, '1.000000');
    await returnSale(sale.id, sale.lines[0].id, '1.000000', 'WRITE_OFF');
    await expectStockMatchesLedger();
    await receive(variantId, '2.000000', 1000);
    await expectStockMatchesLedger();
  });

  it('sells the earliest batch without changing FIFO cost and blocks expired stock', async () => {
    const variantId = await newVariant({ trackBatch: true, trackExpiry: true, pickingPolicy: 'FEFO' });
    const batch = (batchCode: string, expiryDate: string, unitCostPaise: number) =>
      post('goods-receipts', {
        supplierId,
        receiptDate: DAY,
        lines: [{ variantId, quantity: '1.000000', unitCostPaise, batchCode, expiryDate }],
      });
    await batch('LATE', '2028-01-01', 1000);
    await batch('SOON', '2027-01-01', 2000);
    await batch('OLD', '2026-01-01', 3000);
    expect((await sell(variantId, '1.000000', 23600)).body.data.cogsPaise).toBe(1000);
    const left = (await get(`commerce/inventory/batches?variantId=${variantId}`)).batches as Array<{
      batchCode: string;
    }>;
    expect(left.map((b) => b.batchCode).sort()).toEqual(['LATE', 'OLD']);
    await sell(variantId, '1.000000', 23600);
    await post(
      'sales',
      {
        saleDate: DAY,
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '1.000000', unitPricePaise: 20000 }],
        tenders: [{ tenderType: 'CASH', amountPaise: 23600 }],
      },
      409,
    );
    await expectStockMatchesLedger();
  });

  it('applies the counted difference to stock that moved during the count', async () => {
    const variantId = await newVariant();
    await receive(variantId, '10.000000', 1000);
    const st = (await post('stocktakes', { stocktakeDate: DAY, variantIds: [variantId] })).body.data;
    await post(`stocktakes/${st.id}/count`, { lines: [{ variantId, countedQty: '9.000000' }] }, 200);
    await sell(variantId, '2.000000', 47200);
    const approved = (await post(`stocktakes/${st.id}/approve`, {}, 200)).body.data;
    expect(approved.lossPaise).toBe(1000);
    const batches = (await get(`commerce/inventory/batches?variantId=${variantId}`)).batches as Array<{
      onHandQty: string;
    }>;
    expect(batches.reduce((sum, b) => sum + Number(b.onHandQty), 0)).toBe(7);
    await expectStockMatchesLedger();
  });

  it('holds the credit limit and repeats nothing on a replayed request', async () => {
    const variantId = await newVariant();
    await receive(variantId, '5.000000', 1000);
    const customerId = (await post('customers', { displayName: 'Ravi', creditLimitPaise: 1000 })).body.data.id;
    await post(
      'sales',
      {
        customerId,
        saleDate: DAY,
        taxMode: 'INTRASTATE',
        lines: [{ variantId, quantity: '1.000000', unitPricePaise: 20000 }],
        tenders: [{ tenderType: 'CREDIT', amountPaise: 23600 }],
      },
      409,
    );
    const key = crypto.randomUUID();
    const once = () =>
      http()
        .post('/api/v1/commerce/goods-receipts')
        .set(auth({ 'idempotency-key': key }))
        .send({ supplierId, receiptDate: DAY, lines: [{ variantId, quantity: '1.000000', unitCostPaise: 1000 }] })
        .expect(201);
    const before = await balance('1200');
    expect((await once()).body.data.id).toBe((await once()).body.data.id);
    expect((await balance('1200')) - before).toBe(1000);
  });

  it("denies another business the first business's records", async () => {
    const variantId = await newVariant();
    const po = (await post('purchase-orders', {
      supplierId,
      orderDate: DAY,
      lines: [{ variantId, quantity: '1.000000', unitCostPaise: 100 }],
    })).body.data;
    const st = (await post('stocktakes', { stocktakeDate: DAY, variantIds: [variantId] })).body.data;
    const list = (await post('price-lists', { name: 'Trade' })).body.data;

    const other = await http()
      .post('/api/v1/auth/register')
      .send({
        email: `other-${crypto.randomUUID().slice(0, 8)}@vyavora.test`,
        fullName: 'Other',
        password: 'StrongPassword#123',
      })
      .expect(201);
    const headers = { authorization: `Bearer ${other.body.data.accessToken}` };
    const biz = await http()
      .post('/api/v1/businesses')
      .set(headers)
      .send({ legalName: 'Else', displayName: 'Else', timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 })
      .expect(201);
    const asOther = { ...headers, 'x-business-id': biz.body.data.business.id as string };
    const denied = async (method: 'get' | 'post' | 'put', url: string, body?: object) => {
      const res = await http()[method](`/api/v1/commerce/${url}`).set(asOther).send(body);
      expect([403, 404], `${method} ${url} gave ${res.status}`).toContain(res.status);
    };

    await denied('get', `purchase-orders/${po.id}`);
    await denied('post', `purchase-orders/${po.id}/accept`, { acceptedVia: 'VERBAL', evidence: 'call' });
    await denied('post', `purchase-orders/${po.id}/cancel`, { reason: 'no reason' });
    await denied('post', `purchase-orders/${po.id}/close`, { reason: 'no reason' });
    await denied('get', `stocktakes/${st.id}`);
    await denied('post', `stocktakes/${st.id}/recount`, { reason: 'again' });
    await denied('post', `stocktakes/${st.id}/cancel`, {});
    await denied('put', `price-lists/${list.id}/items`, {
      items: [{ variantId, pricePaise: 1, validFrom: DAY }],
    });
    await denied('post', 'sales/quote', { saleDate: DAY, lines: [{ variantId, quantity: '1.000000' }] });
    const batches = await http().get(`/api/v1/commerce/inventory/batches?variantId=${variantId}`).set(asOther);
    expect(batches.body.data.batches).toEqual([]);
  });
});
