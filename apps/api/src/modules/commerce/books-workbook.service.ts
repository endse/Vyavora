import { Inject, Injectable } from '@nestjs/common';
import { DUE_AGES, DUE_AGE_LABELS, balanceLines, gstRateLabel, profitLines, type GstAmounts, type GstSide } from '@vyavora/contracts';
import { eq } from 'drizzle-orm';
import writeExcelFile, { type Cell, type SheetData } from 'write-excel-file/node';
import { DatabaseService } from '../../database/database.service';
import { businesses } from '../../database/schema';
import { ReportsService } from '../accounting/reports.service';
import { notFound } from './commerce-errors';
import { ExpensesService } from './expenses.service';
import { MoneyService } from './money.service';
import { ShopReportsService } from './shop-reports.service';

/** How a column shows its values. Money arrives in paise and is written in rupees. */
type Kind = 'text' | 'date' | 'money' | 'number';
interface Column {
  title: string;
  kind: Kind;
  width: number;
  /** Add the column up in the last row. */
  total?: boolean;
}
type Value = string | number | null;

const text = (title: string, width = 18): Column => ({ title, kind: 'text', width });
const date = (title = 'Date'): Column => ({ title, kind: 'date', width: 12 });
const money = (title: string, total = true): Column => ({ title, kind: 'money', width: 15, total });
const FORMATS: Record<Kind, string | undefined> = { text: undefined, date: 'dd-mm-yyyy', money: '#,##0.00', number: '#,##0.###' };

const letter = (index: number) => String.fromCharCode(65 + index);

function cell(kind: Kind, value: Value): Cell {
  if (value === null || value === '') return null;
  if (kind === 'text') return { value: String(value), type: String };
  if (kind === 'date') return { value: new Date(`${value}T00:00:00Z`), type: Date, format: FORMATS.date };
  return { value: kind === 'money' ? Number(value) / 100 : Number(value), type: Number, format: FORMATS[kind], align: 'right' };
}

/** A titled table with its totals. The totals are formulas that already hold their result. */
function table(heading: string, columns: Column[], rows: Value[][], firstRow = 1): SheetData {
  const [top, last] = [firstRow + 2, firstRow + 1 + rows.length];
  const totals = columns.map((column, i): Cell => {
    if (i === 0) return { value: 'Total', fontWeight: 'bold', topBorderStyle: 'thin' };
    if (!column.total) return { value: '', topBorderStyle: 'thin' };
    return {
      value: rows.reduce((sum, row) => sum + Number(row[i] ?? 0), 0) / 100,
      formula: `=SUM(${letter(i)}${top}:${letter(i)}${last})`,
      type: Number, format: FORMATS.money, align: 'right', fontWeight: 'bold', topBorderStyle: 'thin',
    };
  });
  return [
    [{ value: heading, fontWeight: 'bold', fontSize: 13 }],
    columns.map((c): Cell => ({
      value: c.title, fontWeight: 'bold', backgroundColor: '#E8EEF5', align: c.kind === 'money' || c.kind === 'number' ? 'right' : 'left', wrap: true,
    })),
    ...rows.map((row) => columns.map((c, i) => cell(c.kind, row[i] ?? null))),
    ...(rows.length && columns.some((c) => c.total) ? [totals] : []),
  ];
}

const amounts = (a: GstAmounts) => [a.taxablePaise, a.cgstPaise, a.sgstPaise, a.igstPaise];
const GST_COLUMNS = [money('Taxable'), money('CGST'), money('SGST'), money('IGST')];
const yearFirst = (iso: string) => iso.split('-').reverse().join('-');

/** One Excel file with the shop's books for a period, for the owner's accountant. */
@Injectable()
export class BooksWorkbookService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(ShopReportsService) private readonly shop: ShopReportsService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(MoneyService) private readonly money: MoneyService,
  ) {}

  async build(businessId: string, from: string, to: string): Promise<{ fileName: string; content: Buffer }> {
    const business = await this.db.withTenant(businessId, async (tx) =>
      (await tx.select().from(businesses).where(eq(businesses.id, businessId)))[0]);
    if (!business) throw notFound('Shop not found');
    const [sales, purchases, gst, trial, profit, balance, customers, suppliers, stock, spent, book] = await Promise.all([
      this.reports.getGstRegister(businessId, 'SALES', from, to),
      this.reports.getGstRegister(businessId, 'PURCHASE', from, to),
      this.shop.gst(businessId, from, to),
      this.reports.getTrialBalanceExact(businessId, to),
      this.reports.getProfitLoss(businessId, from, to),
      this.reports.getBalanceSheet(businessId, to),
      this.shop.dues(businessId, 'CUSTOMERS', to),
      this.shop.dues(businessId, 'SUPPLIERS', to),
      this.shop.stock(businessId),
      this.expenses.listShopExpenses(businessId, from, to),
      this.money.book(businessId, from, to),
    ]);
    const period = `${yearFirst(from)} to ${yearFirst(to)}`;
    const upTo = `on ${yearFirst(to)}`;

    const register = (r: typeof sales): Value[][] =>
      r.entries.map((e) => [
        e.entryDate, e.docNumber, ...(r === purchases ? [e.supplierInvoiceNumber] : []),
        e.partyName ?? (r === sales ? 'Walk-in customer' : null), e.partyGstin,
        `${SOURCES[e.sourceType] ?? 'Other'}${e.isReversal ? ' cancelled' : ''}`, ...amounts(e), e.totalPaise,
      ]);
    // Tax entered without a bill still belongs in the total, so the sheet agrees with the books.
    const unlisted = (r: typeof sales, columns: number): Value[][] => {
      if (r.unlistedTaxPaise === 0) return [];
      const taxes = (['cgstPaise', 'sgstPaise', 'igstPaise'] as const).map((key) => r.ledger[key] - r.totals[key]);
      return [[to, 'Entered without a bill', ...Array<null>(columns - 2).fill(null), 0, ...taxes, r.unlistedTaxPaise]];
    };
    const byRate = (side: GstSide): Value[][] =>
      side.byRate.map((r) => [gstRateLabel(r.ratePercent), r.registered ? 'Yes' : 'No', ...amounts(r)]);
    const byHsn = (side: GstSide): Value[][] =>
      side.byHsn.map((r) => [r.hsn, r.name, r.unitCode, r.quantity, gstRateLabel(r.ratePercent), ...amounts(r)]);
    const dues = (r: typeof customers): Value[][] => [
      ...r.parties.map((p) => [p.name, p.phone, p.duePaise, ...DUE_AGES.map((age) => p.ages[age])]),
      ...r.ahead.map((p) => [`${p.name} (paid ahead)`, null, -p.aheadPaise, ...DUE_AGES.map(() => 0)]),
    ];
    const rateColumns = (who: string) => [text('Rate', 22), text(`${who} has GST number`, 16), ...GST_COLUMNS];
    const hsnColumns = [text('HSN', 12), text('Item', 28), text('Unit', 8), { title: 'Quantity', kind: 'number' as const, width: 12 }, text('Rate', 20), ...GST_COLUMNS];
    const dueColumns = [text('Name', 28), text('Phone', 16), money('Due'), ...DUE_AGES.map((age) => money(DUE_AGE_LABELS[age]))];
    const statement = (heading: string, lines: Array<{ label: string; paise: number; isTotal?: boolean }>): SheetData => [
      [{ value: heading, fontWeight: 'bold', fontSize: 13 }],
      ...lines.map((l) => {
        const weight = l.isTotal ? ({ fontWeight: 'bold', topBorderStyle: 'thin' } as const) : {};
        return [{ value: l.label, ...weight }, { value: l.paise / 100, type: Number, format: FORMATS.money, align: 'right' as const, ...weight }];
      }),
    ];
    const { has, from: cameFrom } = balanceLines(balance);

    const sheet = (name: string, columns: Column[], ...tables: Array<[string, Value[][], Column[]?]>) => {
      const data: SheetData = [];
      for (const [heading, rows, own] of tables) {
        if (data.length) data.push([]);
        data.push(...table(heading, own ?? columns, rows, data.length + 1));
      }
      return { sheet: name, data, columns: columns.map(({ width }) => ({ width })), orientation: 'landscape' as const, ...(tables.length === 1 ? { stickyRowsCount: 2 } : {}) };
    };
    const plain = (name: string, data: SheetData) => ({ sheet: name, data, columns: [{ width: 34 }, { width: 18 }] });

    const partyColumns = (who: string) => [text(who, 26), text('GST number', 18), text('Type', 18)];
    const sheets = [
      plain('Summary', [
        [{ value: business.displayName, fontWeight: 'bold', fontSize: 14 }],
        [{ value: business.gstin ? `GST number ${business.gstin}` : 'No GST number' }],
        [{ value: `Books for ${period}` }],
        ...(business.billTrialCopy ? [[{ value: 'Trial copy', fontWeight: 'bold' as const, textColor: '#B00020' }]] : []),
        [],
        ...statement('In short', [
          { label: 'GST on sales, returns taken off', paise: sales.ledgerTaxPaise },
          { label: 'GST paid on purchases and expenses', paise: purchases.ledgerTaxPaise },
          { label: 'Difference', paise: gst.differencePaise },
          { label: 'Profit in the period (loss below zero)', paise: profit.netProfitPaise },
          { label: `Cash ${upTo}`, paise: book.cash.endPaise },
          { label: `Bank ${upTo}`, paise: book.bank.endPaise },
          { label: `Customers owe ${upTo}`, paise: customers.totalPaise },
          { label: `Owed to suppliers ${upTo}`, paise: suppliers.totalPaise },
        ]),
        [],
        [{ value: 'Taken from the shop\'s own books. Not a filed GST return.' }],
      ]),
      sheet('GST sales', [date(), text('Bill', 20), ...partyColumns('Customer'), ...GST_COLUMNS, money('Total')],
        [`GST on sales, ${period}`, [...register(sales), ...unlisted(sales, 5)]]),
      sheet('GST purchases', [date(), text('Entry', 20), text("Supplier's bill", 16), ...partyColumns('Supplier'), ...GST_COLUMNS, money('Total')],
        [`GST on purchases and expenses, ${period}`, [...register(purchases), ...unlisted(purchases, 6)]]),
      sheet('GST by rate', rateColumns('Customer'),
        [`Sales by GST rate, ${period}`, byRate(gst.sales)],
        [`Purchases and expenses by GST rate, ${period}`, byRate(gst.purchases), rateColumns('Supplier')]),
      sheet('GST by HSN', hsnColumns, [`Sales by HSN, ${period}`, byHsn(gst.sales)], [`Purchases by HSN, ${period}`, byHsn(gst.purchases)]),
      sheet('Trial balance', [text('Code', 10), text('Account', 32), money('Debit'), money('Credit')],
        [`Trial balance ${upTo}`, trial.accounts
          .filter((a) => a.debitBalancePaise !== a.creditBalancePaise)
          .map((a) => [a.code, a.name, a.debitBalancePaise, a.creditBalancePaise])]),
      plain('Profit and loss', statement(`Profit and loss, ${period}`, profitLines(profit))),
      plain('Balance sheet', [...statement(`What the shop has, ${upTo}`, has), [], ...statement('Where it came from', cameFrom)]),
      sheet('Dues', dueColumns, [`Customers owe, ${upTo}`, dues(customers)], [`Owed to suppliers, ${upTo}`, dues(suppliers)]),
      sheet('Expenses', [date(), text('Number', 18), text('Type', 20), text('Supplier', 24), text('Paid by', 12), text('Note', 30), money('GST'), money('Amount'), text('Cancelled because', 28)],
        [`Expenses, ${period}`, spent.expenses.map((e) => [
          e.date, e.number, e.typeName, e.supplierName, PAID_BY[e.mode] ?? e.mode, e.note,
          e.cancelled === null ? e.taxPaise : 0, e.cancelled === null ? e.amountPaise : 0, e.cancelled,
        ])]),
      sheet('Cash and bank', [date(), text('Number', 20), text('What', 34), text('Note', 26), money('Cash'), money('Bank'), text('Cancelled because', 28)],
        [`Cash and bank book, ${period}`, [
          [from, null, 'At the start', null, book.cash.startPaise, book.bank.startPaise, null],
          ...[...book.entries].reverse()
            .filter((e) => e.type !== 'OPENING')
            .map((e) => [e.date, e.number, e.isCancellation ? `Cancelled: ${e.title}` : e.title, e.note, e.cashPaise, e.bankPaise, e.cancelled]),
        ]]),
      sheet('Stock', [text('Item', 34), text('Unit', 8), { title: 'Quantity', kind: 'number', width: 12 }, money('Value at cost')],
        [`Stock today, ${yearFirst(stock.asOf)}`, stock.items.map((i) => [i.name, i.unitCode, i.quantity, i.valuePaise])]),
    ];
    const content = await writeExcelFile(sheets, { fontFamily: 'Arial', fontSize: 10 }).toBuffer();
    const name = business.displayName.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Shop';
    return { fileName: `${name}-books-${from}-to-${to}.xlsx`, content };
  }
}

const SOURCES: Record<string, string> = {
  SALE: 'Bill',
  SALES_RETURN: 'Goods returned',
  AR_INVOICE: 'Invoice',
  SUPPLIER_BILL: 'Purchase',
  AP_BILL: 'Bill',
  PURCHASE_RETURN: 'Goods sent back',
  EXPENSE: 'Expense',
};
const PAID_BY: Record<string, string> = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank', CARD: 'Card', LATER: 'Pay later' };
