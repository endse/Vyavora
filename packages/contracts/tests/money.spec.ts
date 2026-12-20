import { describe, expect, it } from 'vitest';
import {
  NonNegativePaiseSchema,
  PaiseSchema,
  PositivePaiseSchema,
  QuantityDecimalSchema,
  RateDecimalSchema,
  formatPaiseToInr,
} from '../src/index.js';

describe('money contracts', () => {
  describe('PaiseSchema', () => {
    it('accepts safe integer paise values including zero and negative', () => {
      expect(PaiseSchema.parse(0)).toBe(0);
      expect(PaiseSchema.parse(118000)).toBe(118000);
      expect(PaiseSchema.parse(-5000)).toBe(-5000);
      expect(PaiseSchema.parse(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
      expect(PaiseSchema.parse(Number.MIN_SAFE_INTEGER)).toBe(Number.MIN_SAFE_INTEGER);
    });

    it('rejects floats, non-finite numbers, strings, and unsafe integers', () => {
      expect(PaiseSchema.safeParse(100.5).success).toBe(false);
      expect(PaiseSchema.safeParse(0.01).success).toBe(false);
      expect(PaiseSchema.safeParse(Number.NaN).success).toBe(false);
      expect(PaiseSchema.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
      expect(PaiseSchema.safeParse(Number.NEGATIVE_INFINITY).success).toBe(false);
      expect(PaiseSchema.safeParse('1000').success).toBe(false);
      expect(PaiseSchema.safeParse(true).success).toBe(false);
      expect(PaiseSchema.safeParse(Number.MAX_SAFE_INTEGER + 1).success).toBe(false);
    });
  });

  describe('NonNegativePaiseSchema', () => {
    it('accepts zero and positive integer paise', () => {
      expect(NonNegativePaiseSchema.parse(0)).toBe(0);
      expect(NonNegativePaiseSchema.parse(1)).toBe(1);
      expect(NonNegativePaiseSchema.parse(999999)).toBe(999999);
    });

    it('rejects negative values and floats', () => {
      expect(NonNegativePaiseSchema.safeParse(-1).success).toBe(false);
      expect(NonNegativePaiseSchema.safeParse(12.34).success).toBe(false);
    });
  });

  describe('PositivePaiseSchema', () => {
    it('accepts strictly positive integer paise', () => {
      expect(PositivePaiseSchema.parse(1)).toBe(1);
      expect(PositivePaiseSchema.parse(118000)).toBe(118000);
    });

    it('rejects zero, negative values, and floats', () => {
      expect(PositivePaiseSchema.safeParse(0).success).toBe(false);
      expect(PositivePaiseSchema.safeParse(-100).success).toBe(false);
      expect(PositivePaiseSchema.safeParse(10.5).success).toBe(false);
    });
  });

  describe('QuantityDecimalSchema (NUMERIC(20,6))', () => {
    it('accepts valid decimal strings within 14 integer digits and 6 fractional digits', () => {
      expect(QuantityDecimalSchema.parse('0')).toBe('0');
      expect(QuantityDecimalSchema.parse('12.5')).toBe('12.5');
      expect(QuantityDecimalSchema.parse('12345678901234.123456')).toBe('12345678901234.123456');
      expect(QuantityDecimalSchema.parse('-5.250000')).toBe('-5.250000');
      expect(QuantityDecimalSchema.parse('100')).toBe('100');
    });

    it('rejects numbers, excess precision, excess scale, and non-numeric strings', () => {
      expect(QuantityDecimalSchema.safeParse(12.5).success).toBe(false);
      expect(QuantityDecimalSchema.safeParse('123456789012345').success).toBe(false);
      expect(QuantityDecimalSchema.safeParse('1.1234567').success).toBe(false);
      expect(QuantityDecimalSchema.safeParse('1e5').success).toBe(false);
      expect(QuantityDecimalSchema.safeParse('').success).toBe(false);
      expect(QuantityDecimalSchema.safeParse('abc').success).toBe(false);
      expect(QuantityDecimalSchema.safeParse('10.').success).toBe(false);
    });
  });

  describe('RateDecimalSchema (NUMERIC(7,4))', () => {
    it('accepts valid non-negative decimal rate strings within 3 integer digits and 4 fractional digits', () => {
      expect(RateDecimalSchema.parse('0')).toBe('0');
      expect(RateDecimalSchema.parse('5')).toBe('5');
      expect(RateDecimalSchema.parse('18.0000')).toBe('18.0000');
      expect(RateDecimalSchema.parse('28.5')).toBe('28.5');
      expect(RateDecimalSchema.parse('12.3456')).toBe('12.3456');
      expect(RateDecimalSchema.parse('999.9999')).toBe('999.9999');
    });

    it('rejects negative rates, numbers, excess digits, and invalid strings', () => {
      expect(RateDecimalSchema.safeParse(-1).success).toBe(false);
      expect(RateDecimalSchema.safeParse('-5.00').success).toBe(false);
      expect(RateDecimalSchema.safeParse(18).success).toBe(false);
      expect(RateDecimalSchema.safeParse('1000.0000').success).toBe(false);
      expect(RateDecimalSchema.safeParse('18.12345').success).toBe(false);
      expect(RateDecimalSchema.safeParse('18.').success).toBe(false);
      expect(RateDecimalSchema.safeParse('GST18').success).toBe(false);
    });
  });

  describe('formatPaiseToInr', () => {
    it('formats integer paise into Indian Rupee notation with grouping', () => {
      expect(formatPaiseToInr(0)).toBe('₹0.00');
      expect(formatPaiseToInr(5)).toBe('₹0.05');
      expect(formatPaiseToInr(100)).toBe('₹1.00');
      expect(formatPaiseToInr(118000)).toBe('₹1,180.00');
      expect(formatPaiseToInr(123456789)).toBe('₹12,34,567.89');
      expect(formatPaiseToInr(-5000)).toBe('-₹50.00');
      expect(formatPaiseToInr(-123456789)).toBe('-₹12,34,567.89');
    });

    it('throws for non-integer float paise values', () => {
      expect(() => formatPaiseToInr(100.5)).toThrow();
      expect(() => formatPaiseToInr(Number.NaN)).toThrow();
    });
  });
});
