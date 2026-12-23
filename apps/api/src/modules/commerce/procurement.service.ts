import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateGoodsReceiptSchema,
  CreatePurchaseOrderSchema,
  CreatePurchaseReturnSchema,
  CreateSupplierBillSchema,
} from '@vyavora/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService } from '../../database/database.service';
import {
  goodsReceiptLines,
  goodsReceipts,
  purchaseOrderLines,
  purchaseOrders,
  purchaseReturnLines,
  purchaseReturns,
  subledgerDocuments,
  supplierBills,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { CatalogService } from './catalog.service';
import { InventoryService } from './inventory.service';
import {
  addDecimals,
  compareDecimals,
  formatScaled,
  multiplyQtyByPaise,
  parseDecimalToScaled,
  roundDivHalfUp,
  splitGstPaise,
} from './pricing-tax';

@Injectable()
export class ProcurementService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async createPurchaseOrder(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(CreatePurchaseOrderSchema, rawBody);

    return this.db.withTenant(businessId, async (tx) => {
      const seq = await this.sequences.nextNumber(tx, businessId, 'PO', dto.orderDate);
      let expectedTotalPaise = 0;

      const prepared: Array<{
        variantId: string;
        uomId: string;
        qty: string;
        unitCostPaise: number;
        lineTotalPaise: number;
      }> = [];

      for (const line of dto.lines) {
        const { product } = await this.inventory.getVariantWithProductInTx(
          tx,
          businessId,
          line.variantId,
        );
        const lineTotalPaise = multiplyQtyByPaise(line.quantity, line.unitCostPaise);
        expectedTotalPaise += lineTotalPaise;
        prepared.push({
          variantId: line.variantId,
          uomId: line.uomId ?? product.baseUomId,
          qty: line.quantity,
          unitCostPaise: line.unitCostPaise,
          lineTotalPaise,
        });
      }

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

      const outLines: Array<Record<string, unknown>> = [];
      for (const p of prepared) {
        const [pl] = await tx
          .insert(purchaseOrderLines)
          .values({
            businessId,
            poId: po!.id,
            variantId: p.variantId,
            uomId: p.uomId,
            orderedQty: p.qty,
            unitCostPaise: paiseToBigint(p.unitCostPaise),
            lineTotalPaise: paiseToBigint(p.lineTotalPaise),
          })
          .returning();
        outLines.push({
          id: pl!.id,
          variantId: pl!.variantId,
          uomId: pl!.uomId,
          orderedQty: pl!.orderedQty,
          receivedQty: pl!.receivedQty,
          unitCostPaise: bigintToPaise(pl!.unitCostPaise),
          lineTotalPaise: bigintToPaise(pl!.lineTotalPaise),
        });
      }

      await this.outbox.enqueue(tx, {
        eventId: crypto.randomUUID(),
        eventType: 'procurement.po.created.v1',
        occurredAt: new Date().toISOString(),
        businessId,
        actor: { type: 'user', id: actorId },
        aggregate: { type: 'purchase_order', id: po!.id, version: 1 },
        correlationId,
        causationId: po!.id,
        data: { poId: po!.id, poNumber: seq.formatted, expectedTotalPaise },
      });

      return {
        id: po!.id,
        poNumber: po!.poNumber,
        supplierId: po!.supplierId,
        orderDate: po!.orderDate,
        status: po!.status,
        expectedTotalPaise,
        lines: outLines,
      };
    });
  }

  /**
   * Goods Receipt Note (GRN): creates FIFO cost layers and posts Dr 1200 Inventory / Cr 2150 GRNI.
   */
  async createGoodsReceipt(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateGoodsReceiptSchema, rawBody);
    const key = idempotencyKey ?? crypto.randomUUID();

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: key,
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const seq = await this.sequences.nextNumber(tx, businessId, 'GRN', dto.receiptDate);
        const grnId = crypto.randomUUID();

        let totalCostPaise = 0;
        const grnLinePrep: Array<{
          poLineId: string | null;
          variantId: string;
          uomId: string;
          quantity: string;
          baseQty: string;
          unitCostPaiseDecimal: string;
          lineCostPaise: number;
          batchCode: string | null;
          expiryDate: string | null;
          costLayerId: string;
        }> = [];

        for (const line of dto.lines) {
          const { product } = await this.inventory.getVariantWithProductInTx(
            tx,
            businessId,
            line.variantId,
          );
          const uomId = line.uomId ?? product.baseUomId;
          const baseQty = await this.catalog.convertToBaseQtyInTx(
            tx,
            businessId,
            line.quantity,
            uomId,
            product.baseUomId,
          );
          const lineCostPaise = multiplyQtyByPaise(line.quantity, line.unitCostPaise);
          const unitCostPaiseDecimal = formatScaled(
            roundDivHalfUp(
              BigInt(lineCostPaise) * 1_000_000n * 1_000_000n,
              parseDecimalToScaled(baseQty, 6),
            ),
            6,
          );

          const { layerId } = await this.inventory.recordReceiptLayerInTx(tx, {
            businessId,
            locationId: location.id,
            variantId: line.variantId,
            movementType: 'GRN_RECEIPT',
            baseQty,
            unitCostPaiseDecimal,
            totalCostPaise: lineCostPaise,
            sourceType: 'GRN',
            sourceId: grnId,
            batchCode: line.batchCode ?? null,
            expiryDate: line.expiryDate ?? null,
            actorId,
            correlationId,
          });

          if (line.poLineId) {
            const poLineRows = await tx
              .select()
              .from(purchaseOrderLines)
              .where(
                and(
                  eq(purchaseOrderLines.businessId, businessId),
                  eq(purchaseOrderLines.id, line.poLineId),
                ),
              )
              .limit(1);
            if (poLineRows[0]) {
              const newReceived = addDecimals(poLineRows[0].receivedQty, line.quantity);
              await tx
                .update(purchaseOrderLines)
                .set({ receivedQty: newReceived })
                .where(
                  and(
                    eq(purchaseOrderLines.businessId, businessId),
                    eq(purchaseOrderLines.id, line.poLineId),
                  ),
                );
            }
          }

          totalCostPaise += lineCostPaise;
          grnLinePrep.push({
            poLineId: line.poLineId ?? null,
            variantId: line.variantId,
            uomId,
            quantity: line.quantity,
            baseQty,
            unitCostPaiseDecimal,
            lineCostPaise,
            batchCode: line.batchCode ?? null,
            expiryDate: line.expiryDate ?? null,
            costLayerId: layerId,
          });
        }

        // Dr 1200 Inventory / Cr 2150 GRNI
        const invAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
        const grniAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.GRNI);

        const jrn = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.receiptDate,
          description: `Goods receipt ${seq.formatted}`,
          sourceType: 'GRN',
          sourceId: grnId,
          lines: [
            { accountId: invAcc.id, debitPaise: totalCostPaise, creditPaise: 0 },
            { accountId: grniAcc.id, debitPaise: 0, creditPaise: totalCostPaise },
          ],
        });

        const [grnRow] = await tx
          .insert(goodsReceipts)
          .values({
            id: grnId,
            businessId,
            grnNumber: seq.formatted,
            poId: dto.poId ?? null,
            supplierId: dto.supplierId,
            receiptDate: dto.receiptDate,
            totalCostPaise: paiseToBigint(totalCostPaise),
            notes: dto.notes ?? null,
            journalEntryId: jrn.id,
            createdByActorId: actorId,
          })
          .returning();

        for (const l of grnLinePrep) {
          await tx.insert(goodsReceiptLines).values({
            businessId,
            grnId,
            poLineId: l.poLineId,
            variantId: l.variantId,
            uomId: l.uomId,
            quantity: l.quantity,
            baseQty: l.baseQty,
            unitCostPaise: l.unitCostPaiseDecimal,
            lineCostPaise: paiseToBigint(l.lineCostPaise),
            batchCode: l.batchCode,
            expiryDate: l.expiryDate,
            costLayerId: l.costLayerId,
          });
        }

        // Update PO status if linked
        if (dto.poId) {
          const allPoLines = await tx
            .select()
            .from(purchaseOrderLines)
            .where(
              and(
                eq(purchaseOrderLines.businessId, businessId),
                eq(purchaseOrderLines.poId, dto.poId),
              ),
            );
          const fullyReceived = allPoLines.every(
            (pl) => compareDecimals(pl.receivedQty, pl.orderedQty) >= 0,
          );
          await tx
            .update(purchaseOrders)
            .set({
              status: fullyReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED',
              updatedAt: new Date(),
            })
            .where(and(eq(purchaseOrders.businessId, businessId), eq(purchaseOrders.id, dto.poId)));
        }

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'GRN_POSTED',
          entityType: 'goods_receipt',
          entityId: grnId,
          correlationId,
          metadata: { grnNumber: seq.formatted, totalCostPaise },
        });

        await this.outbox.enqueue(tx, {
          eventId: crypto.randomUUID(),
          eventType: 'procurement.goods_receipt.posted.v1',
          occurredAt: new Date().toISOString(),
          businessId,
          actor: { type: 'user', id: actorId },
          aggregate: { type: 'goods_receipt', id: grnId, version: 1 },
          correlationId,
          causationId: grnId,
          data: { grnId, grnNumber: seq.formatted, totalCostPaise },
        });

        return {
          id: grnRow!.id,
          grnNumber: grnRow!.grnNumber,
          poId: grnRow!.poId,
          supplierId: grnRow!.supplierId,
          receiptDate: grnRow!.receiptDate,
          totalCostPaise,
          journalEntryId: jrn.id,
        };
      },
    });

    return res.response;
  }

  /**
   * Supplier Bill: clears 2150 GRNI (or debits 1200 Inventory if direct bill without GRN),
   * adds eligible Input GST, and credits 2100 Accounts Payable + creates AP subledger doc.
   */
  async createSupplierBill(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateSupplierBillSchema, rawBody);
    const key = idempotencyKey ?? crypto.randomUUID();

    try {
      const res = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: key,
        payload: dto,
        responseStatus: HttpStatus.CREATED,
        handler: async (tx) => {
          const seq = await this.sequences.nextNumber(tx, businessId, 'BILL', dto.billDate);
          const billId = crypto.randomUUID();
          const taxMode = dto.taxMode ?? 'INTRASTATE';
          const taxPaise = dto.taxPaise ?? 0;
          const taxSplit = splitGstPaise(taxPaise, taxMode);
          const totalPaise = dto.subtotalPaise + taxPaise;

          const debitAcc = dto.grnId
            ? await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.GRNI)
            : await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
          const inCgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_CGST);
          const inSgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_SGST);
          const inIgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_IGST);
          const apAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.ACCOUNTS_PAYABLE);

          const lines: JournalLineInput[] = [
            { accountId: debitAcc.id, debitPaise: dto.subtotalPaise, creditPaise: 0 },
          ];
          if (taxSplit.cgstPaise > 0) {
            lines.push({ accountId: inCgst.id, debitPaise: taxSplit.cgstPaise, creditPaise: 0 });
          }
          if (taxSplit.sgstPaise > 0) {
            lines.push({ accountId: inSgst.id, debitPaise: taxSplit.sgstPaise, creditPaise: 0 });
          }
          if (taxSplit.igstPaise > 0) {
            lines.push({ accountId: inIgst.id, debitPaise: taxSplit.igstPaise, creditPaise: 0 });
          }
          lines.push({
            accountId: apAcc.id,
            debitPaise: 0,
            creditPaise: totalPaise,
            partyType: 'SUPPLIER',
            partyId: dto.supplierId,
          });

          const jrn = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: dto.billDate,
            description: `Supplier bill ${seq.formatted} (${dto.supplierInvoiceNumber})`,
            sourceType: 'SUPPLIER_BILL',
            sourceId: billId,
            lines,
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
              journalEntryId: jrn.id,
              docDate: dto.billDate,
              dueDate: dto.dueDate ?? dto.billDate,
              totalPaise: paiseToBigint(totalPaise),
            })
            .returning();

          const [bill] = await tx
            .insert(supplierBills)
            .values({
              id: billId,
              businessId,
              billNumber: seq.formatted,
              supplierInvoiceNumber: dto.supplierInvoiceNumber,
              supplierId: dto.supplierId,
              grnId: dto.grnId ?? null,
              billDate: dto.billDate,
              dueDate: dto.dueDate ?? null,
              taxMode,
              subtotalPaise: paiseToBigint(dto.subtotalPaise),
              cgstPaise: paiseToBigint(taxSplit.cgstPaise),
              sgstPaise: paiseToBigint(taxSplit.sgstPaise),
              igstPaise: paiseToBigint(taxSplit.igstPaise),
              totalPaise: paiseToBigint(totalPaise),
              notes: dto.notes ?? null,
              journalEntryId: jrn.id,
              apDocumentId: apDoc!.id,
              createdByActorId: actorId,
            })
            .returning();

          await this.outbox.enqueue(tx, {
            eventId: crypto.randomUUID(),
            eventType: 'procurement.bill.posted.v1',
            occurredAt: new Date().toISOString(),
            businessId,
            actor: { type: 'user', id: actorId },
            aggregate: { type: 'supplier_bill', id: billId, version: 1 },
            correlationId,
            causationId: billId,
            data: { billId, billNumber: seq.formatted, totalPaise },
          });

          return {
            id: bill!.id,
            billNumber: bill!.billNumber,
            supplierInvoiceNumber: bill!.supplierInvoiceNumber,
            subtotalPaise: dto.subtotalPaise,
            cgstPaise: taxSplit.cgstPaise,
            sgstPaise: taxSplit.sgstPaise,
            igstPaise: taxSplit.igstPaise,
            totalPaise,
            journalEntryId: jrn.id,
            apDocumentId: apDoc!.id,
          };
        },
      });
      return res.response;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Duplicate supplier invoice number "${dto.supplierInvoiceNumber}" for this supplier`,
        );
      }
      throw error;
    }
  }

  async createPurchaseReturn(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreatePurchaseReturnSchema, rawBody);
    const key = idempotencyKey ?? crypto.randomUUID();

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: key,
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const dnSeq = await this.sequences.nextNumber(tx, businessId, 'DN', dto.returnDate);
        const returnId = crypto.randomUUID();

        let totalCostPaise = 0;
        const prepLines: Array<{ variantId: string; quantity: string; unitCostPaise: number; lineCostPaise: number }> = [];

        for (const line of dto.lines) {
          const consumed = await this.inventory.consumeFifoLayersInTx(tx, {
            businessId,
            locationId: location.id,
            variantId: line.variantId,
            movementType: 'PURCHASE_RETURN',
            requestedBaseQty: line.quantity,
            sourceType: 'PURCHASE_RETURN',
            sourceId: returnId,
            actorId,
            correlationId,
            asOfDate: dto.returnDate,
            allowExpiredOverride: true,
          });
          totalCostPaise += consumed.totalCostPaise;
          prepLines.push({
            variantId: line.variantId,
            quantity: line.quantity,
            unitCostPaise: line.unitCostPaise,
            lineCostPaise: consumed.totalCostPaise,
          });
        }

        const taxMode = dto.taxMode ?? 'INTRASTATE';
        const taxPaise = dto.taxPaise ?? 0;
        const totalPaise = totalCostPaise + taxPaise;
        const taxSplit = splitGstPaise(taxPaise, taxMode);

        const apAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.ACCOUNTS_PAYABLE);
        const invAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
        const inCgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_CGST);
        const inSgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_SGST);
        const inIgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_IGST);

        const jrnLines: JournalLineInput[] = [
          {
            accountId: apAcc.id,
            debitPaise: totalPaise,
            creditPaise: 0,
            partyType: 'SUPPLIER',
            partyId: dto.supplierId,
          },
          { accountId: invAcc.id, debitPaise: 0, creditPaise: totalCostPaise },
        ];
        if (taxSplit.cgstPaise > 0) {
          jrnLines.push({ accountId: inCgst.id, debitPaise: 0, creditPaise: taxSplit.cgstPaise });
        }
        if (taxSplit.sgstPaise > 0) {
          jrnLines.push({ accountId: inSgst.id, debitPaise: 0, creditPaise: taxSplit.sgstPaise });
        }
        if (taxSplit.igstPaise > 0) {
          jrnLines.push({ accountId: inIgst.id, debitPaise: 0, creditPaise: taxSplit.igstPaise });
        }

        const jrn = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.returnDate,
          description: `Purchase return ${dnSeq.formatted}`,
          sourceType: 'PURCHASE_RETURN',
          sourceId: returnId,
          lines: jrnLines,
        });

        const [prRow] = await tx
          .insert(purchaseReturns)
          .values({
            id: returnId,
            businessId,
            debitNoteNumber: dnSeq.formatted,
            supplierId: dto.supplierId,
            grnId: dto.grnId ?? null,
            billId: dto.billId ?? null,
            returnDate: dto.returnDate,
            reason: dto.reason,
            totalCostPaise: paiseToBigint(totalCostPaise),
            taxPaise: paiseToBigint(taxPaise),
            totalPaise: paiseToBigint(totalPaise),
            journalEntryId: jrn.id,
            createdByActorId: actorId,
          })
          .returning();

        for (const p of prepLines) {
          await tx.insert(purchaseReturnLines).values({
            businessId,
            purchaseReturnId: returnId,
            variantId: p.variantId,
            quantity: p.quantity,
            unitCostPaise: paiseToBigint(p.unitCostPaise),
            lineCostPaise: paiseToBigint(p.lineCostPaise),
          });
        }

        await this.outbox.enqueue(tx, {
          eventId: crypto.randomUUID(),
          eventType: 'procurement.return.posted.v1',
          occurredAt: new Date().toISOString(),
          businessId,
          actor: { type: 'user', id: actorId },
          aggregate: { type: 'purchase_return', id: returnId, version: 1 },
          correlationId,
          causationId: returnId,
          data: { returnId, debitNoteNumber: dnSeq.formatted, totalPaise },
        });

        return {
          id: prRow!.id,
          debitNoteNumber: prRow!.debitNoteNumber,
          totalCostPaise,
          taxPaise: dto.taxPaise,
          totalPaise,
          journalEntryId: jrn.id,
        };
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
    return {
      purchaseOrders: rows.map((p) => ({
        id: p.id,
        poNumber: p.poNumber,
        supplierId: p.supplierId,
        orderDate: p.orderDate,
        status: p.status,
        expectedTotalPaise: bigintToPaise(p.expectedTotalPaise),
      })),
    };
  }
}
