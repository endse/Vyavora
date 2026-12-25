import { sql } from 'drizzle-orm';
import type { StockLossReason } from '@vyavora/contracts';
import { paiseToBigint } from '../../common/money';
import type { DbTransaction } from '../../database/database.service';
import { stockLosses } from '../../database/schema';
import { formatScaled, parseDecimalToScaled, roundDivHalfUp } from './pricing-tax';

/**
 * Records written-off stock with an estimate of the input GST credit to reverse. Nothing is posted:
 * the figure is for the accountant to review at period close.
 *
 * The estimate takes the tax rate of the supplier bill behind each consumed cost layer, and the
 * product's dated rate where there is no bill.
 */
export async function recordStockLossInTx(
  tx: DbTransaction,
  input: {
    businessId: string;
    actorId: string;
    lossDate: string;
    variantId: string;
    quantity: string;
    costPaise: number;
    reason: StockLossReason;
    sourceType: 'STOCKTAKE' | 'SALES_RETURN' | 'REPACK';
    sourceId: string;
    /** Stock movements the lost units left with, used to find their purchase bills. */
    movementIds: string[];
  },
): Promise<void> {
  const { movementIds, costPaise, ...loss } = input;
  const { businessId } = loss;
  // A miscount means the goods never left, so there is no credit to give back.
  const estimate = loss.reason === 'MISCOUNT' ? 0 : await estimateCreditInTx(tx, businessId, loss.variantId, loss.lossDate, costPaise, movementIds);
  await tx.insert(stockLosses).values({
    ...loss,
    costPaise: paiseToBigint(costPaise),
    estimatedItcPaise: paiseToBigint(estimate),
  });
}

async function estimateCreditInTx(
  tx: DbTransaction,
  businessId: string,
  variantId: string,
  onDate: string,
  costPaise: number,
  movementIds: string[],
): Promise<number> {
  if (costPaise === 0) return 0;
  const product = await tx.execute(sql`
    SELECT COALESCE(
      (SELECT r.rate_percent FROM product_tax_rates r
        WHERE r.business_id = p.business_id AND r.product_id = p.id AND r.effective_from <= ${onDate}
        ORDER BY r.effective_from DESC LIMIT 1),
      p.tax_rate_percent) AS rate
    FROM product_variants v
    JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id
    WHERE v.business_id = ${businessId} AND v.id = ${variantId}
  `);
  const productRate = parseDecimalToScaled((product.rows[0] as { rate: string }).rate, 6);
  // Rates are percentages scaled by a million.
  const hundred = parseDecimalToScaled('100', 6);

  let weighted = 0n;
  let weight = 0n;
  if (movementIds.length > 0) {
    const consumed = await tx.execute(sql`
      SELECT c.total_cost_paise AS cost, billed.tax, billed.subtotal
      FROM inventory_cost_layer_consumptions c
      LEFT JOIN goods_receipt_lines gl ON gl.business_id = c.business_id AND gl.cost_layer_id = c.layer_id
      LEFT JOIN goods_receipts g ON g.business_id = gl.business_id AND g.id = gl.grn_id
      LEFT JOIN LATERAL (
        SELECT SUM(b.cgst_paise + b.sgst_paise + b.igst_paise) AS tax, SUM(b.subtotal_paise) AS subtotal
        FROM supplier_bills b
        WHERE b.business_id = g.business_id AND (b.grn_id = g.id OR b.id = g.bill_id)
      ) billed ON TRUE
      WHERE c.business_id = ${businessId}
        AND c.issue_movement_id IN (${sql.join(movementIds.map((id) => sql`${id}::uuid`), sql`, `)})
    `);
    for (const row of consumed.rows as Array<{ cost: string; tax: string | null; subtotal: string | null }>) {
      const cost = BigInt(row.cost);
      const subtotal = BigInt(row.subtotal ?? 0);
      const rate = subtotal > 0n ? roundDivHalfUp(BigInt(row.tax ?? 0) * hundred, subtotal) : productRate;
      weighted += cost * rate;
      weight += cost;
    }
  }
  const rate = weight > 0n ? roundDivHalfUp(weighted, weight) : productRate;
  return Number(formatScaled(roundDivHalfUp(BigInt(costPaise) * rate, hundred), 0));
}
