import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AcceptPurchaseOrderSchema,
  ClosePurchaseOrderSchema,
  CreateGoodsReceiptSchema,
  CreatePurchaseOrderSchema,
  CreatePurchaseReturnSchema,
  CreateSupplierBillSchema,
  type CreateGoodsReceiptDto,
} from '@vyavora/contracts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businesses,
  businessSuppliers,
  goodsReceiptLines,
  goodsReceipts,
  inventoryCostLayers,
  purchaseOrderLines,
  purchaseOrders,
  purchaseReturnLines,
  purchaseReturns,
  subledgerAllocations,
  subledgerDocuments,
  supplierBills,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { allocateOldestFirst, type OpenDocument } from '../accounting/allocation';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { getIndianFiscalYear, SequenceService } from '../accounting/sequence.service';
import { CatalogService } from './catalog.service';
import { loadCommerceControlsInTx } from './commerce-controls';
import { allocateByWeight, supplierInvoiceKey, takeShare, unitCostDecimal } from './commerce-rules';
import { InventoryService } from './inventory.service';
import {
  addDecimals,
  compareDecimals,
  formatScaled,
  multiplyQtyByPaise,
  parseDecimalToScaled,
  roundDivHalfUp,
  splitGstPaise,
  subDecimals,
  type TaxMode,
} from './pricing-tax';
import { LAYER_VALUE_SQL, StockService } from './stock.service';

const ZERO_QTY = '0.000000';

function conflict(message: string, details?: Record<string, unknown>) {
  return new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, message, { details });
}
function invalid(message: string, details?: Record<string, unknown>) {
  return new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message, { details });
}
function notFound(message: string) {
  return new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, message);
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** quantity * numerator / denominator, keeping six decimals. */
function scaleQty(quantity: string, numerator: string, denominator: string): string {
  return formatScaled(
    roundDivHalfUp(
      parseDecimalToScaled(quantity, 6) * parseDecimalToScaled(numerator, 6),
      parseDecimalToScaled(denominator, 6),
    ),
    6,
  );
}

type GrnRow = typeof goodsReceipts.$inferSelect;
type BillRow = typeof supplierBills.$inferSelect;
type PoRow = typeof purchaseOrders.$inferSelect;
type PoLineRow = typeof purchaseOrderLines.$inferSelect;

function serializePoLine(line: PoLineRow) {
  return {
    id: line.id,
    variantId: line.variantId,
    uomId: line.uomId,
    orderedQty: line.orderedQty,
    receivedQty: line.receivedQty,
    orderedBaseQty: line.orderedBaseQty,
    receivedBaseQty: line.receivedBaseQty,
    unitCostPaise: bigintToPaise(line.unitCostPaise),
    lineTotalPaise: bigintToPaise(line.lineTotalPaise),
  };
}

function serializePo(po: PoRow) {
  return {
    id: po.id,
    poNumber: po.poNumber,
    supplierId: po.supplierId,
    orderDate: po.orderDate,
    expectedDate: po.expectedDate,
    status: po.status,
    expectedTotalPaise: bigintToPaise(po.expectedTotalPaise),
    notes: po.notes,
    acceptedVia: po.acceptedVia,
    acceptedAt: po.acceptedAt?.toISOString() ?? null,
    acceptanceEvidence: po.acceptanceEvidence,
    closedReason: po.closedReason,
  };
}

/**
 * Purchasing. Every posting method takes locks in the same order as sales: variants first, then the
 * purchase documents, then subledger documents.
 */
@Injectable()
export class ProcurementService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(StockService) private readonly stock: StockService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  // --- Purchase orders ---

  async createPurchaseOrder(businessId: string, actorId: string, correlationId: string, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(CreatePurchaseOrderSchema, rawBody);

    const res = await this.idempotency.execute({
      businessId, actorId, idempotencyKey: idempotencyKey ?? crypto.randomUUID(), payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        await this.requireSupplierInTx(tx, businessId, dto.supplierId);
        const prepared = [];
        for (const line of dto.lines) {
          const { product } = await this.inventory.getVariantWithProductInTx(tx, businessId, line.variantId);
          const uomId = line.uomId ?? product.baseUomId;
          prepared.push({
            variantId: line.variantId,
            uomId,
            orderedQty: line.quantity,
            orderedBaseQty: await this.catalog.convertToBaseQtyInTx(
              tx, businessId, line.quantity, uomId, product.baseUomId,
            ),
            unitCostPaise: paiseToBigint(line.unitCostPaise),
            lineTotalPaise: paiseToBigint(multiplyQtyByPaise(line.quantity, line.unitCostPaise)),
          });
        }
        const expectedTotalPaise = bigintToPaise(prepared.reduce((sum, l) => sum + l.lineTotalPaise, 0n));

        const seq = await this.sequences.nextNumber(tx, businessId, 'PO', dto.orderDate);
        const [po] = await tx
          .insert(purchaseOrders)
          .values({
            businessId,
            poNumber: seq.formatted,
            supplierId: dto.supplierId,
            orderDate: dto.orderDate,
            expectedDate: dto.expectedDate ?? null,
            status: 'OPEN',
            expectedTotalPaise: paiseToBigint(expectedTotalPaise),
            notes: dto.notes ?? null,
            createdByActorId: actorId,
          })
          .returning();
        const lines = await tx
          .insert(purchaseOrderLines)
          .values(prepared.map((l) => ({ ...l, businessId, poId: po!.id })))
          .returning();

        await this.record(tx, {
          businessId, actorId, correlationId, action: 'PURCHASE_ORDER_CREATED', entityType: 'purchase_order',
          entityId: po!.id, eventType: 'procurement.po.created.v1',
          data: { poId: po!.id, poNumber: seq.formatted, expectedTotalPaise },
        });
        return { ...serializePo(po!), lines: lines.map(serializePoLine) };
      },
    });
    return res.response;
  }

  async listPurchaseOrders(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.businessId, businessId))
        .orderBy(desc(purchaseOrders.createdAt)),
    );
    return { purchaseOrders: rows.map(serializePo) };
  }

  async getPurchaseOrder(businessId: string, poId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.id, poId)));
      if (!po) throw notFound('Purchase order not found');
      const lines = await tx
        .select()
        .from(purchaseOrderLines)
        .where(and(eq(purchaseOrderLines.businessId, businessId), eq(purchaseOrderLines.poId, poId)));
      return { ...serializePo(po), lines: lines.map(serializePoLine) };
    });
  }

  async acceptPurchaseOrder(
    businessId: string,
    actorId: string,
    correlationId: string,
    poId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(AcceptPurchaseOrderSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const po = await this.lockPoInTx(tx, businessId, poId);
      if (po.status !== 'OPEN' && po.status !== 'PARTIALLY_RECEIVED') {
        throw conflict(`A ${po.status} purchase order cannot be accepted`);
      }
      if (po.acceptedAt) throw conflict('This purchase order is already accepted');
      const supplier = await this.requireSupplierInTx(tx, businessId, po.supplierId);
      if (supplier.poAcceptanceMethod !== 'BOTH' && supplier.poAcceptanceMethod !== dto.acceptedVia) {
        throw conflict(`This supplier accepts orders only by ${supplier.poAcceptanceMethod} confirmation`);
      }
      const [updated] = await tx
        .update(purchaseOrders)
        .set({
          acceptedVia: dto.acceptedVia,
          acceptedAt: new Date(),
          acceptanceEvidence: dto.evidence,
          updatedAt: new Date(),
        })
        .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.id, poId)))
        .returning();
      await this.record(tx, {
        businessId, actorId, correlationId, action: 'PURCHASE_ORDER_ACCEPTED', entityType: 'purchase_order',
        entityId: poId, eventType: 'procurement.po.accepted.v1', data: { poId, acceptedVia: dto.acceptedVia },
      });
      return serializePo(updated!);
    });
  }

  /** Cancel is for an order nothing arrived on; close is for a balance that will never arrive. */
  async endPurchaseOrder(
    businessId: string,
    actorId: string,
    correlationId: string,
    poId: string,
    action: 'CANCEL' | 'CLOSE',
    rawBody: unknown,
  ) {
    const dto = parseWithZod(ClosePurchaseOrderSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const po = await this.lockPoInTx(tx, businessId, poId);
      const required = action === 'CANCEL' ? 'OPEN' : 'PARTIALLY_RECEIVED';
      if (po.status !== required) {
        throw conflict(
          action === 'CANCEL'
            ? 'Only an order with nothing received can be cancelled; close it instead'
            : 'Only a partly received order can be closed; cancel an order with nothing received',
          { status: po.status },
        );
      }
      const status = action === 'CANCEL' ? 'CANCELLED' : 'CLOSED';
      const [updated] = await tx
        .update(purchaseOrders)
        .set({ status, closedReason: dto.reason, updatedAt: new Date() })
        .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.id, poId)))
        .returning();
      await this.record(tx, {
        businessId, actorId, correlationId, action: `PURCHASE_ORDER_${status}`, entityType: 'purchase_order',
        entityId: poId, eventType: `procurement.po.${status.toLowerCase()}.v1`,
        data: { poId, reason: dto.reason },
      });
      return serializePo(updated!);
    });
  }

  // --- Goods receipts ---

  /** Takes goods into stock (Dr Inventory / Cr GRNI) and settles any oversold units they cover. */
  async createGoodsReceipt(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateGoodsReceiptSchema, rawBody);

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        await this.requireSupplierInTx(tx, businessId, dto.supplierId);
        const variantIds = [...new Set(dto.lines.map((l) => l.variantId))].sort();
        await this.stock.lockVariantsInTx(tx, businessId, variantIds);

        const lines = await this.prepareReceiptLinesInTx(tx, businessId, dto);
        const totalCostPaise = lines.reduce((sum, l) => sum + l.lineCostPaise, 0);
        if (totalCostPaise <= 0) throw invalid('A goods receipt must have a value above zero');

        const po = dto.poId ? await this.matchPurchaseOrderInTx(tx, businessId, dto, lines) : null;

        let bill: BillRow | null = null;
        if (dto.billId) {
          bill = await this.lockBillInTx(tx, businessId, dto.billId, dto.supplierId);
          if (bill.grnId) throw conflict('That bill was entered against a goods receipt that already exists');
          const unmatched = bigintToPaise(bill.subtotalPaise - bill.grniClearedPaise);
          if (totalCostPaise > unmatched) {
            throw conflict('These goods are worth more than what is left to receive on the bill', {
              unmatchedPaise: unmatched,
              totalCostPaise,
            });
          }
        }

        const grnId = crypto.randomUUID();
        const seq = await this.sequences.nextNumber(tx, businessId, 'GRN', dto.receiptDate);
        const stored = [];
        for (const line of lines) {
          const { layerId } = await this.stock.receiveInTx(tx, {
            businessId, locationId: location.id, variantId: line.variantId, movementType: 'GRN_RECEIPT',
            baseQty: line.baseQty, totalCostPaise: line.lineCostPaise, sourceType: 'GRN', sourceId: grnId,
            batchCode: line.batchCode, expiryDate: line.expiryDate, actorId, correlationId,
          });
          stored.push({ ...line, costLayerId: layerId });
        }

        const journal = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.receiptDate,
          description: `Goods receipt ${seq.formatted}`,
          sourceType: 'GRN',
          sourceId: grnId,
          lines: [
            { accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.INVENTORY), debitPaise: totalCostPaise, creditPaise: 0 },
            { accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.GRNI), debitPaise: 0, creditPaise: totalCostPaise },
          ],
        });

        const [grn] = await tx
          .insert(goodsReceipts)
          .values({
            id: grnId,
            businessId,
            grnNumber: seq.formatted,
            poId: po?.id ?? null,
            supplierId: dto.supplierId,
            receiptDate: dto.receiptDate,
            totalCostPaise: paiseToBigint(totalCostPaise),
            // Goods that follow their bill arrive already matched.
            grniClearedPaise: paiseToBigint(bill ? totalCostPaise : 0),
            billingStatus: bill ? 'BILLED' : 'UNBILLED',
            billId: bill?.id ?? null,
            notes: dto.notes ?? null,
            journalEntryId: journal.id,
            createdByActorId: actorId,
          })
          .returning();
        await tx.insert(goodsReceiptLines).values(
          stored.map((l) => ({
            businessId,
            grnId,
            poLineId: l.poLineId,
            variantId: l.variantId,
            uomId: l.uomId,
            quantity: l.quantity,
            baseQty: l.baseQty,
            unitCostPaise: unitCostDecimal(l.lineCostPaise, l.baseQty),
            lineCostPaise: paiseToBigint(l.lineCostPaise),
            batchCode: l.batchCode,
            expiryDate: l.expiryDate,
            costLayerId: l.costLayerId,
            rejectedQty: l.rejectedQty,
            discrepancyReason: l.discrepancyReason,
            discrepancyNote: l.discrepancyNote,
          })),
        );
        if (bill) {
          await tx
            .update(supplierBills)
            .set({ grniClearedPaise: bill.grniClearedPaise + paiseToBigint(totalCostPaise) })
            .where(and(eq(supplierBills.businessId, businessId), eq(supplierBills.id, bill.id)));
        }

        for (const variantId of variantIds) {
          const settlements = await this.stock.settleShortagesInTx(tx, {
            businessId, locationId: location.id, variantId, asOfDate: dto.receiptDate, resolution: 'RECEIPT',
          });
          await this.stock.postSettlementsInTx(tx, {
            businessId, actorId, correlationId, date: dto.receiptDate, sourceType: 'GRN', sourceId: grnId,
            description: `Cost of items sold before goods receipt ${seq.formatted}`, settlements,
          });
        }

        await this.record(tx, {
          businessId, actorId, correlationId, action: 'GRN_POSTED', entityType: 'goods_receipt', entityId: grnId,
          eventType: 'procurement.goods_receipt.posted.v1',
          data: { grnId, grnNumber: seq.formatted, totalCostPaise },
        });

        return {
          id: grn!.id,
          grnNumber: grn!.grnNumber,
          poId: grn!.poId,
          billId: grn!.billId,
          supplierId: grn!.supplierId,
          receiptDate: grn!.receiptDate,
          totalCostPaise,
          journalEntryId: journal.id,
        };
      },
    });
    return res.response;
  }

  // --- Supplier bills ---

  /**
   * Records what the supplier charged. With a receipt it clears GRNI at received value and puts any
   * price difference where the goods are now; without one it parks the value in GRNI.
   */
  async createSupplierBill(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateSupplierBillSchema, rawBody);
    if (dto.taxMode === 'EXEMPT' && dto.taxPaise > 0) throw invalid('An exempt bill cannot carry tax');
    if (dto.dueDate && dto.dueDate < dto.billDate) throw invalid('dueDate cannot be before billDate');

    try {
      const res = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
        payload: dto,
        responseStatus: HttpStatus.CREATED,
        handler: async (tx) => {
          const supplier = await this.requireSupplierInTx(tx, businessId, dto.supplierId);
          const [business] = await tx
            .select({ fyStartMonth: businesses.fiscalYearStartMonth })
            .from(businesses)
            .where(eq(businesses.id, businessId));

          let grn: GrnRow | null = null;
          let clearPaise = 0;
          let variancePaise = 0;
          if (dto.grnId) {
            const receiptVariants = await tx
              .select({ id: goodsReceiptLines.variantId })
              .from(goodsReceiptLines)
              .where(and(eq(goodsReceiptLines.businessId, businessId), eq(goodsReceiptLines.grnId, dto.grnId)));
            await this.stock.lockVariantsInTx(tx, businessId, receiptVariants.map((v) => v.id));
            grn = await this.lockGrnInTx(tx, businessId, dto.grnId, dto.supplierId);
            const openPaise = bigintToPaise(grn.totalCostPaise - grn.grniClearedPaise);
            if (openPaise <= 0) throw conflict('This goods receipt has nothing left to bill');
            if (dto.finalForReceipt) {
              clearPaise = openPaise;
              variancePaise = dto.subtotalPaise - openPaise;
              if (variancePaise !== 0 && !dto.varianceReason) {
                throw invalid('varianceReason is required because the bill differs from the goods received', {
                  receivedPaise: openPaise,
                  billedPaise: dto.subtotalPaise,
                });
              }
            } else {
              if (dto.subtotalPaise > openPaise) {
                throw conflict('A part bill cannot exceed the unbilled value of the receipt', { openPaise });
              }
              clearPaise = dto.subtotalPaise;
            }
          }

          const billId = crypto.randomUUID();
          const split = variancePaise !== 0
            ? await this.applyPriceVarianceInTx(tx, businessId, grn!.id, variancePaise)
            : { inventoryPaise: 0, cogsPaise: 0 };

          const seq = await this.sequences.nextNumber(tx, businessId, 'BILL', dto.billDate);
          const tax = splitGstPaise(dto.taxPaise, dto.taxMode);
          const totalPaise = dto.subtotalPaise + dto.taxPaise;
          const dueDate = dto.dueDate ?? addDays(dto.billDate, supplier.creditTermsDays);
          const journal = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: dto.billDate,
            description: `Supplier bill ${seq.formatted} (${dto.supplierInvoiceNumber})`,
            sourceType: 'SUPPLIER_BILL',
            sourceId: billId,
            lines: await this.journalLinesInTx(tx, businessId, dto.supplierId, [
              [STARTER_COA_CODES.GRNI, grn ? clearPaise : dto.subtotalPaise],
              [STARTER_COA_CODES.INVENTORY, split.inventoryPaise],
              [STARTER_COA_CODES.COGS, split.cogsPaise],
              [STARTER_COA_CODES.INPUT_CGST, tax.cgstPaise],
              [STARTER_COA_CODES.INPUT_SGST, tax.sgstPaise],
              [STARTER_COA_CODES.INPUT_IGST, tax.igstPaise],
              [STARTER_COA_CODES.ACCOUNTS_PAYABLE, -totalPaise],
            ]),
          });

          const [apDoc] = await tx
            .insert(subledgerDocuments)
            .values({
              businessId,
              ledgerType: 'AP',
              docType: 'BILL',
              docNumber: seq.formatted,
              partyType: 'SUPPLIER',
              partyId: dto.supplierId,
              journalEntryId: journal.id,
              docDate: dto.billDate,
              dueDate,
              totalPaise: paiseToBigint(totalPaise),
            })
            .returning();
          await tx.insert(supplierBills).values({
            id: billId,
            businessId,
            billNumber: seq.formatted,
            supplierInvoiceNumber: dto.supplierInvoiceNumber,
            supplierInvoiceKey: supplierInvoiceKey(dto.supplierInvoiceNumber),
            fiscalYear: getIndianFiscalYear(dto.billDate, business!.fyStartMonth),
            supplierId: dto.supplierId,
            grnId: grn?.id ?? null,
            billDate: dto.billDate,
            dueDate,
            taxMode: dto.taxMode,
            subtotalPaise: paiseToBigint(dto.subtotalPaise),
            cgstPaise: paiseToBigint(tax.cgstPaise),
            sgstPaise: paiseToBigint(tax.sgstPaise),
            igstPaise: paiseToBigint(tax.igstPaise),
            totalPaise: paiseToBigint(totalPaise),
            grniClearedPaise: paiseToBigint(clearPaise),
            priceVariancePaise: paiseToBigint(variancePaise),
            varianceReason: dto.varianceReason ?? null,
            notes: dto.notes ?? null,
            journalEntryId: journal.id,
            apDocumentId: apDoc!.id,
            createdByActorId: actorId,
          });
          if (grn) await this.markReceiptClearedInTx(tx, grn, paiseToBigint(clearPaise));
          await this.applyOpenDebitNotesInTx(tx, businessId, dto.supplierId, apDoc!);

          await this.record(tx, {
            businessId, actorId, correlationId, action: 'SUPPLIER_BILL_POSTED', entityType: 'supplier_bill',
            entityId: billId, eventType: 'procurement.bill.posted.v1',
            data: {
              billId, billNumber: seq.formatted, totalPaise, variancePaise,
              varianceReason: dto.varianceReason ?? null,
            },
          });

          return {
            id: billId,
            billNumber: seq.formatted,
            supplierInvoiceNumber: dto.supplierInvoiceNumber,
            dueDate,
            subtotalPaise: dto.subtotalPaise,
            cgstPaise: tax.cgstPaise,
            sgstPaise: tax.sgstPaise,
            igstPaise: tax.igstPaise,
            totalPaise,
            priceVariancePaise: variancePaise,
            journalEntryId: journal.id,
            apDocumentId: apDoc!.id,
          };
        },
      });
      return res.response;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw conflict(`Duplicate supplier invoice number "${dto.supplierInvoiceNumber}" for this supplier`);
      }
      throw error;
    }
  }

  // --- Purchase returns ---

  /**
   * Sends goods back against the receipt or bill they came on. Before billing it reduces GRNI; after
   * billing it raises a debit note against what is owed, reversing input GST.
   */
  async createPurchaseReturn(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreatePurchaseReturnSchema, rawBody);
    if (!dto.grnId && !dto.billId) throw invalid('A purchase return needs the goods receipt or the supplier bill');

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const variantIds = [...new Set(dto.lines.map((l) => l.variantId))].sort();
        await this.stock.lockVariantsInTx(tx, businessId, variantIds);

        const bill = dto.billId ? await this.lockBillInTx(tx, businessId, dto.billId, dto.supplierId) : null;
        const receipts = await this.lockReturnReceiptsInTx(tx, businessId, dto.supplierId, dto.grnId, bill);
        const receiptDate = receipts.map((r) => r.receiptDate).sort()[0]!;
        if (dto.returnDate < receiptDate) throw invalid('returnDate cannot be before the goods were received');
        if (bill && dto.returnDate < bill.billDate) throw invalid('returnDate cannot be before the bill date');

        const receiptLines = await tx
          .select()
          .from(goodsReceiptLines)
          .where(
            and(
              eq(goodsReceiptLines.businessId, businessId),
              inArray(goodsReceiptLines.grnId, receipts.map((r) => r.id)),
            ),
          )
          .orderBy(asc(goodsReceiptLines.id))
          .for('update');

        const returnId = crypto.randomUUID();
        let costPaise = 0;
        let receivedValuePaise = 0;
        let creditPaise = 0;
        const clearedByReceipt = new Map<string, bigint>();
        const prepared: Array<{ variantId: string; quantity: string; unitCostPaise: number; lineCostPaise: number }> = [];

        for (const line of dto.lines) {
          const matching = receiptLines.filter((l) => l.variantId === line.variantId);
          const returnable = matching.reduce(
            (sum, l) => addDecimals(sum, subDecimals(l.baseQty, l.returnedBaseQty)),
            ZERO_QTY,
          );
          if (compareDecimals(line.quantity, returnable) > 0) {
            throw conflict('Return quantity exceeds what was received and not already returned', {
              variantId: line.variantId,
              returnable,
            });
          }

          let left = line.quantity;
          const layerIds: string[] = [];
          for (const received of matching) {
            if (compareDecimals(left, '0') <= 0) break;
            const open = subDecimals(received.baseQty, received.returnedBaseQty);
            if (compareDecimals(open, '0') <= 0) continue;
            const take = compareDecimals(open, left) < 0 ? open : left;
            // Value at the receipt's own cost: what is still left of the line, shared by quantity.
            const returnedValue = received.lineCostPaise - takeShare(received.lineCostPaise, open, received.baseQty);
            const value = takeShare(received.lineCostPaise - returnedValue, take, open);
            receivedValuePaise += bigintToPaise(value);
            clearedByReceipt.set(received.grnId, (clearedByReceipt.get(received.grnId) ?? 0n) + value);
            if (received.costLayerId) layerIds.push(received.costLayerId);
            received.returnedBaseQty = addDecimals(received.returnedBaseQty, take);
            await tx
              .update(goodsReceiptLines)
              .set({ returnedBaseQty: received.returnedBaseQty })
              .where(and(eq(goodsReceiptLines.businessId, businessId), eq(goodsReceiptLines.id, received.id)));
            left = subDecimals(left, take);
          }

          const issued = await this.stock.issueInTx(tx, {
            businessId, locationId: location.id, variantId: line.variantId, movementType: 'PURCHASE_RETURN',
            baseQty: line.quantity, sourceType: 'PURCHASE_RETURN', sourceId: returnId, actorId, correlationId,
            asOfDate: dto.returnDate, onDeficit: 'REJECT', allowExpired: true, preferLayerIds: layerIds,
          });
          costPaise += issued.totalCostPaise;
          creditPaise += multiplyQtyByPaise(line.quantity, line.unitCostPaise);
          prepared.push({
            variantId: line.variantId,
            quantity: line.quantity,
            unitCostPaise: line.unitCostPaise,
            lineCostPaise: issued.totalCostPaise,
          });
        }

        const taxPaise = dto.taxPaise;
        let taxMode: TaxMode = dto.taxMode;
        if (bill) {
          taxMode = bill.taxMode as TaxMode;
          await this.checkBillReturnCapsInTx(tx, businessId, bill, creditPaise, taxPaise);
        } else {
          if (taxPaise > 0) throw invalid('Goods not yet billed carry no tax to reverse');
          for (const receipt of receipts) {
            const value = clearedByReceipt.get(receipt.id) ?? 0n;
            if (value > receipt.totalCostPaise - receipt.grniClearedPaise) {
              throw conflict('These goods are already billed; give the billId to return them');
            }
            await this.markReceiptClearedInTx(tx, receipt, value);
          }
          creditPaise = receivedValuePaise;
        }

        const totalPaise = creditPaise + taxPaise;
        const tax = splitGstPaise(taxPaise, taxMode);
        const seq = await this.sequences.nextNumber(tx, businessId, 'DN', dto.returnDate);
        const journal = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.returnDate,
          description: `Purchase return ${seq.formatted}`,
          sourceType: 'PURCHASE_RETURN',
          sourceId: returnId,
          lines: await this.journalLinesInTx(tx, businessId, dto.supplierId, [
            [bill ? STARTER_COA_CODES.ACCOUNTS_PAYABLE : STARTER_COA_CODES.GRNI, totalPaise],
            [STARTER_COA_CODES.INVENTORY, -costPaise],
            [STARTER_COA_CODES.INPUT_CGST, -tax.cgstPaise],
            [STARTER_COA_CODES.INPUT_SGST, -tax.sgstPaise],
            [STARTER_COA_CODES.INPUT_IGST, -tax.igstPaise],
            // What the supplier credits can differ from what the stock cost.
            [STARTER_COA_CODES.COGS, costPaise - creditPaise],
          ]),
        });

        const debitNoteId = bill
          ? await this.raiseDebitNoteInTx(tx, {
              businessId, supplierId: dto.supplierId, bill, docNumber: seq.formatted,
              docDate: dto.returnDate, journalEntryId: journal.id, totalPaise,
            })
          : null;

        await tx.insert(purchaseReturns).values({
          id: returnId,
          businessId,
          debitNoteNumber: seq.formatted,
          supplierId: dto.supplierId,
          grnId: dto.grnId ?? bill?.grnId ?? null,
          billId: bill?.id ?? null,
          returnDate: dto.returnDate,
          reason: dto.reason,
          totalCostPaise: paiseToBigint(costPaise),
          supplierCreditPaise: paiseToBigint(creditPaise),
          grniAppliedPaise: paiseToBigint(bill ? 0 : creditPaise),
          subledgerDocumentId: debitNoteId,
          taxPaise: paiseToBigint(taxPaise),
          totalPaise: paiseToBigint(totalPaise),
          journalEntryId: journal.id,
          createdByActorId: actorId,
        });
        await tx.insert(purchaseReturnLines).values(
          prepared.map((p) => ({
            businessId,
            purchaseReturnId: returnId,
            variantId: p.variantId,
            quantity: p.quantity,
            unitCostPaise: paiseToBigint(p.unitCostPaise),
            lineCostPaise: paiseToBigint(p.lineCostPaise),
          })),
        );

        await this.record(tx, {
          businessId, actorId, correlationId, action: 'PURCHASE_RETURN_POSTED', entityType: 'purchase_return',
          entityId: returnId, eventType: 'procurement.return.posted.v1',
          data: { returnId, debitNoteNumber: seq.formatted, totalPaise, reason: dto.reason },
        });

        return {
          id: returnId,
          debitNoteNumber: seq.formatted,
          totalCostPaise: costPaise,
          supplierCreditPaise: creditPaise,
          taxPaise,
          totalPaise,
          journalEntryId: journal.id,
        };
      },
    });
    return res.response;
  }

  // --- internals ---

  private async prepareReceiptLinesInTx(tx: DbTransaction, businessId: string, dto: CreateGoodsReceiptDto) {
    const prepared = [];
    for (const line of dto.lines) {
      const { product } = await this.inventory.getVariantWithProductInTx(tx, businessId, line.variantId);
      if (product.trackBatch && !line.batchCode) throw invalid(`"${product.name}" needs a batch code`);
      if (product.trackExpiry && !line.expiryDate) throw invalid(`"${product.name}" needs an expiry date`);
      const rejectedQty = line.rejectedQuantity ?? ZERO_QTY;
      if (compareDecimals(rejectedQty, '0') > 0 && !line.discrepancyReason) {
        throw invalid('discrepancyReason is required for a rejected quantity');
      }
      const uomId = line.uomId ?? product.baseUomId;
      prepared.push({
        poLineId: line.poLineId ?? null,
        variantId: line.variantId,
        uomId,
        quantity: line.quantity,
        baseQty: await this.catalog.convertToBaseQtyInTx(tx, businessId, line.quantity, uomId, product.baseUomId),
        lineCostPaise: multiplyQtyByPaise(line.quantity, line.unitCostPaise),
        batchCode: line.batchCode || null,
        expiryDate: line.expiryDate ?? null,
        rejectedQty,
        discrepancyReason: line.discrepancyReason ?? null,
        discrepancyNote: line.discrepancyNote ?? null,
      });
    }
    return prepared;
  }

  /** Ties each received line to an ordered line, within the open quantity plus the shop's tolerance. */
  private async matchPurchaseOrderInTx(
    tx: DbTransaction,
    businessId: string,
    dto: CreateGoodsReceiptDto,
    lines: Array<{ poLineId: string | null; variantId: string; baseQty: string }>,
  ): Promise<PoRow> {
    const po = await this.lockPoInTx(tx, businessId, dto.poId!);
    if (po.supplierId !== dto.supplierId) throw invalid('That purchase order belongs to a different supplier');
    if (po.status !== 'OPEN' && po.status !== 'PARTIALLY_RECEIVED') {
      throw conflict(`Goods cannot be received on a ${po.status} purchase order`);
    }
    const poLines = await tx
      .select()
      .from(purchaseOrderLines)
      .where(and(eq(purchaseOrderLines.businessId, businessId), eq(purchaseOrderLines.poId, po.id)))
      .for('update');
    const { overReceiptPercent } = await loadCommerceControlsInTx(tx, businessId);
    const allowedPercent = formatScaled(parseDecimalToScaled((100 + overReceiptPercent).toFixed(6), 6), 6);

    const touched = new Set<PoLineRow>();
    for (const line of lines) {
      const candidates = poLines.filter((p) =>
        line.poLineId ? p.id === line.poLineId : p.variantId === line.variantId,
      );
      if (candidates.length !== 1 || candidates[0]!.variantId !== line.variantId) {
        throw invalid('Each received line must match one line of the purchase order; give its poLineId', {
          variantId: line.variantId,
        });
      }
      const ordered = candidates[0]!;
      line.poLineId = ordered.id;
      ordered.receivedBaseQty = addDecimals(ordered.receivedBaseQty, line.baseQty);
      const limit = scaleQty(ordered.orderedBaseQty, allowedPercent, '100');
      if (compareDecimals(ordered.receivedBaseQty, limit) > 0) {
        throw conflict('This receipt exceeds the quantity ordered', {
          poLineId: ordered.id,
          orderedBaseQty: ordered.orderedBaseQty,
          overReceiptPercent,
        });
      }
      touched.add(ordered);
    }

    for (const ordered of touched) {
      await tx
        .update(purchaseOrderLines)
        .set({
          receivedBaseQty: ordered.receivedBaseQty,
          receivedQty: scaleQty(ordered.receivedBaseQty, ordered.orderedQty, ordered.orderedBaseQty),
        })
        .where(and(eq(purchaseOrderLines.businessId, businessId), eq(purchaseOrderLines.id, ordered.id)));
    }
    const complete = poLines.every((p) => compareDecimals(p.receivedBaseQty, p.orderedBaseQty) >= 0);
    await tx
      .update(purchaseOrders)
      .set({ status: complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED', updatedAt: new Date() })
      .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.id, po.id)));
    return po;
  }

  /**
   * Spreads a price difference over the receipt's lines. The share on units still in stock changes
   * their layer value; the share on units already gone is cost of goods sold.
   */
  private async applyPriceVarianceInTx(tx: DbTransaction, businessId: string, grnId: string, variancePaise: number) {
    const lines = await tx
      .select()
      .from(goodsReceiptLines)
      .where(and(eq(goodsReceiptLines.businessId, businessId), eq(goodsReceiptLines.grnId, grnId)))
      .orderBy(asc(goodsReceiptLines.id));
    const shares = allocateByWeight(BigInt(variancePaise), lines.map((l) => l.lineCostPaise));

    let inventoryPaise = 0n;
    for (const [index, line] of lines.entries()) {
      const share = shares[index]!;
      if (share === 0n || !line.costLayerId) continue;
      const res = await tx.execute(sql`
        SELECT l.remaining_qty, l.original_qty, ${LAYER_VALUE_SQL} AS value_paise
        FROM inventory_cost_layers l
        JOIN inventory_movements m ON m.business_id = l.business_id AND m.id = l.source_movement_id
        WHERE l.business_id = ${businessId} AND l.id = ${line.costLayerId}
        FOR UPDATE OF l
      `);
      const layer = res.rows[0] as { remaining_qty: string; original_qty: string; value_paise: string };
      let onHand = compareDecimals(layer.remaining_qty, '0') > 0
        ? takeShare(share, layer.remaining_qty, layer.original_qty)
        : 0n;
      // A layer's value never goes below zero; anything beyond that belongs to units already gone.
      const floor = -BigInt(layer.value_paise);
      if (onHand < floor) onHand = floor;
      if (onHand === 0n) continue;
      await tx
        .update(inventoryCostLayers)
        .set({ adjustmentPaise: sql`${inventoryCostLayers.adjustmentPaise} + ${onHand.toString()}::bigint` as unknown as bigint })
        .where(and(eq(inventoryCostLayers.businessId, businessId), eq(inventoryCostLayers.id, line.costLayerId)));
      inventoryPaise += onHand;
    }
    const inventory = bigintToPaise(inventoryPaise);
    return { inventoryPaise: inventory, cogsPaise: variancePaise - inventory };
  }

  private async markReceiptClearedInTx(tx: DbTransaction, grn: GrnRow, amount: bigint) {
    if (amount === 0n) return;
    const cleared = grn.grniClearedPaise + amount;
    await tx
      .update(goodsReceipts)
      .set({ grniClearedPaise: cleared, billingStatus: cleared >= grn.totalCostPaise ? 'BILLED' : 'PARTIALLY_BILLED' })
      .where(and(eq(goodsReceipts.businessId, grn.businessId), eq(goodsReceipts.id, grn.id)));
  }

  /** The receipts a return may draw on: the named one, or every receipt behind the named bill. */
  private async lockReturnReceiptsInTx(
    tx: DbTransaction,
    businessId: string,
    supplierId: string,
    grnId: string | undefined,
    bill: BillRow | null,
  ): Promise<GrnRow[]> {
    const belongsToBill = (r: GrnRow) => !bill || r.id === bill.grnId || r.billId === bill.id;
    if (grnId) {
      const grn = await this.lockGrnInTx(tx, businessId, grnId, supplierId);
      if (!belongsToBill(grn)) throw invalid('That bill does not cover this goods receipt');
      return [grn];
    }
    const receipts = await tx
      .select()
      .from(goodsReceipts)
      .where(
        and(
          eq(goodsReceipts.businessId, businessId),
          bill!.grnId ? eq(goodsReceipts.id, bill!.grnId) : eq(goodsReceipts.billId, bill!.id),
        ),
      )
      .orderBy(asc(goodsReceipts.id))
      .for('update');
    if (receipts.length === 0) throw conflict('No goods have been received against this bill');
    return receipts;
  }

  private async checkBillReturnCapsInTx(
    tx: DbTransaction,
    businessId: string,
    bill: BillRow,
    creditPaise: number,
    taxPaise: number,
  ) {
    const [earlier] = await tx
      .select({
        credit: sql<string>`COALESCE(SUM(${purchaseReturns.supplierCreditPaise}), 0)`,
        tax: sql<string>`COALESCE(SUM(${purchaseReturns.taxPaise}), 0)`,
      })
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.businessId, businessId), eq(purchaseReturns.billId, bill.id)));
    const creditLeft = bigintToPaise(bill.subtotalPaise - BigInt(earlier!.credit));
    const taxLeft = bigintToPaise(bill.cgstPaise + bill.sgstPaise + bill.igstPaise - BigInt(earlier!.tax));
    if (creditPaise > creditLeft || taxPaise > taxLeft) {
      throw conflict('The return is worth more than what is left on this bill', { creditLeft, taxLeft });
    }
  }

  /** Locks the supplier's bills in id order and returns what is still owed on each. */
  private async openBillsInTx(tx: DbTransaction, businessId: string, supplierId: string): Promise<OpenDocument[]> {
    const docs = await tx
      .select()
      .from(subledgerDocuments)
      .where(
        and(
          eq(subledgerDocuments.businessId, businessId),
          eq(subledgerDocuments.ledgerType, 'AP'),
          eq(subledgerDocuments.docType, 'BILL'),
          eq(subledgerDocuments.partyId, supplierId),
        ),
      )
      .orderBy(asc(subledgerDocuments.id))
      .for('update');
    const res = await tx.execute(sql`
      SELECT a.target_doc_id, SUM(a.amount_paise) AS total
      FROM subledger_allocations a
      JOIN subledger_documents d ON d.business_id = a.business_id AND d.id = a.target_doc_id
      WHERE a.business_id = ${businessId} AND d.party_id = ${supplierId}
      GROUP BY a.target_doc_id
    `);
    const paid = new Map(
      (res.rows as Array<{ target_doc_id: string; total: string }>).map((r) => [r.target_doc_id, BigInt(r.total)]),
    );
    return docs.map((d) => ({
      docId: d.id,
      docNumber: d.docNumber,
      docDate: d.docDate,
      dueDate: d.dueDate ?? d.docDate,
      remainingPaise: d.totalPaise - (paid.get(d.id) ?? 0n),
    }));
  }

  /** A debit note settles its own bill first, then older debts; any rest waits for the next bill. */
  private async raiseDebitNoteInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      supplierId: string;
      bill: BillRow;
      docNumber: string;
      docDate: string;
      journalEntryId: string;
      totalPaise: number;
    },
  ): Promise<string> {
    const { businessId, bill } = input;
    const total = paiseToBigint(input.totalPaise);
    const open = await this.openBillsInTx(tx, businessId, input.supplierId);
    const [note] = await tx
      .insert(subledgerDocuments)
      .values({
        businessId,
        ledgerType: 'AP',
        docType: 'DEBIT_NOTE',
        docNumber: input.docNumber,
        partyType: 'SUPPLIER',
        partyId: input.supplierId,
        journalEntryId: input.journalEntryId,
        docDate: input.docDate,
        totalPaise: total,
      })
      .returning();

    const own = open.filter((d) => d.docId === bill.apDocumentId);
    const first = allocateOldestFirst(own, total);
    const rest = allocateOldestFirst(
      open.filter((d) => d.docId !== bill.apDocumentId),
      total - first.reduce((sum, a) => sum + a.amountPaise, 0n),
    );
    for (const allocation of [...first, ...rest]) {
      await tx.insert(subledgerAllocations).values({
        businessId,
        sourceDocId: note!.id,
        targetDocId: allocation.docId,
        amountPaise: allocation.amountPaise,
        journalEntryId: input.journalEntryId,
      });
    }
    return note!.id;
  }

  private async applyOpenDebitNotesInTx(
    tx: DbTransaction,
    businessId: string,
    supplierId: string,
    bill: typeof subledgerDocuments.$inferSelect,
  ) {
    const res = await tx.execute(sql`
      SELECT d.id, d.doc_date::text AS doc_date, d.journal_entry_id,
             d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
               WHERE a.business_id = d.business_id AND a.source_doc_id = d.id), 0) AS open_paise
      FROM subledger_documents d
      WHERE d.business_id = ${businessId} AND d.party_id = ${supplierId}
        AND d.ledger_type = 'AP' AND d.doc_type = 'DEBIT_NOTE'
      ORDER BY d.doc_date, d.id
      FOR UPDATE OF d
    `);
    let owed = bill.totalPaise;
    for (const note of res.rows as Array<{ id: string; doc_date: string; journal_entry_id: string; open_paise: string }>) {
      if (owed <= 0n) break;
      const open = BigInt(note.open_paise);
      if (open <= 0n) continue;
      const amount = open < owed ? open : owed;
      await tx.insert(subledgerAllocations).values({
        businessId,
        sourceDocId: note.id,
        targetDocId: bill.id,
        amountPaise: amount,
        // Dated by whichever of the two came later, when the set-off became possible.
        journalEntryId: note.doc_date > bill.docDate ? note.journal_entry_id : bill.journalEntryId,
      });
      owed -= amount;
    }
  }

  /** Builds journal lines from signed amounts: positive debits, negative credits, zero omitted. */
  private async journalLinesInTx(
    tx: DbTransaction,
    businessId: string,
    supplierId: string,
    entries: ReadonlyArray<readonly [string, number]>,
  ): Promise<JournalLineInput[]> {
    const lines: JournalLineInput[] = [];
    for (const [code, amount] of entries) {
      if (amount === 0) continue;
      const isPayable = code === STARTER_COA_CODES.ACCOUNTS_PAYABLE;
      lines.push({
        accountId: await this.accountId(tx, businessId, code),
        debitPaise: amount > 0 ? amount : 0,
        creditPaise: amount < 0 ? -amount : 0,
        partyType: isPayable ? 'SUPPLIER' : null,
        partyId: isPayable ? supplierId : null,
      });
    }
    return lines;
  }

  private async accountId(tx: DbTransaction, businessId: string, code: string): Promise<string> {
    return (await this.accounts.getByCodeInTx(tx, businessId, code)).id;
  }

  private async requireSupplierInTx(tx: DbTransaction, businessId: string, supplierId: string) {
    const [supplier] = await tx
      .select()
      .from(businessSuppliers)
      .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, supplierId)));
    if (!supplier) throw notFound('Supplier not found');
    if (supplier.status !== 'ACTIVE') throw conflict('This supplier is inactive');
    return supplier;
  }

  private async lockPoInTx(tx: DbTransaction, businessId: string, poId: string): Promise<PoRow> {
    const [po] = await tx
      .select()
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.id, poId)))
      .for('update');
    if (!po) throw notFound('Purchase order not found');
    return po;
  }

  private async lockGrnInTx(tx: DbTransaction, businessId: string, grnId: string, supplierId: string) {
    const [grn] = await tx
      .select()
      .from(goodsReceipts)
      .where(and(eq(goodsReceipts.businessId, businessId), eq(goodsReceipts.id, grnId)))
      .for('update');
    if (!grn) throw notFound('Goods receipt not found');
    if (grn.supplierId !== supplierId) throw invalid('That goods receipt belongs to a different supplier');
    return grn;
  }

  private async lockBillInTx(tx: DbTransaction, businessId: string, billId: string, supplierId: string) {
    const [bill] = await tx
      .select()
      .from(supplierBills)
      .where(and(eq(supplierBills.businessId, businessId), eq(supplierBills.id, billId)))
      .for('update');
    if (!bill) throw notFound('Supplier bill not found');
    if (bill.supplierId !== supplierId) throw invalid('That bill belongs to a different supplier');
    return bill;
  }

  /** Audit entry and outbox event for one purchasing action. */
  private async record(
    tx: DbTransaction,
    input: {
      businessId: string;
      actorId: string;
      correlationId: string;
      action: string;
      entityType: string;
      entityId: string;
      eventType: string;
      data: Record<string, unknown>;
    },
  ) {
    const { businessId, actorId, correlationId, entityType, entityId } = input;
    await this.audit.record(tx, {
      businessId, actorType: 'USER', actorId, action: input.action, entityType, entityId, correlationId,
      metadata: input.data,
    });
    await this.outbox.enqueue(tx, {
      eventId: crypto.randomUUID(),
      eventType: input.eventType,
      occurredAt: new Date().toISOString(),
      businessId,
      actor: { type: 'user', id: actorId },
      aggregate: { type: entityType, id: entityId, version: 1 },
      correlationId,
      causationId: entityId,
      data: input.data,
    });
  }
}
