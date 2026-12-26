import { describe, expect, it } from 'vitest';
import { billTitle, renderBillPdf, taxSummary, type BillData, type BillLine } from './bill-pdf';
import { formatDecimal, formatMoney } from './pdf-layout';

const line: BillLine = {
  description: 'Hammer - 500 g', hsnSac: '8205', quantity: '1.000000', unit: 'PCS', unitPricePaise: 11800,
  priceIncludesTax: true, discountPaise: 0, taxablePaise: 10000, taxRatePercent: '18.0000',
  cgstPaise: 900, sgstPaise: 900, igstPaise: 0, totalPaise: 11800,
};
const bill = (extra: Partial<BillData> = {}): BillData => ({
  trialCopy: false,
  seller: { name: 'Sharma Hardware', legalName: 'Sharma Hardware', address: 'Pune', phone: null, gstin: '27ABCDE1234F1Z5' },
  buyer: { name: 'रमेश कुमार', address: null, phone: null, gstin: null },
  invoiceNumber: 'INV/2026-27/00001', saleDate: '2026-12-25', dueDate: null, placeOfSupply: '27',
  lines: [line], taxablePaise: 10000, cgstPaise: 900, sgstPaise: 900, igstPaise: 0, totalPaise: 11800,
  payments: [{ label: 'Paid in cash', amountPaise: 11800 }],
  ...extra,
});
const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('bill PDF', () => {
  it('names the document for what it is', () => {
    expect(billTitle(bill())).toBe('TAX INVOICE');
    expect(billTitle(bill({ trialCopy: true }))).toBe('TRIAL COPY');
    expect(billTitle(bill({ seller: { ...bill().seller, gstin: null } }))).toBe('BILL');
  });

  it('writes money and quantities the Indian way', () => {
    expect(formatMoney(12345678)).toBe('1,23,456.78');
    expect(formatDecimal('10.000000')).toBe('10');
    expect(formatDecimal('2.500000')).toBe('2.5');
    expect(formatDecimal('100')).toBe('100');
  });

  it('groups tax by HSN and rate', () => {
    expect(taxSummary([line, line, { ...line, taxRatePercent: '5.0000' }])).toMatchObject([
      { rate: '18.0000', taxable: 20000, cgst: 1800 },
      { rate: '5.0000', taxable: 10000 },
    ]);
  });

  it('fits a short bill on one page and carries a long one over', async () => {
    for (const paper of ['A4', 'A5'] as const) {
      expect(pageCount(await renderBillPdf(bill({ trialCopy: true }), paper))).toBe(1);
      expect(pageCount(await renderBillPdf(bill({ lines: Array(120).fill(line) }), paper))).toBeGreaterThan(2);
    }
  });
});
