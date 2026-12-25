import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import type { DbTransaction } from '../../database/database.service';
import {
  inventoryBatchAllocations,
  inventoryCostLayerConsumptions,
  inventoryCostLayers,
  inventoryMovements,
  inventoryShortages,
  inventoryShortageSettlements,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService } from '../accounting/journal.service';
import { planBatchPicks, unitCostDecimal, type BatchCandidate } from './commerce-rules';
import { addDecimals, compareDecimals, multiplyQtyByDecimalPaise, subDecimals } from './pricing-tax';

export interface IssueResult {
  movementId: string;
  consumedQty: string;
  shortageQty: string;
  totalCostPaise: number;
  batches: Array<{ batchCode: string; expiryDate: string | null; quantity: string }>;
}

export interface ShortageSettlement {
  shortageId: string;
  sourceType: string;
  quantity: string;
  costPaise: number;
}

interface LayerRow {
  id: string;
  remaining_qty: string;
  unit_cost_paise: string;
  remaining_value_paise: string;
}

interface StockRef {
  businessId: string;
  locationId: string;
  variantId: string;
}

const isPositive = (qty: string) => compareDecimals(qty, '0') > 0;
const minQty = (a: string, b: string) => (compareDecimals(a, b) <= 0 ? a : b);

/** SQL for a layer's exact remaining value: receipt cost + bill adjustments - cost already issued. */
export const LAYER_VALUE_SQL = sql`(
  m.total_cost_paise + l.adjustment_paise - COALESCE((
    SELECT SUM(c.total_cost_paise) FROM inventory_cost_layer_consumptions c
    WHERE c.business_id = l.business_id AND c.layer_id = l.id
  ), 0)
)::bigint`;

/**
 * Stock ledger primitives. Two views are kept in step on quantity: FIFO cost layers (value) and
 * batches (what is physically on the shelf). Callers must hold the variant locks first.
 */
@Injectable()
export class StockService {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  /** Serialises all stock changes per variant, always in id order so documents cannot deadlock. */
  async lockVariantsInTx(tx: DbTransaction, businessId: string, variantIds: readonly string[]) {
    const ids = [...new Set(variantIds)].sort();
    if (ids.length === 0) return;
    await tx.execute(sql`
      SELECT id FROM product_variants
      WHERE business_id = ${businessId}
        AND id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
      ORDER BY id
      FOR NO KEY UPDATE
    `);
  }

  async getPositionInTx(tx: DbTransaction, ref: StockRef) {
    const res = await tx.execute(sql`
      SELECT
        COALESCE(SUM(l.remaining_qty), 0)::numeric(20,6) AS on_hand,
        COALESCE(SUM(${LAYER_VALUE_SQL}), 0)::bigint AS value_paise,
        (SELECT COALESCE(SUM(s.shortage_qty - s.settled_qty), 0)::numeric(20,6)
          FROM inventory_shortages s
          WHERE s.business_id = ${ref.businessId} AND s.variant_id = ${ref.variantId}
            AND s.status = 'OPEN') AS open_shortage
      FROM inventory_cost_layers l
      JOIN inventory_movements m ON m.business_id = l.business_id AND m.id = l.source_movement_id
      WHERE l.business_id = ${ref.businessId} AND l.location_id = ${ref.locationId}
        AND l.variant_id = ${ref.variantId} AND l.remaining_qty > 0
    `);
    const row = res.rows[0] as { on_hand: string; value_paise: string; open_shortage: string };
    return {
      onHandQty: row.on_hand,
      valuePaise: bigintToPaise(BigInt(row.value_paise)),
      openShortageQty: row.open_shortage,
    };
  }

  async receiveInTx(
    tx: DbTransaction,
    input: StockRef & {
      movementType: 'GRN_RECEIPT' | 'SALES_RETURN' | 'REPACK_IN' | 'STOCKTAKE_ADJUSTMENT' | 'OPENING_BALANCE';
      baseQty: string;
      totalCostPaise: number;
      sourceType: string;
      sourceId: string;
      batchCode?: string | null;
      expiryDate?: string | null;
      actorId: string;
      correlationId: string;
    },
  ): Promise<{ movementId: string; layerId: string }> {
    const { businessId, locationId, variantId } = input;
    const batchCode = input.batchCode?.trim() || null;
    const expiryDate = input.expiryDate ?? null;
    const unitCost = unitCostDecimal(input.totalCostPaise, input.baseQty);

    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        businessId,
        locationId,
        variantId,
        movementType: input.movementType,
        quantity: input.baseQty,
        unitCostPaise: unitCost,
        totalCostPaise: paiseToBigint(input.totalCostPaise),
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        batchCode,
        expiryDate,
        actorId: input.actorId,
      })
      .returning();

    const [layer] = await tx
      .insert(inventoryCostLayers)
      .values({
        businessId,
        locationId,
        variantId,
        batchCode,
        expiryDate,
        // clock_timestamp keeps several lines of one receipt in a stable FIFO order.
        receivedAt: sql`clock_timestamp()` as unknown as Date,
        sourceMovementId: movement!.id,
        originalQty: input.baseQty,
        remainingQty: input.baseQty,
        unitCostPaise: unitCost,
      })
      .returning();

    const batch = await tx.execute(sql`
      INSERT INTO inventory_batches (business_id, location_id, variant_id, batch_code, expiry_date, on_hand_qty)
      VALUES (${businessId}, ${locationId}, ${variantId}, ${batchCode ?? ''}, ${expiryDate}::date, ${input.baseQty}::numeric)
      ON CONFLICT ON CONSTRAINT uq_inv_batches_identity
      DO UPDATE SET on_hand_qty = inventory_batches.on_hand_qty + EXCLUDED.on_hand_qty
      RETURNING id
    `);
    await tx.insert(inventoryBatchAllocations).values({
      businessId,
      batchId: (batch.rows[0] as { id: string }).id,
      movementId: movement!.id,
      quantity: input.baseQty,
    });

    await this.publishMovement(tx, input, movement!.id, input.baseQty, input.totalCostPaise);
    return { movementId: movement!.id, layerId: layer!.id };
  }

  /**
   * Issues stock. Cost follows FIFO layers; the physical batch is picked separately, so FEFO never
   * changes valuation. With onDeficit 'SHORTAGE' the document is kept and the uncosted part recorded.
   */
  async issueInTx(
    tx: DbTransaction,
    input: StockRef & {
      movementType: 'SALE_ISSUE' | 'PURCHASE_RETURN' | 'REPACK_OUT' | 'STOCKTAKE_ADJUSTMENT';
      baseQty: string;
      sourceType: string;
      sourceId: string;
      actorId: string;
      correlationId: string;
      asOfDate: string;
      onDeficit: 'SHORTAGE' | 'REJECT';
      allowExpired?: boolean;
      batchId?: string;
      /** Layers relieved before the ordinary FIFO order, e.g. the receipt being returned. */
      preferLayerIds?: readonly string[];
    },
  ): Promise<IssueResult> {
    const { businessId, variantId } = input;

    const plan = await this.planLayersInTx(tx, input, input.baseQty, input.preferLayerIds);
    const shortageQty = subDecimals(input.baseQty, plan.quantity);
    if (isPositive(shortageQty) && (input.onDeficit === 'REJECT' || input.batchId)) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Only ${plan.quantity} in stock; ${input.baseQty} requested`,
        { details: { variantId, availableQty: plan.quantity, requestedQty: input.baseQty } },
      );
    }

    const batches = await this.loadBatchesInTx(tx, input);
    const usesFefo =
      batches.pickingPolicy === 'FEFO' ||
      (batches.pickingPolicy === 'FIFO' && batches.rows.some((b) => b.expiryDate));
    const physical = planBatchPicks(batches.rows, plan.quantity, {
      asOfDate: input.asOfDate,
      fefo: usesFefo,
      allowExpired: input.allowExpired ?? false,
      batchId: input.batchId,
    });
    const pickedQty = physical.picks.reduce((sum, p) => addDecimals(sum, p.quantity), '0.000000');
    if (compareDecimals(pickedQty, plan.quantity) < 0) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        physical.blockedByExpiry
          ? 'Not enough unexpired stock: the rest has expired and needs an authorised override with a reason'
          : 'The selected batch does not have enough stock',
        { details: { variantId, unexpiredQty: pickedQty } },
      );
    }

    const negQty = `-${input.baseQty}`;
    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        businessId,
        locationId: input.locationId,
        variantId,
        movementType: input.movementType,
        quantity: negQty,
        unitCostPaise: unitCostDecimal(plan.costPaise, plan.quantity),
        totalCostPaise: paiseToBigint(0 - plan.costPaise),
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        actorId: input.actorId,
      })
      .returning();
    const movementId = movement!.id;

    await this.applyLayersInTx(tx, businessId, movementId, plan.steps);
    await this.applyPicksInTx(tx, businessId, movementId, physical.picks);

    if (isPositive(shortageQty)) {
      const [shortage] = await tx
        .insert(inventoryShortages)
        .values({
          businessId,
          variantId,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          movementId,
          shortageQty,
          status: 'OPEN',
        })
        .returning();
      await this.outbox.enqueue(tx, {
        eventId: crypto.randomUUID(),
        eventType: 'inventory.stock.shortage.v1',
        occurredAt: new Date().toISOString(),
        businessId,
        actor: { type: 'user', id: input.actorId },
        aggregate: { type: 'inventory_shortage', id: shortage!.id, version: 1 },
        correlationId: input.correlationId,
        causationId: input.sourceId,
        data: { variantId, shortageQty, sourceType: input.sourceType, sourceId: input.sourceId },
      });
    }

    await this.publishMovement(tx, input, movementId, negQty, 0 - plan.costPaise);
    const byId = new Map(batches.rows.map((b) => [b.id, b]));
    return {
      movementId,
      consumedQty: plan.quantity,
      shortageQty,
      totalCostPaise: plan.costPaise,
      batches: physical.picks.map((p) => ({
        batchCode: byId.get(p.batchId)!.batchCode,
        expiryDate: byId.get(p.batchId)!.expiryDate,
        quantity: p.quantity,
      })),
    };
  }

  /**
   * Covers open shortages, oldest first, from stock now on hand. The cost that finally arrived is
   * added to the sale it belongs to. Post the matching journal with postSettlementsInTx afterwards.
   */
  async settleShortagesInTx(
    tx: DbTransaction,
    input: StockRef & { fallbackMovementId?: string; shortageId?: string; asOfDate: string; resolution: string },
  ): Promise<ShortageSettlement[]> {
    const { businessId, variantId } = input;
    const open = await tx.execute(sql`
      SELECT s.id, s.source_type, s.movement_id, (s.shortage_qty - s.settled_qty)::numeric(20,6) AS open_qty
      FROM inventory_shortages s
      WHERE s.business_id = ${businessId} AND s.variant_id = ${variantId} AND s.status = 'OPEN'
        ${input.shortageId ? sql`AND s.id = ${input.shortageId}` : sql``}
      ORDER BY s.created_at, s.id
      FOR UPDATE
    `);

    const settled: ShortageSettlement[] = [];
    for (const row of open.rows as Array<{
      id: string;
      source_type: string;
      movement_id: string | null;
      open_qty: string;
    }>) {
      const movementId = row.movement_id ?? input.fallbackMovementId;
      if (!movementId) continue;
      const plan = await this.planLayersInTx(tx, input, row.open_qty);
      if (!isPositive(plan.quantity)) break;

      await this.applyLayersInTx(tx, businessId, movementId, plan.steps);
      // These units already left the shop, so batches are reduced without an expiry check.
      const batches = await this.loadBatchesInTx(tx, input);
      const { picks } = planBatchPicks(batches.rows, plan.quantity, {
        asOfDate: input.asOfDate,
        fefo: true,
        allowExpired: true,
      });
      await this.applyPicksInTx(tx, businessId, movementId, picks);

      await tx.execute(sql`
        UPDATE inventory_shortages
        SET settled_qty = settled_qty + ${plan.quantity}::numeric,
            status = CASE WHEN settled_qty + ${plan.quantity}::numeric >= shortage_qty THEN 'RESOLVED' ELSE status END,
            resolved_at = CASE WHEN settled_qty + ${plan.quantity}::numeric >= shortage_qty THEN NOW() ELSE NULL END,
            resolution = ${input.resolution}
        WHERE business_id = ${businessId} AND id = ${row.id}
      `);
      if (row.source_type === 'SALE' && row.movement_id && plan.costPaise > 0) {
        await tx.execute(sql`
          WITH line AS (
            UPDATE sale_lines SET cogs_paise = cogs_paise + ${plan.costPaise}
            WHERE business_id = ${businessId} AND issue_movement_id = ${row.movement_id}
            RETURNING sale_id
          )
          UPDATE sales SET cogs_paise = cogs_paise + ${plan.costPaise}
          WHERE business_id = ${businessId} AND id IN (SELECT sale_id FROM line)
        `);
      }
      settled.push({
        shortageId: row.id,
        sourceType: row.source_type,
        quantity: plan.quantity,
        costPaise: plan.costPaise,
      });
    }
    return settled;
  }

  /** Dr COGS (or shrinkage for non-sale shortages) / Cr Inventory for costs that arrived late. */
  async postSettlementsInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      actorId: string;
      correlationId: string;
      date: string;
      sourceType: string;
      sourceId: string;
      description: string;
      settlements: readonly ShortageSettlement[];
    },
  ): Promise<string | null> {
    const { businessId, settlements } = input;
    if (settlements.length === 0) return null;
    const sum = (rows: readonly ShortageSettlement[]) => rows.reduce((t, r) => t + r.costPaise, 0);
    const sold = sum(settlements.filter((s) => s.sourceType === 'SALE'));
    const other = sum(settlements) - sold;

    let journalId: string | null = null;
    if (sold + other > 0) {
      const account = async (code: string) => (await this.accounts.getByCodeInTx(tx, businessId, code)).id;
      const lines = [];
      if (sold > 0) lines.push({ accountId: await account(STARTER_COA_CODES.COGS), debitPaise: sold, creditPaise: 0 });
      if (other > 0) {
        lines.push({ accountId: await account(STARTER_COA_CODES.INVENTORY_SHRINKAGE), debitPaise: other, creditPaise: 0 });
      }
      lines.push({ accountId: await account(STARTER_COA_CODES.INVENTORY), debitPaise: 0, creditPaise: sold + other });
      const journal = await this.journals.postJournalInTx(tx, {
        businessId,
        actorId: input.actorId,
        correlationId: input.correlationId,
        entryDate: input.date,
        description: input.description,
        sourceType: 'SHORTAGE_SETTLEMENT',
        sourceId: input.sourceId,
        lines,
      });
      journalId = journal.id;
    }
    await tx.insert(inventoryShortageSettlements).values(
      settlements.map((s) => ({
        businessId,
        shortageId: s.shortageId,
        quantity: s.quantity,
        costPaise: paiseToBigint(s.costPaise),
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        settledOn: input.date,
        journalEntryId: journalId,
      })),
    );
    return journalId;
  }

  /** Uncosted units of one issue: sold, but still waiting for a receipt to give them a cost. */
  async getOpenShortageInTx(tx: DbTransaction, businessId: string, movementId: string) {
    const res = await tx.execute(sql`
      SELECT id, (shortage_qty - settled_qty)::numeric(20,6) AS open_qty
      FROM inventory_shortages
      WHERE business_id = ${businessId} AND movement_id = ${movementId} AND status = 'OPEN'
      FOR UPDATE
    `);
    const row = res.rows[0] as { id: string; open_qty: string } | undefined;
    return row ? { id: row.id, openQty: row.open_qty } : null;
  }

  /** The oversold units came back, so there is no longer a gap to cover and no cost to post. */
  async cancelShortageInTx(
    tx: DbTransaction,
    input: { businessId: string; shortageId: string; quantity: string; sourceId: string; date: string },
  ) {
    await tx.execute(sql`
      UPDATE inventory_shortages
      SET settled_qty = settled_qty + ${input.quantity}::numeric,
          status = CASE WHEN settled_qty + ${input.quantity}::numeric >= shortage_qty THEN 'RESOLVED' ELSE status END,
          resolved_at = CASE WHEN settled_qty + ${input.quantity}::numeric >= shortage_qty THEN NOW() ELSE NULL END,
          resolution = 'RETURNED'
      WHERE business_id = ${input.businessId} AND id = ${input.shortageId}
    `);
    await tx.insert(inventoryShortageSettlements).values({
      businessId: input.businessId,
      shortageId: input.shortageId,
      quantity: input.quantity,
      costPaise: 0n,
      sourceType: 'SALES_RETURN',
      sourceId: input.sourceId,
      settledOn: input.date,
    });
  }

  /** Which batches an issue took from, less anything already returned to them. */
  async returnToBatchesInTx(
    tx: DbTransaction,
    businessId: string,
    issueMovementId: string,
    quantity: string,
  ): Promise<Array<{ batchCode: string | null; expiryDate: string | null; quantity: string }>> {
    const res = await tx.execute(sql`
      SELECT a.id, b.batch_code, b.expiry_date::text AS expiry_date,
             (-a.quantity - a.returned_qty)::numeric(20,6) AS open_qty
      FROM inventory_batch_allocations a
      JOIN inventory_batches b ON b.business_id = a.business_id AND b.id = a.batch_id
      WHERE a.business_id = ${businessId} AND a.movement_id = ${issueMovementId}
        AND a.quantity < 0 AND -a.quantity > a.returned_qty
      ORDER BY a.created_at, a.id
      FOR UPDATE OF a
    `);
    let left = quantity;
    const out: Array<{ batchCode: string | null; expiryDate: string | null; quantity: string }> = [];
    for (const row of res.rows as Array<{
      id: string;
      batch_code: string;
      expiry_date: string | null;
      open_qty: string;
    }>) {
      if (!isPositive(left)) break;
      const take = minQty(row.open_qty, left);
      await tx.execute(sql`
        UPDATE inventory_batch_allocations SET returned_qty = returned_qty + ${take}::numeric
        WHERE business_id = ${businessId} AND id = ${row.id}
      `);
      out.push({ batchCode: row.batch_code || null, expiryDate: row.expiry_date, quantity: take });
      left = subDecimals(left, take);
    }
    if (isPositive(left)) out.push({ batchCode: null, expiryDate: null, quantity: left });
    return out;
  }

  // --- internals ---

  private async planLayersInTx(
    tx: DbTransaction,
    ref: StockRef,
    quantity: string,
    preferLayerIds: readonly string[] = [],
  ) {
    const res = await tx.execute(sql`
      SELECT l.id, l.remaining_qty, l.unit_cost_paise, ${LAYER_VALUE_SQL} AS remaining_value_paise
      FROM inventory_cost_layers l
      JOIN inventory_movements m ON m.business_id = l.business_id AND m.id = l.source_movement_id
      WHERE l.business_id = ${ref.businessId} AND l.location_id = ${ref.locationId}
        AND l.variant_id = ${ref.variantId} AND l.remaining_qty > 0
      ORDER BY l.received_at, l.id
      FOR UPDATE OF l
    `);
    const all = res.rows as unknown as LayerRow[];
    const layers = [
      ...all.filter((l) => preferLayerIds.includes(l.id)),
      ...all.filter((l) => !preferLayerIds.includes(l.id)),
    ];

    let left = quantity;
    let costPaise = 0;
    const steps: Array<{ layerId: string; quantity: string; newRemaining: string; costPaise: number }> = [];
    for (const layer of layers) {
      if (!isPositive(left)) break;
      const take = minQty(layer.remaining_qty, left);
      const newRemaining = subDecimals(layer.remaining_qty, take);
      const value = bigintToPaise(BigInt(layer.remaining_value_paise));
      // Emptying a layer takes its whole remaining value, so no rounding residue is stranded.
      const cost = isPositive(newRemaining)
        ? Math.min(value, multiplyQtyByDecimalPaise(take, unitCostDecimal(value, layer.remaining_qty)))
        : value;
      steps.push({ layerId: layer.id, quantity: take, newRemaining, costPaise: cost });
      costPaise += cost;
      left = subDecimals(left, take);
    }
    return { steps, costPaise, quantity: subDecimals(quantity, left) };
  }

  private async applyLayersInTx(
    tx: DbTransaction,
    businessId: string,
    movementId: string,
    steps: ReadonlyArray<{ layerId: string; quantity: string; newRemaining: string; costPaise: number }>,
  ) {
    for (const step of steps) {
      await tx
        .update(inventoryCostLayers)
        .set({ remainingQty: step.newRemaining })
        .where(and(eq(inventoryCostLayers.businessId, businessId), eq(inventoryCostLayers.id, step.layerId)));
      await tx.insert(inventoryCostLayerConsumptions).values({
        businessId,
        layerId: step.layerId,
        issueMovementId: movementId,
        quantity: step.quantity,
        unitCostPaise: unitCostDecimal(step.costPaise, step.quantity),
        totalCostPaise: paiseToBigint(step.costPaise),
      });
    }
  }

  private async loadBatchesInTx(tx: DbTransaction, ref: StockRef) {
    const policy = await tx.execute(sql`
      SELECT p.picking_policy FROM product_variants v
      JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id
      WHERE v.business_id = ${ref.businessId} AND v.id = ${ref.variantId}
    `);
    const res = await tx.execute(sql`
      SELECT id, batch_code, expiry_date::text AS expiry_date, on_hand_qty
      FROM inventory_batches
      WHERE business_id = ${ref.businessId} AND location_id = ${ref.locationId}
        AND variant_id = ${ref.variantId} AND on_hand_qty > 0
      ORDER BY first_received_at, id
      FOR UPDATE
    `);
    const rows = (
      res.rows as Array<{ id: string; batch_code: string; expiry_date: string | null; on_hand_qty: string }>
    ).map((b): BatchCandidate & { batchCode: string } => ({
      id: b.id,
      batchCode: b.batch_code,
      expiryDate: b.expiry_date,
      onHandQty: b.on_hand_qty,
    }));
    return {
      rows,
      pickingPolicy: (policy.rows[0] as { picking_policy?: string } | undefined)?.picking_policy ?? 'FIFO',
    };
  }

  private async applyPicksInTx(
    tx: DbTransaction,
    businessId: string,
    movementId: string,
    picks: ReadonlyArray<{ batchId: string; quantity: string }>,
  ) {
    for (const pick of picks) {
      await tx.execute(sql`
        UPDATE inventory_batches SET on_hand_qty = on_hand_qty - ${pick.quantity}::numeric
        WHERE business_id = ${businessId} AND id = ${pick.batchId}
      `);
      await tx.insert(inventoryBatchAllocations).values({
        businessId,
        batchId: pick.batchId,
        movementId,
        quantity: `-${pick.quantity}`,
      });
    }
  }

  private async publishMovement(
    tx: DbTransaction,
    input: StockRef & { movementType: string; sourceId: string; actorId: string; correlationId: string },
    movementId: string,
    quantity: string,
    totalCostPaise: number,
  ) {
    await this.outbox.enqueue(tx, {
      eventId: crypto.randomUUID(),
      eventType: 'inventory.movement.recorded.v1',
      occurredAt: new Date().toISOString(),
      businessId: input.businessId,
      actor: { type: 'user', id: input.actorId },
      aggregate: { type: 'inventory_movement', id: movementId, version: 1 },
      correlationId: input.correlationId,
      causationId: input.sourceId,
      data: { movementId, variantId: input.variantId, movementType: input.movementType, quantity, totalCostPaise },
    });
  }
}
