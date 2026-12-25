import { describe, expect, it } from 'vitest';
import {
  ApproveStocktakeSchema,
  BillPaperSchema,
  CreateCustomerSchema,
  CreateExpenseSchema,
  CreateGoodsReceiptSchema,
  CreateOpeningStockSchema,
  CreateProductSchema,
  CreatePurchaseOrderSchema,
  CreatePurchaseReturnSchema,
  CreateSaleSchema,
  CreateSalesReturnSchema,
  CreateStocktakeSchema,
  CreateSupplierBillSchema,
  CreateSupplierSchema,
  CreateUomConversionSchema,
  CreateUomSchema,
  DomainEventEnvelopeSchema,
  SubmitStocktakeCountSchema,
  UpdateSaleNotesSchema,
} from '../src/index.js';

describe('M2 Commerce contracts', () => {
  const uuid = '11111111-1111-4111-8111-111111111111';
  const uuid2 = '22222222-2222-4222-8222-222222222222';

  it('validates opening stock, bill paper and sale notes', () => {
    const line = { variantId: uuid, quantity: '2.500000', unitCostPaise: 9650 };
    expect(CreateOpeningStockSchema.safeParse({ asOfDate: '2026-04-01', lines: [line] }).success).toBe(true);
    expect(CreateOpeningStockSchema.safeParse({ asOfDate: '2026-04-01', lines: [] }).success).toBe(false);
    expect(CreateOpeningStockSchema.safeParse({ asOfDate: '2026-04-01', lines: [{ ...line, unitCostPaise: 0 }] }).success).toBe(false);
    expect(CreateOpeningStockSchema.safeParse({ asOfDate: '2026-04-01', lines: [{ ...line, quantity: '-1' }] }).success).toBe(false);
    expect(BillPaperSchema.options).toEqual(['A4', 'A5']);
    expect(UpdateSaleNotesSchema.parse({ description: '  Deliver Monday ' }).description).toBe('Deliver Monday');
  });

  it('validates customer and supplier schemas', () => {
    expect(CreateCustomerSchema.parse({ displayName: 'Ramesh Kirana', phone: '+919876543210' }).creditLimitPaise).toBe(0);
    expect(CreateSupplierSchema.parse({ displayName: 'Gupta Distributors', gstin: '27AAPFU0939F1ZV' }).creditTermsDays).toBe(30);
    expect(CreateCustomerSchema.safeParse({ displayName: '', phone: 'bad' }).success).toBe(false);
  });

  it('validates UOM, conversions, and products (default unpublished per PD-045)', () => {
    expect(CreateUomSchema.parse({ code: 'PCS', name: 'Pieces', dimension: 'COUNT', isBase: true }).isBase).toBe(true);
    expect(
      CreateUomConversionSchema.parse({ fromUomId: uuid, toUomId: uuid2, factor: '12.000000' }).factor,
    ).toBe('12.000000');

    const product = CreateProductSchema.parse({
      name: 'Basmati Rice 5kg',
      baseUomId: uuid,
      taxRatePercent: '5.0000',
      variants: [
        {
          sku: 'RICE-5KG',
          barcode: '8901234567890',
          name: 'Standard Pack',
          sellingPricePaise: 55000,
          purchasePricePaise: 42000,
        },
      ],
    });
    expect(product.isPublished).toBe(false);
    expect(product.stockMode).toBe('BASE');
    expect(product.pickingPolicy).toBe('FIFO');

    // Reject float paise
    expect(
      CreateProductSchema.safeParse({
        name: 'Bad Price',
        baseUomId: uuid,
        variants: [{ sku: 'BAD', name: 'Bad', sellingPricePaise: 550.5, purchasePricePaise: 40000 }],
      }).success,
    ).toBe(false);
  });

  it('validates sale with split tenders and return', () => {
    const sale = CreateSaleSchema.parse({
      saleDate: '2026-12-20',
      taxMode: 'INTRASTATE',
      lines: [
        { variantId: uuid, quantity: '2.000000', unitPricePaise: 100000, discountPaise: 0 },
      ],
      tenders: [
        { tenderType: 'CASH', amountPaise: 100000 },
        { tenderType: 'CREDIT', amountPaise: 136000 },
      ],
    });
    expect(sale.tenders).toHaveLength(2);
    expect(CreateSaleSchema.safeParse({ saleDate: '2026-12-20', lines: [] }).success).toBe(false);

    const ret = CreateSalesReturnSchema.parse({
      returnDate: '2026-12-21',
      reason: 'Damaged seal',
      lines: [{ saleLineId: uuid, quantity: '1.000000' }],
    });
    expect(ret.lines[0]?.quantity).toBe('1.000000');
  });

  it('validates procurement PO, GRN, supplier bill, and purchase return', () => {
    const po = CreatePurchaseOrderSchema.parse({
      supplierId: uuid,
      orderDate: '2026-12-20',
      lines: [{ variantId: uuid2, quantity: '10.000000', unitCostPaise: 10000 }],
    });
    expect(po.lines).toHaveLength(1);

    const grn = CreateGoodsReceiptSchema.parse({
      supplierId: uuid,
      receiptDate: '2026-12-20',
      lines: [{ variantId: uuid2, quantity: '5.000000', unitCostPaise: 10000 }],
    });
    expect(grn.lines[0]?.quantity).toBe('5.000000');

    const bill = CreateSupplierBillSchema.parse({
      supplierId: uuid,
      supplierInvoiceNumber: 'SUP-INV-001',
      billDate: '2026-12-20',
      grnId: uuid2,
      taxMode: 'INTRASTATE',
      subtotalPaise: 50000,
      taxPaise: 9000,
    });
    expect(bill.subtotalPaise).toBe(50000);

    const pr = CreatePurchaseReturnSchema.parse({
      supplierId: uuid,
      grnId: uuid2,
      returnDate: '2026-12-21',
      reason: 'Short weight',
      lines: [{ variantId: uuid, quantity: '1.000000', unitCostPaise: 10000 }],
    });
    expect(pr.reason).toBe('Short weight');
  });

  it('validates stocktake and expense schemas', () => {
    expect(CreateStocktakeSchema.parse({ stocktakeDate: '2026-12-20', blindCount: true }).blindCount).toBe(true);
    expect(
      SubmitStocktakeCountSchema.parse({ lines: [{ variantId: uuid, countedQty: '8.000000' }] }).lines,
    ).toHaveLength(1);
    expect(ApproveStocktakeSchema.parse({ notes: 'Recount verified' }).notes).toBe('Recount verified');

    const exp = CreateExpenseSchema.parse({
      expenseDate: '2026-12-20',
      categoryId: uuid,
      description: 'Shop electricity',
      subtotalPaise: 50000,
      taxPaise: 0,
      paymentStatus: 'PAID',
      paymentMode: 'BANK',
    });
    expect(exp.paymentStatus).toBe('PAID');
  });

  it('accepts Phase 2 commerce event types in DomainEventEnvelopeSchema', () => {
    const evt = DomainEventEnvelopeSchema.parse({
      eventId: uuid,
      eventType: 'sales.sale.posted.v1',
      occurredAt: '2026-12-20T04:30:00Z',
      businessId: uuid2,
      actor: { type: 'user', id: uuid },
      aggregate: { type: 'sale', id: uuid2, version: 1 },
      correlationId: 'corr-1',
      causationId: 'cmd-1',
      data: { saleId: uuid2, totalPaise: 118000 },
    });
    expect(evt.eventType).toBe('sales.sale.posted.v1');
  });
});
