import {
  formatScaled,
  parseDecimalToScaled,
  roundDivHalfUp,
  splitGstPaise,
  type TaxMode,
} from './pricing-tax';

/**
 * CGST s.34(2): output tax can be reduced by a credit note only until 30 November after the
 * financial year of the original supply. Later returns are still refunded, without a tax effect.
 */
export function gstCreditNoteDeadline(supplyDate: string): string {
  const year = Number(supplyDate.slice(0, 4));
  const fyEndYear = Number(supplyDate.slice(5, 7)) >= 4 ? year + 1 : year;
  return `${fyEndYear}-11-30`;
}

export function resolveTaxMode(input: {
  requested?: TaxMode;
  sellerGstin: string | null;
  placeOfSupply?: string;
}): { taxMode: TaxMode; placeOfSupply: string | null; mismatch: boolean } {
  const sellerState = input.sellerGstin?.slice(0, 2) ?? null;
  const placeOfSupply = input.placeOfSupply ?? sellerState;
  const derived: TaxMode | null =
    sellerState && input.placeOfSupply
      ? input.placeOfSupply === sellerState
        ? 'INTRASTATE'
        : 'INTERSTATE'
      : null;
  if (input.requested === 'EXEMPT') {
    return { taxMode: 'EXEMPT', placeOfSupply, mismatch: false };
  }
  return {
    taxMode: input.requested ?? derived ?? 'INTRASTATE',
    placeOfSupply,
    mismatch: Boolean(input.requested && derived && input.requested !== derived),
  };
}

/** Case and spacing never distinguish two invoices; punctuation can ("1/23" is not "12/3"). */
export function supplierInvoiceKey(invoiceNumber: string): string {
  return invoiceNumber.toUpperCase().replace(/\s/g, '');
}

export interface LineAmounts {
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
}

/** GST on a line whose price already contains the tax: the line total stays exactly the price. */
export function computeInclusiveLineTax(input: {
  netPaise: number;
  taxRatePercent: string;
  taxMode: TaxMode;
}): LineAmounts {
  const rate = parseDecimalToScaled(input.taxRatePercent, 4);
  const taxPaise =
    input.taxMode === 'EXEMPT'
      ? 0
      : Number(roundDivHalfUp(BigInt(input.netPaise) * rate, 100n * 10_000n + rate));
  return {
    taxablePaise: input.netPaise - taxPaise,
    taxPaise,
    ...splitGstPaise(taxPaise, input.taxMode),
    lineTotalPaise: input.netPaise,
  };
}

/**
 * Takes a share of what is still left. Because each call works on the remaining amount and
 * quantity, a series of partial returns always adds up to the original to the paisa.
 */
export function takeShare(remainingPaise: bigint, takeQty: string, remainingQty: string): bigint {
  const take = parseDecimalToScaled(takeQty, 6);
  const left = parseDecimalToScaled(remainingQty, 6);
  if (left <= 0n || take >= left) return remainingPaise;
  return roundDivHalfUp(remainingPaise * take, left);
}

/** Splits an amount over weights with no rounding residue (the last weighted entry absorbs it). */
export function allocateByWeight(totalPaise: bigint, weights: readonly bigint[]): bigint[] {
  let weightLeft = weights.reduce((sum, w) => sum + w, 0n);
  let left = totalPaise;
  return weights.map((w) => {
    if (w <= 0n || weightLeft <= 0n) return 0n;
    const part = w === weightLeft ? left : roundDivHalfUp(left * w, weightLeft);
    left -= part;
    weightLeft -= w;
    return part;
  });
}

export function unitCostDecimal(totalPaise: number | bigint, quantity: string): string {
  const qty = parseDecimalToScaled(quantity, 6);
  if (qty <= 0n) return '0.000000';
  return formatScaled(roundDivHalfUp(BigInt(totalPaise) * 1_000_000n * 1_000_000n, qty), 6);
}

/** Effective discount against the list price, so a lowered unit price cannot dodge the limit. */
export function effectiveDiscountPaise(listGross: number, chargedGross: number, discount: number) {
  return Math.max(0, listGross - (chargedGross - discount));
}

export interface PriceCandidate {
  minQty: string;
  pricePaise: bigint;
  validFrom: string;
}

/** Highest quantity break reached wins; ties go to the most recent start date. */
export function pickPriceBreak(candidates: readonly PriceCandidate[], quantity: string) {
  const qty = parseDecimalToScaled(quantity, 6);
  return [...candidates]
    .filter((c) => parseDecimalToScaled(c.minQty, 6) <= qty)
    .sort((a, b) => {
      const byQty = parseDecimalToScaled(b.minQty, 6) - parseDecimalToScaled(a.minQty, 6);
      if (byQty !== 0n) return byQty > 0n ? 1 : -1;
      return a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : 0;
    })[0];
}

export interface BatchCandidate {
  id: string;
  onHandQty: string;
  expiryDate: string | null;
}

/** Physical picking plan. Candidates arrive oldest first; `fefo` moves the earliest expiry ahead. */
export function planBatchPicks(
  batches: readonly BatchCandidate[],
  quantity: string,
  options: { asOfDate: string; fefo: boolean; allowExpired: boolean; batchId?: string },
): { picks: Array<{ batchId: string; quantity: string }>; blockedByExpiry: boolean } {
  const pool = batches.filter((b) => !options.batchId || b.id === options.batchId);
  const usable = pool.filter(
    (b) => options.allowExpired || !b.expiryDate || b.expiryDate >= options.asOfDate,
  );
  const ordered = options.fefo
    ? usable
        .map((b, index) => ({ b, index }))
        .sort((x, y) => {
          const ex = x.b.expiryDate ?? '9999-12-31';
          const ey = y.b.expiryDate ?? '9999-12-31';
          return ex < ey ? -1 : ex > ey ? 1 : x.index - y.index;
        })
        .map((x) => x.b)
    : usable;

  let left = parseDecimalToScaled(quantity, 6);
  const picks: Array<{ batchId: string; quantity: string }> = [];
  for (const batch of ordered) {
    if (left <= 0n) break;
    const onHand = parseDecimalToScaled(batch.onHandQty, 6);
    if (onHand <= 0n) continue;
    const take = onHand < left ? onHand : left;
    picks.push({ batchId: batch.id, quantity: formatScaled(take, 6) });
    left -= take;
  }
  return { picks, blockedByExpiry: left > 0n && usable.length < pool.length };
}
