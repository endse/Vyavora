import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateCustomerSchema,
  CreateSupplierSchema,
  normalizePhone,
} from '@vyavora/contracts';
import { and, asc, eq, sql } from 'drizzle-orm';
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
    customerNumber: row.customerNumber,
    displayName: row.displayName,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    address: row.address,
    creditLimitPaise: bigintToPaise(row.creditLimitPaise),
    priceListId: row.priceListId,
    creditTermsDays: row.creditTermsDays,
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
    address: row.address,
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

/**
 * What each party still owes or is owed: open invoices or bills, less money and notes on account
 * that have not been set against one yet. A receipt is left out because the part of it not set
 * against an invoice has its own ADVANCE document; a refund, because it uses up an advance.
 */
export async function outstandingByPartyInTx(tx: DbTransaction, businessId: string, ledger: 'AR' | 'AP') {
  const res = await tx.execute(sql`
    SELECT d.party_id, SUM(
      CASE WHEN d.doc_type IN ('INVOICE', 'BILL')
        THEN d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
          WHERE a.business_id = d.business_id AND a.target_doc_id = d.id), 0)
        ELSE -(d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
          WHERE a.business_id = d.business_id AND a.source_doc_id = d.id), 0))
      END)::bigint AS outstanding
    FROM subledger_documents d
    WHERE d.business_id = ${businessId} AND d.ledger_type = ${ledger}
      AND d.doc_type NOT IN ('RECEIPT', 'REFUND', 'CANCELLATION')
    GROUP BY d.party_id
  `);
  return new Map(
    (res.rows as Array<{ party_id: string; outstanding: string }>).map((r) => [
      r.party_id,
      bigintToPaise(BigInt(r.outstanding ?? 0)),
    ]),
  );
}

/** What is still unpaid on one bill or invoice. */
export async function documentDueInTx(tx: DbTransaction, businessId: string, documentId: string): Promise<number> {
  const res = await tx.execute(sql`
    SELECT d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
      WHERE a.business_id = d.business_id AND a.target_doc_id = d.id), 0) AS due
    FROM subledger_documents d WHERE d.business_id = ${businessId} AND d.id = ${documentId}
  `);
  return Number((res.rows[0] as { due: string }).due);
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

    // Always a new identity: a typed number proves nothing about who someone is (ADR-007).
    const customerAccountId = await this.db.withSystemTx(async (tx) => {
      const [created] = await tx.insert(customerAccounts).values({ identityState: 'UNCLAIMED' }).returning();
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
            address: dto.address ?? null,
            creditLimitPaise: paiseToBigint(dto.creditLimitPaise ?? 0),
            priceListId: dto.priceListId ?? null,
            creditTermsDays: dto.creditTermsDays ?? null,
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
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(businessCustomers)
        .where(eq(businessCustomers.businessId, businessId))
        .orderBy(asc(businessCustomers.displayName));
      const due = await outstandingByPartyInTx(tx, businessId, 'AR');
      return { customers: rows.map((r) => ({ ...serializeCustomer(r), outstandingPaise: due.get(r.id) ?? 0 })) };
    });
  }

  async lookupCustomerByPhone(businessId: string, phone: string) {
    const normalized = normalizePhone(phone);
    if (!phone.trim()) {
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
          address: dto.address ?? null,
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
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(businessSuppliers)
        .where(eq(businessSuppliers.businessId, businessId))
        .orderBy(asc(businessSuppliers.displayName));
      const due = await outstandingByPartyInTx(tx, businessId, 'AP');
      return { suppliers: rows.map((r) => ({ ...serializeSupplier(r), outstandingPaise: due.get(r.id) ?? 0 })) };
    });
  }
}
