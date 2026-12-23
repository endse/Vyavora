import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ApproveStocktakeSchema,
  CreateStocktakeSchema,
  RepackJobSchema,
  SubmitStocktakeCountSchema,
} from '@vyavora/contracts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  inventoryCostLayerConsumptions,
  inventoryCostLayers,
  inventoryMovements,
  inventoryShortages,
  products,
  productVariants,
  stocktakeLines,
  stocktakes,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { CatalogService } from './catalog.service';
import {
  addDecimals,
  compareDecimals,
  formatScaled,
  multiplyQtyByDecimalPaise,
  parseDecimalToScaled,
  roundDivHalfUp,
  subDecimals,
} from './pricing-tax';

export interface LayerConsumptionResult {
  movementId: string;
  consumedQty: string;
  shortageQty: string;
  totalCostPaise: number;
}

@Injectable()
export class InventoryService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async recordReceiptLayerInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      locationId: string;
      variantId: string;
      movementType: 'GRN_RECEIPT' | 'SALES_RETURN' | 'REPACK_IN' | 'STOCKTAKE_ADJUSTMENT' | 'OPENING_BALANCE';
      baseQty: string;
      unitCostPaiseDecimal: string;
      totalCostPaise: number;
      sourceType: string;
      sourceId: string;
      batchCode?: string | null;
      expiryDate?: string | null;
      actorId: string;
      correlationId: string;
    },
  ): Promise<{ movementId: string; layerId: string }> {
    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        businessId: input.businessId,
        locationId: input.locationId,
        variantId: input.variantId,
        movementType: input.movementType,
        quantity: input.baseQty,
        unitCostPaise: input.unitCostPaiseDecimal,
        totalCostPaise: paiseToBigint(input.totalCostPaise),
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        batchCode: input.batchCode ?? null,
        expiryDate: input.expiryDate ?? null,
        actorId: input.actorId,
      })
      .returning();

    const [layer] = await tx
      .insert(inventoryCostLayers)
      .values({
        businessId: input.businessId,
        locationId: input.locationId,
        variantId: input.variantId,
        batchCode: input.batchCode ?? null,
        expiryDate: input.expiryDate ?? null,
        sourceMovementId: movement!.id,
        originalQty: input.baseQty,
        remainingQty: input.baseQty,
        unitCostPaise: input.unitCostPaiseDecimal,
      })
      .returning();

    await this.outbox.enqueue(tx, {
      eventId: crypto.randomUUID(),
      eventType: 'inventory.movement.recorded.v1',
      occurredAt: new Date().toISOString(),
      businessId: input.businessId,
      actor: { type: 'user', id: input.actorId },
      aggregate: { type: 'inventory_movement', id: movement!.id, version: 1 },
      correlationId: input.correlationId,
      causationId: input.sourceId,
      data: {
        movementId: movement!.id,
        variantId: input.variantId,
        movementType: input.movementType,
        quantity: input.baseQty,
        totalCostPaise: input.totalCostPaise,
      },
    });

    return { movementId: movement!.id, layerId: layer!.id };
  }

  /**
   * Consumes FIFO cost layers with row-level FOR UPDATE locking.
   * If remaining stock is insufficient, consumes all available layers and records
   * an explicit OPEN inventory_shortages row without dropping the sale or inventing cost.
   */
  async consumeFifoLayersInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      locationId: string;
      variantId: string;
      movementType: 'SALE_ISSUE' | 'PURCHASE_RETURN' | 'REPACK_OUT' | 'STOCKTAKE_ADJUSTMENT';
      requestedBaseQty: string;
      sourceType: string;
      sourceId: string;
      actorId: string;
      correlationId: string;
      asOfDate: string;
      allowExpiredOverride?: boolean;
      recordShortageOnDeficit?: boolean;
    },
  ): Promise<LayerConsumptionResult> {
    const lockedRes = await tx.execute(sql`
      SELECT
        l.id,
        l.remaining_qty,
        l.unit_cost_paise,
        l.expiry_date,
        (
          m.total_cost_paise - COALESCE((
            SELECT SUM(c.total_cost_paise)
            FROM inventory_cost_layer_consumptions c
            WHERE c.business_id = l.business_id
              AND c.layer_id = l.id
          ), 0)
        )::bigint AS remaining_value_paise
      FROM inventory_cost_layers l
      INNER JOIN inventory_movements m
        ON m.business_id = l.business_id
        AND m.id = l.source_movement_id
      WHERE l.business_id = ${input.businessId}
        AND l.location_id = ${input.locationId}
        AND l.variant_id = ${input.variantId}
        AND l.remaining_qty > 0
      ORDER BY l.received_at ASC, l.id ASC
      FOR UPDATE OF l
    `);

    const layers = lockedRes.rows as Array<{
      id: string;
      remaining_qty: string;
      unit_cost_paise: string;
      expiry_date: string | null;
      remaining_value_paise: string | bigint;
    }>;

    let remainingToConsume = input.requestedBaseQty;
    let totalCostPaise = 0;
    const plan: Array<{ layerId: string; takeQty: string; newRemaining: string; unitCost: string; costPaise: number }> = [];

    for (const layer of layers) {
      if (compareDecimals(remainingToConsume, '0') <= 0) {
        break;
      }
      if (layer.expiry_date && layer.expiry_date < input.asOfDate && !input.allowExpiredOverride) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Expired batch encountered (${layer.expiry_date}); authorized override required`,
        );
      }
      const takeQty =
        compareDecimals(layer.remaining_qty, remainingToConsume) <= 0
          ? layer.remaining_qty
          : remainingToConsume;
      const newRemaining = subDecimals(layer.remaining_qty, takeQty);
      const remainingValuePaise = bigintToPaise(BigInt(layer.remaining_value_paise));
      const computedCost = multiplyQtyByDecimalPaise(takeQty, layer.unit_cost_paise);
      // On full layer depletion, consume exact remaining layer value to avoid half-paise GL 1200 drift.
      const costPaise =
        compareDecimals(newRemaining, '0') === 0
          ? remainingValuePaise
          : Math.min(computedCost, remainingValuePaise);

      plan.push({
        layerId: layer.id,
        takeQty,
        newRemaining,
        unitCost: layer.unit_cost_paise,
        costPaise,
      });

      totalCostPaise += costPaise;
      remainingToConsume = subDecimals(remainingToConsume, takeQty);
    }

    const consumedQty = subDecimals(input.requestedBaseQty, remainingToConsume);
    const shortageQty = compareDecimals(remainingToConsume, '0') > 0 ? remainingToConsume : '0.000000';

    const avgUnitCostScaled =
      compareDecimals(consumedQty, '0') > 0
        ? roundDivHalfUp(
            BigInt(totalCostPaise) * 1_000_000n * 1_000_000n,
            parseDecimalToScaled(consumedQty, 6),
          )
        : 0n;
    const avgUnitCostDecimal = formatScaled(avgUnitCostScaled, 6);

    const negQty = `-${input.requestedBaseQty.replace(/^-/, '')}`;

    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        businessId: input.businessId,
        locationId: input.locationId,
        variantId: input.variantId,
        movementType: input.movementType,
        quantity: negQty,
        unitCostPaise: avgUnitCostDecimal,
        totalCostPaise: paiseToBigint(-totalCostPaise),
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        actorId: input.actorId,
      })
      .returning();

    for (const step of plan) {
      await tx.execute(sql`
        UPDATE inventory_cost_layers
        SET remaining_qty = ${step.newRemaining}::numeric(20,6)
        WHERE business_id = ${input.businessId}
          AND id = ${step.layerId}
      `);

      await tx.insert(inventoryCostLayerConsumptions).values({
        businessId: input.businessId,
        layerId: step.layerId,
        issueMovementId: movement!.id,
        quantity: step.takeQty,
        unitCostPaise: step.unitCost,
        totalCostPaise: paiseToBigint(step.costPaise),
      });
    }

    if (compareDecimals(shortageQty, '0') > 0 && input.recordShortageOnDeficit !== false) {
      await tx.insert(inventoryShortages).values({
        businessId: input.businessId,
        variantId: input.variantId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        shortageQty,
        status: 'OPEN',
      });

      await this.outbox.enqueue(tx, {
        eventId: crypto.randomUUID(),
        eventType: 'inventory.stock.shortage.v1',
        occurredAt: new Date().toISOString(),
        businessId: input.businessId,
        actor: { type: 'user', id: input.actorId },
        aggregate: { type: 'inventory_shortage', id: input.sourceId, version: 1 },
        correlationId: input.correlationId,
        causationId: input.sourceId,
        data: {
          variantId: input.variantId,
          shortageQty,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
        },
      });
    }

    await this.outbox.enqueue(tx, {
      eventId: crypto.randomUUID(),
      eventType: 'inventory.movement.recorded.v1',
      occurredAt: new Date().toISOString(),
      businessId: input.businessId,
      actor: { type: 'user', id: input.actorId },
      aggregate: { type: 'inventory_movement', id: movement!.id, version: 1 },
      correlationId: input.correlationId,
      causationId: input.sourceId,
      data: {
        movementId: movement!.id,
        variantId: input.variantId,
        movementType: input.movementType,
        quantity: negQty,
        totalCostPaise: -totalCostPaise,
      },
    });

    return {
      movementId: movement!.id,
      consumedQty,
      shortageQty,
      totalCostPaise,
    };
  }

  async getValuation(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const layerRes = await tx.execute(sql`
        SELECT
          l.variant_id,
          l.remaining_qty,
          (
            m.total_cost_paise - COALESCE((
              SELECT SUM(c.total_cost_paise)
              FROM inventory_cost_layer_consumptions c
              WHERE c.business_id = l.business_id
                AND c.layer_id = l.id
            ), 0)
          ) AS remaining_value_paise
        FROM inventory_cost_layers l
        INNER JOIN inventory_movements m
          ON m.business_id = l.business_id
          AND m.id = l.source_movement_id
        WHERE l.business_id = ${businessId}
          AND l.remaining_qty > 0
        ORDER BY l.variant_id ASC, l.received_at ASC
      `);

      const layerRows = layerRes.rows as Array<{
        variant_id: string;
        remaining_qty: string;
        remaining_value_paise: string | bigint;
      }>;

      const byVariant = new Map<string, { qty: string; valuePaise: number; layers: number }>();
      let totalValuePaise = 0;

      for (const layer of layerRows) {
        const value = bigintToPaise(BigInt(layer.remaining_value_paise));
        totalValuePaise += value;
        const curr = byVariant.get(layer.variant_id) ?? { qty: '0.000000', valuePaise: 0, layers: 0 };
        byVariant.set(layer.variant_id, {
          qty: addDecimals(curr.qty, layer.remaining_qty),
          valuePaise: curr.valuePaise + value,
          layers: curr.layers + 1,
        });
      }

      const positions = Array.from(byVariant.entries()).map(([variantId, stats]) => ({
        variantId,
        quantityOnHand: stats.qty,
        valuePaise: stats.valuePaise,
        layerCount: stats.layers,
      }));

      return {
        businessId,
        currency: 'INR' as const,
        valuationMethod: 'FIFO' as const,
        totalValuePaise,
        positions,
      };
    });
  }

  async listShortages(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(inventoryShortages)
        .where(eq(inventoryShortages.businessId, businessId))
        .orderBy(desc(inventoryShortages.createdAt)),
    );
    return { shortages: rows };
  }

  async createStocktake(businessId: string, actorId: string, rawBody: unknown) {
    const dto = parseWithZod(CreateStocktakeSchema, rawBody);

    return this.db.withTenant(businessId, async (tx) => {
      const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
      const seq = await this.sequences.nextNumber(tx, businessId, 'ST', dto.stocktakeDate);

      const variantQuery =
        dto.variantIds && dto.variantIds.length > 0
          ? await tx
              .select()
              .from(productVariants)
              .where(
                and(
                  eq(productVariants.businessId, businessId),
                  inArray(productVariants.id, dto.variantIds),
                ),
              )
          : await tx
              .select()
              .from(productVariants)
              .where(eq(productVariants.businessId, businessId));

      const [st] = await tx
        .insert(stocktakes)
        .values({
          businessId,
          locationId: location.id,
          stocktakeNumber: seq.formatted,
          stocktakeDate: dto.stocktakeDate,
          blindCount: dto.blindCount,
          status: 'DRAFT',
          notes: dto.notes ?? null,
          createdByActorId: actorId,
        })
        .returning();

      const linesOut: Array<Record<string, unknown>> = [];
      for (const v of variantQuery) {
        const layers = await tx
          .select()
          .from(inventoryCostLayers)
          .where(
            and(
              eq(inventoryCostLayers.businessId, businessId),
              eq(inventoryCostLayers.variantId, v.id),
              sql`${inventoryCostLayers.remainingQty} > 0`,
            ),
          );

        let sysQty = '0.000000';
        let totalVal = 0;
        for (const l of layers) {
          sysQty = addDecimals(sysQty, l.remainingQty);
          totalVal += multiplyQtyByDecimalPaise(l.remainingQty, l.unitCostPaise);
        }
        const unitCost =
          compareDecimals(sysQty, '0') > 0
            ? formatScaled(
                roundDivHalfUp(
                  BigInt(totalVal) * 1_000_000n * 1_000_000n,
                  parseDecimalToScaled(sysQty, 6),
                ),
                6,
              )
            : `${bigintToPaise(v.purchasePricePaise)}.000000`;

        const [line] = await tx
          .insert(stocktakeLines)
          .values({
            businessId,
            stocktakeId: st!.id,
            variantId: v.id,
            systemQty: sysQty,
            unitCostPaise: unitCost,
          })
          .returning();

        linesOut.push({
          id: line!.id,
          variantId: line!.variantId,
          // Blind count hides systemQty until approval!
          ...(dto.blindCount ? {} : { systemQty: line!.systemQty }),
          countedQty: line!.countedQty,
        });
      }

      return {
        id: st!.id,
        stocktakeNumber: st!.stocktakeNumber,
        stocktakeDate: st!.stocktakeDate,
        blindCount: st!.blindCount,
        status: st!.status,
        lines: linesOut,
      };
    });
  }

  async submitStocktakeCount(businessId: string, stocktakeId: string, rawBody: unknown) {
    const dto = parseWithZod(SubmitStocktakeCountSchema, rawBody);

    return this.db.withTenant(businessId, async (tx) => {
      const stRows = await tx
        .select()
        .from(stocktakes)
        .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)))
        .limit(1);
      const st = stRows[0];
      if (!st) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake not found');
      }
      if (st.status === 'APPROVED' || st.status === 'CANCELLED') {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, `Stocktake already ${st.status}`);
      }

      for (const entry of dto.lines) {
        const lineRows = await tx
          .select()
          .from(stocktakeLines)
          .where(
            and(
              eq(stocktakeLines.businessId, businessId),
              eq(stocktakeLines.stocktakeId, stocktakeId),
              eq(stocktakeLines.variantId, entry.variantId),
            ),
          )
          .limit(1);
        const line = lineRows[0];
        if (!line) {
          throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake line not found');
        }
        const varianceQty = subDecimals(entry.countedQty, line.systemQty);
        const varianceValuePaise = multiplyQtyByDecimalPaise(varianceQty, line.unitCostPaise);
        await tx
          .update(stocktakeLines)
          .set({
            countedQty: entry.countedQty,
            varianceQty,
            varianceValuePaise: paiseToBigint(varianceValuePaise),
          })
          .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.id, line.id)));
      }

      await tx
        .update(stocktakes)
        .set({ status: 'COUNTED' })
        .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));

      return { id: stocktakeId, status: 'COUNTED' };
    });
  }

  async approveStocktake(
    businessId: string,
    stocktakeId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(ApproveStocktakeSchema, rawBody ?? {});
    const key = idempotencyKey ?? `st-approve-${stocktakeId}`;

    const result = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: key,
      payload: { stocktakeId, notes: dto.notes ?? null },
      responseStatus: HttpStatus.OK,
      handler: async (tx) => {
        const stRows = await tx
          .select()
          .from(stocktakes)
          .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)))
          .limit(1);
        const st = stRows[0];
        if (!st) {
          throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake not found');
        }
        if (st.status !== 'COUNTED') {
          throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, `Stocktake must be COUNTED before approval (current: ${st.status})`);
        }

        const lines = await tx
          .select()
          .from(stocktakeLines)
          .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.stocktakeId, stocktakeId)));

        let netAdjustmentPaise = 0;

        for (const line of lines) {
          if (!line.varianceQty || compareDecimals(line.varianceQty, '0') === 0) {
            continue;
          }
          if (compareDecimals(line.varianceQty, '0') < 0) {
            const absQty = line.varianceQty.replace(/^-/, '');
            const consumed = await this.consumeFifoLayersInTx(tx, {
              businessId,
              locationId: st.locationId,
              variantId: line.variantId,
              movementType: 'STOCKTAKE_ADJUSTMENT',
              requestedBaseQty: absQty,
              sourceType: 'STOCKTAKE',
              sourceId: stocktakeId,
              actorId,
              correlationId,
              asOfDate: st.stocktakeDate,
              allowExpiredOverride: true,
              recordShortageOnDeficit: false,
            });
            netAdjustmentPaise -= consumed.totalCostPaise;
          } else {
            const gainPaise = multiplyQtyByDecimalPaise(line.varianceQty, line.unitCostPaise);
            await this.recordReceiptLayerInTx(tx, {
              businessId,
              locationId: st.locationId,
              variantId: line.variantId,
              movementType: 'STOCKTAKE_ADJUSTMENT',
              baseQty: line.varianceQty,
              unitCostPaiseDecimal: line.unitCostPaise,
              totalCostPaise: gainPaise,
              sourceType: 'STOCKTAKE',
              sourceId: stocktakeId,
              actorId,
              correlationId,
            });
            netAdjustmentPaise += gainPaise;
          }
        }

        let adjustmentJournalId: string | null = null;
        if (netAdjustmentPaise !== 0) {
          const invAccount = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
          const shrinkAccount = await this.accounts.getByCodeInTx(
            tx,
            businessId,
            STARTER_COA_CODES.INVENTORY_SHRINKAGE,
          );
          const absAmount = Math.abs(netAdjustmentPaise);
          const jrn = await this.journals.postJournalInTx(tx, {
            businessId,
            actorId,
            correlationId,
            entryDate: st.stocktakeDate,
            description: `Stocktake adjustment ${st.stocktakeNumber}`,
            sourceType: 'STOCKTAKE',
            sourceId: stocktakeId,
            lines:
              netAdjustmentPaise < 0
                ? [
                    { accountId: shrinkAccount.id, debitPaise: absAmount, creditPaise: 0 },
                    { accountId: invAccount.id, debitPaise: 0, creditPaise: absAmount },
                  ]
                : [
                    { accountId: invAccount.id, debitPaise: absAmount, creditPaise: 0 },
                    { accountId: shrinkAccount.id, debitPaise: 0, creditPaise: absAmount },
                  ],
          });
          adjustmentJournalId = jrn.id;
        }

        await tx
          .update(stocktakes)
          .set({
            status: 'APPROVED',
            adjustmentJournalId,
            approvedByActorId: actorId,
            approvedAt: new Date(),
          })
          .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'STOCKTAKE_APPROVED',
          entityType: 'stocktake',
          entityId: stocktakeId,
          correlationId,
          metadata: { netAdjustmentPaise, adjustmentJournalId },
        });

        return {
          id: stocktakeId,
          status: 'APPROVED',
          netAdjustmentPaise,
          adjustmentJournalId,
        };
      },
    });

    return result.response;
  }

  async repack(businessId: string, actorId: string, correlationId: string, rawBody: unknown) {
    const dto = parseWithZod(RepackJobSchema, rawBody);
    const jobId = crypto.randomUUID();

    return this.db.withTenant(businessId, async (tx) => {
      const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
      const consumed = await this.consumeFifoLayersInTx(tx, {
        businessId,
        locationId: location.id,
        variantId: dto.sourceVariantId,
        movementType: 'REPACK_OUT',
        requestedBaseQty: dto.sourceQty,
        sourceType: 'REPACK',
        sourceId: jobId,
        actorId,
        correlationId,
        asOfDate: dto.jobDate,
      });

      const targetUnitCostDecimal = formatScaled(
        roundDivHalfUp(
          BigInt(consumed.totalCostPaise) * 1_000_000n * 1_000_000n,
          parseDecimalToScaled(dto.targetQty, 6),
        ),
        6,
      );

      await this.recordReceiptLayerInTx(tx, {
        businessId,
        locationId: location.id,
        variantId: dto.targetVariantId,
        movementType: 'REPACK_IN',
        baseQty: dto.targetQty,
        unitCostPaiseDecimal: targetUnitCostDecimal,
        totalCostPaise: consumed.totalCostPaise,
        sourceType: 'REPACK',
        sourceId: jobId,
        actorId,
        correlationId,
      });

      return {
        jobId,
        sourceVariantId: dto.sourceVariantId,
        targetVariantId: dto.targetVariantId,
        transferredCostPaise: consumed.totalCostPaise,
      };
    });
  }

  async getVariantWithProductInTx(tx: DbTransaction, businessId: string, variantId: string) {
    const rows = await tx
      .select({
        variant: productVariants,
        product: products,
      })
      .from(productVariants)
      .innerJoin(
        products,
        and(
          eq(products.businessId, productVariants.businessId),
          eq(products.id, productVariants.productId),
        ),
      )
      .where(
        and(
          eq(productVariants.businessId, businessId),
          eq(productVariants.id, variantId),
        ),
      )
      .limit(1);

    if (!rows[0]) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, `Product variant not found: ${variantId}`);
    }
    return rows[0];
  }
}
