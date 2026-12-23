import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateSaleSchema, CreateSalesReturnSchema } from '@vyavora/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService } from '../../database/database.service';
import {
  saleLines,
  sales,
  salesReturnLines,
  salesReturns,
  saleTenders,
  subledgerDocuments,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { CatalogService } from './catalog.service';
import { InventoryService } from './inventory.service';
import {
  addDecimals,
  compareDecimals,
  computeDiscountPercent,
  computeLineTax,
  formatScaled,
  multiplyQtyByPaise,
  parseDecimalToScaled,
  roundDivHalfUp,
  splitGstPaise,
  subDecimals,
} from './pricing-tax';

function serializeSale(
  sale: typeof sales.$inferSelect,
  lines: Array<typeof saleLines.$inferSelect>,
  tenders: Array<typeof saleTenders.$inferSelect>,
) {
  return {
    id: sale.id,
    businessId: sale.businessId,
    invoiceNumber: sale.invoiceNumber,
    customerId: sale.customerId,
    saleDate: sale.saleDate,
    dueDate: sale.dueDate,
    taxMode: sale.taxMode,
    subtotalPaise: bigintToPaise(sale.subtotalPaise),
    discountPaise: bigintToPaise(sale.discountPaise),
    cgstPaise: bigintToPaise(sale.cgstPaise),
    sgstPaise: bigintToPaise(sale.sgstPaise),
    igstPaise: bigintToPaise(sale.igstPaise),
    totalPaise: bigintToPaise(sale.totalPaise),
    paidPaise: bigintToPaise(sale.paidPaise),
    creditPaise: bigintToPaise(sale.creditPaise),
    cogsPaise: bigintToPaise(sale.cogsPaise),
    status: sale.status,
    journalEntryId: sale.journalEntryId,
    cogsJournalEntryId: sale.cogsJournalEntryId,
    arDocumentId: sale.arDocumentId,
    createdAt: sale.createdAt.toISOString(),
    lines: lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      uomId: l.uomId,
      quantity: l.quantity,
      baseQty: l.baseQty,
      returnedBaseQty: l.returnedBaseQty,
      unitPricePaise: bigintToPaise(l.unitPricePaise),
      discountPaise: bigintToPaise(l.discountPaise),
      taxablePaise: bigintToPaise(l.taxablePaise),
      taxRatePercent: l.taxRatePercent,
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
  };
}

@Injectable()
export class SalesService {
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

  async createSale(
    businessId: string,
    actorId: string,
    permissions: string[],
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateSaleSchema, rawBody);
    const key = idempotencyKey ?? crypto.randomUUID();
    const canOverrideDiscount = permissions.includes('commerce.sales.discount_override');

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: key,
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const seq = await this.sequences.nextNumber(tx, businessId, 'INV', dto.saleDate);
        const saleId = crypto.randomUUID();

        let subtotalPaise = 0;
        let discountPaise = 0;
        let cgstPaise = 0;
        let sgstPaise = 0;
        let igstPaise = 0;
        let totalPaise = 0;
        let totalCogsPaise = 0;

        interface PreparedLine {
          variantId: string;
          uomId: string;
          quantity: string;
          baseQty: string;
          unitPricePaise: number;
          discountPaise: number;
          taxablePaise: number;
          taxRatePercent: string;
          taxPaise: number;
          lineTotalPaise: number;
          cogsPaise: number;
          allowExpiredOverride: boolean;
        }
        const prepared: PreparedLine[] = [];

        for (const input of dto.lines) {
          const { variant, product } = await this.inventory.getVariantWithProductInTx(
            tx,
            businessId,
            input.variantId,
          );
          const uomId = input.uomId ?? product.baseUomId;
          const baseQty = await this.catalog.convertToBaseQtyInTx(
            tx,
            businessId,
            input.quantity,
            uomId,
            product.baseUomId,
          );
          const unitPricePaise = input.unitPricePaise ?? bigintToPaise(variant.sellingPricePaise);
          const grossPaise = multiplyQtyByPaise(input.quantity, unitPricePaise);
          const lineDiscountPaise = input.discountPaise ?? 0;
          const taxMode = dto.taxMode ?? 'INTRASTATE';
          const allowExpiredOverride = input.allowExpiredOverride ?? false;

          if (lineDiscountPaise > grossPaise) {
            throw new ApiException(
              HttpStatus.BAD_REQUEST,
              ErrorCodes.VALIDATION_ERROR,
              'Line discount cannot exceed gross line amount',
            );
          }

          const discountPct = computeDiscountPercent(grossPaise, lineDiscountPaise);
          const maxDiscountPct = Number(variant.maxDiscountPercent);
          if (discountPct > maxDiscountPct && !canOverrideDiscount) {
            throw new ApiException(
              HttpStatus.FORBIDDEN,
              ErrorCodes.FORBIDDEN,
              `Discount ${discountPct}% exceeds max allowed ${maxDiscountPct}% without override permission`,
            );
          }

          const tax = computeLineTax({
            grossPaise,
            discountPaise: lineDiscountPaise,
            taxRatePercent: product.taxRatePercent,
            taxMode,
          });

          const consumed = await this.inventory.consumeFifoLayersInTx(tx, {
            businessId,
            locationId: location.id,
            variantId: variant.id,
            movementType: 'SALE_ISSUE',
            requestedBaseQty: baseQty,
            sourceType: 'SALE',
            sourceId: saleId,
            actorId,
            correlationId,
            asOfDate: dto.saleDate,
            allowExpiredOverride: allowExpiredOverride && canOverrideDiscount,
            recordShortageOnDeficit: true,
          });

          subtotalPaise += tax.taxablePaise;
          discountPaise += lineDiscountPaise;
          cgstPaise += tax.cgstPaise;
          sgstPaise += tax.sgstPaise;
          igstPaise += tax.igstPaise;
          totalPaise += tax.lineTotalPaise;
          totalCogsPaise += consumed.totalCostPaise;

          prepared.push({
            variantId: variant.id,
            uomId,
            quantity: input.quantity,
            baseQty,
            unitPricePaise,
            discountPaise: lineDiscountPaise,
            taxablePaise: tax.taxablePaise,
            taxRatePercent: product.taxRatePercent,
            taxPaise: tax.taxPaise,
            lineTotalPaise: tax.lineTotalPaise,
            cogsPaise: consumed.totalCostPaise,
            allowExpiredOverride,
          });
        }

        const tenders =
          dto.tenders && dto.tenders.length > 0
            ? dto.tenders
            : [{ tenderType: 'CASH' as const, amountPaise: totalPaise }];

        const tenderSum = tenders.reduce((sum, t) => sum + t.amountPaise, 0);
        if (tenderSum !== totalPaise) {
          throw new ApiException(
            HttpStatus.BAD_REQUEST,
            ErrorCodes.VALIDATION_ERROR,
            `Tender sum (${tenderSum}) must equal sale totalPaise (${totalPaise})`,
          );
        }

        let paidPaise = 0;
        let creditPaise = 0;
        for (const t of tenders) {
          if (t.tenderType === 'CREDIT') {
            creditPaise += t.amountPaise;
          } else {
            paidPaise += t.amountPaise;
          }
        }

        if (creditPaise > 0 && !dto.customerId) {
          throw new ApiException(
            HttpStatus.BAD_REQUEST,
            ErrorCodes.VALIDATION_ERROR,
            'customerId is required for credit sales',
          );
        }

        // Build balanced Revenue + GST journal
        const cashAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.CASH);
        const bankAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.BANK);
        const clearingAcc = await this.accounts.getByCodeInTx(
          tx,
          businessId,
          STARTER_COA_CODES.PAYMENT_CLEARING,
        );
        const arAcc = await this.accounts.getByCodeInTx(
          tx,
          businessId,
          STARTER_COA_CODES.ACCOUNTS_RECEIVABLE,
        );
        const revAcc = await this.accounts.getByCodeInTx(
          tx,
          businessId,
          STARTER_COA_CODES.SALES_REVENUE,
        );
        const outCgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OUTPUT_CGST);
        const outSgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OUTPUT_SGST);
        const outIgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OUTPUT_IGST);

        const revLines: JournalLineInput[] = [];
        for (const t of tenders) {
          const acc =
            t.tenderType === 'CASH'
              ? cashAcc
              : t.tenderType === 'BANK'
                ? bankAcc
                : t.tenderType === 'UPI'
                  ? clearingAcc
                  : arAcc;
          revLines.push({
            accountId: acc.id,
            debitPaise: t.amountPaise,
            creditPaise: 0,
            partyType: t.tenderType === 'CREDIT' ? 'CUSTOMER' : null,
            partyId: t.tenderType === 'CREDIT' ? dto.customerId ?? null : null,
            memo: `${t.tenderType} tender for ${seq.formatted}`,
          });
        }
        if (subtotalPaise > 0) {
          revLines.push({ accountId: revAcc.id, debitPaise: 0, creditPaise: subtotalPaise });
        }
        if (cgstPaise > 0) {
          revLines.push({ accountId: outCgst.id, debitPaise: 0, creditPaise: cgstPaise });
        }
        if (sgstPaise > 0) {
          revLines.push({ accountId: outSgst.id, debitPaise: 0, creditPaise: sgstPaise });
        }
        if (igstPaise > 0) {
          revLines.push({ accountId: outIgst.id, debitPaise: 0, creditPaise: igstPaise });
        }

        const revJournal = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.saleDate,
          description: `POS sale ${seq.formatted}`,
          sourceType: 'SALE',
          sourceId: saleId,
          lines: revLines,
        });

        // Build balanced COGS + Inventory journal
        let cogsJournalId: string | null = null;
        if (totalCogsPaise > 0) {
          const cogsAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.COGS);
          const invAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
          const cogsJournal = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: dto.saleDate,
            description: `COGS for sale ${seq.formatted}`,
            sourceType: 'SALE_COGS',
            sourceId: saleId,
            lines: [
              { accountId: cogsAcc.id, debitPaise: totalCogsPaise, creditPaise: 0 },
              { accountId: invAcc.id, debitPaise: 0, creditPaise: totalCogsPaise },
            ],
          });
          cogsJournalId = cogsJournal.id;
        }

        // Create AR subledger document for credit portion
        let arDocId: string | null = null;
        if (creditPaise > 0 && dto.customerId) {
          const [arDoc] = await tx
            .insert(subledgerDocuments)
            .values({
              businessId,
              ledgerType: 'AR',
              docType: 'INVOICE',
              docNumber: seq.formatted,
              partyType: 'CUSTOMER',
              partyId: dto.customerId,
              journalEntryId: revJournal.id,
              docDate: dto.saleDate,
              dueDate: dto.dueDate ?? dto.saleDate,
              totalPaise: paiseToBigint(creditPaise),
            })
            .returning();
          arDocId = arDoc!.id;
        }

        const [saleRow] = await tx
          .insert(sales)
          .values({
            id: saleId,
            businessId,
            invoiceNumber: seq.formatted,
            customerId: dto.customerId ?? null,
            saleDate: dto.saleDate,
            dueDate: dto.dueDate ?? null,
            taxMode: dto.taxMode ?? 'INTRASTATE',
            subtotalPaise: paiseToBigint(subtotalPaise),
            discountPaise: paiseToBigint(discountPaise),
            cgstPaise: paiseToBigint(cgstPaise),
            sgstPaise: paiseToBigint(sgstPaise),
            igstPaise: paiseToBigint(igstPaise),
            totalPaise: paiseToBigint(totalPaise),
            paidPaise: paiseToBigint(paidPaise),
            creditPaise: paiseToBigint(creditPaise),
            cogsPaise: paiseToBigint(totalCogsPaise),
            status: 'POSTED',
            notes: dto.notes ?? null,
            journalEntryId: revJournal.id,
            cogsJournalEntryId: cogsJournalId,
            arDocumentId: arDocId,
            createdByActorId: actorId,
          })
          .returning();

        const insertedLines: Array<typeof saleLines.$inferSelect> = [];
        for (const l of prepared) {
          const [sl] = await tx
            .insert(saleLines)
            .values({
              businessId,
              saleId,
              variantId: l.variantId,
              uomId: l.uomId,
              quantity: l.quantity,
              baseQty: l.baseQty,
              unitPricePaise: paiseToBigint(l.unitPricePaise),
              discountPaise: paiseToBigint(l.discountPaise),
              taxablePaise: paiseToBigint(l.taxablePaise),
              taxRatePercent: l.taxRatePercent,
              taxPaise: paiseToBigint(l.taxPaise),
              lineTotalPaise: paiseToBigint(l.lineTotalPaise),
              cogsPaise: paiseToBigint(l.cogsPaise),
            })
            .returning();
          insertedLines.push(sl!);
        }

        const insertedTenders: Array<typeof saleTenders.$inferSelect> = [];
        for (const t of tenders) {
          const [st] = await tx
            .insert(saleTenders)
            .values({
              businessId,
              saleId,
              tenderType: t.tenderType,
              amountPaise: paiseToBigint(t.amountPaise),
              reference: t.reference ?? null,
            })
            .returning();
          insertedTenders.push(st!);
        }

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'SALE_POSTED',
          entityType: 'sale',
          entityId: saleId,
          correlationId,
          metadata: { invoiceNumber: seq.formatted, totalPaise, cogsPaise: totalCogsPaise },
        });

        await this.outbox.enqueue(tx, {
          eventId: crypto.randomUUID(),
          eventType: 'sales.sale.posted.v1',
          occurredAt: new Date().toISOString(),
          businessId,
          actor: { type: 'user', id: actorId },
          aggregate: { type: 'sale', id: saleId, version: 1 },
          correlationId,
          causationId: saleId,
          data: { saleId, invoiceNumber: seq.formatted, totalPaise, cogsPaise: totalCogsPaise },
        });

        return serializeSale(saleRow!, insertedLines, insertedTenders);
      },
    });

    return res.response;
  }

  async createReturn(
    businessId: string,
    saleId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateSalesReturnSchema, rawBody);
    const key = idempotencyKey ?? crypto.randomUUID();

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: key,
      payload: { saleId, ...dto },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const saleRows = await tx
          .select()
          .from(sales)
          .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)))
          .limit(1);
        const sale = saleRows[0];
        if (!sale) {
          throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
        }

        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const cnSeq = await this.sequences.nextNumber(tx, businessId, 'CN', dto.returnDate);
        const returnId = crypto.randomUUID();

        let refundSubtotal = 0;
        let refundTax = 0;
        let cogsReversedTotal = 0;

        const retLineRecords: Array<{
          saleLineId: string;
          variantId: string;
          quantity: string;
          baseQty: string;
          refundSubtotalPaise: number;
          refundTaxPaise: number;
          cogsReversedPaise: number;
        }> = [];

        for (const reqLine of dto.lines) {
          const slRows = await tx
            .select()
            .from(saleLines)
            .where(
              and(
                eq(saleLines.businessId, businessId),
                eq(saleLines.saleId, saleId),
                eq(saleLines.id, reqLine.saleLineId),
              ),
            )
            .limit(1);
          const sl = slRows[0];
          if (!sl) {
            throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale line not found');
          }

          const remainingReturnable = subDecimals(sl.baseQty, sl.returnedBaseQty);
          if (compareDecimals(reqLine.quantity, remainingReturnable) > 0) {
            throw new ApiException(
              HttpStatus.CONFLICT,
              ErrorCodes.CONFLICT,
              'Return quantity exceeds remaining returnable quantity',
            );
          }

          const lineBaseScaled = parseDecimalToScaled(sl.baseQty, 6);
          const retQtyScaled = parseDecimalToScaled(reqLine.quantity, 6);

          const lineRefundSub = bigintToPaise(
            roundDivHalfUp(sl.taxablePaise * retQtyScaled, lineBaseScaled),
          );
          const lineRefundTax = bigintToPaise(
            roundDivHalfUp(sl.taxPaise * retQtyScaled, lineBaseScaled),
          );
          const lineCogsRev = bigintToPaise(
            roundDivHalfUp(sl.cogsPaise * retQtyScaled, lineBaseScaled),
          );

          const unitCostDecimal = formatScaled(
            roundDivHalfUp(BigInt(lineCogsRev) * 1_000_000n * 1_000_000n, retQtyScaled),
            6,
          );

          await this.inventory.recordReceiptLayerInTx(tx, {
            businessId,
            locationId: location.id,
            variantId: sl.variantId,
            movementType: 'SALES_RETURN',
            baseQty: reqLine.quantity,
            unitCostPaiseDecimal: unitCostDecimal,
            totalCostPaise: lineCogsRev,
            sourceType: 'SALES_RETURN',
            sourceId: returnId,
            actorId,
            correlationId,
          });

          await tx
            .update(saleLines)
            .set({ returnedBaseQty: addDecimals(sl.returnedBaseQty, reqLine.quantity) })
            .where(and(eq(saleLines.businessId, businessId), eq(saleLines.id, sl.id)));

          refundSubtotal += lineRefundSub;
          refundTax += lineRefundTax;
          cogsReversedTotal += lineCogsRev;

          retLineRecords.push({
            saleLineId: sl.id,
            variantId: sl.variantId,
            quantity: reqLine.quantity,
            baseQty: reqLine.quantity,
            refundSubtotalPaise: lineRefundSub,
            refundTaxPaise: lineRefundTax,
            cogsReversedPaise: lineCogsRev,
          });
        }

        const totalPaise = refundSubtotal + refundTax;
        const taxSplit = splitGstPaise(refundTax, sale.taxMode as 'INTRASTATE' | 'INTERSTATE' | 'EXEMPT');

        const retAcc = await this.accounts.getByCodeInTx(
          tx,
          businessId,
          STARTER_COA_CODES.SALES_RETURNS_DISCOUNTS,
        );
        const outCgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OUTPUT_CGST);
        const outSgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OUTPUT_SGST);
        const outIgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OUTPUT_IGST);
        const creditAcc =
          sale.creditPaise > 0n
            ? await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.ACCOUNTS_RECEIVABLE)
            : await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.CASH);

        const revLines: JournalLineInput[] = [];
        if (refundSubtotal > 0) {
          revLines.push({ accountId: retAcc.id, debitPaise: refundSubtotal, creditPaise: 0 });
        }
        if (taxSplit.cgstPaise > 0) {
          revLines.push({ accountId: outCgst.id, debitPaise: taxSplit.cgstPaise, creditPaise: 0 });
        }
        if (taxSplit.sgstPaise > 0) {
          revLines.push({ accountId: outSgst.id, debitPaise: taxSplit.sgstPaise, creditPaise: 0 });
        }
        if (taxSplit.igstPaise > 0) {
          revLines.push({ accountId: outIgst.id, debitPaise: taxSplit.igstPaise, creditPaise: 0 });
        }
        revLines.push({ accountId: creditAcc.id, debitPaise: 0, creditPaise: totalPaise });

        const jrn = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.returnDate,
          description: `Sales return ${cnSeq.formatted} for ${sale.invoiceNumber}`,
          sourceType: 'SALES_RETURN',
          sourceId: returnId,
          lines: revLines,
        });

        let cogsJournalId: string | null = null;
        if (cogsReversedTotal > 0) {
          const invAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
          const cogsAcc = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.COGS);
          const cogsJrn = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: dto.returnDate,
            description: `COGS reversal for ${cnSeq.formatted}`,
            sourceType: 'SALES_RETURN_COGS',
            sourceId: returnId,
            lines: [
              { accountId: invAcc.id, debitPaise: cogsReversedTotal, creditPaise: 0 },
              { accountId: cogsAcc.id, debitPaise: 0, creditPaise: cogsReversedTotal },
            ],
          });
          cogsJournalId = cogsJrn.id;
        }

        const [retRow] = await tx
          .insert(salesReturns)
          .values({
            id: returnId,
            businessId,
            creditNoteNumber: cnSeq.formatted,
            saleId,
            returnDate: dto.returnDate,
            reason: dto.reason,
            subtotalPaise: paiseToBigint(refundSubtotal),
            taxPaise: paiseToBigint(refundTax),
            totalPaise: paiseToBigint(totalPaise),
            cogsReversedPaise: paiseToBigint(cogsReversedTotal),
            journalEntryId: jrn.id,
            cogsJournalEntryId: cogsJournalId,
            createdByActorId: actorId,
          })
          .returning();

        for (const rl of retLineRecords) {
          await tx.insert(salesReturnLines).values({
            businessId,
            salesReturnId: returnId,
            saleLineId: rl.saleLineId,
            variantId: rl.variantId,
            quantity: rl.quantity,
            baseQty: rl.baseQty,
            refundSubtotalPaise: paiseToBigint(rl.refundSubtotalPaise),
            refundTaxPaise: paiseToBigint(rl.refundTaxPaise),
            cogsReversedPaise: paiseToBigint(rl.cogsReversedPaise),
          });
        }

        await tx
          .update(sales)
          .set({ status: 'PARTIALLY_RETURNED' })
          .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)));

        await this.outbox.enqueue(tx, {
          eventId: crypto.randomUUID(),
          eventType: 'sales.return.posted.v1',
          occurredAt: new Date().toISOString(),
          businessId,
          actor: { type: 'user', id: actorId },
          aggregate: { type: 'sales_return', id: returnId, version: 1 },
          correlationId,
          causationId: saleId,
          data: { returnId, saleId, creditNoteNumber: cnSeq.formatted, totalPaise },
        });

        return {
          id: retRow!.id,
          creditNoteNumber: retRow!.creditNoteNumber,
          saleId,
          subtotalPaise: refundSubtotal,
          taxPaise: refundTax,
          totalPaise,
          cogsReversedPaise: cogsReversedTotal,
          journalEntryId: jrn.id,
          cogsJournalEntryId: cogsJournalId,
        };
      },
    });

    return res.response;
  }

  async listSales(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(sales)
        .where(eq(sales.businessId, businessId))
        .orderBy(desc(sales.createdAt));
      return {
        sales: rows.map((s) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          customerId: s.customerId,
          saleDate: s.saleDate,
          totalPaise: bigintToPaise(s.totalPaise),
          paidPaise: bigintToPaise(s.paidPaise),
          creditPaise: bigintToPaise(s.creditPaise),
          cogsPaise: bigintToPaise(s.cogsPaise),
          status: s.status,
        })),
      };
    });
  }
}
