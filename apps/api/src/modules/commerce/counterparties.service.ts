import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateCustomerSchema,
  CreateSupplierSchema,
} from '@vyavora/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businessCustomers,
  businessSuppliers,
  customerAccounts,
  priceLists,
  supplierAccounts,
} from '../../database/schema';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';

function serializeCustomer(row: typeof businessCustomers.$inferSelect) {
  return {
    id: row.id,
    businessId: row.businessId,
    customerAccountId: row.customerAccountId,
    displayName: row.displayName,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    creditLimitPaise: bigintToPaise(row.creditLimitPaise),
    priceListId: row.priceListId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeSupplier(row: typeof businessSuppliers.$inferSelect) {
  return {
    id: row.id,
    businessId: row.businessId,
    supplierAccountId: row.supplierAccountId,
    displayName: row.displayName,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    creditTermsDays: row.creditTermsDays,
    poAcceptanceMethod: row.poAcceptanceMethod,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function requirePriceListInTx(tx: DbTransaction, businessId: string, priceListId: string) {
  const [list] = await tx
    .select({ id: priceLists.id })
    .from(priceLists)
    .where(and(eq(priceLists.businessId, businessId), eq(priceLists.id, priceListId)));
  if (!list) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Price list not found');
}

@Injectable()
export class CounterpartiesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async createCustomer(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(CreateCustomerSchema, rawBody);

    // Resolve or create global immutable customer_account UUID (ADR-007)
    const customerAccountId = await this.db.withSystemTx(async (tx) => {
      if (dto.phone) {
        const existing = await tx
          .select()
          .from(customerAccounts)
          .where(eq(customerAccounts.verifiedPhone, dto.phone))
          .limit(1);
        if (existing[0]) {
          return existing[0].id;
        }
      }
      const [created] = await tx
        .insert(customerAccounts)
        .values({
          verifiedPhone: dto.phone ?? null,
          identityState: 'UNCLAIMED',
        })
        .returning();
      return created!.id;
    });

    try {
      return await this.db.withTenant(businessId, async (tx) => {
        if (dto.priceListId) await requirePriceListInTx(tx, businessId, dto.priceListId);
        const [row] = await tx
          .insert(businessCustomers)
          .values({
            businessId,
            customerAccountId,
            displayName: dto.displayName,
            phone: dto.phone ?? null,
            email: dto.email ?? null,
            gstin: dto.gstin ?? null,
            creditLimitPaise: paiseToBigint(dto.creditLimitPaise ?? 0),
            priceListId: dto.priceListId ?? null,
          })
          .returning();

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'CUSTOMER_CREATED',
          entityType: 'business_customer',
          entityId: row!.id,
          correlationId,
          metadata: { customerAccountId },
        });

        return serializeCustomer(row!);
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'Customer with this phone already exists in this business',
        );
      }
      throw error;
    }
  }

  async listCustomers(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(businessCustomers)
        .where(eq(businessCustomers.businessId, businessId))
        .orderBy(asc(businessCustomers.displayName)),
    );
    return { customers: rows.map(serializeCustomer) };
  }

  async lookupCustomerByPhone(businessId: string, phone: string) {
    const normalized = phone.trim();
    if (!normalized) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'phone query parameter is required',
      );
    }
    const row = await this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(businessCustomers)
        .where(
          and(
            eq(businessCustomers.businessId, businessId),
            eq(businessCustomers.phone, normalized),
          ),
        )
        .limit(1);
      return rows[0];
    });

    if (!row) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Customer not found');
    }
    return serializeCustomer(row);
  }

  async createSupplier(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ) {
    const dto = parseWithZod(CreateSupplierSchema, rawBody);

    const supplierAccountId = await this.db.withSystemTx(async (tx) => {
      const [created] = await tx
        .insert(supplierAccounts)
        .values({
          legalName: dto.legalName ?? dto.displayName,
          gstin: dto.gstin ?? null,
          identityState: 'UNVERIFIED',
        })
        .returning();
      return created!.id;
    });

    return this.db.withTenant(businessId, async (tx) => {
      const [row] = await tx
        .insert(businessSuppliers)
        .values({
          businessId,
          supplierAccountId,
          displayName: dto.displayName,
          phone: dto.phone ?? null,
          email: dto.email ?? null,
          gstin: dto.gstin ?? null,
          creditTermsDays: dto.creditTermsDays,
          poAcceptanceMethod: dto.poAcceptanceMethod,
        })
        .returning();

      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'SUPPLIER_CREATED',
        entityType: 'business_supplier',
        entityId: row!.id,
        correlationId,
        metadata: { supplierAccountId },
      });

      return serializeSupplier(row!);
    });
  }

  async listSuppliers(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(businessSuppliers)
        .where(eq(businessSuppliers.businessId, businessId))
        .orderBy(asc(businessSuppliers.displayName)),
    );
    return { suppliers: rows.map(serializeSupplier) };
  }
}
