import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateSaleSchema,
  CreateSalesReturnSchema,
  QuoteSaleSchema,
  SetSaleCustomerSchema,
  payByDate,
  type QuoteSaleDto,
} from '@vyavora/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businessCustomers,
  businesses,
  documentAttachments,
  photoBills,
  saleLines,
  productVariants,
  sales,
  salesReturnLines,
  salesReturns,
  saleTenders,
  subledgerAllocations,
  subledgerDocuments,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { CatalogService } from './catalog.service';
import {
  computeInclusiveLineTax,
  effectiveDiscountPaise,
  gstCreditNoteDeadline,
  resolveTaxMode,
  takeShare,
  type LineAmounts,
} from './commerce-rules';
import { InventoryService } from './inventory.service';
import {
  addDecimals,
  compareDecimals,
  computeDiscountPercent,
  computeLineTax,
  multiplyQtyByDecimalPaise,
  multiplyQtyByPaise,
  splitGstPaise,
  subDecimals,
  type TaxMode,
} from './pricing-tax';
import { recordStockLossInTx } from './stock-loss';
import { StockService, type IssueResult } from './stock.service';

const PRICE_PERMISSION = 'commerce.catalog.write';
const OVERRIDE_PERMISSION = 'commerce.sales.discount_override';
/** CGST Rule 46(e): from this taxable value an unregistered buyer's name and address are needed. */
const BUYER_DETAILS_THRESHOLD_PAISE = 5_000_000;

const TENDER_ACCOUNT = {
  CASH: STARTER_COA_CODES.CASH,
  BANK: STARTER_COA_CODES.BANK,
  // The shop's UPI code pays straight into its bank account. Card money comes later, from the provider.
  UPI: STARTER_COA_CODES.BANK,
  CARD: STARTER_COA_CODES.PAYMENT_CLEARING,
  CREDIT: STARTER_COA_CODES.ACCOUNTS_RECEIVABLE,
  STORE_CREDIT: STARTER_COA_CODES.CUSTOMER_ADVANCES,
} as const;

interface PricedLine extends LineAmounts {
  variantId: string;
  uomId: string;
  quantity: string;
  baseQty: string;
  description: string;
  hsnSac: string | null;
  listPricePaise: number;
  priceSource: string;
  priceIncludesTax: boolean;
  unitPricePaise: number;
  discountPaise: number;
  taxRatePercent: string;
  /** Store the typed price as the item's usual one. */
  savePrice: boolean;
  belowCost: boolean;
  onHandQty: string;
  overrideReason: string | null;
  allowExpired: boolean;
  batchId?: string;
}

function conflict(message: string, details?: Record<string, unknown>) {
  return new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, message, { details });
}
/** "Standard" is what a single-variant item is called; repeating it on a bill helps nobody. */
export function lineDescription(productName: string, variantName: string) {
  const plain = ['standard', productName.trim().toLowerCase()].includes(variantName.trim().toLowerCase());
  return plain ? productName : `${productName} - ${variantName}`;
}
function invalid(message: string, details?: Record<string, unknown>) {
  return new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message, { details });
}

/** Only a customer added after the sale, and only while no credit or store credit is in their name. */
export async function canChangeCustomerInTx(tx: DbTransaction, sale: typeof sales.$inferSelect): Promise<boolean> {
  if (!sale.customerId) return true;
  if (!sale.customerSetAt || sale.creditPaise > 0n) return false;
  const [kept] = await tx
    .select({ id: salesReturns.id })
    .from(salesReturns)
    .where(
      and(
        eq(salesReturns.businessId, sale.businessId),
        eq(salesReturns.saleId, sale.id),
        eq(salesReturns.refundMode, 'STORE_CREDIT'),
      ),
    )
    .limit(1);
  return !kept;
}

function serializeSale(
  sale: typeof sales.$inferSelect,
  lines: Array<typeof saleLines.$inferSelect>,
  tenders: Array<typeof saleTenders.$inferSelect>,
) {
  return {
    id: sale.id,
    businessId: sale.businessId,
    invoiceNumber: sale.invoiceNumber,
    paperBillNumber: sale.paperBillNumber,
    customerId: sale.customerId,
    saleDate: sale.saleDate,
    dueDate: sale.dueDate,
    taxMode: sale.taxMode,
    placeOfSupply: sale.placeOfSupply,
    sellerGstin: sale.sellerGstin,
    buyerName: sale.buyerName,
    buyerGstin: sale.buyerGstin,
    buyerAddress: sale.buyerAddress,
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
      description: l.description,
      hsnSac: l.hsnSac,
      listPricePaise: l.listPricePaise === null ? null : bigintToPaise(l.listPricePaise),
      priceSource: l.priceSource,
      priceIncludesTax: l.priceIncludesTax,
      quantity: l.quantity,
      baseQty: l.baseQty,
      returnedBaseQty: l.returnedBaseQty,
      unitPricePaise: bigintToPaise(l.unitPricePaise),
      discountPaise: bigintToPaise(l.discountPaise),
      taxablePaise: bigintToPaise(l.taxablePaise),
      taxRatePercent: l.taxRatePercent,
      taxPaise: bigintToPaise(l.taxPaise),
      cgstPaise: bigintToPaise(l.cgstPaise),
      sgstPaise: bigintToPaise(l.sgstPaise),
      igstPaise: bigintToPaise(l.igstPaise),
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
    @Inject(StockService) private readonly stock: StockService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  /** Prices a cart exactly as posting would, without recording anything. */
  async quoteSale(businessId: string, permissions: readonly string[], rawBody: unknown) {
    const dto = parseWithZod(QuoteSaleSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const { customer: _customer, lines, ...quote } = await this.priceSaleInTx(tx, businessId, permissions, dto, false);
      return {
        ...quote,
        lines: lines.map(({ allowExpired: _a, batchId: _b, overrideReason: _o, savePrice: _s, ...line }) => line),
      };
    });
  }

  private async priceSaleInTx(
    tx: DbTransaction,
    businessId: string,
    permissions: readonly string[],
    dto: QuoteSaleDto,
    posting: boolean,
  ) {
    const canOverride = permissions.includes(OVERRIDE_PERMISSION);
    if (dto.dueDate && dto.dueDate < dto.saleDate) throw invalid('dueDate cannot be before saleDate');

    let paperBillNumber = dto.paperBillNumber ?? null;
    if (dto.photoBillId) {
      const query = tx
        .select()
        .from(photoBills)
        .where(and(eq(photoBills.businessId, businessId), eq(photoBills.id, dto.photoBillId)));
      // Locked while posting, and before the customer, so one photo can never become two sales.
      const [photoBill] = posting ? await query.for('update') : await query;
      if (!photoBill) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Photo bill not found');
      if (photoBill.status !== 'PENDING') {
        throw conflict(`This photo bill is ${photoBill.status.toLowerCase()}`, { status: photoBill.status, saleId: photoBill.saleId });
      }
      paperBillNumber ??= photoBill.paperBillNumber;
    }

    let customer: typeof businessCustomers.$inferSelect | null = null;
    if (dto.customerId) {
      const query = tx
        .select()
        .from(businessCustomers)
        .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, dto.customerId)));
      // Locked while posting so two credit sales cannot both pass the limit check.
      customer = (posting ? await query.for('update') : await query)[0] ?? null;
      if (!customer) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');
      if (customer.status !== 'ACTIVE') throw conflict('This customer is inactive');
    }

    const [business] = await tx
      .select({ gstin: businesses.gstin })
      .from(businesses)
      .where(eq(businesses.id, businessId));
    const sellerGstin = business?.gstin ?? null;
    const { taxMode, placeOfSupply, mismatch } = resolveTaxMode({
      requested: dto.taxMode,
      sellerGstin,
      placeOfSupply: dto.placeOfSupply,
    });
    if (mismatch) {
      throw invalid(`taxMode ${taxMode} does not match place of supply ${placeOfSupply} for this seller`);
    }

    const taxRates = await this.catalog.effectiveTaxRatesInTx(tx, businessId, dto.saleDate);
    const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
    const lines: PricedLine[] = [];
    for (const input of dto.lines) {
      const { variant, product } = await this.inventory.getVariantWithProductInTx(tx, businessId, input.variantId);
      if (!variant.isActive || product.status !== 'ACTIVE') {
        throw conflict(`"${product.name}" is no longer sold`, { variantId: variant.id });
      }
      if (input.allowExpiredOverride) {
        if (!canOverride) {
          throw new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'Selling expired stock needs override permission');
        }
        if (!input.overrideReason) throw invalid('A reason is required to sell expired stock');
      }

      const uomId = input.uomId ?? product.baseUomId;
      const baseQty = await this.catalog.convertToBaseQtyInTx(tx, businessId, input.quantity, uomId, product.baseUomId);
      const list = await this.catalog.resolveListPriceInTx(tx, {
        businessId,
        variant,
        uomId,
        baseUomId: product.baseUomId,
        quantity: input.quantity,
        priceListId: customer?.priceListId ?? null,
        onDate: dto.saleDate,
      });
      const unitPricePaise = input.unitPricePaise ?? list.pricePaise;
      const grossPaise = multiplyQtyByPaise(input.quantity, unitPricePaise);
      const listGrossPaise = multiplyQtyByPaise(input.quantity, list.pricePaise);
      if (input.discountPaise > grossPaise) throw invalid('Line discount cannot exceed gross line amount');

      const discountPct = computeDiscountPercent(
        listGrossPaise,
        effectiveDiscountPaise(listGrossPaise, grossPaise, input.discountPaise),
      );
      const maxDiscountPct = Number(variant.maxDiscountPercent);
      if (discountPct > maxDiscountPct && !canOverride) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          ErrorCodes.FORBIDDEN,
          `Discount ${discountPct}% off the list price exceeds max allowed ${maxDiscountPct}% without override permission`,
        );
      }

      const taxRatePercent = taxRates.get(product.id) ?? product.taxRatePercent;
      const amounts = variant.priceIncludesTax
        ? computeInclusiveLineTax({ netPaise: grossPaise - input.discountPaise, taxRatePercent, taxMode })
        : computeLineTax({ grossPaise, discountPaise: input.discountPaise, taxRatePercent, taxMode });
      const stockRef = { businessId, locationId: location.id, variantId: variant.id };
      const costPaise = multiplyQtyByDecimalPaise(baseQty, await this.inventory.lastKnownUnitCostInTx(tx, stockRef));

      const typed = input.unitPricePaise !== undefined && input.unitPricePaise > 0 && uomId === product.baseUomId;
      if (input.rememberPrice && !typed) throw invalid("Only a price typed for the item's own unit can be remembered");
      const mayKeepPrice = permissions.includes(PRICE_PERMISSION);
      if (input.rememberPrice && !mayKeepPrice) {
        throw new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'You cannot change the usual price of an item');
      }
      // An item without a price takes the first one typed, unless told not to.
      const savePrice =
        typed && mayKeepPrice && (input.rememberPrice ?? variant.sellingPricePaise === 0n) &&
        BigInt(unitPricePaise) !== variant.sellingPricePaise;
      lines.push({
        ...amounts,
        savePrice,
        belowCost: amounts.taxablePaise < costPaise,
        onHandQty: (await this.stock.getPositionInTx(tx, stockRef)).onHandQty,
        variantId: variant.id,
        uomId,
        quantity: input.quantity,
        baseQty,
        description: lineDescription(product.name, variant.name),
        hsnSac: product.hsnSac,
        listPricePaise: list.pricePaise,
        priceSource: unitPricePaise === list.pricePaise ? list.source : 'OVERRIDE',
        priceIncludesTax: variant.priceIncludesTax,
        unitPricePaise,
        discountPaise: input.discountPaise,
        taxRatePercent,
        overrideReason: input.overrideReason ?? null,
        allowExpired: input.allowExpiredOverride,
        batchId: input.batchId,
      });
    }

    const sum = (pick: (l: PricedLine) => number) => lines.reduce((t, l) => t + pick(l), 0);
    const subtotalPaise = sum((l) => l.taxablePaise);
    const buyerName = dto.buyerName ?? customer?.displayName ?? null;
    const buyerAddress = dto.buyerAddress ?? customer?.address ?? null;
    const warnings: string[] = [];
    if (sellerGstin && !customer?.gstin && subtotalPaise >= BUYER_DETAILS_THRESHOLD_PAISE && !(buyerName && buyerAddress)) {
      warnings.push('GST invoices of Rs 50,000 or more need the buyer\'s name and address');
    }
    if (sellerGstin && taxMode !== 'EXEMPT' && lines.some((l) => !l.hsnSac)) {
      warnings.push('Some items have no HSN code');
    }
    if (paperBillNumber) {
      const [same] = await tx
        .select({ invoiceNumber: sales.invoiceNumber, saleDate: sales.saleDate })
        .from(sales)
        .where(and(eq(sales.businessId, businessId), sql`LOWER(${sales.paperBillNumber}) = LOWER(${paperBillNumber})`))
        .orderBy(desc(sales.createdAt))
        .limit(1);
      if (same) {
        warnings.push(`Paper bill ${paperBillNumber} is already entered as ${same.invoiceNumber}, dated ${same.saleDate}`);
      }
    }
    return {
      customer,
      paperBillNumber,
      taxMode,
      placeOfSupply,
      sellerGstin,
      buyerName,
      buyerGstin: customer?.gstin ?? null,
      buyerAddress,
      subtotalPaise,
      discountPaise: sum((l) => l.discountPaise),
      cgstPaise: sum((l) => l.cgstPaise),
      sgstPaise: sum((l) => l.sgstPaise),
      igstPaise: sum((l) => l.igstPaise),
      totalPaise: sum((l) => l.lineTotalPaise),
      lines,
      warnings,
    };
  }

  async createSale(
    businessId: string,
    actorId: string,
    permissions: string[],
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateSaleSchema, rawBody);

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const priced = await this.priceSaleInTx(tx, businessId, permissions, dto, true);
        const { customer, totalPaise } = priced;
        if (totalPaise <= 0) throw invalid('Invoice total must be more than zero');

        const tenders = dto.tenders ?? [{ tenderType: 'CASH' as const, amountPaise: totalPaise, reference: undefined }];
        const tenderSum = tenders.reduce((sum, t) => sum + t.amountPaise, 0);
        if (tenderSum !== totalPaise) {
          throw invalid(`Tender sum (${tenderSum}) must equal sale totalPaise (${totalPaise})`, { tenderSum, totalPaise });
        }
        const creditPaise = tenders.reduce((sum, t) => sum + (t.tenderType === 'CREDIT' ? t.amountPaise : 0), 0);
        const paidPaise = totalPaise - creditPaise;
        if (creditPaise > 0 && !customer) throw invalid('customerId is required for credit sales');
        const creditOverride =
          customer && creditPaise > 0
            ? await this.checkCreditLimitInTx(tx, customer, creditPaise, permissions, dto.creditOverrideReason)
            : null;

        await this.stock.lockVariantsInTx(tx, businessId, priced.lines.map((l) => l.variantId));
        const saleId = crypto.randomUUID();
        const issues: IssueResult[] = [];
        for (const line of priced.lines) {
          issues.push(
            await this.stock.issueInTx(tx, {
              businessId,
              locationId: location.id,
              variantId: line.variantId,
              movementType: 'SALE_ISSUE',
              baseQty: line.baseQty,
              sourceType: 'SALE',
              sourceId: saleId,
              actorId,
              correlationId,
              asOfDate: dto.saleDate,
              allowExpired: line.allowExpired,
              batchId: line.batchId,
              onDeficit: 'SHORTAGE',
            }),
          );
        }
        const cogsPaise = issues.reduce((sum, i) => sum + i.totalCostPaise, 0);
        const seq = await this.sequences.nextNumber(tx, businessId, 'INV', dto.saleDate);

        const journalLines: JournalLineInput[] = [];
        for (const t of tenders) {
          const isCredit = t.tenderType === 'CREDIT';
          journalLines.push({
            accountId: await this.accountId(tx, businessId, TENDER_ACCOUNT[t.tenderType]),
            debitPaise: t.amountPaise,
            creditPaise: 0,
            partyType: isCredit ? 'CUSTOMER' : null,
            partyId: isCredit ? customer!.id : null,
            memo: `${t.tenderType} tender for ${seq.formatted}`,
          });
        }
        for (const [code, amount] of [
          [STARTER_COA_CODES.SALES_REVENUE, priced.subtotalPaise],
          [STARTER_COA_CODES.OUTPUT_CGST, priced.cgstPaise],
          [STARTER_COA_CODES.OUTPUT_SGST, priced.sgstPaise],
          [STARTER_COA_CODES.OUTPUT_IGST, priced.igstPaise],
        ] as const) {
          if (amount > 0) {
            journalLines.push({ accountId: await this.accountId(tx, businessId, code), debitPaise: 0, creditPaise: amount });
          }
        }
        const revJournal = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.saleDate,
          description: `POS sale ${seq.formatted}`,
          sourceType: 'SALE',
          sourceId: saleId,
          lines: journalLines,
        });

        let cogsJournalId: string | null = null;
        if (cogsPaise > 0) {
          const journal = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: dto.saleDate,
            description: `COGS for sale ${seq.formatted}`,
            sourceType: 'SALE_COGS',
            sourceId: saleId,
            lines: [
              { accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.COGS), debitPaise: cogsPaise, creditPaise: 0 },
              { accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.INVENTORY), debitPaise: 0, creditPaise: cogsPaise },
            ],
          });
          cogsJournalId = journal.id;
        }

        // A date chosen on the bill wins over the customer's usual days.
        const termsDays = customer?.creditTermsDays ?? null;
        const dueDate = dto.dueDate ?? (creditPaise > 0 && termsDays !== null ? payByDate(dto.saleDate, termsDays) : undefined);
        let arDocId: string | null = null;
        if (creditPaise > 0) {
          const [arDoc] = await tx
            .insert(subledgerDocuments)
            .values({
              businessId,
              ledgerType: 'AR',
              docType: 'INVOICE',
              docNumber: seq.formatted,
              partyType: 'CUSTOMER',
              partyId: customer!.id,
              journalEntryId: revJournal.id,
              docDate: dto.saleDate,
              dueDate: dueDate ?? dto.saleDate,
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
            customerId: customer?.id ?? null,
            saleDate: dto.saleDate,
            dueDate: dueDate ?? null,
            taxMode: priced.taxMode,
            placeOfSupply: priced.placeOfSupply,
            sellerGstin: priced.sellerGstin,
            buyerName: priced.buyerName,
            buyerGstin: priced.buyerGstin,
            buyerAddress: priced.buyerAddress,
            subtotalPaise: paiseToBigint(priced.subtotalPaise),
            discountPaise: paiseToBigint(priced.discountPaise),
            cgstPaise: paiseToBigint(priced.cgstPaise),
            sgstPaise: paiseToBigint(priced.sgstPaise),
            igstPaise: paiseToBigint(priced.igstPaise),
            totalPaise: paiseToBigint(totalPaise),
            paidPaise: paiseToBigint(paidPaise),
            creditPaise: paiseToBigint(creditPaise),
            cogsPaise: paiseToBigint(cogsPaise),
            status: 'POSTED',
            description: dto.description ?? null,
            notes: dto.notes ?? null,
            journalEntryId: revJournal.id,
            cogsJournalEntryId: cogsJournalId,
            arDocumentId: arDocId,
            paperBillNumber: priced.paperBillNumber,
            createdByActorId: actorId,
          })
          .returning();

        const insertedLines = await tx
          .insert(saleLines)
          .values(
            priced.lines.map((l, i) => ({
              businessId,
              saleId,
              lineNo: i + 1,
              variantId: l.variantId,
              uomId: l.uomId,
              quantity: l.quantity,
              baseQty: l.baseQty,
              description: l.description,
              hsnSac: l.hsnSac,
              listPricePaise: paiseToBigint(l.listPricePaise),
              priceSource: l.priceSource,
              priceIncludesTax: l.priceIncludesTax,
              overrideReason: l.overrideReason,
              unitPricePaise: paiseToBigint(l.unitPricePaise),
              discountPaise: paiseToBigint(l.discountPaise),
              taxablePaise: paiseToBigint(l.taxablePaise),
              taxRatePercent: l.taxRatePercent,
              taxPaise: paiseToBigint(l.taxPaise),
              cgstPaise: paiseToBigint(l.cgstPaise),
              sgstPaise: paiseToBigint(l.sgstPaise),
              igstPaise: paiseToBigint(l.igstPaise),
              lineTotalPaise: paiseToBigint(l.lineTotalPaise),
              cogsPaise: paiseToBigint(issues[i]!.totalCostPaise),
              issueMovementId: issues[i]!.movementId,
            })),
          )
          .returning();
        for (const line of priced.lines.filter((l) => l.savePrice)) {
          await tx
            .update(productVariants)
            .set({ sellingPricePaise: paiseToBigint(line.unitPricePaise) })
            .where(and(eq(productVariants.businessId, businessId), eq(productVariants.id, line.variantId)));
          await this.audit.record(tx, {
            businessId, actorType: 'USER', actorId, action: 'PRODUCT_PRICE_CHANGED', entityType: 'product_variant',
            entityId: line.variantId, correlationId,
            metadata: { saleId, sellingPricePaise: line.unitPricePaise },
          });
        }
        const insertedTenders = await tx
          .insert(saleTenders)
          .values(
            tenders.map((t) => ({
              businessId,
              saleId,
              tenderType: t.tenderType,
              amountPaise: paiseToBigint(t.amountPaise),
              reference: t.reference ?? null,
            })),
          )
          .returning();

        if (dto.photoBillId) {
          await tx
            .update(photoBills)
            .set({ status: 'COMPLETED', saleId, updatedAt: new Date() })
            .where(and(eq(photoBills.businessId, businessId), eq(photoBills.id, dto.photoBillId)));
          await tx
            .update(documentAttachments)
            .set({ entityType: 'SALE', entityId: saleId })
            .where(
              and(
                eq(documentAttachments.businessId, businessId),
                eq(documentAttachments.entityType, 'PHOTO_BILL'),
                eq(documentAttachments.entityId, dto.photoBillId),
              ),
            );
        }

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'SALE_POSTED',
          entityType: 'sale',
          entityId: saleId,
          correlationId,
          metadata: {
            invoiceNumber: seq.formatted,
            totalPaise,
            cogsPaise,
            photoBillId: dto.photoBillId ?? null,
            paperBillNumber: priced.paperBillNumber,
            creditOverride,
            priceOverrides: priced.lines
              .filter((l) => l.priceSource === 'OVERRIDE' || l.discountPaise > 0)
              .map((l) => ({
                variantId: l.variantId,
                listPricePaise: l.listPricePaise,
                unitPricePaise: l.unitPricePaise,
                discountPaise: l.discountPaise,
                reason: l.overrideReason,
              })),
            expiredOverrides: priced.lines
              .filter((l) => l.allowExpired)
              .map((l) => ({ variantId: l.variantId, reason: l.overrideReason })),
          },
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
          data: { saleId, invoiceNumber: seq.formatted, totalPaise, cogsPaise },
        });

        return { ...serializeSale(saleRow!, insertedLines, insertedTenders), warnings: priced.warnings };
      },
    });

    return res.response;
  }

  /**
   * Returns goods against the original sale line, at the original price, tax and cost. The unpaid
   * part of the invoice is reduced first; anything left is refunded or kept as store credit.
   */
  async createReturn(
    businessId: string,
    saleId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
    preview = false,
  ) {
    const dto = parseWithZod(CreateSalesReturnSchema, rawBody);

    const res = await this.idempotency[preview ? 'dryRun' : 'execute']({
      businessId,
      actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { saleId, ...dto },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const ownLines = and(eq(saleLines.businessId, businessId), eq(saleLines.saleId, saleId));
        const soldVariants = await tx.select({ id: saleLines.variantId }).from(saleLines).where(ownLines);
        // Stock first, then the sale: goods receipts take the same order when they settle shortages.
        await this.stock.lockVariantsInTx(tx, businessId, soldVariants.map((v) => v.id));
        const [sale] = await tx
          .select()
          .from(sales)
          .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)))
          .for('update');
        if (!sale) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
        if (dto.returnDate < sale.saleDate) throw invalid('returnDate cannot be before the sale date');

        const taxMode = sale.taxMode as TaxMode;
        const gstAdjusted = dto.returnDate <= gstCreditNoteDeadline(sale.saleDate);
        const lines = new Map((await tx.select().from(saleLines).where(ownLines)).map((l) => [l.id, l]));
        const returnId = crypto.randomUUID();
        const totals = { subtotal: 0, tax: 0, cgst: 0, sgst: 0, igst: 0, restocked: 0, writtenOff: 0 };
        const returned: Array<Omit<typeof salesReturnLines.$inferInsert, 'businessId' | 'salesReturnId'>> = [];

        for (const request of dto.lines) {
          const line = lines.get(request.saleLineId);
          if (!line) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale line not found');
          const qty = request.quantity;
          const returnable = subDecimals(line.baseQty, line.returnedBaseQty);
          if (compareDecimals(qty, returnable) > 0) {
            throw conflict('Return quantity exceeds remaining returnable quantity', { saleLineId: line.id, returnable });
          }

          const taxable = takeShare(line.taxablePaise - line.returnedTaxablePaise, qty, returnable);
          const tax = takeShare(line.taxPaise - line.returnedTaxPaise, qty, returnable);
          // Splitting the running total keeps each GST head equal to the original after the last return.
          const before = splitGstPaise(bigintToPaise(line.returnedTaxPaise), taxMode);
          const after = splitGstPaise(bigintToPaise(line.returnedTaxPaise + tax), taxMode);

          // Units oversold without cost: give those back first, since no cost was ever charged.
          const shortage = line.issueMovementId
            ? await this.stock.getOpenShortageInTx(tx, businessId, line.issueMovementId)
            : null;
          const openShortage = shortage?.openQty ?? '0.000000';
          const costedLeft = subDecimals(returnable, openShortage);
          let costedQty = compareDecimals(costedLeft, '0') > 0 ? costedLeft : '0.000000';
          if (request.disposition === 'RESTOCK') {
            const uncosted = compareDecimals(qty, openShortage) < 0 ? qty : openShortage;
            if (shortage && compareDecimals(uncosted, '0') > 0) {
              await this.stock.cancelShortageInTx(tx, {
                businessId, shortageId: shortage.id, quantity: uncosted, sourceId: returnId, date: dto.returnDate,
              });
            }
            const restock = subDecimals(qty, uncosted);
            const cogs =
              compareDecimals(restock, '0') > 0
                ? takeShare(line.cogsPaise - line.returnedCogsPaise, restock, costedQty)
                : 0n;
            await this.restockInTx(tx, {
              businessId, locationId: location.id, variantId: line.variantId, issueMovementId: line.issueMovementId,
              quantity: restock, costPaise: cogs, returnId, actorId, correlationId,
            });
            line.returnedCogsPaise += cogs;
            totals.restocked += bigintToPaise(cogs);
            returned.push({ saleLineId: line.id, variantId: line.variantId, quantity: qty, baseQty: qty, refundSubtotalPaise: taxable, refundTaxPaise: tax, cogsReversedPaise: cogs, disposition: 'RESTOCK' });
          } else {
            // Unsaleable goods stay out of stock; only their cost moves from COGS to shrinkage.
            if (compareDecimals(costedQty, qty) > 0) costedQty = qty;
            const pool = compareDecimals(costedLeft, '0') > 0 ? costedLeft : '0.000000';
            const cogs =
              compareDecimals(costedQty, '0') > 0
                ? takeShare(line.cogsPaise - line.returnedCogsPaise, costedQty, pool)
                : 0n;
            line.returnedCogsPaise += cogs;
            totals.writtenOff += bigintToPaise(cogs);
            const issuedMovements = await tx.execute(sql`
              SELECT id FROM inventory_movements
              WHERE business_id = ${businessId} AND source_id = ${saleId}
                AND variant_id = ${line.variantId} AND movement_type = 'SALE_ISSUE'
            `);
            await recordStockLossInTx(tx, {
              businessId, actorId, lossDate: dto.returnDate, variantId: line.variantId, quantity: qty,
              costPaise: bigintToPaise(cogs), reason: request.writeOffReason ?? 'THEFT_DAMAGE',
              sourceType: 'SALES_RETURN', sourceId: returnId,
              movementIds: (issuedMovements.rows as Array<{ id: string }>).map((r) => r.id),
            });
            returned.push({ saleLineId: line.id, variantId: line.variantId, quantity: qty, baseQty: qty, refundSubtotalPaise: taxable, refundTaxPaise: tax, cogsReversedPaise: cogs, disposition: 'WRITE_OFF' });
          }

          line.returnedBaseQty = addDecimals(line.returnedBaseQty, qty);
          line.returnedTaxablePaise += taxable;
          line.returnedTaxPaise += tax;
          await tx
            .update(saleLines)
            .set({
              returnedBaseQty: line.returnedBaseQty,
              returnedTaxablePaise: line.returnedTaxablePaise,
              returnedTaxPaise: line.returnedTaxPaise,
              returnedCogsPaise: line.returnedCogsPaise,
            })
            .where(and(eq(saleLines.businessId, businessId), eq(saleLines.id, line.id)));

          totals.subtotal += bigintToPaise(taxable);
          totals.tax += bigintToPaise(tax);
          totals.cgst += after.cgstPaise - before.cgstPaise;
          totals.sgst += after.sgstPaise - before.sgstPaise;
          totals.igst += after.igstPaise - before.igstPaise;
        }

        const totalPaise = totals.subtotal + totals.tax;
        if (totalPaise <= 0) throw invalid('These lines had no value, so there is nothing to credit');

        const settlement = await this.planReturnSettlementInTx(tx, sale, totalPaise, dto.refundMode);
        const cnSeq = await this.sequences.nextNumber(tx, businessId, 'CN', dto.returnDate);

        const journalLines: JournalLineInput[] = [];
        for (const [code, amount] of [
          // Past the GST deadline the customer is still repaid, but the tax can no longer be reclaimed.
          [STARTER_COA_CODES.SALES_RETURNS_DISCOUNTS, totals.subtotal + (gstAdjusted ? 0 : totals.tax)],
          [STARTER_COA_CODES.OUTPUT_CGST, gstAdjusted ? totals.cgst : 0],
          [STARTER_COA_CODES.OUTPUT_SGST, gstAdjusted ? totals.sgst : 0],
          [STARTER_COA_CODES.OUTPUT_IGST, gstAdjusted ? totals.igst : 0],
        ] as const) {
          if (amount > 0) {
            journalLines.push({ accountId: await this.accountId(tx, businessId, code), debitPaise: amount, creditPaise: 0 });
          }
        }
        for (const [code, amount, hasParty] of [
          [STARTER_COA_CODES.ACCOUNTS_RECEIVABLE, settlement.arAppliedPaise, true],
          [settlement.refundMode ? TENDER_ACCOUNT[settlement.refundMode] : STARTER_COA_CODES.CASH, settlement.refundPaise, settlement.refundMode === 'STORE_CREDIT'],
        ] as const) {
          if (amount > 0) {
            journalLines.push({
              accountId: await this.accountId(tx, businessId, code),
              debitPaise: 0,
              creditPaise: amount,
              partyType: hasParty ? 'CUSTOMER' : null,
              partyId: hasParty ? sale.customerId : null,
            });
          }
        }
        const journal = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.returnDate,
          description: `Sales return ${cnSeq.formatted} for ${sale.invoiceNumber}`,
          sourceType: 'SALES_RETURN',
          sourceId: returnId,
          lines: journalLines,
        });

        const cogsReversedPaise = totals.restocked + totals.writtenOff;
        let cogsJournalId: string | null = null;
        if (cogsReversedPaise > 0) {
          const costLines: JournalLineInput[] = [];
          if (totals.restocked > 0) {
            costLines.push({ accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.INVENTORY), debitPaise: totals.restocked, creditPaise: 0 });
          }
          if (totals.writtenOff > 0) {
            costLines.push({ accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.INVENTORY_SHRINKAGE), debitPaise: totals.writtenOff, creditPaise: 0 });
          }
          costLines.push({ accountId: await this.accountId(tx, businessId, STARTER_COA_CODES.COGS), debitPaise: 0, creditPaise: cogsReversedPaise });
          const cogsJournal = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: dto.returnDate,
            description: `COGS reversal for ${cnSeq.formatted}`,
            sourceType: 'SALES_RETURN_COGS',
            sourceId: returnId,
            lines: costLines,
          });
          cogsJournalId = cogsJournal.id;
        }

        const subledgerDocumentId = await this.recordReturnDocumentsInTx(tx, {
          sale,
          settlement,
          docNumber: cnSeq.formatted,
          docDate: dto.returnDate,
          journalEntryId: journal.id,
        });

        await tx.insert(salesReturns).values({
          id: returnId,
          businessId,
          creditNoteNumber: cnSeq.formatted,
          saleId,
          returnDate: dto.returnDate,
          reason: dto.reason,
          subtotalPaise: paiseToBigint(totals.subtotal),
          taxPaise: paiseToBigint(totals.tax),
          totalPaise: paiseToBigint(totalPaise),
          cogsReversedPaise: paiseToBigint(cogsReversedPaise),
          gstAdjusted,
          arAppliedPaise: paiseToBigint(settlement.arAppliedPaise),
          refundPaise: paiseToBigint(settlement.refundPaise),
          refundMode: settlement.refundMode,
          subledgerDocumentId,
          journalEntryId: journal.id,
          cogsJournalEntryId: cogsJournalId,
          createdByActorId: actorId,
        });
        await tx.insert(salesReturnLines).values(returned.map((r) => ({ ...r, businessId, salesReturnId: returnId })));

        const saleStatus = [...lines.values()].every((l) => compareDecimals(l.returnedBaseQty, l.baseQty) >= 0)
          ? 'RETURNED'
          : 'PARTIALLY_RETURNED';
        await tx
          .update(sales)
          .set({ status: saleStatus })
          .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)));

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'SALES_RETURN_POSTED',
          entityType: 'sales_return',
          entityId: returnId,
          correlationId,
          metadata: { saleId, creditNoteNumber: cnSeq.formatted, totalPaise, gstAdjusted, reason: dto.reason, ...settlement },
        });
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

        const warnings: string[] = [];
        if (!gstAdjusted && totals.tax > 0) {
          warnings.push('The GST deadline for this sale has passed, so output tax was not reduced');
        } else if (sale.buyerGstin && totals.tax > 0) {
          warnings.push('Output tax may only be reduced once this GST-registered buyer has reversed their input credit');
        }
        return {
          id: returnId,
          creditNoteNumber: cnSeq.formatted,
          saleId,
          originalInvoiceNumber: sale.invoiceNumber,
          originalInvoiceDate: sale.saleDate,
          saleStatus,
          subtotalPaise: totals.subtotal,
          taxPaise: totals.tax,
          totalPaise,
          gstAdjusted,
          ...settlement,
          cogsReversedPaise,
          journalEntryId: journal.id,
          cogsJournalEntryId: cogsJournalId,
          warnings,
        };
      },
    });

    return res.response;
  }

  // --- internals ---

  private async accountId(tx: DbTransaction, businessId: string, code: string): Promise<string> {
    return (await this.accounts.getByCodeInTx(tx, businessId, code)).id;
  }

  /** Requires the customer row to be locked. Returns override details when the limit was exceeded. */
  private async checkCreditLimitInTx(
    tx: DbTransaction,
    customer: typeof businessCustomers.$inferSelect,
    newCreditPaise: number,
    permissions: readonly string[],
    reason?: string,
  ) {
    const limitPaise = bigintToPaise(customer.creditLimitPaise);
    if (limitPaise === 0) return null; // No limit set.
    const res = await tx.execute(sql`
      SELECT COALESCE(SUM(CASE WHEN d.doc_type = 'INVOICE'
        THEN d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
          WHERE a.business_id = d.business_id AND a.target_doc_id = d.id), 0)
        ELSE COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
          WHERE a.business_id = d.business_id AND a.source_doc_id = d.id), 0) - d.total_paise
      END), 0)::bigint AS exposure
      FROM subledger_documents d
      WHERE d.business_id = ${customer.businessId} AND d.party_id = ${customer.id}
        AND d.ledger_type = 'AR' AND d.doc_type IN ('INVOICE', 'ADVANCE')
    `);
    const outstandingPaise = bigintToPaise(BigInt((res.rows[0] as { exposure: string }).exposure));
    const exposurePaise = outstandingPaise + newCreditPaise;
    if (exposurePaise <= limitPaise) return null;
    if (!permissions.includes(OVERRIDE_PERMISSION) || !reason) {
      throw conflict('This sale would take the customer over their credit limit; an authorised override with a reason is needed', {
        limitPaise,
        outstandingPaise,
        newCreditPaise,
      });
    }
    return { limitPaise, exposurePaise, reason };
  }

  /** Puts returned units back into the batches they were sold from, at the cost they left with. */
  private async restockInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      locationId: string;
      variantId: string;
      issueMovementId: string | null;
      quantity: string;
      costPaise: bigint;
      returnId: string;
      actorId: string;
      correlationId: string;
    },
  ) {
    if (compareDecimals(input.quantity, '0') <= 0) return;
    const parts = input.issueMovementId
      ? await this.stock.returnToBatchesInTx(tx, input.businessId, input.issueMovementId, input.quantity)
      : [{ batchCode: null, expiryDate: null, quantity: input.quantity }];
    let qtyLeft = input.quantity;
    let costLeft = input.costPaise;
    for (const part of parts) {
      const cost = takeShare(costLeft, part.quantity, qtyLeft);
      await this.stock.receiveInTx(tx, {
        businessId: input.businessId,
        locationId: input.locationId,
        variantId: input.variantId,
        movementType: 'SALES_RETURN',
        baseQty: part.quantity,
        totalCostPaise: bigintToPaise(cost),
        sourceType: 'SALES_RETURN',
        sourceId: input.returnId,
        batchCode: part.batchCode,
        expiryDate: part.expiryDate,
        actorId: input.actorId,
        correlationId: input.correlationId,
      });
      costLeft -= cost;
      qtyLeft = subDecimals(qtyLeft, part.quantity);
    }
  }

  private async planReturnSettlementInTx(
    tx: DbTransaction,
    sale: typeof sales.$inferSelect,
    totalPaise: number,
    requestedMode?: 'CASH' | 'BANK' | 'UPI' | 'CARD' | 'STORE_CREDIT',
  ) {
    let arAppliedPaise = 0;
    if (sale.arDocumentId) {
      const [doc] = await tx
        .select()
        .from(subledgerDocuments)
        .where(and(eq(subledgerDocuments.businessId, sale.businessId), eq(subledgerDocuments.id, sale.arDocumentId)))
        .for('update');
      const [paid] = await tx
        .select({ total: sql<string>`COALESCE(SUM(${subledgerAllocations.amountPaise}), 0)` })
        .from(subledgerAllocations)
        .where(and(eq(subledgerAllocations.businessId, sale.businessId), eq(subledgerAllocations.targetDocId, sale.arDocumentId)));
      const open = bigintToPaise(doc!.totalPaise - BigInt(paid!.total));
      arAppliedPaise = Math.min(Math.max(0, open), totalPaise);
    }
    const refundPaise = totalPaise - arAppliedPaise;
    if (refundPaise === 0) return { arAppliedPaise, refundPaise, refundMode: null };

    let refundMode = requestedMode;
    if (!refundMode) {
      // Default to how most of the sale was paid.
      const [tender] = await tx
        .select()
        .from(saleTenders)
        .where(
          and(
            eq(saleTenders.businessId, sale.businessId),
            eq(saleTenders.saleId, sale.id),
            sql`${saleTenders.tenderType} <> 'CREDIT'`,
          ),
        )
        .orderBy(desc(saleTenders.amountPaise))
        .limit(1);
      refundMode = (tender?.tenderType as 'CASH' | 'BANK' | 'UPI' | 'CARD' | undefined) ?? 'STORE_CREDIT';
    }
    if (refundMode === 'STORE_CREDIT' && !sale.customerId) {
      throw invalid('Store credit needs a customer on the original sale');
    }
    return { arAppliedPaise, refundPaise, refundMode };
  }

  private async recordReturnDocumentsInTx(
    tx: DbTransaction,
    input: {
      sale: typeof sales.$inferSelect;
      settlement: { arAppliedPaise: number; refundPaise: number; refundMode: string | null };
      docNumber: string;
      docDate: string;
      journalEntryId: string;
    },
  ): Promise<string | null> {
    const { sale, settlement } = input;
    const insertDoc = async (docType: 'CREDIT_NOTE' | 'ADVANCE', amountPaise: number) => {
      const [doc] = await tx
        .insert(subledgerDocuments)
        .values({
          businessId: sale.businessId,
          ledgerType: 'AR',
          docType,
          docNumber: input.docNumber,
          partyType: 'CUSTOMER',
          partyId: sale.customerId!,
          journalEntryId: input.journalEntryId,
          docDate: input.docDate,
          totalPaise: paiseToBigint(amountPaise),
        })
        .returning();
      return doc!.id;
    };
    let creditNoteId: string | null = null;
    if (settlement.arAppliedPaise > 0) {
      creditNoteId = await insertDoc('CREDIT_NOTE', settlement.arAppliedPaise);
      await tx.insert(subledgerAllocations).values({
        businessId: sale.businessId,
        sourceDocId: creditNoteId,
        targetDocId: sale.arDocumentId!,
        amountPaise: paiseToBigint(settlement.arAppliedPaise),
        journalEntryId: input.journalEntryId,
      });
    }
    const advanceId =
      settlement.refundMode === 'STORE_CREDIT' ? await insertDoc('ADVANCE', settlement.refundPaise) : null;
    return creditNoteId ?? advanceId;
  }

  /**
   * Links a walk-in sale to a customer afterwards, or corrects such a link while no money owed
   * depends on it. The buyer details printed on the bill do not change.
   */
  async setCustomer(businessId: string, saleId: string, actorId: string, correlationId: string, rawBody: unknown) {
    const { customerId } = parseWithZod(SetSaleCustomerSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)))
        .for('update');
      if (!sale) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
      const [customer] = await tx
        .select({ name: businessCustomers.displayName })
        .from(businessCustomers)
        .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)));
      if (!customer) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');
      if (sale.customerId !== customerId) {
        if (!(await canChangeCustomerInTx(tx, sale))) {
          throw conflict('The customer of this bill cannot be changed, because their name or money they owe depends on it');
        }
        await tx
          .update(sales)
          .set({ customerId, customerSetAt: new Date() })
          .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)));
        await this.audit.record(tx, {
          businessId, actorType: 'USER', actorId, action: 'SALE_CUSTOMER_SET',
          entityType: 'sale', entityId: saleId, correlationId, metadata: { customerId, previousCustomerId: sale.customerId },
        });
      }
      return { id: saleId, customerId, customerName: customer.name };
    });
  }

  async listSales(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select({ s: sales, customerName: businessCustomers.displayName })
        .from(sales)
        .leftJoin(
          businessCustomers,
          and(eq(businessCustomers.businessId, sales.businessId), eq(businessCustomers.id, sales.customerId)),
        )
        .where(eq(sales.businessId, businessId))
        .orderBy(desc(sales.createdAt));
      return {
        sales: rows.map(({ s, customerName }) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          paperBillNumber: s.paperBillNumber,
          customerId: s.customerId,
          customerName,
          buyerName: s.buyerName,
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
