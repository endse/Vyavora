import { describe, expect, it } from 'vitest';
import {
  computeDiscountPercent,
  computeLineTax,
  multiplyQtyByPaise,
  splitGstPaise,
} from './pricing-tax';

describe('M2 deterministic pricing & GST calculation (integer paise)', () => {
  it('computes exact qty * unitPricePaise with half-up integer rounding', () => {
    expect(multiplyQtyByPaise('10.000000', 10000)).toBe(100000);
    expect(multiplyQtyByPaise('1.500000', 10001)).toBe(15002);
    expect(multiplyQtyByPaise('2.500000', 3333)).toBe(8333);
    expect(multiplyQtyByPaise('0.333333', 10000)).toBe(3333);
  });

  it('splits GST cleanly into CGST + SGST for INTRASTATE including odd paise', () => {
    expect(splitGstPaise(18000, 'INTRASTATE')).toEqual({
      cgstPaise: 9000,
      sgstPaise: 9000,
      igstPaise: 0,
    });
    // Odd paise: 101 splits deterministically to 51 + 50 (sum === 101)
    expect(splitGstPaise(101, 'INTRASTATE')).toEqual({
      cgstPaise: 51,
      sgstPaise: 50,
      igstPaise: 0,
    });
    expect(splitGstPaise(18000, 'INTERSTATE')).toEqual({
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 18000,
    });
    expect(splitGstPaise(18000, 'EXEMPT')).toEqual({
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
    });
  });

  it('computes taxable amount, GST, and line total in integer paise', () => {
    const res = computeLineTax({
      grossPaise: 300000,
      discountPaise: 0,
      taxRatePercent: '18.0000',
      taxMode: 'INTRASTATE',
    });
    expect(res).toEqual({
      taxablePaise: 300000,
      taxPaise: 54000,
      cgstPaise: 27000,
      sgstPaise: 27000,
      igstPaise: 0,
      lineTotalPaise: 354000,
    });
  });

  it('computes discount percentage deterministically', () => {
    expect(computeDiscountPercent(100000, 10000)).toBe(10);
    expect(computeDiscountPercent(100000, 15000)).toBe(15);
    expect(computeDiscountPercent(0, 0)).toBe(0);
  });
});
