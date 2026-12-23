import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateProductSchema,
  CreateUomConversionSchema,
  CreateUomSchema,
} from '@vyavora/contracts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  inventoryLocations,
  products,
  productVariants,
  unitsOfMeasure,
  uomConversions,
} from '../../database/schema';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { multiplyDecimals } from './pricing-tax';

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
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeProduct(
  row: typeof products.$inferSelect,
  variants: Array<typeof productVariants.$inferSelect>,
) {
  return {
    id: row.id,
    businessId: row.businessId,
    name: row.name,
    description: row.description,
    hsnSac: row.hsnSac,
    taxRatePercent: row.taxRatePercent,
    baseUomId: row.baseUomId,
    stockMode: row.stockMode,
    pickingPolicy: row.pickingPolicy,
    trackBatch: row.trackBatch,
    trackExpiry: row.trackExpiry,
    isPublished: row.isPublished,
    status: row.status,
    variants: variants.map(serializeVariant),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class CatalogService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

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
      const [row] = await tx
        .insert(uomConversions)
        .values({
          businessId,
          fromUomId: dto.fromUomId,
          toUomId: dto.toUomId,
          factor: dto.factor,
        })
        .returning();
      return row!;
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
            baseUomId: dto.baseUomId,
            stockMode: dto.stockMode,
            pickingPolicy: dto.pickingPolicy,
            trackBatch: dto.trackBatch,
            trackExpiry: dto.trackExpiry,
            isPublished: dto.isPublished ?? false,
          })
          .returning();

        const createdVariants: Array<typeof productVariants.$inferSelect> = [];
        for (const v of dto.variants) {
          const [variant] = await tx
            .insert(productVariants)
            .values({
              businessId,
              productId: product!.id,
              sku: v.sku,
              barcode: v.barcode ?? null,
              name: v.name,
              sellingPricePaise: paiseToBigint(v.sellingPricePaise),
              purchasePricePaise: paiseToBigint(v.purchasePricePaise ?? 0),
              maxDiscountPercent: v.maxDiscountPercent ?? '10.0000',
            })
            .returning();
          createdVariants.push(variant!);
        }

        return serializeProduct(product!, createdVariants);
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

      const byProduct = new Map<string, Array<typeof productVariants.$inferSelect>>();
      for (const v of varRows) {
        const list = byProduct.get(v.productId) ?? [];
        list.push(v);
        byProduct.set(v.productId, list);
      }

      return {
        products: prodRows.map((p) => serializeProduct(p, byProduct.get(p.id) ?? [])),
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
