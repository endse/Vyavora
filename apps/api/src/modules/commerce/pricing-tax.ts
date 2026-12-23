import { bigintToPaise } from '../../common/money';

export type TaxMode = 'INTRASTATE' | 'INTERSTATE' | 'EXEMPT';

/**
 * Exact scaled integer representation for NUMERIC(20,6) quantities/rates.
 */
const SCALE_6 = 1_000_000n;
const SCALE_4 = 10_000n;

export function parseDecimalToScaled(value: string, scaleDecimals: number): bigint {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart = '0', fracPart = ''] = unsigned.split('.');
  const padded = fracPart.padEnd(scaleDecimals, '0').slice(0, scaleDecimals);
  const scaled = BigInt(intPart) * 10n ** BigInt(scaleDecimals) + BigInt(padded || '0');
  return negative ? -scaled : scaled;
}

export function formatScaled(value: bigint, scaleDecimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const divisor = 10n ** BigInt(scaleDecimals);
  const intPart = abs / divisor;
  const fracPart = (abs % divisor).toString().padStart(scaleDecimals, '0');
  return `${negative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error('Denominator must be positive');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/**
 * Multiplies a NUMERIC(20,6) decimal quantity string by integer paise with exact BigInt half-up rounding.
 */
export function multiplyQtyByPaise(quantity: string, unitPaise: number | bigint): number {
  const qtyScaled = parseDecimalToScaled(quantity, 6);
  const unit = typeof unitPaise === 'bigint' ? unitPaise : BigInt(unitPaise);
  return bigintToPaise(roundDivHalfUp(qtyScaled * unit, SCALE_6));
}

export function multiplyQtyByDecimalPaise(quantity: string, unitCostPaiseDecimal: string): number {
  const qtyScaled = parseDecimalToScaled(quantity, 6);
  const costScaled = parseDecimalToScaled(unitCostPaiseDecimal, 6);
  return bigintToPaise(roundDivHalfUp(qtyScaled * costScaled, SCALE_6 * SCALE_6));
}

export function multiplyDecimals(a: string, b: string): string {
  const aScaled = parseDecimalToScaled(a, 6);
  const bScaled = parseDecimalToScaled(b, 6);
  return formatScaled(roundDivHalfUp(aScaled * bScaled, SCALE_6), 6);
}

export function addDecimals(a: string, b: string): string {
  return formatScaled(parseDecimalToScaled(a, 6) + parseDecimalToScaled(b, 6), 6);
}

export function subDecimals(a: string, b: string): string {
  return formatScaled(parseDecimalToScaled(a, 6) - parseDecimalToScaled(b, 6), 6);
}

export function compareDecimals(a: string, b: string): number {
  const diff = parseDecimalToScaled(a, 6) - parseDecimalToScaled(b, 6);
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

export function splitGstPaise(
  taxPaise: number,
  taxMode: TaxMode,
): { cgstPaise: number; sgstPaise: number; igstPaise: number } {
  if (taxMode === 'EXEMPT' || taxPaise <= 0) {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: 0 };
  }
  if (taxMode === 'INTERSTATE') {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise };
  }
  // INTRASTATE: deterministic split where cgst + sgst === taxPaise even for odd paise
  const sgstPaise = Math.floor(taxPaise / 2);
  const cgstPaise = taxPaise - sgstPaise;
  return { cgstPaise, sgstPaise, igstPaise: 0 };
}

export function computeLineTax(input: {
  grossPaise: number;
  discountPaise: number;
  taxRatePercent: string;
  taxMode: TaxMode;
}): {
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
} {
  const taxablePaise = Math.max(0, input.grossPaise - input.discountPaise);
  if (input.taxMode === 'EXEMPT' || taxablePaise === 0) {
    return {
      taxablePaise,
      taxPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      lineTotalPaise: taxablePaise,
    };
  }
  const rateScaled = parseDecimalToScaled(input.taxRatePercent, 4); // percent * 10000
  const taxBig = roundDivHalfUp(BigInt(taxablePaise) * rateScaled, 100n * SCALE_4);
  const taxPaise = bigintToPaise(taxBig);
  const split = splitGstPaise(taxPaise, input.taxMode);
  return {
    taxablePaise,
    taxPaise,
    ...split,
    lineTotalPaise: taxablePaise + taxPaise,
  };
}

export function computeDiscountPercent(grossPaise: number, discountPaise: number): number {
  if (grossPaise <= 0 || discountPaise <= 0) {
    return 0;
  }
  // Return exact percentage with 4 decimal precision (e.g., 15.0000 -> 15)
  const scaled = roundDivHalfUp(BigInt(discountPaise) * 100n * SCALE_4, BigInt(grossPaise));
  return Number(scaled) / Number(SCALE_4);
}
