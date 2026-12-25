import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ImportProductsSchema, type StandardUnitCode } from '@vyavora/contracts';
import { eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { paiseToBigint } from '../../common/money';
import { products, productTaxRates, productVariants } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CatalogService, GST_START_DATE, newSku } from './catalog.service';
import { computeInclusiveLineTax } from './commerce-rules';
import { InventoryService } from './inventory.service';
import { compareDecimals, multiplyQtyByPaise } from './pricing-tax';

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Loads a shop's whole product list, with its opening stock, or nothing at all. */
@Injectable()
export class ProductImportService {
  constructor(
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async importProducts(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(ImportProductsSchema, rawBody);
    const invalid = (message: string, details?: Record<string, unknown>) =>
      new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message, { details });
    if (dto.asOfDate > getCurrentIstDateString()) throw invalid('Opening stock cannot be dated in the future');
    dto.rows.forEach((row, i) => {
      if (compareDecimals(row.openingQty, '0') > 0 && row.costPaise === 0) {
        throw invalid(`"${row.name}" has stock but no cost`, { row: i });
      }
    });

    const res = await this.idempotency.execute({
      businessId, actorId, idempotencyKey: idempotencyKey ?? crypto.randomUUID(), payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        // Two imports of the same list at once must not both find the shop empty.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`product-import:${businessId}`}))`);
        const present = await tx.select({ name: products.name }).from(products).where(eq(products.businessId, businessId));
        const known = new Set(present.map((p) => nameKey(p.name)));
        const repeated = [...new Set(dto.rows.filter((r) => known.has(nameKey(r.name))).map((r) => r.name))];
        if (repeated.length > 0 && !dto.skipExisting) {
          throw new ApiException(
            HttpStatus.CONFLICT, ErrorCodes.CONFLICT,
            `${repeated.length} of these items are already in your products`, { details: { names: repeated.slice(0, 50) } },
          );
        }
        const rows = dto.rows.filter((r) => !known.has(nameKey(r.name)));
        const skipped = dto.rows.length - rows.length;
        if (rows.length === 0) return { created: 0, skipped, openingStock: null, items: [] };

        await this.catalog.ensureDefaultLocationInTx(tx, businessId);
        const units = new Map<StandardUnitCode, string>();
        for (const code of new Set(rows.map((r) => r.unitCode))) {
          units.set(code, await this.catalog.ensureUnitInTx(tx, businessId, code));
        }
        /** Stock is valued before GST, because a regular GST shop claims the GST back. */
        const beforeTax = (paise: number, taxRatePercent: string) =>
          dto.costIncludesTax
            ? computeInclusiveLineTax({ netPaise: paise, taxRatePercent, taxMode: 'INTRASTATE' }).taxablePaise
            : paise;

        const items = rows.map((row) => ({ row, productId: crypto.randomUUID(), variantId: crypto.randomUUID() }));
        await tx.insert(products).values(
          items.map(({ row, productId }) => ({
            id: productId, businessId, name: row.name, hsnSac: row.hsnSac ?? null, taxRatePercent: row.taxRatePercent,
            baseUomId: units.get(row.unitCode)!, reviewNote: row.reviewNote ?? null,
          })),
        );
        await tx.insert(productTaxRates).values(
          items.map(({ row, productId }) => ({
            businessId, productId, ratePercent: row.taxRatePercent, effectiveFrom: GST_START_DATE,
          })),
        );
        await tx.insert(productVariants).values(
          items.map(({ row, productId, variantId }) => ({
            id: variantId, businessId, productId, sku: newSku(), name: 'Standard',
            sellingPricePaise: paiseToBigint(row.sellingPricePaise),
            purchasePricePaise: paiseToBigint(beforeTax(row.costPaise, row.taxRatePercent)),
            priceIncludesTax: true,
          })),
        );

        const stocked = items.filter(({ row }) => compareDecimals(row.openingQty, '0') > 0);
        const openingStock = stocked.length
          ? await this.inventory.recordOpeningStockInTx(tx, {
              businessId, actorId, correlationId, asOfDate: dto.asOfDate,
              lines: stocked.map(({ row, variantId }) => ({
                variantId, baseQty: row.openingQty,
                costPaise: beforeTax(multiplyQtyByPaise(row.openingQty, row.costPaise), row.taxRatePercent),
              })),
            })
          : null;
        await this.audit.record(tx, {
          businessId, actorType: 'USER', actorId, action: 'PRODUCTS_IMPORTED', entityType: 'product',
          entityId: items[0]!.productId, correlationId,
          metadata: { created: items.length, skipped, openingStockPaise: openingStock?.totalCostPaise ?? 0 },
        });
        return {
          created: items.length, skipped, openingStock,
          items: items.map(({ row, productId, variantId }) => ({ productId, variantId, name: row.name })),
        };
      },
    });
    return res.response;
  }
}
