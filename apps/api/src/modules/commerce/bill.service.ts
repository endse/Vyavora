import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { BillPaperSchema } from '@vyavora/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise } from '../../common/money';
import { DatabaseService } from '../../database/database.service';
import { businessCustomers, businesses, saleLines, sales, saleTenders, unitsOfMeasure } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { renderBillPdf, type BillData } from './bill-pdf';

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
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async renderSaleBill(businessId: string, saleId: string, rawPaper?: string) {
    const paper = parseWithZod(BillPaperSchema, rawPaper ?? 'A4');
    const bill = await this.loadSaleBill(businessId, saleId);
    return {
      pdf: await renderBillPdf(bill, paper),
      fileName: `${bill.trialCopy ? 'Trial-copy-' : ''}${bill.invoiceNumber.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`,
    };
  }

  private loadSaleBill(businessId: string, saleId: string): Promise<BillData> {
    return this.db.withTenant(businessId, async (tx) => {
      const [found] = await tx
        .select({ sale: sales, business: businesses, customerPhone: businessCustomers.phone })
        .from(sales)
        .innerJoin(businesses, eq(businesses.id, sales.businessId))
        .leftJoin(
          businessCustomers,
          and(eq(businessCustomers.businessId, sales.businessId), eq(businessCustomers.id, sales.customerId)),
        )
        .where(and(eq(sales.businessId, businessId), eq(sales.id, saleId)));
      if (!found) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Sale not found');
      const { sale, business, customerPhone } = found;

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
      };
    });
  }
}
