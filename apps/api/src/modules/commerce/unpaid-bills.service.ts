import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { BillPaperSchema, customerNumberText, showPhone, type BillPaper } from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businessCustomers, businesses } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { drawBill, type BillData } from './bill-pdf';
import { BillService } from './bill.service';
import { notFound } from './commerce-errors';
import { PaymentRequestsService } from './payment-requests.service';
import { MUTED, formatDate, formatMoney, startPdf, type PrintedQr, type Seller } from './pdf-layout';

export interface UnpaidLine {
  /** Null for a due that has no bill, such as a starting balance. */
  saleId: string | null;
  title: string;
  date: string;
  totalPaise: number;
  /** Paid or returned. */
  settledPaise: number;
  duePaise: number;
}
export interface UnpaidBills {
  lines: UnpaidLine[];
  /** Paid ahead and not yet set against a bill. */
  aheadPaise: number;
  /** Exactly what the customer owes. */
  duePaise: number;
}

/** More full bills than this would be too large to send. The first page still lists every one. */
const MAX_FULL_BILLS = 40;

export async function unpaidBillsInTx(tx: DbTransaction, businessId: string, customerId: string): Promise<UnpaidBills> {
  const res = await tx.execute(sql`
    SELECT * FROM (
      SELECT d.doc_type = 'INVOICE' AS is_due, s.id AS sale_id, s.invoice_number, d.doc_number, d.doc_date::text AS date, d.created_at,
        j.source_type, COALESCE(s.total_paise, d.total_paise) AS total,
        d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a WHERE a.business_id = d.business_id
          AND d.id = CASE WHEN d.doc_type = 'INVOICE' THEN a.target_doc_id ELSE a.source_doc_id END), 0) AS open
      FROM subledger_documents d
      JOIN journal_entries j ON j.business_id = d.business_id AND j.id = d.journal_entry_id
      LEFT JOIN sales s ON s.business_id = d.business_id AND s.ar_document_id = d.id
      WHERE d.business_id = ${businessId} AND d.ledger_type = 'AR' AND d.party_id = ${customerId}
        AND d.doc_type NOT IN ('RECEIPT', 'REFUND', 'CANCELLATION')
    ) docs WHERE open <> 0
    ORDER BY date, created_at
  `);
  const unpaid: UnpaidBills = { lines: [], aheadPaise: 0, duePaise: 0 };
  for (const r of res.rows as Array<{ is_due: boolean; sale_id: string | null; invoice_number: string | null; doc_number: string; date: string; source_type: string; total: string; open: string }>) {
    const open = Number(r.open);
    if (!r.is_due) {
      unpaid.aheadPaise += open;
      continue;
    }
    unpaid.lines.push({
      saleId: r.sale_id,
      title: r.sale_id ? `Bill ${r.invoice_number}` : r.source_type === 'OPENING_BALANCE' ? 'Starting balance' : `Amount added ${r.doc_number}`,
      date: r.date, totalPaise: Number(r.total), settledPaise: Number(r.total) - open, duePaise: open,
    });
  }
  unpaid.duePaise = unpaid.lines.reduce((sum, l) => sum + l.duePaise, 0) - unpaid.aheadPaise;
  return unpaid;
}

/** The same until a bill is added, paid or returned. */
export const unpaidHash = ({ lines, aheadPaise }: UnpaidBills): string =>
  crypto.createHash('sha256').update(JSON.stringify([lines.map((l) => [l.saleId ?? l.title, l.duePaise]), aheadPaise])).digest('hex');

/** One file with everything a customer still has to pay: a page that adds it up, then each bill. */
@Injectable()
export class UnpaidBillsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(BillService) private readonly bills: BillService,
    @Inject(PaymentRequestsService) private readonly payments: PaymentRequestsService,
  ) {}

  async render(businessId: string, customerId: string, rawPaper?: string) {
    const paper = parseWithZod(BillPaperSchema, rawPaper ?? 'A4');
    return this.db.withTenant(businessId, async (tx) => this.renderInTx(tx, businessId, customerId, await unpaidBillsInTx(tx, businessId, customerId), paper));
  }

  async renderInTx(tx: DbTransaction, businessId: string, customerId: string, unpaid: UnpaidBills, paper: BillPaper = 'A4') {
    const [found] = await tx
      .select({ customer: businessCustomers, shop: businesses })
      .from(businessCustomers)
      .innerJoin(businesses, eq(businesses.id, businessCustomers.businessId))
      .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, customerId)));
    if (!found) throw notFound('Customer not found');
    const { customer, shop } = found;
    const number = customerNumberText(customer.customerNumber);
    const full: BillData[] = [];
    for (const { saleId } of unpaid.lines.filter((l) => l.saleId).slice(-MAX_FULL_BILLS)) {
      full.push(await this.bills.loadSaleBillInTx(tx, businessId, saleId!, false));
    }
    const qr = shop.billTrialCopy
      ? null
      : await this.payments.printedQrInTx(tx, businessId, { of: customerId, reference: number, amountPaise: unpaid.duePaise });
    return {
      pdf: await renderUnpaidPdf({
        seller: { name: shop.displayName, legalName: shop.legalName, address: shop.address, phone: shop.phone, gstin: shop.gstin },
        customer: { name: customer.displayName, number, phone: customer.phone }, unpaid, bills: full, qr, trialCopy: shop.billTrialCopy, paper,
      }),
      fileName: `${`Unpaid-bills-${number}-${customer.displayName}`.replace(/[^A-Za-z0-9-]+/g, '-').replace(/-+$/, '')}-${getCurrentIstDateString()}.pdf`,
    };
  }
}

export function renderUnpaidPdf(d: {
  seller: Seller;
  customer: { name: string; number: string; phone: string | null };
  unpaid: UnpaidBills;
  bills: BillData[];
  qr: PrintedQr | null;
  trialCopy: boolean;
  paper: BillPaper;
}): Promise<Buffer> {
  const { customer, unpaid, bills } = d;
  const pdf = startPdf({ title: `${d.seller.name} unpaid bills for ${customer.name}`, paper: d.paper, footer: `Unpaid bills for ${customer.name}`, trialCopy: d.trialCopy });
  const { at, margin, width, size, rule, block, newPageIfNeeded, newPage, table, heading, payByQr, finish } = pdf;
  heading(d.seller, 'UNPAID BILLS');

  const half = width / 2;
  let left = block('Customer', margin, at.y, half - 8, { colour: MUTED });
  left = block(customer.name, margin, left, half - 8, { bold: true });
  left = block(customer.number, margin, left, half - 8);
  if (customer.phone) left = block(`Phone: ${showPhone(customer.phone)}`, margin, left, half - 8);
  const right = block(`Made on ${formatDate(getCurrentIstDateString())}`, margin + half, at.y, half, { align: 'right' });
  at.y = Math.max(left, right) + 6;
  rule();

  table(
    [
      { title: 'Date', width: 0.14 },
      { title: 'What', width: 0.35 },
      { title: 'Total ₹', width: 0.17, align: 'right' },
      { title: 'Paid or returned ₹', width: 0.17, align: 'right' },
      { title: 'Still due ₹', width: 0.17, align: 'right' },
    ],
    [
      ...unpaid.lines.map((l) => [formatDate(l.date), l.title, formatMoney(l.totalPaise), l.settledPaise ? formatMoney(l.settledPaise) : '', formatMoney(l.duePaise)]),
      ...(unpaid.aheadPaise ? [['', 'Paid ahead', '', formatMoney(unpaid.aheadPaise), `-${formatMoney(unpaid.aheadPaise)}`]] : []),
    ],
  );
  newPageIfNeeded(size * 3);
  block('Total to pay', margin, at.y + 4, width * 0.6, { bold: true, points: size * 1.25 });
  at.y = block(`₹${formatMoney(Math.max(0, unpaid.duePaise))}`, margin + width * 0.6, at.y + 4, width * 0.4, { bold: true, points: size * 1.25, align: 'right' });
  const inFull = unpaid.lines.filter((l) => l.saleId).length;
  if (inFull > bills.length) at.y = block(`The newest ${bills.length} bills follow in full. Ask the shop for the others.`, margin, at.y + 4, width, { colour: MUTED });
  if (d.qr) payByQr(d.qr);

  for (const bill of bills) {
    newPage();
    drawBill(pdf, bill);
  }
  return finish();
}
