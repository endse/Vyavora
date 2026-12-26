import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreatePriceListSchema,
  CreateProductSchema,
  CreateUomConversionSchema,
  CreateUomSchema,
  SetPriceListItemsSchema,
  STANDARD_UNITS,
  type StandardUnitCode,
} from '@vyavora/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  inventoryLocations,
  priceListItems,
  priceLists,
  products,
  productTaxRates,
  productVariants,
  unitsOfMeasure,
  uomConversions,
} from '../../database/schema';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { pickPriceBreak } from './commerce-rules';
import { multiplyDecimals, multiplyQtyByPaise } from './pricing-tax';

function serializeVariant(row: typeof productVariants.$inferSelect) {
  return {
    id: row.id,
    businessId: row.businessId,
    productId: row.productId,
    sku: row.sku,
    barcode: row.barcode,
    name: row.name,
    sellingPricePaise: bigintToPaise(row.sellingPricePaise),
    purchasePricePaise: bigintToPaise(row.purchasePricePaise),
    maxDiscountPercent: row.maxDiscountPercent,
    priceIncludesTax: row.priceIncludesTax,
    lowStockQty: row.reorderLevel,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeProduct(
  row: typeof products.$inferSelect,
  variants: Array<typeof productVariants.$inferSelect>,
  currentTaxRate = row.taxRatePercent,
  unitCode: string | null = null,
  onHand: ReadonlyMap<string, string> = new Map(),
) {
  return {
    id: row.id,
    businessId: row.businessId,
    name: row.name,
    description: row.description,
    hsnSac: row.hsnSac,
    taxRatePercent: currentTaxRate,
    baseUomId: row.baseUomId,
    unitCode,
    reviewNote: row.reviewNote,
    stockMode: row.stockMode,
    pickingPolicy: row.pickingPolicy,
    trackBatch: row.trackBatch,
    trackExpiry: row.trackExpiry,
    isPublished: row.isPublished,
    status: row.status,
    variants: variants.map((v) => ({ ...serializeVariant(v), onHandQty: onHand.get(v.id) ?? '0.000000' })),
    createdAt: row.createdAt.toISOString(),
  };
}

/** A readable item code for shops that do not keep their own. */
export const newSku = () => `P-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

/** Opening date for a product's first rate, so back-dated documents find one. */
export const GST_START_DATE = '2017-07-01';

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async ensureDefaultLocationInTx(tx: DbTransaction, businessId: string) {
    const existing = await tx
      .select()
      .from(inventoryLocations)
      .where(
        and(
          eq(inventoryLocations.businessId, businessId),
          eq(inventoryLocations.isDefault, true),
        ),
      )
      .limit(1);

    if (existing[0]) {
      return existing[0];
    }

    const [created] = await tx
      .insert(inventoryLocations)
      .values({
        businessId,
        code: 'MAIN',
        name: 'Main Store',
        isDefault: true,
      })
      .onConflictDoNothing()
      .returning();

    if (created) {
      return created;
    }

    const [fetched] = await tx
      .select()
      .from(inventoryLocations)
      .where(and(eq(inventoryLocations.businessId, businessId), eq(inventoryLocations.code, 'MAIN')))
      .limit(1);
    return fetched!;
  }

  /** The shop's own unit with this code, added on first use. */
  async ensureUnitInTx(tx: DbTransaction, businessId: string, code: StandardUnitCode): Promise<string> {
    const unit = STANDARD_UNITS.find((u) => u.code === code)!;
    await tx
      .insert(unitsOfMeasure)
      .values({ businessId, code: unit.code, name: unit.name, dimension: unit.dimension, isBase: true })
      .onConflictDoNothing();
    const [row] = await tx
      .select({ id: unitsOfMeasure.id })
      .from(unitsOfMeasure)
      .where(and(eq(unitsOfMeasure.businessId, businessId), eq(unitsOfMeasure.code, code)));
    return row!.id;
  }

  async listLocations(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) => {
      await this.ensureDefaultLocationInTx(tx, businessId);
      return tx
        .select()
        .from(inventoryLocations)
        .where(eq(inventoryLocations.businessId, businessId))
        .orderBy(asc(inventoryLocations.code));
    });
    return { locations: rows };
  }

  async createUom(businessId: string, rawBody: unknown) {
    const dto = parseWithZod(CreateUomSchema, rawBody);
    try {
      return await this.db.withTenant(businessId, async (tx) => {
        const [row] = await tx
          .insert(unitsOfMeasure)
          .values({
            businessId,
            code: dto.code.toUpperCase(),
            name: dto.name,
            dimension: dto.dimension,
            isBase: dto.isBase,
          })
          .returning();
        return row!;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `UOM code "${dto.code.toUpperCase()}" already exists`,
        );
      }
      throw error;
    }
  }

  async listUoms(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(unitsOfMeasure)
        .where(eq(unitsOfMeasure.businessId, businessId))
        .orderBy(asc(unitsOfMeasure.code)),
    );
    return { uoms: rows };
  }

  async createUomConversion(businessId: string, rawBody: unknown) {
    const dto = parseWithZod(CreateUomConversionSchema, rawBody);
    if (dto.fromUomId === dto.toUomId) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'fromUomId and toUomId must differ',
      );
    }

    return this.db.withTenant(businessId, async (tx) => {
      const uoms = await tx
        .select()
        .from(unitsOfMeasure)
        .where(
          and(
            eq(unitsOfMeasure.businessId, businessId),
            inArray(unitsOfMeasure.id, [dto.fromUomId, dto.toUomId]),
          ),
        );
      if (uoms.length !== 2) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Unit of measure not found');
      }
      // Packs can hold anything, but kilograms never convert to litres.
      const measured = new Set(uoms.map((u) => u.dimension).filter((d) => d !== 'PACK'));
      if (measured.size > 1) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.VALIDATION_ERROR,
          `Cannot convert between ${[...measured].join(' and ')}`,
        );
      }
      const [row] = await tx
        .insert(uomConversions)
        .values({ businessId, fromUomId: dto.fromUomId, toUomId: dto.toUomId, factor: dto.factor })
        .onConflictDoNothing()
        .returning();
      if (!row) {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'This conversion already exists');
      }
      return row;
    });
  }

  async convertToBaseQtyInTx(
    tx: DbTransaction,
    businessId: string,
    quantity: string,
    fromUomId: string,
    baseUomId: string,
  ): Promise<string> {
    if (fromUomId === baseUomId) {
      return quantity;
    }
    const convRows = await tx
      .select()
      .from(uomConversions)
      .where(
        and(
          eq(uomConversions.businessId, businessId),
          eq(uomConversions.fromUomId, fromUomId),
          eq(uomConversions.toUomId, baseUomId),
        ),
      )
      .limit(1);

    const conv = convRows[0];
    if (!conv) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        `Missing UOM conversion factor from ${fromUomId} to base UOM ${baseUomId}`,
      );
    }
    return multiplyDecimals(quantity, conv.factor);
  }

  /** GST rate per product on a date, for products whose rate has been changed with a start date. */
  async effectiveTaxRatesInTx(tx: DbTransaction, businessId: string, onDate: string) {
    const res = await tx.execute(sql`
      SELECT DISTINCT ON (product_id) product_id, rate_percent
      FROM product_tax_rates
      WHERE business_id = ${businessId} AND effective_from <= ${onDate}
      ORDER BY product_id, effective_from DESC
    `);
    return new Map(
      (res.rows as Array<{ product_id: string; rate_percent: string }>).map((r) => [r.product_id, r.rate_percent]),
    );
  }

  /** The customer's price list when it covers the item, otherwise the item's own selling price. */
  async resolveListPriceInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      variant: typeof productVariants.$inferSelect;
      uomId: string;
      baseUomId: string;
      quantity: string;
      priceListId: string | null;
      onDate: string;
    },
  ): Promise<{ pricePaise: number; source: 'PRICE_LIST' | 'BASE_PRICE' }> {
    if (input.priceListId) {
      const items = await tx
        .select()
        .from(priceListItems)
        .innerJoin(
          priceLists,
          and(eq(priceLists.businessId, priceListItems.businessId), eq(priceLists.id, priceListItems.priceListId)),
        )
        .where(
          and(
            eq(priceListItems.businessId, input.businessId),
            eq(priceListItems.priceListId, input.priceListId),
            eq(priceListItems.variantId, input.variant.id),
            eq(priceListItems.uomId, input.uomId),
            eq(priceLists.isActive, true),
            sql`${priceListItems.validFrom} <= ${input.onDate}`,
            sql`(${priceListItems.validTo} IS NULL OR ${priceListItems.validTo} >= ${input.onDate})`,
          ),
        );
      const match = pickPriceBreak(items.map((i) => i.price_list_items), input.quantity);
      if (match) return { pricePaise: bigintToPaise(match.pricePaise), source: 'PRICE_LIST' };
    }
    // The selling price is per base unit, so a box costs its contents.
    const factor = await this.convertToBaseQtyInTx(tx, input.businessId, '1.000000', input.uomId, input.baseUomId);
    return { pricePaise: multiplyQtyByPaise(factor, input.variant.sellingPricePaise), source: 'BASE_PRICE' };
  }

  async createPriceList(businessId: string, rawBody: unknown) {
    const dto = parseWithZod(CreatePriceListSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const [row] = await tx.insert(priceLists).values({ businessId, name: dto.name }).onConflictDoNothing().returning();
      if (!row) {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'A price list with this name already exists');
      }
      return row;
    });
  }

  async listPriceLists(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const lists = await tx.select().from(priceLists).where(eq(priceLists.businessId, businessId)).orderBy(asc(priceLists.name));
      const items = await tx.select().from(priceListItems).where(eq(priceListItems.businessId, businessId));
      return {
        priceLists: lists.map((l) => ({
          ...l,
          items: items
            .filter((i) => i.priceListId === l.id)
            .map((i) => ({
              id: i.id, variantId: i.variantId, uomId: i.uomId, minQty: i.minQty,
              pricePaise: bigintToPaise(i.pricePaise), validFrom: i.validFrom, validTo: i.validTo,
            })),
        })),
      };
    });
  }

  /** Adds prices, or replaces the price at the same item, unit, quantity break and start date. */
  async setPriceListItems(businessId: string, actorId: string, correlationId: string, priceListId: string, rawBody: unknown) {
    const dto = parseWithZod(SetPriceListItemsSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      const [list] = await tx
        .select()
        .from(priceLists)
        .where(and(eq(priceLists.businessId, businessId), eq(priceLists.id, priceListId)))
        .for('update');
      if (!list) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Price list not found');
      for (const item of dto.items) {
        const [found] = await tx
          .select({ baseUomId: products.baseUomId })
          .from(productVariants)
          .innerJoin(products, and(eq(products.businessId, productVariants.businessId), eq(products.id, productVariants.productId)))
          .where(and(eq(productVariants.businessId, businessId), eq(productVariants.id, item.variantId)));
        if (!found) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Product variant not found');
        const uomId = item.uomId ?? found.baseUomId;
        await this.convertToBaseQtyInTx(tx, businessId, '1.000000', uomId, found.baseUomId);
        const price = { pricePaise: paiseToBigint(item.pricePaise), validTo: item.validTo ?? null };
        await tx
          .insert(priceListItems)
          .values({ businessId, priceListId, variantId: item.variantId, uomId, minQty: item.minQty, validFrom: item.validFrom, ...price })
          .onConflictDoUpdate({
            target: [
              priceListItems.businessId, priceListItems.priceListId, priceListItems.variantId,
              priceListItems.uomId, priceListItems.minQty, priceListItems.validFrom,
            ],
            set: price,
          });
      }
      await this.audit.record(tx, {
        businessId, actorType: 'USER', actorId, action: 'PRICE_LIST_UPDATED', entityType: 'price_list',
        entityId: priceListId, correlationId, metadata: { items: dto.items },
      });
      return { id: priceListId, itemsSaved: dto.items.length };
    });
  }

  async createProduct(businessId: string, rawBody: unknown) {
    const dto = parseWithZod(CreateProductSchema, rawBody);

    try {
      return await this.db.withTenant(businessId, async (tx) => {
        // Ensure default single location exists on first catalog setup (PD-062)
        await this.ensureDefaultLocationInTx(tx, businessId);

        const [product] = await tx
          .insert(products)
          .values({
            businessId,
            name: dto.name,
            description: dto.description ?? null,
            hsnSac: dto.hsnSac ?? null,
            taxRatePercent: dto.taxRatePercent,
            baseUomId: dto.baseUomId ?? (await this.ensureUnitInTx(tx, businessId, dto.unitCode!)),
            reviewNote: dto.reviewNote ?? null,
            stockMode: dto.stockMode,
            pickingPolicy: dto.pickingPolicy,
            trackBatch: dto.trackBatch,
            trackExpiry: dto.trackExpiry,
            isPublished: dto.isPublished ?? false,
          })
          .returning();

        await tx.insert(productTaxRates).values({
          businessId,
          productId: product!.id,
          ratePercent: dto.taxRatePercent,
          effectiveFrom: GST_START_DATE,
        });

        const createdVariants: Array<typeof productVariants.$inferSelect> = [];
        for (const v of dto.variants) {
          const [variant] = await tx
            .insert(productVariants)
            .values({
              businessId,
              productId: product!.id,
              sku: v.sku ?? newSku(),
              barcode: v.barcode ?? null,
              name: v.name,
              sellingPricePaise: paiseToBigint(v.sellingPricePaise),
              purchasePricePaise: paiseToBigint(v.purchasePricePaise ?? 0),
              maxDiscountPercent: v.maxDiscountPercent ?? '10.0000',
              priceIncludesTax: v.priceIncludesTax,
              reorderLevel: v.lowStockQty ?? null,
            })
            .returning();
          createdVariants.push(variant!);
        }

        return serializeProduct(product!, createdVariants, dto.taxRatePercent, dto.unitCode ?? null);
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'Duplicate product SKU or barcode in this business',
        );
      }
      throw error;
    }
  }

  async listProducts(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const prodRows = await tx
        .select()
        .from(products)
        .where(eq(products.businessId, businessId))
        .orderBy(asc(products.name));

      if (prodRows.length === 0) {
        return { products: [] };
      }

      const ids = prodRows.map((p) => p.id);
      const varRows = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.businessId, businessId),
            inArray(productVariants.productId, ids),
          ),
        )
        .orderBy(asc(productVariants.sku));

      const rates = await this.effectiveTaxRatesInTx(tx, businessId, getCurrentIstDateString());
      const units = await tx
        .select({ id: unitsOfMeasure.id, code: unitsOfMeasure.code })
        .from(unitsOfMeasure)
        .where(eq(unitsOfMeasure.businessId, businessId));
      const unitCodes = new Map(units.map((u) => [u.id, u.code]));
      const stock = await tx.execute(sql`
        SELECT variant_id, SUM(remaining_qty)::numeric(20,6) AS qty FROM inventory_cost_layers
        WHERE business_id = ${businessId} AND remaining_qty > 0 GROUP BY variant_id
      `);
      const onHand = new Map((stock.rows as Array<{ variant_id: string; qty: string }>).map((r) => [r.variant_id, r.qty]));
      const byProduct = new Map<string, Array<typeof productVariants.$inferSelect>>();
      for (const v of varRows) {
        const list = byProduct.get(v.productId) ?? [];
        list.push(v);
        byProduct.set(v.productId, list);
      }

      return {
        products: prodRows.map((p) =>
          serializeProduct(p, byProduct.get(p.id) ?? [], rates.get(p.id), unitCodes.get(p.baseUomId) ?? null, onHand),
        ),
      };
    });
  }

  async findVariantByBarcode(businessId: string, barcode: string) {
    const row = await this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.businessId, businessId),
            eq(productVariants.barcode, barcode.trim()),
          ),
        )
        .limit(1);
      return rows[0];
    });
    if (!row) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Variant not found for barcode');
    }
    return serializeVariant(row);
  }
}
