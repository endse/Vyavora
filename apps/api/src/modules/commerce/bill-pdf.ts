import type { BillPaper } from '@vyavora/contracts';
import { MUTED, formatDate, formatDecimal, formatMoney, startPdf, type Column, type Pdf, type PrintedQr, type Seller } from './pdf-layout';

export interface BillLine {
  description: string;
  hsnSac: string | null;
  quantity: string;
  unit: string;
  unitPricePaise: number;
  priceIncludesTax: boolean;
  discountPaise: number;
  taxablePaise: number;
  taxRatePercent: string;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

export interface BillData {
  trialCopy: boolean;
  seller: Seller;
  buyer: { name: string | null; address: string | null; phone: string | null; gstin: string | null };
  invoiceNumber: string;
  saleDate: string;
  dueDate: string | null;
  placeOfSupply: string | null;
  lines: BillLine[];
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  payments: Array<{ label: string; amountPaise: number }>;
  /** To pay what is still due on it. */
  qr?: PrintedQr | null;
}

export function billTitle(bill: Pick<BillData, 'trialCopy' | 'seller' | 'cgstPaise' | 'sgstPaise' | 'igstPaise'>): string {
  if (bill.trialCopy) return 'TRIAL COPY';
  return bill.seller.gstin && bill.cgstPaise + bill.sgstPaise + bill.igstPaise > 0 ? 'TAX INVOICE' : 'BILL';
}

/** Taxable value and GST for each rate and HSN code, as a GST invoice shows them. */
export function taxSummary(lines: BillLine[]) {
  const rows = new Map<string, { hsnSac: string; rate: string; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of lines) {
    const hsnSac = l.hsnSac ?? '-';
    const key = `${hsnSac}|${l.taxRatePercent}`;
    const row = rows.get(key) ?? { hsnSac, rate: l.taxRatePercent, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    row.taxable += l.taxablePaise;
    row.cgst += l.cgstPaise;
    row.sgst += l.sgstPaise;
    row.igst += l.igstPaise;
    rows.set(key, row);
  }
  return [...rows.values()];
}

export function renderBillPdf(bill: BillData, paper: BillPaper): Promise<Buffer> {
  const pdf = startPdf({ title: `${bill.seller.name} ${bill.invoiceNumber}`, paper, footer: bill.invoiceNumber, trialCopy: bill.trialCopy });
  drawBill(pdf, bill);
  return pdf.finish();
}

/** One whole bill, from where the paper is now. */
export function drawBill({ at, margin, width, size, rule, block, newPageIfNeeded, table, heading, payByQr }: Pdf, bill: BillData): void {
  heading(bill.seller, billTitle(bill));

  // Buyer on the left, bill details on the right
  const half = width / 2;
  let left = block('Bill to', margin, at.y, half - 8, { colour: MUTED });
  left = block(bill.buyer.name ?? 'Walk-in customer', margin, left, half - 8, { bold: true });
  for (const line of [
    bill.buyer.address,
    bill.buyer.phone && `Phone: ${bill.buyer.phone}`,
    bill.buyer.gstin && `GSTIN: ${bill.buyer.gstin}`,
  ]) {
    if (line) left = block(line, margin, left, half - 8);
  }
  let right = at.y;
  for (const line of [
    `Bill no: ${bill.invoiceNumber}`,
    `Date: ${formatDate(bill.saleDate)}`,
    bill.dueDate && `Due: ${formatDate(bill.dueDate)}`,
    bill.placeOfSupply && `Place of supply (state code): ${bill.placeOfSupply}`,
  ]) {
    if (line) right = block(line, margin + half, right, half, { align: 'right' });
  }
  at.y = Math.max(left, right) + 6;
  rule();

  table(
    [
      { title: '#', width: 0.05 },
      { title: 'Item', width: 0.31 },
      { title: 'HSN', width: 0.1 },
      { title: 'Qty', width: 0.12, align: 'right' },
      { title: 'Rate ₹', width: 0.13, align: 'right' },
      { title: 'Taxable ₹', width: 0.13, align: 'right' },
      { title: 'GST', width: 0.06, align: 'right' },
      { title: 'Amount ₹', width: 0.1, align: 'right' },
    ].map((c, i, all) => (i === all.length - 1 ? { ...c, width: 1 - all.slice(0, -1).reduce((t, x) => t + x.width, 0) } : c)) as Column[],
    bill.lines.map((l, i) => {
      const notes = [
        l.priceIncludesTax && Number(l.taxRatePercent) > 0 ? 'Rate includes GST' : null,
        l.discountPaise > 0 ? `Discount ₹${formatMoney(l.discountPaise)}` : null,
      ].filter(Boolean);
      return [
        String(i + 1),
        notes.length ? `${l.description}\n${notes.join(', ')}` : l.description,
        l.hsnSac ?? '-',
        `${formatDecimal(l.quantity)} ${l.unit}`,
        formatMoney(l.unitPricePaise),
        formatMoney(l.taxablePaise),
        `${formatDecimal(l.taxRatePercent)}%`,
        formatMoney(l.totalPaise),
      ];
    }),
  );

  // Totals and payments stay together on one page
  const totals: Array<[string, number, boolean?]> = [
    ['Taxable value', bill.taxablePaise],
    ...(bill.cgstPaise ? ([['CGST', bill.cgstPaise]] as Array<[string, number]>) : []),
    ...(bill.sgstPaise ? ([['SGST', bill.sgstPaise]] as Array<[string, number]>) : []),
    ...(bill.igstPaise ? ([['IGST', bill.igstPaise]] as Array<[string, number]>) : []),
    ['Total', bill.totalPaise, true],
    ...bill.payments.map((p) => [p.label, p.amountPaise] as [string, number]),
  ];
  newPageIfNeeded(totals.length * size * 2);
  for (const [label, amount, bold] of totals) {
    const points = bold ? size * 1.25 : size;
    block(label, margin + half, at.y, half * 0.55, { bold, points });
    at.y = block(`₹${formatMoney(amount)}`, margin + half * 1.55, at.y, half * 0.45, { bold, points, align: 'right' });
  }
  at.y += 6;

  if (bill.cgstPaise + bill.sgstPaise + bill.igstPaise > 0) {
    table(
      [
        { title: 'HSN', width: 0.2 },
        { title: 'GST rate', width: 0.15, align: 'right' },
        { title: 'Taxable ₹', width: 0.2, align: 'right' },
        { title: 'CGST ₹', width: 0.15, align: 'right' },
        { title: 'SGST ₹', width: 0.15, align: 'right' },
        { title: 'IGST ₹', width: 0.15, align: 'right' },
      ],
      taxSummary(bill.lines).map((r) => [
        r.hsnSac,
        `${formatDecimal(r.rate)}%`,
        formatMoney(r.taxable),
        formatMoney(r.cgst),
        formatMoney(r.sgst),
        formatMoney(r.igst),
      ]),
    );
  }

  if (bill.qr) payByQr(bill.qr);

  newPageIfNeeded(size * 6);
  at.y = block(`For ${bill.seller.legalName}`, margin + half, at.y + 6, half, { align: 'right' });
  block('Authorised signatory', margin + half, at.y + size * 2, half, { colour: MUTED, align: 'right' });
}
