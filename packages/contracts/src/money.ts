import { z } from 'zod';

/**
 * Canonical currency for Vyavora Phase 1 MVP (INR-only, per ADR-017).
 */
export const CurrencyCodeSchema = z.literal('INR');
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

/**
 * Safe integer paise (PostgreSQL BIGINT serialized as JSON safe integer; never float).
 */
export const PaiseSchema = z
  .number({
    required_error: 'Amount in paise is required',
    invalid_type_error: 'Amount in paise must be an integer number',
  })
  .refine((value) => Number.isSafeInteger(value), {
    message: 'Amount in paise must be a safe integer (no floats or overflow)',
  });
export type Paise = z.infer<typeof PaiseSchema>;

/**
 * Non-negative integer paise (>= 0).
 */
export const NonNegativePaiseSchema = PaiseSchema.refine((value) => value >= 0, {
  message: 'Amount in paise must be greater than or equal to 0',
});
export type NonNegativePaise = z.infer<typeof NonNegativePaiseSchema>;

/**
 * Strictly positive integer paise (> 0).
 */
export const PositivePaiseSchema = PaiseSchema.refine((value) => value > 0, {
  message: 'Amount in paise must be strictly positive (> 0)',
});
export type PositivePaise = z.infer<typeof PositivePaiseSchema>;

/**
 * Exact decimal string matching PostgreSQL NUMERIC(20,6):
 * optional leading minus, 1-14 integer digits, optional fractional part with 1-6 digits.
 */
const QUANTITY_DECIMAL_REGEX = /^-?\d{1,14}(?:\.\d{1,6})?$/;

export const QuantityDecimalSchema = z
  .string({
    required_error: 'Quantity decimal string is required',
    invalid_type_error: 'Quantity must be a decimal string matching NUMERIC(20,6)',
  })
  .regex(QUANTITY_DECIMAL_REGEX, {
    message: 'Quantity must match NUMERIC(20,6) decimal string format (up to 14 integer and 6 fractional digits)',
  });
export type QuantityDecimal = z.infer<typeof QuantityDecimalSchema>;

/**
 * Exact non-negative decimal string matching PostgreSQL NUMERIC(7,4):
 * 1-3 integer digits, optional fractional part with 1-4 digits (0 to 999.9999).
 */
const RATE_DECIMAL_REGEX = /^\d{1,3}(?:\.\d{1,4})?$/;

export const RateDecimalSchema = z
  .string({
    required_error: 'Rate decimal string is required',
    invalid_type_error: 'Rate must be a decimal string matching NUMERIC(7,4)',
  })
  .regex(RATE_DECIMAL_REGEX, {
    message: 'Rate must match non-negative NUMERIC(7,4) decimal string format (up to 3 integer and 4 fractional digits)',
  });
export type RateDecimal = z.infer<typeof RateDecimalSchema>;

/**
 * Formats integer paise into Indian Rupee notation with Indian digit grouping (e.g. ₹12,34,567.89).
 * Throws if the input is not a safe integer.
 */
export function formatPaiseToInr(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError(`Expected safe integer paise, received: ${String(paise)}`);
  }

  const isNegative = paise < 0;
  const absPaise = Math.abs(paise);
  const rupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;

  const rupeesStr = rupees.toString();
  let groupedRupees: string;
  if (rupeesStr.length <= 3) {
    groupedRupees = rupeesStr;
  } else {
    const lastThree = rupeesStr.slice(-3);
    const leading = rupeesStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    groupedRupees = `${leading},${lastThree}`;
  }

  const paiseStr = remainderPaise.toString().padStart(2, '0');
  return `${isNegative ? '-' : ''}₹${groupedRupees}.${paiseStr}`;
}
