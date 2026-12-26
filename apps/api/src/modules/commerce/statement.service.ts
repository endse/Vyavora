import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { BillPaperSchema, StatementQuerySchema, customerNumberText, showPhone, type BillPaper, type Statement, type StatementLine } from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { businessCustomers, businesses, businessSuppliers } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { customerEntries } from './customer-history.service';
import { outstandingByPartyInTx } from './counterparties.service';
import { PaymentRequestsService } from './payment-requests.service';
import { MUTED, formatDate, formatMoney, startPdf, type PrintedQr, type Seller } from './pdf-layout';

type Who = Statement['who'];
interface Entry {
  type: string;
  date: string;
  number: string;
  amount: string;
  due: string;
}

/** Everything between the shop and one supplier. A bill adds to what the shop owes, a payment takes off. */
const supplierEntries = (businessId: string, supplierId: string) => sql`
  SELECT d.id,
    CASE WHEN first.source_type = 'OPENING_BALANCE'
      THEN CASE WHEN first.id = j.id THEN 'OPENING' ELSE 'OPENING_CANCELLED' END
    ELSE CASE d.doc_type WHEN 'BILL' THEN 'PURCHASE' WHEN 'PAYMENT' THEN 'PAID' WHEN 'CANCELLATION' THEN 'PAYMENT_CANCELLED'
      ELSE 'PURCHASE_RETURN' END END AS type,
    d.doc_date AS date,
    d.created_at + CASE WHEN first.source_type = 'OPENING_BALANCE' AND first.id = j.id
      THEN interval '1 microsecond' ELSE interval '0' END AS created_at,
    d.doc_number AS number, d.total_paise AS amount,
    CASE WHEN d.doc_type IN ('BILL', 'CANCELLATION') THEN d.total_paise ELSE -d.total_paise END AS due
  FROM subledger_documents d
  JOIN journal_entries j ON j.business_id = d.business_id AND j.id = d.journal_entry_id
  JOIN journal_entries first ON first.business_id = j.business_id AND first.id = COALESCE(j.reversal_of_entry_id, j.id)
  WHERE d.business_id = ${businessId} AND d.ledger_type = 'AP' AND d.party_id = ${supplierId}
`;

/** Written for the customer or supplier who will read it. */
const TITLES: Record<string, string> = {
  BILL: 'Bill', RETURN: 'Return', PAYMENT: 'Payment received', REFUND: 'Money given back', INVOICE: 'Amount added',
  INVOICE_CANCELLED: 'Amount cancelled', PAYMENT_CANCELLED: 'Payment cancelled', OPENING: 'Starting balance',
  OPENING_CANCELLED: 'Starting balance removed', PURCHASE: 'Bill', PAID: 'Payment made', PURCHASE_RETURN: 'Return or credit',
};

function toLine(entry: Entry, balancePaise: number): StatementLine {
  const due = Number(entry.due);
  const amount = Number(entry.amount);
  const line = { date: entry.date, title: TITLES[entry.type] ?? entry.type, note: entry.number, balancePaise };
  // Both sides are shown for a bill paid on the spot and a return paid back, so neither disappears.
  if (entry.type === 'BILL') return { ...line, addedPaise: amount, takenPaise: amount - due };
  if (entry.type === 'RETURN') return { ...line, addedPaise: amount + due, takenPaise: amount };
  return { ...line, addedPaise: Math.max(due, 0), takenPaise: Math.max(-due, 0) };
}

/** What passed between the shop and one customer or supplier, for any dates. */
@Injectable()
export class StatementService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PaymentRequestsService) private readonly payments: PaymentRequestsService,
  ) {}

  async read(businessId: string, who: Who, partyId: string, rawQuery: unknown): Promise<Statement> {
    const { from, to } = parseWithZod(StatementQuerySchema, rawQuery);
    return this.db.withTenant(businessId, async (tx) => {
      const isCustomer = who === 'CUSTOMER';
      const [party] = isCustomer
        ? await tx
            .select({ name: businessCustomers.displayName, phone: businessCustomers.phone, number: businessCustomers.customerNumber })
            .from(businessCustomers)
            .where(and(eq(businessCustomers.businessId, businessId), eq(businessCustomers.id, partyId)))
        : await tx
            .select({ name: businessSuppliers.displayName, phone: businessSuppliers.phone, number: sql<null>`NULL` })
            .from(businessSuppliers)
            .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, partyId)));
      if (!party) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, `${isCustomer ? 'Customer' : 'Supplier'} not found`);

      const res = await tx.execute(sql`
        WITH entries AS (${isCustomer ? customerEntries(businessId, partyId) : supplierEntries(businessId, partyId)})
        SELECT type, date::text AS date, number, amount::text AS amount, due::text AS due
        FROM entries WHERE date <= ${to}::date
        ORDER BY entries.date, created_at, id
      `);
      let balance = 0;
      let openingPaise = 0;
      const lines: StatementLine[] = [];
      for (const entry of res.rows as unknown as Entry[]) {
        balance += Number(entry.due);
        if (entry.date < from) openingPaise = balance;
        else lines.push(toLine(entry, balance));
      }
      return {
        who, partyId, name: party.name, customerNumber: party.number, phone: party.phone, from, to, openingPaise, lines, closingPaise: balance,
      };
    });
  }

  async render(businessId: string, who: Who, partyId: string, rawQuery: unknown) {
    const { paper: rawPaper, ...dates } = rawQuery as Record<string, unknown>;
    const paper = parseWithZod(BillPaperSchema, rawPaper ?? 'A4');
    const statement = await this.read(businessId, who, partyId, dates);
    const { shop, qr } = await this.db.withTenant(businessId, async (tx) => {
      const [row] = await tx.select().from(businesses).where(eq(businesses.id, businessId));
      // Only when the statement ends on what they owe now: an older one would ask for the wrong amount.
      const asks = who === 'CUSTOMER' && !row!.billTrialCopy
        && (await outstandingByPartyInTx(tx, businessId, 'AR')).get(partyId) === statement.closingPaise;
      return {
        shop: row,
        qr: asks
          ? await this.payments.printedQrInTx(tx, businessId, {
              of: partyId, reference: customerNumberText(statement.customerNumber!), amountPaise: statement.closingPaise,
            })
          : null,
      };
    });
    const name = statement.customerNumber === null ? statement.name : `${customerNumberText(statement.customerNumber)}-${statement.name}`;
    return {
      pdf: await renderStatementPdf(
        statement,
        { name: shop!.displayName, legalName: shop!.legalName, address: shop!.address, phone: shop!.phone, gstin: shop!.gstin },
        paper,
        shop!.billTrialCopy,
        qr,
      ),
      fileName: `${`Statement-${name}`.replace(/[^A-Za-z0-9-]+/g, '-').replace(/-+$/, '')}-${statement.to}.pdf`,
    };
  }
}

export function renderStatementPdf(statement: Statement, shop: Seller, paper: BillPaper, trialCopy: boolean, qr: PrintedQr | null = null): Promise<Buffer> {
  const isCustomer = statement.who === 'CUSTOMER';
  const { at, margin, width, size, rule, block, newPageIfNeeded, table, heading, payByQr, finish } = startPdf({
    title: `${shop.name} statement for ${statement.name}`, paper, footer: `Statement for ${statement.name}`, trialCopy,
  });
  heading(shop, 'STATEMENT');

  const half = width / 2;
  let left = block(isCustomer ? 'Customer' : 'Supplier', margin, at.y, half - 8, { colour: MUTED });
  left = block(statement.name, margin, left, half - 8, { bold: true });
  if (statement.customerNumber !== null) left = block(customerNumberText(statement.customerNumber), margin, left, half - 8);
  if (statement.phone) left = block(`Phone: ${showPhone(statement.phone)}`, margin, left, half - 8);
  const right = block(`From ${formatDate(statement.from)} to ${formatDate(statement.to)}`, margin + half, at.y, half, { align: 'right' });
  at.y = Math.max(left, right) + 6;
  rule();

  const signed = (paise: number) => (paise < 0 ? `${formatMoney(-paise)} ahead` : formatMoney(paise));
  table(
    [
      { title: 'Date', width: 0.14 },
      { title: 'What', width: 0.37 },
      { title: isCustomer ? 'Billed ₹' : 'Bought ₹', width: 0.16, align: 'right' },
      { title: 'Paid ₹', width: 0.16, align: 'right' },
      { title: 'Due ₹', width: 0.17, align: 'right' },
    ],
    [
      [formatDate(statement.from), 'Due before this date', '', '', signed(statement.openingPaise)],
      ...statement.lines.map((l) => [
        formatDate(l.date),
        l.note ? `${l.title}  ${l.note}` : l.title,
        l.addedPaise ? formatMoney(l.addedPaise) : '',
        l.takenPaise ? formatMoney(l.takenPaise) : '',
        signed(l.balancePaise),
      ]),
    ],
  );

  newPageIfNeeded(size * 3);
  const closing = statement.closingPaise;
  const words = closing < 0 ? 'Paid ahead' : isCustomer ? 'Total to pay' : 'Total we owe you';
  block(`${words} on ${formatDate(statement.to)}`, margin, at.y + 4, width * 0.6, { bold: true, points: size * 1.25 });
  at.y = block(`₹${formatMoney(Math.abs(closing))}`, margin + width * 0.6, at.y + 4, width * 0.4, {
    bold: true, points: size * 1.25, align: 'right',
  });
  if (qr) payByQr(qr);
  return finish();
}
