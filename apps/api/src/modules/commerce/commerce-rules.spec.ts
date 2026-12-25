import { describe, expect, it } from 'vitest';
import {
  allocateByWeight,
  computeInclusiveLineTax,
  gstCreditNoteDeadline,
  pickPriceBreak,
  planBatchPicks,
  resolveTaxMode,
  supplierInvoiceKey,
  takeShare,
} from './commerce-rules';

describe('commerce rules', () => {
  it('keeps a tax-inclusive price as the line total', () => {
    const line = computeInclusiveLineTax({ netPaise: 11800, taxRatePercent: '18.0000', taxMode: 'INTRASTATE' });
    expect(line).toMatchObject({ taxablePaise: 10000, cgstPaise: 900, sgstPaise: 900, lineTotalPaise: 11800 });
  });

  it('adds three partial shares back to the original', () => {
    let left = 1000n;
    let quantity = 3;
    const shares = [1, 1, 1].map((take) => {
      const share = takeShare(left, `${take}.000000`, `${quantity}.000000`);
      left -= share;
      quantity -= take;
      return share;
    });
    expect(shares.reduce((a, b) => a + b, 0n)).toBe(1000n);
  });

  it('splits by weight without residue, including negative amounts', () => {
    expect(allocateByWeight(100n, [1n, 1n, 1n]).reduce((a, b) => a + b, 0n)).toBe(100n);
    expect(allocateByWeight(-101n, [3n, 0n, 7n]).reduce((a, b) => a + b, 0n)).toBe(-101n);
  });

  it('picks the earliest expiry first and never an expired batch without permission', () => {
    const batches = [
      { id: 'later', onHandQty: '5.000000', expiryDate: '2027-06-01' },
      { id: 'sooner', onHandQty: '2.000000', expiryDate: '2027-01-01' },
      { id: 'gone', onHandQty: '9.000000', expiryDate: '2026-01-01' },
    ];
    const options = { asOfDate: '2026-12-20', fefo: true, allowExpired: false };
    expect(planBatchPicks(batches, '3.000000', options).picks.map((p) => p.batchId)).toEqual(['sooner', 'later']);
    expect(planBatchPicks(batches, '8.000000', options).blockedByExpiry).toBe(true);
  });

  it('applies the highest quantity break reached', () => {
    const price = (minQty: string, pricePaise: bigint) => ({ minQty, pricePaise, validFrom: '2026-01-01' });
    const breaks = [price('0.000000', 100n), price('10.000000', 90n), price('50.000000', 80n)];
    expect(pickPriceBreak(breaks, '12.000000')?.pricePaise).toBe(90n);
  });

  it('ends the credit-note window on 30 November after the supply year', () => {
    expect(gstCreditNoteDeadline('2026-03-31')).toBe('2026-11-30');
    expect(gstCreditNoteDeadline('2026-04-01')).toBe('2027-11-30');
  });

  it('derives the tax mode from the place of supply and flags a conflicting request', () => {
    const seller = { sellerGstin: '27AAPFU0939F1ZV' };
    expect(resolveTaxMode({ ...seller, placeOfSupply: '29' }).taxMode).toBe('INTERSTATE');
    expect(resolveTaxMode({ ...seller, placeOfSupply: '29', requested: 'INTRASTATE' }).mismatch).toBe(true);
  });

  it('ignores case and spacing in supplier invoice numbers, not punctuation', () => {
    expect(supplierInvoiceKey('ab 1/23')).toBe('AB1/23');
    expect(supplierInvoiceKey('AB12/3')).not.toBe('AB1/23');
  });
});
