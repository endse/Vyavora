import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { BillPaperSchema, customerNumberText, type BillPaper } from '@vyavora/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businessCustomers, businesses, saleLines, sales, saleTenders, unitsOfMeasure } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { renderBillPdf, type BillData } from './bill-pdf';
import { documentDueInTx, outstandingByPartyInTx } from './counterparties.service';
import { PaymentRequestsService } from './payment-requests.service';

const TENDER_LABELS: Record<string, string> = {
  CASH: 'Paid in cash',
  BANK: 'Paid by bank transfer',
  UPI: 'Paid by UPI',
  CARD: 'Paid by card',
  CREDIT: 'On credit',
  STORE_CREDIT: 'From store credit',
};

/** The one bill both apps show, print and share. */
@Injectable()
export class BillService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PaymentRequestsService) private readonly payments: PaymentRequestsService,
  ) {}

  /** For what is still due on the bill. A trial copy is not a real bill, so nobody should pay by it. */
  private async qrInTx(tx: DbTransaction, sale: typeof sales.$inferSelect, customerNumber: number | null) {
    if (!sale.customerId || !sale.arDocumentId || customerNumber === null) return null;
    const { businessId, customerId, arDocumentId } = sale;
    const billDue = await documentDueInTx(tx, businessId, arDocumentId);
    const owed = (await outstandingByPartyInTx(tx, businessId, 'AR')).get(customerId) ?? 0;
    return this.payments.printedQrInTx(tx, businessId, {
      of: sale.id, reference: `${customerNumberText(customerNumber)} ${sale.invoiceNumber}`, amountPaise: Math.min(billDue, owed),
    });
  }

  async renderSaleBill(businessId: string, saleId: string, rawPaper?: string) {
    const paper = parseWithZod(BillPaperSchema, rawPaper ?? 'A4');
    return this.db.withTenant(businessId, (tx) => this.renderInTx(tx, businessId, saleId, paper));
  }

  async renderInTx(tx: DbTransaction, businessId: string, saleId: string, paper: BillPaper = 'A4') {
    const bill = await this.loadSaleBillInTx(tx, businessId, saleId, true);
    return {
      pdf: await renderBillPdf(bill, paper),
      fileName: `${bill.trialCopy ? 'Trial-copy-' : ''}${bill.invoiceNumber.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`,
    };
  }

  async loadSaleBillInTx(tx: DbTransaction, businessId: string, saleId: string, withQr: boolean): Promise<BillData> {
    const [found] = await tx
      .select({ sale: sales, business: businesses, customerPhone: businessCustomers.phone, customerNumber: businessCustomers.customerNumber })
      .from(sales)
      .innerJoin(businesses, eq(businesses.id, sales.businessId))
      .leftJoin(
        businessCustomers,
        and(eq(businessCustomers.businessId, sales.businessId), eq(businessCustomers.id, sales.customerId)),
      )
      .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)));
    if (!found) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
    const { sale, business, customerPhone, customerNumber } = found;

    const lines = await tx
      .select({ line: saleLines, unit: unitsOfMeasure.code })
      .from(saleLines)
      .innerJoin(
        unitsOfMeasure,
        and(eq(unitsOfMeasure.businessId, saleLines.businessId), eq(unitsOfMeasure.id, saleLines.uomId)),
      )
      .where(and(eq(saleLines.businessId, businessId), eq(saleLines.saleId, saleId)))
      .orderBy(asc(saleLines.lineNo), asc(saleLines.id));
    const tenders = await tx
      .select()
      .from(saleTenders)
      .where(and(eq(saleTenders.businessId, businessId), eq(saleTenders.saleId, saleId)))
      .orderBy(asc(saleTenders.tenderType), asc(saleTenders.id));

    return {
      trialCopy: business.billTrialCopy,
      seller: {
        name: business.displayName,
        legalName: business.legalName,
        address: business.address,
        phone: business.phone,
        // As it was on the day of the sale.
        gstin: sale.sellerGstin,
      },
      buyer: { name: sale.buyerName, address: sale.buyerAddress, phone: customerPhone, gstin: sale.buyerGstin },
      invoiceNumber: sale.invoiceNumber,
      saleDate: sale.saleDate,
      dueDate: sale.creditPaise > 0n ? sale.dueDate : null,
      placeOfSupply: sale.placeOfSupply,
      lines: lines.map(({ line, unit }) => ({
        description: line.description ?? 'Item',
        hsnSac: line.hsnSac,
        quantity: line.quantity,
        unit,
        unitPricePaise: bigintToPaise(line.unitPricePaise),
        priceIncludesTax: line.priceIncludesTax,
        discountPaise: bigintToPaise(line.discountPaise),
        taxablePaise: bigintToPaise(line.taxablePaise),
        taxRatePercent: line.taxRatePercent,
        cgstPaise: bigintToPaise(line.cgstPaise),
        sgstPaise: bigintToPaise(line.sgstPaise),
        igstPaise: bigintToPaise(line.igstPaise),
        totalPaise: bigintToPaise(line.lineTotalPaise),
      })),
      taxablePaise: bigintToPaise(sale.subtotalPaise),
      cgstPaise: bigintToPaise(sale.cgstPaise),
      sgstPaise: bigintToPaise(sale.sgstPaise),
      igstPaise: bigintToPaise(sale.igstPaise),
      totalPaise: bigintToPaise(sale.totalPaise),
      payments: tenders.map((t) => ({
        label: TENDER_LABELS[t.tenderType] ?? t.tenderType,
        amountPaise: bigintToPaise(t.amountPaise),
      })),
      qr: business.billTrialCopy || !withQr ? null : await this.qrInTx(tx, sale, customerNumber),
    };
  }
}
