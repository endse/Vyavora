import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreatePurchaseSchema,
  PaySupplierSchema,
  PurchaseQuoteSchema,
  ReceiveCustomerPaymentSchema,
  ReceiveGoodsSchema,
  ReturnPurchaseSchema,
  type PaymentMode,
  type PurchaseQuote,
  type PurchaseQuoteDto,
} from '@vyavora/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { AuditService } from '../../common/audit.service';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businessCustomers,
  businesses,
  businessSuppliers,
  customerAnswers,
  goodsReceiptLines,
  goodsReceipts,
  products,
  productVariants,
  purchaseReturns,
  supplierBillLines,
  supplierBills,
  unitsOfMeasure,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { SubledgerService } from '../accounting/subledger.service';
import { CatalogService } from './catalog.service';
import { computeInclusiveLineTax, resolveTaxMode, takeShare, unitCostDecimal } from './commerce-rules';
import { conflict, invalid, notFound, notInFuture } from './commerce-errors';
import { documentDueInTx, outstandingByPartyInTx } from './counterparties.service';
import { settleAnswerInTx } from './customer-answers';
import { PaymentRequestsService } from './payment-requests.service';
import {
  addDecimals,
  compareDecimals,
  computeLineTax,
  multiplyQtyByPaise,
  splitGstPaise,
  subDecimals,
} from './pricing-tax';
import { ProcurementService, type PostingActor } from './procurement.service';
import { lineDescription } from './sales.service';
import { StockService } from './stock.service';

/** Bills are printed to the nearest rupee; a larger gap means something was typed wrongly. */
const MAX_ROUND_OFF_PAISE = 100;

/** UPI goes straight to and from the shop's bank account. */
const MODE_ACCOUNT: Record<PaymentMode, string> = {
  CASH: STARTER_COA_CODES.CASH,
  UPI: STARTER_COA_CODES.BANK,
  BANK: STARTER_COA_CODES.BANK,
};

/**
 * The shop's purchase screens. A supplier bill, its goods and the payment are one action here; the
 * posting itself stays in ProcurementService and SubledgerService.
 */
@Injectable()
export class PurchasesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(StockService) private readonly stock: StockService,
    @Inject(ProcurementService) private readonly procurement: ProcurementService,
    @Inject(SubledgerService) private readonly subledger: SubledgerService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(PaymentRequestsService) private readonly requests: PaymentRequestsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async quote(businessId: string, rawBody: unknown): Promise<PurchaseQuote> {
    const dto = parseWithZod(PurchaseQuoteSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => (await this.priceInTx(tx, businessId, dto)).quote);
  }

  async create(actor: PostingActor, rawBody: unknown, idempotencyKey: string | undefined, mayPay: boolean) {
    const dto = parseWithZod(CreatePurchaseSchema, rawBody);
    // Paying as part of the bill needs the same authority as paying on its own.
    if (dto.payment && !mayPay) {
      throw new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'You may enter this bill, but not record a payment');
    }
    notInFuture(dto.billDate);
    const { businessId } = actor;

    try {
      const res = await this.idempotency.execute({
        businessId,
        actorId: actor.actorId,
        idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
        payload: { op: 'purchase', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: async (tx) => {
          const { quote, items } = await this.priceInTx(tx, businessId, dto);
          if (quote.differencePaise !== 0) {
            throw invalid('The items do not add up to the total on the bill', {
              itemsTotalPaise: quote.itemsTotalPaise,
              billTotalPaise: dto.billTotalPaise,
            });
          }

          let grnId = dto.grnId;
          if (grnId) {
            await this.checkReceiptMatchesInTx(tx, businessId, grnId, dto.lines);
          } else {
            const receipt = await this.procurement.receiveGoodsInTx(tx, actor, {
              supplierId: dto.supplierId,
              poId: dto.poId,
              receiptDate: dto.billDate,
              lines: this.receiptLines(dto.lines, quote),
            });
            grnId = receipt.id;
          }

          const bill = await this.procurement.billInTx(tx, actor, {
            supplierId: dto.supplierId,
            supplierInvoiceNumber: dto.supplierInvoiceNumber,
            billDate: dto.billDate,
            dueDate: dto.dueDate,
            grnId,
            finalForReceipt: true,
            varianceReason: dto.grnId
              ? 'The bill differs from the price noted when the goods arrived'
              : "Round-off on the supplier's bill",
            taxMode: quote.taxMode,
            subtotalPaise: quote.subtotalPaise + quote.roundOffPaise,
            taxPaise: quote.taxPaise,
            notes: dto.notes,
          });

          await tx.insert(supplierBillLines).values(
            dto.lines.map((line, i) => ({
              businessId,
              billId: bill.id,
              lineNo: i + 1,
              variantId: line.variantId,
              description: items[i]!.description,
              hsnSac: items[i]!.hsnSac,
              unitCode: items[i]!.unitCode,
              quantity: line.quantity,
              pricePaise: paiseToBigint(line.pricePaise),
              priceIncludesTax: dto.pricesIncludeTax,
              taxRatePercent: quote.lines[i]!.taxRatePercent,
              taxablePaise: paiseToBigint(quote.lines[i]!.taxablePaise),
              taxPaise: paiseToBigint(quote.lines[i]!.taxPaise),
              totalPaise: paiseToBigint(quote.lines[i]!.totalPaise),
            })),
          );
          await this.rememberCostsInTx(tx, businessId, dto.lines, quote);

          if (dto.payment) {
            const duePaise = await documentDueInTx(tx, businessId, bill.apDocumentId);
            if (dto.payment.amountPaise > duePaise) {
              throw invalid('The payment is more than what is owed on this bill', { duePaise });
            }
            await this.subledger.recordSupplierPaymentInTx(tx, actor, {
              supplierId: dto.supplierId,
              cashBankAccountId: await this.accountId(tx, businessId, MODE_ACCOUNT[dto.payment.mode]),
              amountPaise: dto.payment.amountPaise,
              paymentDate: dto.billDate,
              allocations: [{ invoiceId: bill.apDocumentId, amountPaise: dto.payment.amountPaise }],
              reference: dto.payment.reference,
              memo: `Paid by ${dto.payment.mode}`,
            });
          }
          return this.detailInTx(tx, businessId, bill.id);
        },
      });
      return res.response;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw conflict(`Bill number "${dto.supplierInvoiceNumber}" from this supplier is already entered`);
      }
      throw error;
    }
  }

  /** Goods into stock now; the bill is added when it comes. */
  async receive(actor: PostingActor, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(ReceiveGoodsSchema, rawBody);
    notInFuture(dto.receivedDate);
    const { businessId } = actor;
    const res = await this.idempotency.execute({
      businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'purchase.receive', body: dto },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const { quote } = await this.priceInTx(tx, businessId, { ...dto, billDate: dto.receivedDate });
        const receipt = await this.procurement.receiveGoodsInTx(tx, actor, {
          supplierId: dto.supplierId,
          poId: dto.poId,
          receiptDate: dto.receivedDate,
          notes: dto.notes,
          lines: this.receiptLines(dto.lines, quote),
        });
        await this.rememberCostsInTx(tx, businessId, dto.lines, quote);
        return receipt;
      },
    });
    return res.response;
  }

  /** Recent supplier bills, goods still waiting for a bill, and orders still open. */
  async overview(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const bills = await tx.execute(sql`
        SELECT b.id, b.bill_number, b.supplier_invoice_number, b.supplier_id, s.display_name,
               b.bill_date::text AS bill_date, b.due_date::text AS due_date, b.total_paise,
               b.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
                 WHERE a.business_id = b.business_id AND a.target_doc_id = b.ap_document_id), 0) AS due_paise
        FROM supplier_bills b
        JOIN business_suppliers s ON s.business_id = b.business_id AND s.id = b.supplier_id
        WHERE b.business_id = ${businessId}
        ORDER BY b.bill_date DESC, b.created_at DESC LIMIT 300
      `);
      const receipts = await tx.execute(sql`
        SELECT g.id, g.grn_number, g.supplier_id, s.display_name, g.receipt_date::text AS receipt_date,
               g.total_cost_paise - g.grni_cleared_paise AS open_paise
        FROM goods_receipts g
        JOIN business_suppliers s ON s.business_id = g.business_id AND s.id = g.supplier_id
        WHERE g.business_id = ${businessId} AND g.billing_status <> 'BILLED'
        ORDER BY g.receipt_date, g.created_at LIMIT 100
      `);
      const orders = await tx.execute(sql`
        SELECT p.id, p.po_number, p.supplier_id, s.display_name, p.order_date::text AS order_date, p.status,
               p.expected_total_paise
        FROM purchase_orders p
        JOIN business_suppliers s ON s.business_id = p.business_id AND s.id = p.supplier_id
        WHERE p.business_id = ${businessId} AND p.status IN ('OPEN', 'PARTIALLY_RECEIVED')
        ORDER BY p.order_date, p.created_at LIMIT 100
      `);
      type Row = Record<string, string>;
      return {
        bills: (bills.rows as Row[]).map((r) => ({
          id: r['id']!, billNumber: r['bill_number']!, supplierInvoiceNumber: r['supplier_invoice_number']!,
          supplierId: r['supplier_id']!, supplierName: r['display_name']!, billDate: r['bill_date']!,
          dueDate: r['due_date'] ?? null, totalPaise: Number(r['total_paise']), duePaise: Number(r['due_paise']),
        })),
        waitingForBill: (receipts.rows as Row[]).map((r) => ({
          id: r['id']!, grnNumber: r['grn_number']!, supplierId: r['supplier_id']!, supplierName: r['display_name']!,
          receiptDate: r['receipt_date']!, costPaise: Number(r['open_paise']),
        })),
        orders: (orders.rows as Row[]).map((r) => ({
          id: r['id']!, poNumber: r['po_number']!, supplierId: r['supplier_id']!, supplierName: r['display_name']!,
          orderDate: r['order_date']!, status: r['status']!, expectedTotalPaise: Number(r['expected_total_paise']),
        })),
      };
    });
  }

  async detail(businessId: string, billId: string) {
    return this.db.withTenant(businessId, (tx) => this.detailInTx(tx, businessId, billId));
  }

  /** What arrived and is not yet billed, to fill in the supplier's bill from. */
  async receiptDetail(businessId: string, grnId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const [grn] = await tx
        .select()
        .from(goodsReceipts)
        .where(and(eq(goodsReceipts.businessId, businessId), eq(goodsReceipts.id, grnId)));
      if (!grn) throw notFound('Goods received not found');
      const lines = await tx
        .select()
        .from(goodsReceiptLines)
        .where(and(eq(goodsReceiptLines.businessId, businessId), eq(goodsReceiptLines.grnId, grnId)));
      return {
        id: grn.id,
        grnNumber: grn.grnNumber,
        supplierId: grn.supplierId,
        receiptDate: grn.receiptDate,
        billed: grn.billingStatus === 'BILLED',
        notes: grn.notes,
        lines: lines
          .map((l) => ({
            variantId: l.variantId,
            quantity: subDecimals(l.baseQty, l.returnedBaseQty),
            /** Before GST. */
            pricePaise: Math.round(Number(l.unitCostPaise)),
          }))
          .filter((l) => compareDecimals(l.quantity, '0') > 0),
      };
    });
  }

  /** Sends goods back against their bill: the supplier's credit and the GST follow the bill's own figures. */
  async returnGoods(actor: PostingActor, billId: string, rawBody: unknown, idempotencyKey?: string, preview = false) {
    const dto = parseWithZod(ReturnPurchaseSchema, rawBody);
    notInFuture(dto.returnDate);
    const { businessId } = actor;
    const res = await this.idempotency[preview ? 'dryRun' : 'execute']({
      businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'purchase.return', billId, body: dto },
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const bill = await this.requireBillInTx(tx, businessId, billId);
        const lines = await tx
          .select()
          .from(supplierBillLines)
          .where(and(eq(supplierBillLines.businessId, businessId), eq(supplierBillLines.billId, billId)))
          .orderBy(asc(supplierBillLines.lineNo))
          .for('update');

        let creditPaise = 0n;
        let taxPaise = 0n;
        const returned: Array<{ variantId: string; quantity: string; creditPaise: bigint; taxPaise: bigint; line: (typeof lines)[number] }> = [];
        for (const request of dto.lines) {
          const line = lines.find((l) => l.id === request.lineId);
          if (!line) throw notFound('That item is not on this bill');
          const left = subDecimals(line.quantity, line.returnedQty);
          if (compareDecimals(request.quantity, left) > 0) {
            throw conflict(`Only ${Number(left)} of "${line.description}" is left to return`, { lineId: line.id, left });
          }
          const taxable = takeShare(line.taxablePaise - line.returnedTaxablePaise, request.quantity, left);
          const tax = takeShare(line.taxPaise - line.returnedTaxPaise, request.quantity, left);
          line.returnedQty = addDecimals(line.returnedQty, request.quantity);
          line.returnedTaxablePaise += taxable;
          line.returnedTaxPaise += tax;
          await tx
            .update(supplierBillLines)
            .set({
              returnedQty: line.returnedQty,
              returnedTaxablePaise: line.returnedTaxablePaise,
              returnedTaxPaise: line.returnedTaxPaise,
            })
            .where(and(eq(supplierBillLines.businessId, businessId), eq(supplierBillLines.id, line.id)));
          creditPaise += taxable;
          taxPaise += tax;
          returned.push({ variantId: line.variantId, quantity: request.quantity, creditPaise: taxable, taxPaise: tax, line });
        }

        // The bill's round-off goes back with its last item, so a full return clears the bill exactly.
        const [earlier] = await tx
          .select({ credit: sql<string>`COALESCE(SUM(${purchaseReturns.supplierCreditPaise}), 0)` })
          .from(purchaseReturns)
          .where(and(eq(purchaseReturns.businessId, businessId), eq(purchaseReturns.billId, billId)));
        const creditLeft = bill.subtotalPaise - BigInt(earlier!.credit);
        const everything = lines.every((l) => compareDecimals(l.returnedQty, l.quantity) >= 0);
        if (everything || creditPaise > creditLeft) {
          const largest = returned.reduce((a, b) => (b.creditPaise > a.creditPaise ? b : a));
          largest.creditPaise += creditLeft - creditPaise;
          creditPaise = creditLeft;
        }
        if (creditPaise <= 0n) throw invalid('These items were free, so there is nothing for the supplier to credit');

        const note = await this.procurement.returnInTx(tx, actor, {
          supplierId: bill.supplierId,
          billId,
          returnDate: dto.returnDate,
          reason: dto.reason,
          taxMode: bill.taxMode as PurchaseQuote['taxMode'],
          taxPaise: bigintToPaise(taxPaise),
          lines: returned.map((r) => ({
            variantId: r.variantId,
            quantity: r.quantity,
            unitCostPaise: Math.round(Number(unitCostDecimal(r.creditPaise, r.quantity))),
            creditPaise: bigintToPaise(r.creditPaise),
            gst: {
              hsnSac: r.line.hsnSac,
              taxRatePercent: r.line.taxRatePercent,
              taxablePaise: r.creditPaise,
              taxPaise: r.taxPaise,
            },
          })),
        });
        return {
          id: note.id,
          debitNoteNumber: note.debitNoteNumber,
          creditPaise: note.supplierCreditPaise,
          taxPaise: note.taxPaise,
          totalPaise: note.totalPaise,
          billDuePaise: await documentDueInTx(tx, businessId, bill.apDocumentId),
          supplierOutstandingPaise: (await outstandingByPartyInTx(tx, businessId, 'AP')).get(bill.supplierId) ?? 0,
        };
      },
    });
    return res.response;
  }

  /**
   * Money from a customer, against their oldest bills first; any extra is kept as their advance. When it
   * came by a payment QR, that request is closed with it, so the same QR can never be recorded twice.
   */
  async receivePayment(actor: PostingActor, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(ReceiveCustomerPaymentSchema, rawBody);
    notInFuture(dto.date);
    return this.payment(actor, 'payment.received', dto, idempotencyKey, async (tx) => {
      const answer = dto.answerId ? await this.answerForMoneyInTx(tx, actor.businessId, dto.answerId, dto.customerId) : null;
      // What was paid by a QR is closed through that QR, whichever of the two was named.
      const requestId = answer?.paymentRequestId ?? dto.paymentRequestId;
      if (answer?.paymentRequestId && dto.mode !== 'UPI') throw invalid('Money that came by a UPI QR is received by UPI');
      const request = requestId ? await this.requests.lockForMoneyInTx(tx, actor.businessId, requestId, dto.customerId) : null;
      const { receipt } = await this.subledger.recordReceiptInTx(tx, actor, {
        customerId: dto.customerId,
        cashBankAccountId: await this.accountId(tx, actor.businessId, MODE_ACCOUNT[dto.mode]),
        amountPaise: dto.amountPaise,
        receiptDate: dto.date,
        allocations: [],
        allocationStrategy: 'OLDEST_FIRST',
        reference: dto.reference,
        memo: `Received by ${dto.mode}`,
      });
      if (request) await this.requests.arrivedInTx(tx, actor, request, receipt.id);
      else if (answer) await settleAnswerInTx(tx, this.audit, actor, answer, 'ARRIVED', receipt.id);
      const due = await outstandingByPartyInTx(tx, actor.businessId, 'AR');
      return { id: receipt.id, number: receipt.docNumber, outstandingPaise: due.get(dto.customerId) ?? 0 };
    });
  }

  /** Holds what a customer said while its money is recorded, so it is recorded once. */
  private async answerForMoneyInTx(tx: DbTransaction, businessId: string, answerId: string, customerId: string) {
    // The customer first, always, as everywhere else that settles an answer.
    await tx.select({ id: businessCustomers.id }).from(businessCustomers)
      .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId))).for('update');
    const [answer] = await tx.select().from(customerAnswers)
      .where(and(eq(customerAnswers.businessId, businessId), eq(customerAnswers.id, answerId))).for('update');
    if (!answer || answer.customerId !== customerId) throw notFound('This answer was not found for this customer');
    if (answer.kind === 'AMOUNT_WRONG') throw invalid('This customer did not say that they paid');
    if (answer.status === 'ARRIVED') throw conflict('This money is already recorded');
    if (answer.status === 'ALREADY_RECORDED') throw conflict('This was settled as already in the books');
    return answer;
  }

  /** Money to a supplier, against their oldest bills first; any extra goes to their next bill. */
  async paySupplier(actor: PostingActor, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(PaySupplierSchema, rawBody);
    notInFuture(dto.date);
    return this.payment(actor, 'payment.made', dto, idempotencyKey, async (tx) => {
      const { payment } = await this.subledger.recordSupplierPaymentInTx(tx, actor, {
        supplierId: dto.supplierId,
        cashBankAccountId: await this.accountId(tx, actor.businessId, MODE_ACCOUNT[dto.mode]),
        amountPaise: dto.amountPaise,
        paymentDate: dto.date,
        allocations: [],
        allocationStrategy: 'OLDEST_FIRST',
        reference: dto.reference,
        memo: `Paid by ${dto.mode}`,
      });
      const due = await outstandingByPartyInTx(tx, actor.businessId, 'AP');
      return { number: payment.docNumber, outstandingPaise: due.get(dto.supplierId) ?? 0 };
    });
  }

  // --- internals ---

  private async payment<T>(
    actor: PostingActor,
    op: string,
    body: unknown,
    idempotencyKey: string | undefined,
    handler: (tx: DbTransaction) => Promise<T>,
  ): Promise<T> {
    const res = await this.idempotency.execute({
      businessId: actor.businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op, body },
      responseStatus: HttpStatus.CREATED,
      handler,
    });
    return res.response;
  }

  private async priceInTx(
    tx: DbTransaction,
    businessId: string,
    dto: Pick<PurchaseQuoteDto, 'supplierId' | 'chargesGst' | 'pricesIncludeTax' | 'billDate' | 'billTotalPaise' | 'lines'>,
  ) {
    const [supplier] = await tx
      .select({ gstin: businessSuppliers.gstin })
      .from(businessSuppliers)
      .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, dto.supplierId)));
    if (!supplier) throw notFound('Supplier not found');
    const [business] = await tx.select({ gstin: businesses.gstin }).from(businesses).where(eq(businesses.id, businessId));

    const chargesGst = dto.chargesGst ?? Boolean(supplier.gstin);
    if (chargesGst && !supplier.gstin) {
      throw invalid("Add this supplier's GST number first. Without it the GST on their bill cannot be claimed");
    }
    const { taxMode } = resolveTaxMode({
      requested: chargesGst ? undefined : 'EXEMPT',
      sellerGstin: supplier.gstin,
      placeOfSupply: business?.gstin?.slice(0, 2),
    });

    const rows = await tx
      .select({
        variantId: productVariants.id,
        variantName: productVariants.name,
        productId: products.id,
        productName: products.name,
        hsnSac: products.hsnSac,
        unitCode: unitsOfMeasure.code,
      })
      .from(productVariants)
      .innerJoin(products, and(eq(products.businessId, productVariants.businessId), eq(products.id, productVariants.productId)))
      .innerJoin(unitsOfMeasure, and(eq(unitsOfMeasure.businessId, products.businessId), eq(unitsOfMeasure.id, products.baseUomId)))
      .where(and(eq(productVariants.businessId, businessId), inArray(productVariants.id, dto.lines.map((l) => l.variantId))));
    const byVariant = new Map(rows.map((r) => [r.variantId, r]));
    const rates = await this.catalog.effectiveTaxRatesInTx(tx, businessId, dto.billDate);

    const items = dto.lines.map((line) => {
      const row = byVariant.get(line.variantId);
      if (!row) throw notFound('Item not found');
      return { ...row, description: lineDescription(row.productName, row.variantName) };
    });
    const lines = dto.lines.map((line, i) => {
      const taxRatePercent = chargesGst ? (line.taxRatePercent ?? rates.get(items[i]!.productId) ?? '0.0000') : '0.0000';
      const amount = multiplyQtyByPaise(line.quantity, line.pricePaise);
      const tax = dto.pricesIncludeTax
        ? computeInclusiveLineTax({ netPaise: amount, taxRatePercent, taxMode })
        : computeLineTax({ grossPaise: amount, discountPaise: 0, taxRatePercent, taxMode });
      return {
        variantId: line.variantId,
        description: items[i]!.description,
        taxRatePercent,
        taxablePaise: tax.taxablePaise,
        taxPaise: tax.taxPaise,
        totalPaise: tax.lineTotalPaise,
      };
    });

    const subtotalPaise = lines.reduce((sum, l) => sum + l.taxablePaise, 0);
    const taxPaise = lines.reduce((sum, l) => sum + l.taxPaise, 0);
    const itemsTotalPaise = subtotalPaise + taxPaise;
    const gap = dto.billTotalPaise === undefined ? 0 : dto.billTotalPaise - itemsTotalPaise;
    const isRoundOff = Math.abs(gap) <= MAX_ROUND_OFF_PAISE;
    const quote: PurchaseQuote = {
      taxMode,
      chargesGst,
      subtotalPaise,
      taxPaise,
      ...splitGstPaise(taxPaise, taxMode),
      itemsTotalPaise,
      roundOffPaise: isRoundOff ? gap : 0,
      totalPaise: itemsTotalPaise + (isRoundOff ? gap : 0),
      differencePaise: isRoundOff ? 0 : gap,
      lines,
    };
    return { quote, items };
  }

  private receiptLines(lines: PurchaseQuoteDto['lines'], quote: PurchaseQuote) {
    return lines.map((line, i) => {
      const lineCostPaise = quote.lines[i]!.taxablePaise;
      return {
        variantId: line.variantId,
        poLineId: line.poLineId,
        quantity: line.quantity,
        unitCostPaise: Math.round(Number(unitCostDecimal(lineCostPaise, line.quantity))),
        lineCostPaise,
        batchCode: line.batchCode,
        expiryDate: line.expiryDate,
      };
    });
  }

  /** The item list shows the last price paid, before GST. Free goods do not change it. */
  private async rememberCostsInTx(tx: DbTransaction, businessId: string, lines: PurchaseQuoteDto['lines'], quote: PurchaseQuote) {
    for (const [i, line] of lines.entries()) {
      const cost = Math.round(Number(unitCostDecimal(quote.lines[i]!.taxablePaise, line.quantity)));
      if (cost <= 0) continue;
      await tx
        .update(productVariants)
        .set({ purchasePricePaise: paiseToBigint(cost) })
        .where(and(eq(productVariants.businessId, businessId), eq(productVariants.id, line.variantId)));
    }
  }

  private async checkReceiptMatchesInTx(
    tx: DbTransaction,
    businessId: string,
    grnId: string,
    lines: PurchaseQuoteDto['lines'],
  ) {
    await this.stock.lockVariantsInTx(tx, businessId, lines.map((l) => l.variantId));
    const received = await tx
      .select()
      .from(goodsReceiptLines)
      .where(and(eq(goodsReceiptLines.businessId, businessId), eq(goodsReceiptLines.grnId, grnId)));
    const left = new Map<string, string>();
    for (const r of received) {
      left.set(r.variantId, addDecimals(left.get(r.variantId) ?? '0', subDecimals(r.baseQty, r.returnedBaseQty)));
    }
    for (const line of lines) left.set(line.variantId, subDecimals(left.get(line.variantId) ?? '0', line.quantity));
    const wrong = [...left].filter(([, qty]) => compareDecimals(qty, '0') !== 0).map(([variantId]) => variantId);
    if (wrong.length > 0) {
      throw invalid('The items and quantities on the bill must match the goods that arrived', { variantIds: wrong });
    }
  }

  private async requireBillInTx(tx: DbTransaction, businessId: string, billId: string) {
    const [bill] = await tx
      .select()
      .from(supplierBills)
      .where(and(eq(supplierBills.businessId, businessId), eq(supplierBills.id, billId)));
    if (!bill) throw notFound('Supplier bill not found');
    return bill;
  }

  private async detailInTx(tx: DbTransaction, businessId: string, billId: string) {
    const bill = await this.requireBillInTx(tx, businessId, billId);
    const [supplier] = await tx
      .select({ name: businessSuppliers.displayName, gstin: businessSuppliers.gstin, phone: businessSuppliers.phone })
      .from(businessSuppliers)
      .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, bill.supplierId)));
    const lines = await tx
      .select()
      .from(supplierBillLines)
      .where(and(eq(supplierBillLines.businessId, businessId), eq(supplierBillLines.billId, billId)))
      .orderBy(asc(supplierBillLines.lineNo));
    const returns = await tx
      .select()
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.businessId, businessId), eq(purchaseReturns.billId, billId)))
      .orderBy(asc(purchaseReturns.createdAt));
    const settled = await tx.execute(sql`
      SELECT d.doc_type, d.doc_number, d.doc_date::text AS doc_date, SUM(a.amount_paise) AS amount_paise
      FROM subledger_allocations a
      JOIN subledger_documents d ON d.business_id = a.business_id AND d.id = a.source_doc_id
      WHERE a.business_id = ${businessId} AND a.target_doc_id = ${bill.apDocumentId}
      GROUP BY d.id, d.doc_type, d.doc_number, d.doc_date, d.created_at
      HAVING SUM(a.amount_paise) > 0 -- A cancelled payment adds up to nothing.
      ORDER BY d.doc_date, d.created_at
    `);
    const taxPaise = bigintToPaise(bill.cgstPaise + bill.sgstPaise + bill.igstPaise);
    const itemsTaxable = lines.reduce((sum, l) => sum + l.taxablePaise, 0n);
    return {
      id: bill.id,
      billNumber: bill.billNumber,
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      supplier: { id: bill.supplierId, displayName: supplier!.name, gstin: supplier!.gstin, phone: supplier!.phone },
      billDate: bill.billDate,
      dueDate: bill.dueDate,
      taxMode: bill.taxMode,
      subtotalPaise: bigintToPaise(lines.length > 0 ? itemsTaxable : bill.subtotalPaise),
      roundOffPaise: lines.length > 0 ? bigintToPaise(bill.subtotalPaise - itemsTaxable) : 0,
      taxPaise,
      cgstPaise: bigintToPaise(bill.cgstPaise),
      sgstPaise: bigintToPaise(bill.sgstPaise),
      igstPaise: bigintToPaise(bill.igstPaise),
      totalPaise: bigintToPaise(bill.totalPaise),
      duePaise: await documentDueInTx(tx, businessId, bill.apDocumentId),
      notes: bill.notes,
      lines: lines.map((l) => ({
        id: l.id,
        variantId: l.variantId,
        description: l.description,
        hsnSac: l.hsnSac,
        unitCode: l.unitCode,
        quantity: l.quantity,
        returnedQty: l.returnedQty,
        pricePaise: bigintToPaise(l.pricePaise),
        priceIncludesTax: l.priceIncludesTax,
        taxRatePercent: l.taxRatePercent,
        taxablePaise: bigintToPaise(l.taxablePaise),
        taxPaise: bigintToPaise(l.taxPaise),
        totalPaise: bigintToPaise(l.totalPaise),
      })),
      settlements: (settled.rows as Array<{ doc_type: string; doc_number: string; doc_date: string; amount_paise: string }>).map(
        (s) => ({ type: s.doc_type, number: s.doc_number, date: s.doc_date, amountPaise: Number(s.amount_paise) }),
      ),
      returns: returns.map((r) => ({
        id: r.id,
        debitNoteNumber: r.debitNoteNumber,
        returnDate: r.returnDate,
        reason: r.reason,
        totalPaise: bigintToPaise(r.totalPaise),
      })),
    };
  }

  private async accountId(tx: DbTransaction, businessId: string, code: string): Promise<string> {
    return (await this.accounts.getByCodeInTx(tx, businessId, code)).id;
  }
}
