import path from 'node:path';
import type { BillPaper } from '@vyavora/contracts';
import PDFDocument from 'pdfkit';

// The same depth from src/ and dist/. Mukta covers English, Hindi and the rupee sign.
const FONT_DIR = path.resolve(__dirname, '../../../assets/fonts');
const INK = '#111111';
const MUTED = '#555555';
const RULE = '#BBBBBB';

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
  seller: { name: string; legalName: string; address: string | null; phone: string | null; gstin: string | null };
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
}

const rupees = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatMoney = (paise: number) => rupees.format(paise / 100);
export const formatDecimal = (value: string) => (value.includes('.') ? value.replace(/\.?0+$/, '') : value);
const formatDate = (iso: string) => iso.split('-').reverse().join('/');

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

interface Column {
  title: string;
  /** Share of the page width. */
  width: number;
  align?: 'left' | 'right';
}

export function renderBillPdf(bill: BillData, paper: BillPaper): Promise<Buffer> {
  const small = paper === 'A5';
  const margin = small ? 24 : 40;
  const size = small ? 7.5 : 9.5;
  const doc = new PDFDocument({
    size: paper,
    margin,
    bufferPages: true,
    info: { Title: `${bill.seller.name} ${bill.invoiceNumber}` },
  });
  const done = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('regular', path.join(FONT_DIR, 'Mukta-Regular.ttf'));
  doc.registerFont('bold', path.join(FONT_DIR, 'Mukta-Bold.ttf'));

  const width = doc.page.width - margin * 2;
  // Leaves room for the page number.
  const bottom = doc.page.height - margin - size * 2;
  let y = margin;

  const font = (bold: boolean, points = size, colour = INK) =>
    doc.font(bold ? 'bold' : 'regular').fontSize(points).fillColor(colour);
  const rule = () => {
    doc.moveTo(margin, y).lineTo(margin + width, y).lineWidth(0.6).strokeColor(RULE).stroke();
    y += 4;
  };
  const block = (
    text: string,
    x: number,
    top: number,
    w: number,
    opts: { bold?: boolean; points?: number; colour?: string; align?: 'left' | 'right' | 'center' } = {},
  ) => {
    font(opts.bold ?? false, opts.points, opts.colour);
    const options = { width: w, align: opts.align ?? 'left' } as const;
    doc.text(text, x, top, options);
    return top + doc.heightOfString(text, options);
  };
  const newPageIfNeeded = (height: number) => {
    if (y + height <= bottom) return false;
    doc.addPage();
    y = margin;
    return true;
  };
  const row = (columns: Column[], cells: string[], bold = false) => {
    let x = margin;
    let end = y;
    columns.forEach((c, i) => {
      const w = c.width * width;
      end = Math.max(end, block(cells[i]!, x + 2, y, w - 4, { bold, align: c.align ?? 'left' }));
      x += w;
    });
    y = end + 2;
  };
  const rowHeight = (columns: Column[], cells: string[]) => {
    font(false);
    return Math.max(...columns.map((c, i) => doc.heightOfString(cells[i]!, { width: c.width * width - 4 }))) + 2;
  };
  const table = (columns: Column[], rows: string[][]) => {
    const titles = columns.map((c) => c.title);
    const header = () => {
      row(columns, titles, true);
      rule();
    };
    newPageIfNeeded(rowHeight(columns, titles) + 4 + (rows[0] ? rowHeight(columns, rows[0]) : 0));
    header();
    for (const cells of rows) {
      if (newPageIfNeeded(rowHeight(columns, cells))) header();
      row(columns, cells);
    }
    rule();
  };

  // Heading
  y = block(bill.seller.name, margin, y, width, { bold: true, points: size * 1.8, align: 'center' });
  const sellerLines = [
    bill.seller.legalName !== bill.seller.name ? bill.seller.legalName : null,
    bill.seller.address,
    [bill.seller.phone && `Phone: ${bill.seller.phone}`, bill.seller.gstin && `GSTIN: ${bill.seller.gstin}`]
      .filter(Boolean)
      .join('   '),
  ].filter((l): l is string => Boolean(l));
  for (const line of sellerLines) y = block(line, margin, y, width, { colour: MUTED, align: 'center' });
  y = block(billTitle(bill), margin, y + 4, width, { bold: true, points: size * 1.25, align: 'center' });
  if (bill.trialCopy) {
    y = block('For checking only. This is not a tax invoice.', margin, y, width, { colour: MUTED, align: 'center' });
  }
  y += 4;
  rule();

  // Buyer on the left, bill details on the right
  const half = width / 2;
  let left = block('Bill to', margin, y, half - 8, { colour: MUTED });
  left = block(bill.buyer.name ?? 'Walk-in customer', margin, left, half - 8, { bold: true });
  for (const line of [
    bill.buyer.address,
    bill.buyer.phone && `Phone: ${bill.buyer.phone}`,
    bill.buyer.gstin && `GSTIN: ${bill.buyer.gstin}`,
  ]) {
    if (line) left = block(line, margin, left, half - 8);
  }
  let right = y;
  for (const line of [
    `Bill no: ${bill.invoiceNumber}`,
    `Date: ${formatDate(bill.saleDate)}`,
    bill.dueDate && `Due: ${formatDate(bill.dueDate)}`,
    bill.placeOfSupply && `Place of supply (state code): ${bill.placeOfSupply}`,
  ]) {
    if (line) right = block(line, margin + half, right, half, { align: 'right' });
  }
  y = Math.max(left, right) + 6;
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
    block(label, margin + half, y, half * 0.55, { bold, points });
    y = block(`₹${formatMoney(amount)}`, margin + half * 1.55, y, half * 0.45, { bold, points, align: 'right' });
  }
  y += 6;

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

  newPageIfNeeded(size * 6);
  y = block(`For ${bill.seller.legalName}`, margin + half, y + 6, half, { align: 'right' });
  block('Authorised signatory', margin + half, y + size * 2, half, { colour: MUTED, align: 'right' });

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i);
    // Writing below the bottom margin would otherwise start another page.
    doc.page.margins.bottom = 0;
    if (bill.trialCopy) {
      const cx = doc.page.width / 2;
      const cy = doc.page.height / 2;
      doc.save().rotate(-35, { origin: [cx, cy] }).fillOpacity(0.08);
      font(true, small ? 54 : 78);
      doc.text('TRIAL COPY', 0, cy - (small ? 45 : 65), { width: doc.page.width, align: 'center', lineBreak: false });
      doc.restore();
    }
    font(false, size * 0.9, MUTED);
    doc.text(`${bill.invoiceNumber}   Page ${i + 1} of ${pages.count}`, margin, doc.page.height - margin - size, {
      width,
      align: 'center',
      lineBreak: false,
    });
  }
  doc.end();
  return done;
}
