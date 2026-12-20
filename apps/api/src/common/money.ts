export const MAX_SAFE_PAISE = BigInt(Number.MAX_SAFE_INTEGER);
export const MIN_SAFE_PAISE = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * Validates that a runtime value is a safe finite integer paise amount.
 * Rejects floats, NaN, Infinity, non-numbers, and unsafe integers.
 */
export function assertSafePaise(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new RangeError(`Invalid paise amount (expected finite integer): ${String(value)}`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Paise amount exceeds safe integer bounds: ${String(value)}`);
  }
  return value;
}

/**
 * Converts a safe integer paise number to PostgreSQL BIGINT (bigint).
 */
export function paiseToBigint(value: number): bigint {
  const safe = assertSafePaise(value);
  return BigInt(safe);
}

/**
 * Converts a PostgreSQL BIGINT (bigint) paise value to a safe JS integer.
 * Throws RangeError on overflow/underflow beyond IEEE-754 safe integer bounds.
 */
export function bigintToPaise(value: bigint): number {
  if (typeof value !== 'bigint') {
    throw new TypeError(`Invalid bigint paise value: ${String(value)}`);
  }
  if (value > MAX_SAFE_PAISE || value < MIN_SAFE_PAISE) {
    throw new RangeError(`BigInt paise value exceeds safe JS integer bounds: ${value.toString()}`);
  }
  return Number(value);
}
