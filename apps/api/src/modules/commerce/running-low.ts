import { sql } from 'drizzle-orm';

/** The variants at or under the limit their owner set. */
export const runningLow = (businessId: string) => sql`
  SELECT v.id FROM product_variants v
  JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id AND p.status = 'ACTIVE'
  WHERE v.business_id = ${businessId} AND v.is_active AND v.reorder_level >= COALESCE((
    SELECT SUM(l.remaining_qty) FROM inventory_cost_layers l
    WHERE l.business_id = v.business_id AND l.variant_id = v.id AND l.remaining_qty > 0), 0)`;
