import path from 'node:path';
import type { BillPaper } from '@vyavora/contracts';
import PDFDocument from 'pdfkit';
import { getCurrentIstDateString } from '../accounting/sequence.service';

// The same depth from src/ and dist/. Mukta covers English, Hindi and the rupee sign.
export const FONT_DIR = path.resolve(__dirname, '../../../assets/fonts');
const INK = '#111111';
export const MUTED = '#555555';
const RULE = '#BBBBBB';

const rupees = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatMoney = (paise: number) => rupees.format(paise / 100);
export const formatDecimal = (value: string) => (value.includes('.') ? value.replace(/\.?0+$/, '') : value);
export const formatDate = (iso: string) => iso.split('-').reverse().join('/');

export interface Seller {
  name: string;
  legalName: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
}

/** A UPI QR on paper. It cannot follow later payments, so the paper says which day the amount is from. */
export interface PrintedQr {
  image: Buffer;
  amountPaise: number;
}

export interface Column {
  title: string;
  /** Share of the page width. */
  width: number;
  align?: 'left' | 'right';
}

/** The look every paper from the shop shares. `at.y` is where the next thing goes. */
export function startPdf(opts: { title: string; paper: BillPaper; footer: string; trialCopy: boolean }) {
  const small = opts.paper === 'A5';
  const margin = small ? 24 : 40;
  const size = small ? 7.5 : 9.5;
  const doc = new PDFDocument({ size: opts.paper, margin, bufferPages: true, info: { Title: opts.title } });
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
  const at = { y: margin };

  const font = (bold: boolean, points = size, colour = INK) =>
    doc.font(bold ? 'bold' : 'regular').fontSize(points).fillColor(colour);
  const rule = () => {
    doc.moveTo(margin, at.y).lineTo(margin + width, at.y).lineWidth(0.6).strokeColor(RULE).stroke();
    at.y += 4;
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
  const newPage = () => {
    doc.addPage();
    at.y = margin;
  };
  const newPageIfNeeded = (height: number) => {
    if (at.y + height <= bottom) return false;
    newPage();
    return true;
  };
  const row = (columns: Column[], cells: string[], bold = false) => {
    let x = margin;
    let end = at.y;
    columns.forEach((c, i) => {
      const w = c.width * width;
      end = Math.max(end, block(cells[i]!, x + 2, at.y, w - 4, { bold, align: c.align ?? 'left' }));
      x += w;
    });
    at.y = end + 2;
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

  /** The shop's name and details, then what this paper is. */
  const heading = (seller: Seller, title: string) => {
    at.y = block(seller.name, margin, at.y, width, { bold: true, points: size * 1.8, align: 'center' });
    const sellerLines = [
      seller.legalName !== seller.name ? seller.legalName : null,
      seller.address,
      [seller.phone && `Phone: ${seller.phone}`, seller.gstin && `GSTIN: ${seller.gstin}`]
        .filter(Boolean)
        .join('   '),
    ].filter((l): l is string => Boolean(l));
    for (const line of sellerLines) at.y = block(line, margin, at.y, width, { colour: MUTED, align: 'center' });
    at.y = block(title, margin, at.y + 4, width, { bold: true, points: size * 1.25, align: 'center' });
    if (opts.trialCopy) {
      at.y = block('For checking only. This is not a tax invoice.', margin, at.y, width, { colour: MUTED, align: 'center' });
    }
    at.y += 4;
    rule();
  };

  const payByQr = (qr: PrintedQr) => {
    const side = small ? 82 : 104;
    newPageIfNeeded(side + 6);
    const top = at.y + 6;
    doc.image(qr.image, margin, top, { width: side, height: side });
    const x = margin + side + 8;
    const w = width - side - 8;
    let end = block(`Scan to pay ₹${formatMoney(qr.amountPaise)} by UPI`, x, top + side * 0.22, w, { bold: true, points: size * 1.2 });
    end = block(`Amount due on ${formatDate(getCurrentIstDateString())}. If you have paid anything since then, ask the shop for a new QR.`, x, end, w, { colour: MUTED });
    at.y = Math.max(end, top + side);
  };

  /** Page numbers and, on a trial, the mark across each page. */
  const finish = (): Promise<Buffer> => {
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(pages.start + i);
      // Writing below the bottom margin would otherwise start another page.
      doc.page.margins.bottom = 0;
      if (opts.trialCopy) {
        const cx = doc.page.width / 2;
        const cy = doc.page.height / 2;
        doc.save().rotate(-35, { origin: [cx, cy] }).fillOpacity(0.08);
        font(true, small ? 54 : 78);
        doc.text('TRIAL COPY', 0, cy - (small ? 45 : 65), { width: doc.page.width, align: 'center', lineBreak: false });
        doc.restore();
      }
      font(false, size * 0.9, MUTED);
      doc.text(`${opts.footer}   Page ${i + 1} of ${pages.count}`, margin, doc.page.height - margin - size, {
        width,
        align: 'center',
        lineBreak: false,
      });
    }
    doc.end();
    return done;
  };

  return { at, margin, width, size, rule, block, newPage, newPageIfNeeded, table, heading, payByQr, finish };
}
export type Pdf = ReturnType<typeof startPdf>;
