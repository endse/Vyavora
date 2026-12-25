import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ResolveApprovalSchema,
  UpdateCustomerSchema,
  UpdateProductSchema,
  UpdateSupplierBillReviewSchema,
  UpdateSupplierSchema,
  UpdateSaleNotesSchema,
  UpdateUserPreferencesSchema,
} from '@vyavora/contracts';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { buildCursorPage, decodeCursor, parsePageLimit } from '../../common/pagination';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businessCustomers,
  businessSuppliers,
  documentAttachments,
  expenses,
  goodsReceipts,
  inventoryShortages,
  products,
  productTaxRates,
  productVariants,
  purchaseOrders,
  saleLines,
  sales,
  salesReturns,
  saleTenders,
  stocktakes,
  subledgerDocuments,
  supplierBills,
  userPreferences,
} from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CatalogService, GST_START_DATE } from './catalog.service';
import { requirePriceListInTx } from './counterparties.service';
import { InventoryService } from './inventory.service';

@Injectable()
export class ParityService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  // --- Customers ---
  async listCustomersPaginated(businessId: string, params: { limit?: string; cursor?: string; q?: string }) {
    const limit = parsePageLimit(params.limit);
    const cursor = decodeCursor(params.cursor);
    const q = params.q?.trim().toLowerCase() ?? '';

    return this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT id, customer_account_id, display_name, phone, email, gstin, credit_limit_paise, status, created_at
        FROM business_customers
        WHERE business_id = ${businessId}
          ${q ? sql`AND (LOWER(display_name) LIKE ${`%${q}%`} OR LOWER(COALESCE(phone,'')) LIKE ${`%${q}%`} OR LOWER(COALESCE(email,'')) LIKE ${`%${q}%`})` : sql``}
          ${cursor ? sql`AND (created_at, id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)` : sql``}
        ORDER BY created_at DESC, id DESC
        LIMIT ${limit + 1}
      `);
      const rows = (res.rows as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        customerAccountId: r.customer_account_id ? String(r.customer_account_id) : null,
        displayName: String(r.display_name),
        phone: r.phone ? String(r.phone) : null,
        email: r.email ? String(r.email) : null,
        gstin: r.gstin ? String(r.gstin) : null,
        creditLimitPaise: bigintToPaise(BigInt(String(r.credit_limit_paise ?? 0))),
        status: String(r.status),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));
      const { pageRows, pagination } = buildCursorPage(rows, limit);
      return { items: { customers: pageRows }, pagination };
    });
  }

  async getCustomerDetail(businessId: string, customerId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(businessCustomers)
        .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)))
        .limit(1);
      const cust = found[0];
      if (!cust) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');
      }

      const custSales = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.businessId, businessId), eq(sales.customerId, customerId)))
        .orderBy(desc(sales.createdAt))
        .limit(50);

      const docs = await tx
        .select()
        .from(subledgerDocuments)
        .where(
          and(
            eq(subledgerDocuments.businessId, businessId),
            eq(subledgerDocuments.ledgerType, 'AR'),
            eq(subledgerDocuments.partyId, customerId),
          ),
        )
        .orderBy(desc(subledgerDocuments.createdAt))
        .limit(50);

      const outstandingRes = await tx.execute(sql`
        SELECT COALESCE(SUM(sd.total_paise), 0)::bigint -
          COALESCE((SELECT SUM(sa.amount_paise) FROM subledger_allocations sa
            INNER JOIN subledger_documents sd2 ON sd2.id = sa.target_doc_id AND sd2.business_id = sa.business_id
            WHERE sa.business_id = ${businessId} AND sd2.party_id = ${customerId} AND sd2.ledger_type = 'AR' AND sd2.doc_type = 'INVOICE'), 0)::bigint AS outstanding
        FROM subledger_documents sd
        WHERE sd.business_id = ${businessId} AND sd.ledger_type = 'AR' AND sd.party_id = ${customerId} AND sd.doc_type = 'INVOICE'
      `);
      const outstandingPaise = Math.max(
        0,
        bigintToPaise(BigInt(String((outstandingRes.rows[0] as { outstanding?: string })?.outstanding ?? 0))),
      );

      return {
        customer: {
          id: cust.id,
          customerAccountId: cust.customerAccountId,
          displayName: cust.displayName,
          phone: cust.phone,
          email: cust.email,
          gstin: cust.gstin,
          creditLimitPaise: bigintToPaise(cust.creditLimitPaise),
          status: cust.status,
          outstandingPaise,
          createdAt: cust.createdAt,
        },
        purchases: custSales.map((s) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          saleDate: s.saleDate,
          totalPaise: bigintToPaise(s.totalPaise),
          paidPaise: bigintToPaise(s.paidPaise),
          creditPaise: bigintToPaise(s.creditPaise),
          status: s.status,
        })),
        ledger: docs.map((d) => ({
          id: d.id,
          docType: d.docType,
          docNumber: d.docNumber,
          docDate: d.docDate,
          dueDate: d.dueDate,
          totalPaise: bigintToPaise(d.totalPaise),
        })),
      };
    });
  }

  async updateCustomer(businessId: string, customerId: string, rawBody: unknown) {
    const dto = parseWithZod(UpdateCustomerSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (dto.displayName !== undefined) updates.displayName = dto.displayName;
      if (dto.phone !== undefined) updates.phone = dto.phone;
      if (dto.email !== undefined) updates.email = dto.email;
      if (dto.gstin !== undefined) updates.gstin = dto.gstin;
      if (dto.creditLimitPaise !== undefined) updates.creditLimitPaise = paiseToBigint(dto.creditLimitPaise);
      if (dto.priceListId !== undefined) {
        if (dto.priceListId) await requirePriceListInTx(tx, businessId, dto.priceListId);
        updates.priceListId = dto.priceListId;
      }
      if (dto.status !== undefined) updates.status = dto.status;

      const [updated] = await tx
        .update(businessCustomers)
        .set(updates)
        .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)))
        .returning();
      if (!updated) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');
      }
      return {
        id: updated.id,
        displayName: updated.displayName,
        phone: updated.phone,
        email: updated.email,
        gstin: updated.gstin,
        creditLimitPaise: bigintToPaise(updated.creditLimitPaise),
        priceListId: updated.priceListId,
        status: updated.status,
      };
    });
  }

  // --- Suppliers ---
  async getSupplierDetail(businessId: string, supplierId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(businessSuppliers)
        .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, supplierId)))
        .limit(1);
      const sup = found[0];
      if (!sup) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Supplier not found');
      }
      const bills = await tx
        .select()
        .from(supplierBills)
        .where(and(eq(supplierBills.businessId, businessId), eq(supplierBills.supplierId, supplierId)))
        .orderBy(desc(supplierBills.createdAt))
        .limit(50);
      const pos = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.supplierId, supplierId)))
        .orderBy(desc(purchaseOrders.createdAt))
        .limit(50);
      const grns = await tx
        .select()
        .from(goodsReceipts)
        .where(and(eq(goodsReceipts.businessId, businessId), eq(goodsReceipts.supplierId, supplierId)))
        .orderBy(desc(goodsReceipts.createdAt))
        .limit(50);
      return {
        supplier: {
          id: sup.id,
          supplierAccountId: sup.supplierAccountId,
          displayName: sup.displayName,
          phone: sup.phone,
          email: sup.email,
          gstin: sup.gstin,
          creditTermsDays: sup.creditTermsDays,
          status: sup.status,
          totalBilledPaise: bills.reduce((acc, b) => acc + bigintToPaise(b.totalPaise), 0),
        },
        bills: bills.map((b) => ({
          id: b.id,
          billNumber: b.billNumber,
          supplierInvoiceNumber: b.supplierInvoiceNumber,
          billDate: b.billDate,
          totalPaise: bigintToPaise(b.totalPaise),
          reviewStatus: b.reviewStatus,
        })),
        purchaseOrders: pos.map((p) => ({
          id: p.id,
          poNumber: p.poNumber,
          orderDate: p.orderDate,
          status: p.status,
          expectedTotalPaise: bigintToPaise(p.expectedTotalPaise),
        })),
        goodsReceipts: grns.map((g) => ({
          id: g.id,
          grnNumber: g.grnNumber,
          receiptDate: g.receiptDate,
          totalCostPaise: bigintToPaise(g.totalCostPaise),
        })),
      };
    });
  }

  async updateSupplier(businessId: string, supplierId: string, rawBody: unknown) {
    const dto = parseWithZod(UpdateSupplierSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (dto.displayName !== undefined) updates.displayName = dto.displayName;
      if (dto.phone !== undefined) updates.phone = dto.phone;
      if (dto.email !== undefined) updates.email = dto.email;
      if (dto.gstin !== undefined) updates.gstin = dto.gstin;
      if (dto.creditTermsDays !== undefined) updates.creditTermsDays = dto.creditTermsDays;
      if (dto.poAcceptanceMethod !== undefined) updates.poAcceptanceMethod = dto.poAcceptanceMethod;
      if (dto.status !== undefined) updates.status = dto.status;

      const [updated] = await tx
        .update(businessSuppliers)
        .set(updates)
        .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, supplierId)))
        .returning();
      if (!updated) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Supplier not found');
      }
      return {
        id: updated.id,
        displayName: updated.displayName,
        phone: updated.phone,
        email: updated.email,
        gstin: updated.gstin,
        creditTermsDays: updated.creditTermsDays,
        poAcceptanceMethod: updated.poAcceptanceMethod,
        status: updated.status,
      };
    });
  }

  // --- Products ---
  async getProductDetail(businessId: string, productId: string) {
    const valuation = await this.inventory.getValuation(businessId);
    const posMap = new Map(valuation.positions.map((p) => [p.variantId, p]));

    return this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(products)
        .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
        .limit(1);
      const p = found[0];
      if (!p) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Product not found');
      }
      const vars = await tx
        .select()
        .from(productVariants)
        .where(and(eq(productVariants.businessId, businessId), eq(productVariants.productId, productId)));
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        hsnSac: p.hsnSac,
        taxRatePercent: p.taxRatePercent,
        reorderLevel: p.reorderLevel,
        isPublished: p.isPublished,
        status: p.status,
        variants: vars.map((v) => ({
          id: v.id,
          sku: v.sku,
          barcode: v.barcode,
          name: v.name,
          sellingPricePaise: bigintToPaise(v.sellingPricePaise),
          purchasePricePaise: bigintToPaise(v.purchasePricePaise),
          reorderLevel: v.reorderLevel ?? p.reorderLevel,
          quantityOnHand: posMap.get(v.id)?.quantityOnHand ?? '0.000000',
          valuePaise: posMap.get(v.id)?.valuePaise ?? 0,
        })),
      };
    });
  }

  async updateProduct(businessId: string, productId: string, rawBody: unknown) {
    const dto = parseWithZod(UpdateProductSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (dto.name !== undefined) updates.name = dto.name;
      if (dto.description !== undefined) updates.description = dto.description;
      if (dto.hsnSac !== undefined) updates.hsnSac = dto.hsnSac;
      if (dto.taxRatePercent !== undefined) {
        updates.taxRatePercent = await this.scheduleTaxRateInTx(
          tx, businessId, productId, dto.taxRatePercent, dto.taxEffectiveFrom,
        );
      }
      if (dto.reorderLevel !== undefined) updates.reorderLevel = dto.reorderLevel;
      if (dto.isPublished !== undefined) updates.isPublished = dto.isPublished;
      if (dto.status !== undefined) updates.status = dto.status;

      const [updated] = await tx
        .update(products)
        .set(updates)
        .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
        .returning();
      if (!updated) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Product not found');
      }
      return {
        id: updated.id,
        name: updated.name,
        taxRatePercent: updated.taxRatePercent,
        reorderLevel: updated.reorderLevel,
        isPublished: updated.isPublished,
        status: updated.status,
      };
    });
  }

  /** Records the rate from its first day and returns the rate that applies today. */
  private async scheduleTaxRateInTx(
    tx: DbTransaction,
    businessId: string,
    productId: string,
    ratePercent: string,
    effectiveFrom?: string,
  ): Promise<string> {
    const [product] = await tx
      .select({ taxRatePercent: products.taxRatePercent })
      .from(products)
      .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
      .for('update');
    if (!product) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Product not found');

    const today = getCurrentIstDateString();
    // Keep the old rate for earlier dates on products that have no history yet.
    await tx.execute(sql`
      INSERT INTO product_tax_rates (business_id, product_id, rate_percent, effective_from)
      SELECT ${businessId}, ${productId}, ${product.taxRatePercent}, ${GST_START_DATE}::date
      WHERE NOT EXISTS (
        SELECT 1 FROM product_tax_rates WHERE business_id = ${businessId} AND product_id = ${productId}
      )
    `);
    await tx
      .insert(productTaxRates)
      .values({ businessId, productId, ratePercent, effectiveFrom: effectiveFrom ?? today })
      .onConflictDoUpdate({
        target: [productTaxRates.businessId, productTaxRates.productId, productTaxRates.effectiveFrom],
        set: { ratePercent },
      });
    const current = await this.catalog.effectiveTaxRatesInTx(tx, businessId, today);
    return current.get(productId) ?? product.taxRatePercent;
  }

  // --- Sales Detail ---
  async getSaleDetail(businessId: string, saleId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)))
        .limit(1);
      const s = found[0];
      if (!s) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
      }
      const lines = await tx
        .select()
        .from(saleLines)
        .where(and(eq(saleLines.businessId, businessId), eq(saleLines.saleId, saleId)))
        .orderBy(asc(saleLines.lineNo), asc(saleLines.id));
      const tenders = await tx
        .select()
        .from(saleTenders)
        .where(and(eq(saleTenders.businessId, businessId), eq(saleTenders.saleId, saleId)));
      const rets = await tx
        .select()
        .from(salesReturns)
        .where(and(eq(salesReturns.businessId, businessId), eq(salesReturns.saleId, saleId)));
      const atts = await tx
        .select()
        .from(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, businessId),
            eq(documentAttachments.entityType, 'SALE'),
            eq(documentAttachments.entityId, saleId),
          ),
        );

      return {
        id: s.id,
        invoiceNumber: s.invoiceNumber,
        customerId: s.customerId,
        saleDate: s.saleDate,
        taxMode: s.taxMode,
        subtotalPaise: bigintToPaise(s.subtotalPaise),
        discountPaise: bigintToPaise(s.discountPaise),
        cgstPaise: bigintToPaise(s.cgstPaise),
        sgstPaise: bigintToPaise(s.sgstPaise),
        igstPaise: bigintToPaise(s.igstPaise),
        totalPaise: bigintToPaise(s.totalPaise),
        paidPaise: bigintToPaise(s.paidPaise),
        creditPaise: bigintToPaise(s.creditPaise),
        cogsPaise: bigintToPaise(s.cogsPaise),
        status: s.status,
        description: s.description,
        notes: s.notes,
        lines: lines.map((l) => ({
          id: l.id,
          variantId: l.variantId,
          quantity: l.quantity,
          returnedBaseQty: l.returnedBaseQty,
          unitPricePaise: bigintToPaise(l.unitPricePaise),
          discountPaise: bigintToPaise(l.discountPaise),
          taxPaise: bigintToPaise(l.taxPaise),
          lineTotalPaise: bigintToPaise(l.lineTotalPaise),
          cogsPaise: bigintToPaise(l.cogsPaise),
        })),
        tenders: tenders.map((t) => ({
          id: t.id,
          tenderType: t.tenderType,
          amountPaise: bigintToPaise(t.amountPaise),
          reference: t.reference,
        })),
        returns: rets.map((r) => ({
          id: r.id,
          creditNoteNumber: r.creditNoteNumber,
          returnDate: r.returnDate,
          reason: r.reason,
          totalPaise: bigintToPaise(r.totalPaise),
        })),
        attachments: atts.map((a) => ({
          id: a.id,
          fileName: a.fileName,
          mimeType: a.mimeType,
          kind: a.kind,
          sizeBytes: a.sizeBytes,
          createdAt: a.createdAt,
        })),
      };
    });
  }

  // --- Supplier Bill Detail & Review Status ---
  async getSupplierBillDetail(businessId: string, billId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(supplierBills)
        .where(and(eq(supplierBills.businessId, businessId), eq(supplierBills.id, billId)))
        .limit(1);
      const b = found[0];
      if (!b) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Supplier bill not found');
      }
      const atts = await tx
        .select()
        .from(documentAttachments)
        .where(
          and(
            eq(documentAttachments.businessId, businessId),
            eq(documentAttachments.entityType, 'SUPPLIER_BILL'),
            eq(documentAttachments.entityId, billId),
          ),
        );
      return {
        id: b.id,
        billNumber: b.billNumber,
        supplierInvoiceNumber: b.supplierInvoiceNumber,
        supplierId: b.supplierId,
        grnId: b.grnId,
        billDate: b.billDate,
        dueDate: b.dueDate,
        taxMode: b.taxMode,
        subtotalPaise: bigintToPaise(b.subtotalPaise),
        cgstPaise: bigintToPaise(b.cgstPaise),
        sgstPaise: bigintToPaise(b.sgstPaise),
        igstPaise: bigintToPaise(b.igstPaise),
        totalPaise: bigintToPaise(b.totalPaise),
        reviewStatus: b.reviewStatus,
        notes: b.notes,
        attachments: atts.map((a) => ({
          id: a.id,
          fileName: a.fileName,
          mimeType: a.mimeType,
          kind: a.kind,
          sizeBytes: a.sizeBytes,
          createdAt: a.createdAt,
        })),
      };
    });
  }

  async updateSupplierBillReview(
    businessId: string,
    billId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(UpdateSupplierBillReviewSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const [updated] = await tx
        .update(supplierBills)
        .set({
          reviewStatus: dto.reviewStatus,
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        })
        .where(and(eq(supplierBills.businessId, businessId), eq(supplierBills.id, billId)))
        .returning();
      if (!updated) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Supplier bill not found');
      }
      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'SUPPLIER_BILL_REVIEW_UPDATED',
        entityType: 'supplier_bill',
        entityId: billId,
        correlationId,
        metadata: { reviewStatus: dto.reviewStatus, notes: dto.notes ?? null },
      });
      return { id: updated.id, reviewStatus: updated.reviewStatus, notes: updated.notes };
    });
  }

  // --- Unified Approvals Resolution ---
  async resolveApproval(
    businessId: string,
    kind: string,
    entityId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(ResolveApprovalSchema, rawBody);
    const normalized = kind.toUpperCase();

    if (normalized === 'STOCKTAKE') {
      if (dto.decision === 'APPROVE') {
        return this.inventory.approveStocktake(
          businessId,
          entityId,
          actorId,
          correlationId,
          { notes: dto.notes },
          `appr-st-${entityId}`,
        );
      }
      return this.inventory.cancelStocktake(
        businessId, entityId, actorId, correlationId, dto.notes ?? 'Rejected via approvals queue',
      );
    }

    if (normalized === 'SHORTAGE') {
      return this.inventory.resolveShortage(businessId, entityId, actorId, correlationId, {
        approve: dto.decision === 'APPROVE',
        notes: dto.notes,
      });
    }

    if (normalized === 'INVOICE_REVIEW') {
      return this.updateSupplierBillReview(businessId, entityId, actorId, correlationId, {
        reviewStatus: dto.decision === 'APPROVE' ? 'APPROVED' : 'CORRECTION',
        notes: dto.notes,
      });
    }

    throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, `Unsupported approval kind: ${kind}`);
  }

  // --- Paginated Expenses ---
  async listExpensesPaginated(businessId: string, params: { limit?: string; cursor?: string }) {
    const limit = parsePageLimit(params.limit);
    const cursor = decodeCursor(params.cursor);
    return this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT id, expense_number, expense_date, category_id, supplier_id, description, tax_mode,
               subtotal_paise, cgst_paise, sgst_paise, igst_paise, total_paise, payment_status, payment_mode, created_at
        FROM expenses
        WHERE business_id = ${businessId}
          ${cursor ? sql`AND (created_at, id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)` : sql``}
        ORDER BY created_at DESC, id DESC
        LIMIT ${limit + 1}
      `);
      const rows = (res.rows as Array<Record<string, unknown>>).map((e) => ({
        id: String(e.id),
        expenseNumber: String(e.expense_number),
        expenseDate: String(e.expense_date),
        categoryId: String(e.category_id),
        supplierId: e.supplier_id ? String(e.supplier_id) : null,
        description: String(e.description),
        taxMode: String(e.tax_mode),
        subtotalPaise: bigintToPaise(BigInt(String(e.subtotal_paise ?? 0))),
        totalPaise: bigintToPaise(BigInt(String(e.total_paise ?? 0))),
        paymentStatus: String(e.payment_status),
        paymentMode: e.payment_mode ? String(e.payment_mode) : null,
        createdAt: e.created_at instanceof Date ? e.created_at.toISOString() : String(e.created_at),
      }));
      const { pageRows, pagination } = buildCursorPage(rows, limit);
      return { items: { expenses: pageRows }, pagination };
    });
  }

  async updateSaleNotes(businessId: string, saleId: string, userId: string, correlationId: string, rawBody: unknown) {
    const dto = parseWithZod(UpdateSaleNotesSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const [sale] = await tx
        .update(sales)
        .set({ description: dto.description || null })
        .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)))
        .returning({ id: sales.id, description: sales.description });
      if (!sale) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId: userId, action: 'SALE_NOTES_UPDATED',
        entityType: 'sale', entityId: saleId, correlationId, metadata: {},
      });
      return sale;
    });
  }

  // --- User Preferences ---
  async getPreferences(businessId: string, userId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const found = await tx
        .select()
        .from(userPreferences)
        .where(and(eq(userPreferences.businessId, businessId), eq(userPreferences.userId, userId)))
        .limit(1);
      const p = found[0];
      return {
        theme: p?.theme ?? 'dark',
        voiceLanguage: p?.voiceLanguage ?? 'English (India)',
        dashboardMode: p?.dashboardMode ?? 'priority',
        keepVoiceContext: p?.keepVoiceContext ?? true,
      };
    });
  }

  async updatePreferences(businessId: string, userId: string, rawBody: unknown) {
    const dto = parseWithZod(UpdateUserPreferencesSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const existing = await tx
        .select()
        .from(userPreferences)
        .where(and(eq(userPreferences.businessId, businessId), eq(userPreferences.userId, userId)))
        .limit(1);
      if (!existing[0]) {
        const [inserted] = await tx
          .insert(userPreferences)
          .values({
            businessId,
            userId,
            theme: dto.theme ?? 'dark',
            voiceLanguage: dto.voiceLanguage ?? 'English (India)',
            dashboardMode: dto.dashboardMode ?? 'priority',
            keepVoiceContext: dto.keepVoiceContext ?? true,
          })
          .returning();
        return {
          theme: inserted!.theme,
          voiceLanguage: inserted!.voiceLanguage,
          dashboardMode: inserted!.dashboardMode,
          keepVoiceContext: inserted!.keepVoiceContext,
        };
      }
      const [updated] = await tx
        .update(userPreferences)
        .set({
          ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
          ...(dto.voiceLanguage !== undefined ? { voiceLanguage: dto.voiceLanguage } : {}),
          ...(dto.dashboardMode !== undefined ? { dashboardMode: dto.dashboardMode } : {}),
          ...(dto.keepVoiceContext !== undefined ? { keepVoiceContext: dto.keepVoiceContext } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(userPreferences.businessId, businessId), eq(userPreferences.userId, userId)))
        .returning();
      return {
        theme: updated!.theme,
        voiceLanguage: updated!.voiceLanguage,
        dashboardMode: updated!.dashboardMode,
        keepVoiceContext: updated!.keepVoiceContext,
      };
    });
  }
}
