import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ApproveStocktakeSchema,
  CreateOpeningStockSchema,
  CreateStocktakeSchema,
  RecountStocktakeSchema,
  RepackJobSchema,
  SubmitStocktakeCountSchema,
} from '@vyavora/contracts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  inventoryMovements,
  inventoryShortages,
  products,
  productVariants,
  repackingJobs,
  stocktakeCounts,
  stocktakeLines,
  stocktakes,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { getCurrentIstDateString, SequenceService } from '../accounting/sequence.service';
import { CatalogService } from './catalog.service';
import { loadCommerceControlsInTx } from './commerce-controls';
import { takeShare, unitCostDecimal } from './commerce-rules';
import {
  compareDecimals,
  formatScaled,
  multiplyQtyByDecimalPaise,
  multiplyQtyByPaise,
  parseDecimalToScaled,
  roundDivHalfUp,
  subDecimals,
} from './pricing-tax';
import { recordStockLossInTx } from './stock-loss';
import { LAYER_VALUE_SQL, StockService } from './stock.service';

interface OpeningLine {
  variantId: string;
  baseQty: string;
  costPaise: number;
  batchCode?: string | null;
  expiryDate?: string | null;
}

@Injectable()
export class InventoryService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(StockService) private readonly stock: StockService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async getValuation(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT l.variant_id, SUM(l.remaining_qty)::numeric(20,6) AS qty,
               SUM(${LAYER_VALUE_SQL})::bigint AS value_paise, COUNT(*)::int AS layers
        FROM inventory_cost_layers l
        JOIN inventory_movements m ON m.business_id = l.business_id AND m.id = l.source_movement_id
        WHERE l.business_id = ${businessId} AND l.remaining_qty > 0
        GROUP BY l.variant_id
        ORDER BY l.variant_id
      `);
      const positions = (
        res.rows as Array<{ variant_id: string; qty: string; value_paise: string; layers: number }>
      ).map((r) => ({
        variantId: r.variant_id,
        quantityOnHand: r.qty,
        valuePaise: bigintToPaise(BigInt(r.value_paise)),
        layerCount: r.layers,
      }));
      return {
        businessId,
        currency: 'INR' as const,
        valuationMethod: 'FIFO' as const,
        totalValuePaise: positions.reduce((sum, p) => sum + p.valuePaise, 0),
        positions,
      };
    });
  }

  /** What is physically on the shelf, earliest expiry first. */
  async listBatches(businessId: string, variantId?: string) {
    const today = getCurrentIstDateString();
    return this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT id, variant_id, batch_code, expiry_date::text AS expiry_date, on_hand_qty
        FROM inventory_batches
        WHERE business_id = ${businessId} AND on_hand_qty > 0
          ${variantId ? sql`AND variant_id = ${variantId}` : sql``}
        ORDER BY expiry_date NULLS LAST, first_received_at, id
      `);
      return {
        batches: (res.rows as Array<Record<string, string | null>>).map((b) => ({
          id: b.id,
          variantId: b.variant_id,
          batchCode: b.batch_code || null,
          expiryDate: b.expiry_date,
          onHandQty: b.on_hand_qty,
          isExpired: Boolean(b.expiry_date && b.expiry_date < today),
        })),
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

  /**
   * Closes a shortage as "goods were in the shop but never recorded". The missing units are brought
   * in at the last known cost and issued to the sale, so the estimate is explicit and audited.
   */
  async resolveShortage(
    businessId: string,
    shortageId: string,
    actorId: string,
    correlationId: string,
    input: { approve: boolean; notes?: string },
  ) {
    return this.db.withTenant(businessId, async (tx) => {
      const peek = await tx
        .select()
        .from(inventoryShortages)
        .where(and(eq(inventoryShortages.businessId, businessId), eq(inventoryShortages.id, shortageId)))
        .limit(1);
      if (!peek[0]) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Shortage not found');
      const { variantId } = peek[0];

      if (!input.approve) {
        await this.audit.record(tx, {
          businessId, actorType: 'USER', actorId, action: 'SHORTAGE_KEPT_OPEN',
          entityType: 'inventory_shortage', entityId: shortageId, correlationId,
          metadata: { notes: input.notes ?? null },
        });
        return { id: shortageId, status: peek[0].status };
      }

      const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
      const ref = { businessId, locationId: location.id, variantId };
      await this.stock.lockVariantsInTx(tx, businessId, [variantId]);
      const [shortage] = await tx
        .select()
        .from(inventoryShortages)
        .where(and(eq(inventoryShortages.businessId, businessId), eq(inventoryShortages.id, shortageId)))
        .for('update');
      if (shortage!.status !== 'OPEN') {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'Shortage is already resolved');
      }

      const missingQty = subDecimals(shortage!.shortageQty, shortage!.settledQty);
      const unitCost = await this.lastKnownUnitCostInTx(tx, ref);
      const costPaise = multiplyQtyByDecimalPaise(missingQty, unitCost);
      if (costPaise <= 0) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'No cost is known for this item: record its goods receipt, or set a purchase price first',
        );
      }
      const today = getCurrentIstDateString();
      await this.stock.receiveInTx(tx, {
        ...ref, movementType: 'STOCKTAKE_ADJUSTMENT', baseQty: missingQty, totalCostPaise: costPaise,
        sourceType: 'SHORTAGE', sourceId: shortageId, actorId, correlationId,
      });
      await this.postAdjustmentInTx(tx, {
        businessId, actorId, correlationId, date: today, sourceType: 'SHORTAGE_RESOLUTION',
        sourceId: shortageId, description: 'Unrecorded stock found for an oversold item',
        gainPaise: costPaise, lossPaise: 0,
      });
      const settlements = await this.stock.settleShortagesInTx(tx, {
        ...ref, shortageId, asOfDate: today, resolution: 'ESTIMATED_COST',
      });
      if (settlements.length === 0) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'This older shortage is not linked to one sale line; correct it with a stocktake',
        );
      }
      await this.stock.postSettlementsInTx(tx, {
        businessId, actorId, correlationId, date: today, sourceType: 'SHORTAGE_RESOLUTION',
        sourceId: shortageId, description: 'Cost of oversold item (estimated)', settlements,
      });
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'SHORTAGE_RESOLVED',
        entityType: 'inventory_shortage', entityId: shortageId, correlationId,
        metadata: { quantity: missingQty, estimatedCostPaise: costPaise, notes: input.notes ?? null },
      });
      return { id: shortageId, status: 'RESOLVED', estimatedCostPaise: costPaise };
    });
  }

  // --- Stocktakes ---

  async createStocktake(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateStocktakeSchema, rawBody);
    const res = await this.idempotency.execute({
      businessId, actorId, idempotencyKey: idempotencyKey ?? crypto.randomUUID(), payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const requested = [...new Set(dto.variantIds ?? [])];
        const variants = await tx
          .select()
          .from(productVariants)
          .where(
            and(
              eq(productVariants.businessId, businessId),
              ...(requested.length > 0 ? [inArray(productVariants.id, requested)] : []),
            ),
          )
          .orderBy(asc(productVariants.sku));
        if (requested.length > 0 && variants.length !== requested.length) {
          throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Some of the items to count were not found');
        }
        if (variants.length === 0) {
          throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'There are no items to count');
        }

        const seq = await this.sequences.nextNumber(tx, businessId, 'ST', dto.stocktakeDate);
        const [st] = await tx
          .insert(stocktakes)
          .values({
            businessId, locationId: location.id, stocktakeNumber: seq.formatted,
            stocktakeDate: dto.stocktakeDate, blindCount: dto.blindCount, status: 'DRAFT',
            notes: dto.notes ?? null, createdByActorId: actorId,
          })
          .returning();

        const lines: Array<Record<string, unknown>> = [];
        for (const variant of variants) {
          const ref = { businessId, locationId: location.id, variantId: variant.id };
          const { onHandQty } = await this.stock.getPositionInTx(tx, ref);
          const [line] = await tx
            .insert(stocktakeLines)
            .values({
              businessId, stocktakeId: st!.id, variantId: variant.id, systemQty: onHandQty,
              unitCostPaise: await this.lastKnownUnitCostInTx(tx, ref),
            })
            .returning();
          lines.push({
            id: line!.id,
            variantId: variant.id,
            // A blind count must not reveal the expected quantity to the person counting.
            ...(dto.blindCount ? {} : { systemQty: onHandQty }),
            countedQty: line!.countedQty,
          });
        }
        await this.audit.record(tx, {
          businessId, actorType: 'USER', actorId, action: 'STOCKTAKE_CREATED',
          entityType: 'stocktake', entityId: st!.id, correlationId,
          metadata: { stocktakeNumber: seq.formatted, items: lines.length, blindCount: dto.blindCount },
        });
        return {
          id: st!.id, stocktakeNumber: st!.stocktakeNumber, stocktakeDate: st!.stocktakeDate,
          blindCount: st!.blindCount, status: st!.status, lines,
        };
      },
    });
    return res.response;
  }

  async getStocktake(businessId: string, stocktakeId: string, permissions: readonly string[]) {
    return this.db.withTenant(businessId, async (tx) => {
      const [st] = await tx
        .select()
        .from(stocktakes)
        .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));
      if (!st) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake not found');
      const lines = await tx
        .select()
        .from(stocktakeLines)
        .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.stocktakeId, stocktakeId)));
      const showBook =
        !st.blindCount || st.status === 'APPROVED' || permissions.includes('commerce.stocktake.approve');
      return {
        id: st.id, stocktakeNumber: st.stocktakeNumber, stocktakeDate: st.stocktakeDate,
        blindCount: st.blindCount, status: st.status, notes: st.notes,
        adjustmentJournalId: st.adjustmentJournalId,
        lines: lines.map((l) => ({
          id: l.id, variantId: l.variantId, countedQty: l.countedQty, countRound: l.countRound,
          needsRecount: l.needsRecount,
          ...(showBook
            ? {
                systemQty: l.systemQty, varianceQty: l.varianceQty,
                varianceValuePaise: l.varianceValuePaise === null ? null : bigintToPaise(l.varianceValuePaise),
              }
            : {}),
        })),
      };
    });
  }

  /**
   * Records counts against the book quantity at this moment. Trading can continue afterwards:
   * approval applies the difference found here, it never overwrites the current stock.
   */
  async submitStocktakeCount(
    businessId: string,
    stocktakeId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(SubmitStocktakeCountSchema, rawBody);
    const variantIds = dto.lines.map((l) => l.variantId);
    if (new Set(variantIds).size !== variantIds.length) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Each item can be counted once per submission');
    }

    return this.db.withTenant(businessId, async (tx) => {
      const st = await this.lockStocktakeInTx(tx, businessId, stocktakeId);
      if (st.status === 'APPROVED' || st.status === 'CANCELLED') {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, `Stocktake already ${st.status}`);
      }
      await this.stock.lockVariantsInTx(tx, businessId, variantIds);
      const lines = await tx
        .select()
        .from(stocktakeLines)
        .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.stocktakeId, stocktakeId)));
      const byVariant = new Map(lines.map((l) => [l.variantId, l]));

      for (const entry of dto.lines) {
        const line = byVariant.get(entry.variantId);
        if (!line) {
          throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake line not found');
        }
        const ref = { businessId, locationId: st.locationId, variantId: entry.variantId };
        const { onHandQty: systemQty } = await this.stock.getPositionInTx(tx, ref);
        const unitCostPaise = await this.lastKnownUnitCostInTx(tx, ref);
        const varianceQty = subDecimals(entry.countedQty, systemQty);
        const countRound = line.countRound + 1;
        await tx
          .update(stocktakeLines)
          .set({
            systemQty, unitCostPaise, countedQty: entry.countedQty, varianceQty,
            varianceValuePaise: paiseToBigint(multiplyQtyByDecimalPaise(varianceQty, unitCostPaise)),
            countRound, needsRecount: false,
          })
          .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.id, line.id)));
        await tx.insert(stocktakeCounts).values({
          businessId, stocktakeId, variantId: entry.variantId, round: countRound,
          countedQty: entry.countedQty, systemQty, countedByActorId: actorId,
        });
      }

      const counted = new Set(variantIds);
      const recountPending = lines.filter((l) => l.needsRecount && !counted.has(l.variantId)).length;
      const uncountedItems = lines.filter((l) => l.countedQty === null && !counted.has(l.variantId)).length;
      const status = recountPending > 0 ? 'RECOUNT' : 'COUNTED';
      await tx
        .update(stocktakes)
        .set({ status, countedByActorId: actorId })
        .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'STOCKTAKE_COUNTED',
        entityType: 'stocktake', entityId: stocktakeId, correlationId,
        metadata: { items: dto.lines.length, uncountedItems, recountPending },
      });
      return { id: stocktakeId, status, uncountedItems, recountPending };
    });
  }

  async requestRecount(
    businessId: string,
    stocktakeId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(RecountStocktakeSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const st = await this.lockStocktakeInTx(tx, businessId, stocktakeId);
      if (st.status !== 'COUNTED' && st.status !== 'RECOUNT') {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, `A ${st.status} stocktake cannot be recounted`);
      }
      const marked = await tx
        .update(stocktakeLines)
        .set({ needsRecount: true })
        .where(
          and(
            eq(stocktakeLines.businessId, businessId),
            eq(stocktakeLines.stocktakeId, stocktakeId),
            ...(dto.variantIds ? [inArray(stocktakeLines.variantId, dto.variantIds)] : []),
          ),
        )
        .returning({ id: stocktakeLines.id });
      if (marked.length !== new Set(dto.variantIds ?? marked.map((m) => m.id)).size) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake line not found');
      }
      await tx
        .update(stocktakes)
        .set({ status: 'RECOUNT' })
        .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'STOCKTAKE_RECOUNT_REQUESTED',
        entityType: 'stocktake', entityId: stocktakeId, correlationId,
        metadata: { reason: dto.reason, items: marked.length },
      });
      return { id: stocktakeId, status: 'RECOUNT', items: marked.length };
    });
  }

  async cancelStocktake(
    businessId: string,
    stocktakeId: string,
    actorId: string,
    correlationId: string,
    notes?: string,
  ) {
    return this.db.withTenant(businessId, async (tx) => {
      const st = await this.lockStocktakeInTx(tx, businessId, stocktakeId);
      if (st.status === 'APPROVED' || st.status === 'CANCELLED') {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, `Stocktake already ${st.status}`);
      }
      await tx
        .update(stocktakes)
        .set({ status: 'CANCELLED', notes: notes ?? 'Rejected via approvals queue' })
        .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'STOCKTAKE_REJECTED',
        entityType: 'stocktake', entityId: stocktakeId, correlationId, metadata: { notes: notes ?? null },
      });
      return { id: stocktakeId, status: 'CANCELLED' };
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
    const result = await this.idempotency.execute({
      businessId, actorId, idempotencyKey: idempotencyKey ?? `st-approve-${stocktakeId}`,
      payload: { stocktakeId, notes: dto.notes ?? null, lossReasons: dto.lossReasons ?? [] },
      responseStatus: HttpStatus.OK,
      handler: async (tx) => {
        const st = await this.lockStocktakeInTx(tx, businessId, stocktakeId);
        if (st.status !== 'COUNTED') {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ErrorCodes.CONFLICT,
            `Stocktake must be COUNTED before approval (current: ${st.status})`,
          );
        }
        const counters = await tx
          .selectDistinct({ actorId: stocktakeCounts.countedByActorId })
          .from(stocktakeCounts)
          .where(and(eq(stocktakeCounts.businessId, businessId), eq(stocktakeCounts.stocktakeId, stocktakeId)));
        const selfApproved = st.createdByActorId === actorId || counters.some((c) => c.actorId === actorId);
        if (selfApproved && (await loadCommerceControlsInTx(tx, businessId)).preventSelfApproval) {
          throw new ApiException(
            HttpStatus.FORBIDDEN,
            ErrorCodes.FORBIDDEN,
            'Someone other than the person who created or counted this stocktake must approve it',
          );
        }

        const lines = await tx
          .select()
          .from(stocktakeLines)
          .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.stocktakeId, stocktakeId)));
        const changed = lines.filter((l) => l.varianceQty && compareDecimals(l.varianceQty, '0') !== 0);
        await this.stock.lockVariantsInTx(tx, businessId, changed.map((l) => l.variantId));

        let gainPaise = 0;
        let lossPaise = 0;
        for (const line of changed) {
          const varianceQty = line.varianceQty!;
          const ref = { businessId, locationId: st.locationId, variantId: line.variantId };
          if (compareDecimals(varianceQty, '0') > 0) {
            const cost = multiplyQtyByDecimalPaise(varianceQty, line.unitCostPaise);
            await this.stock.receiveInTx(tx, {
              ...ref, movementType: 'STOCKTAKE_ADJUSTMENT', baseQty: varianceQty, totalCostPaise: cost,
              sourceType: 'STOCKTAKE', sourceId: stocktakeId, actorId, correlationId,
            });
            gainPaise += cost;
            continue;
          }
          const missingQty = varianceQty.slice(1);
          const { onHandQty } = await this.stock.getPositionInTx(tx, ref);
          if (compareDecimals(onHandQty, missingQty) < 0) {
            throw new ApiException(
              HttpStatus.CONFLICT,
              ErrorCodes.CONFLICT,
              'Stock has moved since the count and the adjustment would make it negative; recount this item',
              { details: { variantId: line.variantId, onHandQty, missingQty } },
            );
          }
          const issued = await this.stock.issueInTx(tx, {
            ...ref, movementType: 'STOCKTAKE_ADJUSTMENT', baseQty: missingQty, sourceType: 'STOCKTAKE',
            sourceId: stocktakeId, actorId, correlationId, asOfDate: st.stocktakeDate,
            allowExpired: true, onDeficit: 'REJECT',
          });
          lossPaise += issued.totalCostPaise;
          // The count showed an estimate. Keep what the missing stock really cost.
          await tx
            .update(stocktakeLines)
            .set({ varianceValuePaise: paiseToBigint(-issued.totalCostPaise) })
            .where(and(eq(stocktakeLines.businessId, businessId), eq(stocktakeLines.id, line.id)));
          await recordStockLossInTx(tx, {
            businessId, actorId, lossDate: st.stocktakeDate, variantId: line.variantId, quantity: missingQty,
            costPaise: issued.totalCostPaise,
            reason: dto.lossReasons?.find((r) => r.variantId === line.variantId)?.reason ?? 'UNEXPLAINED_SHORTAGE',
            sourceType: 'STOCKTAKE', sourceId: stocktakeId, movementIds: [issued.movementId!],
          });
        }

        const adjustmentJournalId = await this.postAdjustmentInTx(tx, {
          businessId, actorId, correlationId, date: st.stocktakeDate, sourceType: 'STOCKTAKE',
          sourceId: stocktakeId, description: `Stocktake adjustment ${st.stocktakeNumber}`, gainPaise, lossPaise,
        });
        const netAdjustmentPaise = gainPaise - lossPaise;
        await tx
          .update(stocktakes)
          .set({ status: 'APPROVED', adjustmentJournalId, approvedByActorId: actorId, approvedAt: new Date() })
          .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)));
        await this.audit.record(tx, {
          businessId, actorType: 'USER', actorId, action: 'STOCKTAKE_APPROVED',
          entityType: 'stocktake', entityId: stocktakeId, correlationId,
          metadata: { gainPaise, lossPaise, netAdjustmentPaise, adjustmentJournalId, selfApproved, notes: dto.notes ?? null },
        });
        return {
          id: stocktakeId, status: 'APPROVED', gainPaise, lossPaise, netAdjustmentPaise, adjustmentJournalId,
          // Items nobody counted keep their book quantity.
          uncountedItems: lines.filter((l) => l.countedQty === null).length,
        };
      },
    });
    return result.response;
  }

  // --- Repacking ---

  /**
   * Stock the shop already owned when it started here. Allowed once per item and only before any
   * other movement; later differences belong in a stock count, where they need approval.
   */
  async createOpeningStock(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateOpeningStockSchema, rawBody);
    const invalid = (message: string, details?: Record<string, unknown>) =>
      new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message, { details });
    if (dto.asOfDate > getCurrentIstDateString()) throw invalid('Opening stock cannot be dated in the future');

    const res = await this.idempotency.execute({
      businessId, actorId, idempotencyKey: idempotencyKey ?? crypto.randomUUID(), payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const variantIds = [...new Set(dto.lines.map((l) => l.variantId))];
        await this.stock.lockVariantsInTx(tx, businessId, variantIds);

        const moved = await tx
          .selectDistinct({ variantId: inventoryMovements.variantId })
          .from(inventoryMovements)
          .where(and(eq(inventoryMovements.businessId, businessId), inArray(inventoryMovements.variantId, variantIds)));
        if (moved.length > 0) {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ErrorCodes.CONFLICT,
            'Some items already have stock records. Use a stock count to correct them.',
            { details: { variantIds: moved.map((m) => m.variantId) } },
          );
        }

        const lines: OpeningLine[] = [];
        for (const line of dto.lines) {
          const { product } = await this.getVariantWithProductInTx(tx, businessId, line.variantId);
          if (product.trackBatch && !line.batchCode) throw invalid(`"${product.name}" needs a batch code`);
          if (product.trackExpiry && !line.expiryDate) throw invalid(`"${product.name}" needs an expiry date`);
          const baseQty = await this.catalog.convertToBaseQtyInTx(
            tx, businessId, line.quantity, line.uomId ?? product.baseUomId, product.baseUomId,
          );
          lines.push({
            variantId: line.variantId, baseQty, costPaise: multiplyQtyByPaise(line.quantity, line.unitCostPaise),
            batchCode: line.batchCode ?? null, expiryDate: line.expiryDate ?? null,
          });
        }
        return this.recordOpeningStockInTx(tx, { businessId, actorId, correlationId, asOfDate: dto.asOfDate, lines });
      },
    });
    return res.response;
  }

  /** Puts the stock in and values it against the owner's capital. The items must not have moved before. */
  async recordOpeningStockInTx(
    tx: DbTransaction,
    input: { businessId: string; actorId: string; correlationId: string; asOfDate: string; lines: OpeningLine[] },
  ) {
    const { businessId, actorId, correlationId, asOfDate, lines } = input;
    const openingId = crypto.randomUUID();
    const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
    const totalCostPaise = lines.reduce((sum, l) => sum + l.costPaise, 0);
    if (totalCostPaise <= 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Opening stock must have a value');
    }
    for (const line of lines) {
      await this.stock.receiveInTx(tx, {
        businessId, locationId: location.id, variantId: line.variantId, movementType: 'OPENING_BALANCE',
        baseQty: line.baseQty, totalCostPaise: line.costPaise, sourceType: 'OPENING_BALANCE', sourceId: openingId,
        batchCode: line.batchCode ?? null, expiryDate: line.expiryDate ?? null, actorId, correlationId,
      });
    }
    const inventory = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INVENTORY);
    const capital = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OWNERS_CAPITAL);
    const journal = await this.journals.postJournalInTx(tx, {
      businessId, actorId, correlationId, entryDate: asOfDate, description: 'Opening stock',
      sourceType: 'OPENING_BALANCE', sourceId: openingId,
      lines: [
        { accountId: inventory.id, debitPaise: totalCostPaise, creditPaise: 0, memo: 'Opening stock' },
        { accountId: capital.id, debitPaise: 0, creditPaise: totalCostPaise, memo: 'Opening stock' },
      ],
    });
    await this.audit.record(tx, {
      businessId, actorType: 'USER', actorId, action: 'OPENING_STOCK_RECORDED',
      entityType: 'opening_stock', entityId: openingId, correlationId,
      metadata: { asOfDate, lineCount: lines.length, totalCostPaise },
    });
    return { openingId, asOfDate, lineCount: lines.length, totalCostPaise, journalEntryId: journal.id };
  }

  async repack(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(RepackJobSchema, rawBody);
    if (dto.sourceVariantId === dto.targetVariantId) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Repacking needs two different items');
    }
    if (dto.lossTreatment === 'EXPENSE' && !dto.expectedTargetQty) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'expectedTargetQty is needed to expense a loss');
    }
    const res = await this.idempotency.execute({
      businessId, actorId, idempotencyKey: idempotencyKey ?? crypto.randomUUID(), payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const jobId = crypto.randomUUID();
        const location = await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        await this.getVariantWithProductInTx(tx, businessId, dto.sourceVariantId);
        await this.getVariantWithProductInTx(tx, businessId, dto.targetVariantId);
        await this.stock.lockVariantsInTx(tx, businessId, [dto.sourceVariantId, dto.targetVariantId]);

        const issued = await this.stock.issueInTx(tx, {
          businessId, locationId: location.id, variantId: dto.sourceVariantId, movementType: 'REPACK_OUT',
          baseQty: dto.sourceQty, sourceType: 'REPACK', sourceId: jobId, actorId, correlationId,
          asOfDate: dto.jobDate, onDeficit: 'REJECT',
        });

        const varianceQty = dto.expectedTargetQty ? subDecimals(dto.targetQty, dto.expectedTargetQty) : null;
        const shortfall = varianceQty && compareDecimals(varianceQty, '0') < 0 ? varianceQty.slice(1) : null;
        const lossPaise =
          dto.lossTreatment === 'EXPENSE' && shortfall
            ? bigintToPaise(takeShare(BigInt(issued.totalCostPaise), shortfall, dto.expectedTargetQty!))
            : 0;
        const transferredCostPaise = issued.totalCostPaise - lossPaise;
        if (lossPaise > 0) {
          await recordStockLossInTx(tx, {
            businessId, actorId, lossDate: dto.jobDate, variantId: dto.sourceVariantId,
            // In source units: the share of the input that produced nothing.
            quantity: formatScaled(
              roundDivHalfUp(
                parseDecimalToScaled(dto.sourceQty, 6) * parseDecimalToScaled(shortfall!, 6),
                parseDecimalToScaled(dto.expectedTargetQty!, 6),
              ),
              6,
            ),
            costPaise: lossPaise, reason: dto.lossReason ?? 'THEFT_DAMAGE',
            sourceType: 'REPACK', sourceId: jobId, movementIds: [issued.movementId!],
          });
        }

        // New packs are only as fresh as the oldest stock that went into them.
        const expiryDate =
          issued.batches.map((b) => b.expiryDate).filter((d): d is string => d !== null).sort()[0] ?? null;
        await this.stock.receiveInTx(tx, {
          businessId, locationId: location.id, variantId: dto.targetVariantId, movementType: 'REPACK_IN',
          baseQty: dto.targetQty, totalCostPaise: transferredCostPaise, sourceType: 'REPACK', sourceId: jobId,
          batchCode: issued.batches.length === 1 ? issued.batches[0]!.batchCode : null, expiryDate,
          actorId, correlationId,
        });

        const journalEntryId = await this.postAdjustmentInTx(tx, {
          businessId, actorId, correlationId, date: dto.jobDate, sourceType: 'REPACK', sourceId: jobId,
          description: 'Repacking loss', gainPaise: 0, lossPaise,
        });
        await tx.insert(repackingJobs).values({
          id: jobId, businessId, jobDate: dto.jobDate,
          sourceVariantId: dto.sourceVariantId, sourceQty: dto.sourceQty,
          targetVariantId: dto.targetVariantId, targetQty: dto.targetQty,
          expectedTargetQty: dto.expectedTargetQty ?? null, varianceQty,
          sourceCostPaise: paiseToBigint(issued.totalCostPaise), lossPaise: paiseToBigint(lossPaise),
          journalEntryId, notes: dto.notes ?? null, createdByActorId: actorId,
        });

        const settlements = await this.stock.settleShortagesInTx(tx, {
          businessId, locationId: location.id, variantId: dto.targetVariantId,
          asOfDate: dto.jobDate, resolution: 'RECEIPT',
        });
        await this.stock.postSettlementsInTx(tx, {
          businessId, actorId, correlationId, date: dto.jobDate, sourceType: 'REPACK', sourceId: jobId,
          description: 'Cost of items sold before they were repacked', settlements,
        });
        await this.audit.record(tx, {
          businessId, actorType: 'USER', actorId, action: 'STOCK_REPACKED',
          entityType: 'repacking_job', entityId: jobId, correlationId,
          metadata: { sourceQty: dto.sourceQty, targetQty: dto.targetQty, varianceQty, lossPaise },
        });
        return {
          jobId, sourceVariantId: dto.sourceVariantId, targetVariantId: dto.targetVariantId,
          transferredCostPaise, varianceQty, lossPaise,
        };
      },
    });
    return res.response;
  }

  // --- internals ---

  private async lockStocktakeInTx(tx: DbTransaction, businessId: string, stocktakeId: string) {
    const [st] = await tx
      .select()
      .from(stocktakes)
      .where(and(eq(stocktakes.businessId, businessId), eq(stocktakes.id, stocktakeId)))
      .for('update');
    if (!st) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Stocktake not found');
    return st;
  }

  /** Average cost of stock on hand, else the latest receipt's cost, else the purchase price. */
  async lastKnownUnitCostInTx(
    tx: DbTransaction,
    ref: { businessId: string; locationId: string; variantId: string },
  ): Promise<string> {
    const position = await this.stock.getPositionInTx(tx, ref);
    if (compareDecimals(position.onHandQty, '0') > 0) {
      return unitCostDecimal(position.valuePaise, position.onHandQty);
    }
    const res = await tx.execute(sql`
      SELECT COALESCE(
        (SELECT l.unit_cost_paise FROM inventory_cost_layers l
          WHERE l.business_id = ${ref.businessId} AND l.variant_id = ${ref.variantId} AND l.unit_cost_paise > 0
          ORDER BY l.received_at DESC, l.id DESC LIMIT 1),
        (SELECT v.purchase_price_paise FROM product_variants v
          WHERE v.business_id = ${ref.businessId} AND v.id = ${ref.variantId}),
        0
      )::numeric(20,6) AS unit_cost
    `);
    return (res.rows[0] as { unit_cost: string }).unit_cost;
  }

  /** Gains and losses stay separate in the ledger so one cannot hide the other. */
  private async postAdjustmentInTx(
    tx: DbTransaction,
    input: {
      businessId: string; actorId: string; correlationId: string; date: string;
      sourceType: string; sourceId: string; description: string; gainPaise: number; lossPaise: number;
    },
  ): Promise<string | null> {
    const { gainPaise, lossPaise } = input;
    if (gainPaise === 0 && lossPaise === 0) return null;
    const inventory = await this.accounts.getByCodeInTx(tx, input.businessId, STARTER_COA_CODES.INVENTORY);
    const shrinkage = await this.accounts.getByCodeInTx(tx, input.businessId, STARTER_COA_CODES.INVENTORY_SHRINKAGE);
    const lines: JournalLineInput[] = [];
    if (lossPaise > 0) {
      lines.push({ accountId: shrinkage.id, debitPaise: lossPaise, creditPaise: 0, memo: 'Stock loss' });
      lines.push({ accountId: inventory.id, debitPaise: 0, creditPaise: lossPaise, memo: 'Stock loss' });
    }
    if (gainPaise > 0) {
      lines.push({ accountId: inventory.id, debitPaise: gainPaise, creditPaise: 0, memo: 'Stock found' });
      lines.push({ accountId: shrinkage.id, debitPaise: 0, creditPaise: gainPaise, memo: 'Stock found' });
    }
    const journal = await this.journals.postJournalInTx(tx, {
      businessId: input.businessId, actorId: input.actorId, correlationId: input.correlationId,
      entryDate: input.date, description: input.description, sourceType: input.sourceType,
      sourceId: input.sourceId, lines,
    });
    return journal.id;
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
