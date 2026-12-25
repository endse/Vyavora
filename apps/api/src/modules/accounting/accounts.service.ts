import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateAccountSchema, UpdateAccountSchema } from '@vyavora/contracts';
import { and, asc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { chartOfAccounts } from '../../database/schema';
import {
  defaultNormalBalance,
  isUuid,
  isPgUniqueViolation,
  mapDtoAccountTypeToDb,
  parseWithZod,
} from './accounting.types';

export interface AccountRecord {
  id: string;
  businessId: string;
  code: string;
  name: string;
  accountType: string;
  normalBalance: string;
  parentAccountId: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AccountsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(
    businessId: string,
    filters?: { accountType?: string; activeOnly?: boolean },
  ): Promise<AccountRecord[]> {
    return this.db.withTenant(businessId, async (tx) => {
      const conditions = [eq(chartOfAccounts.businessId, businessId)];
      if (filters?.accountType) {
        const mapped = filters.accountType === 'REVENUE' ? 'INCOME' : filters.accountType;
        conditions.push(eq(chartOfAccounts.accountType, mapped));
      }
      if (filters?.activeOnly) {
        conditions.push(eq(chartOfAccounts.isActive, true));
      }

      return tx
        .select()
        .from(chartOfAccounts)
        .where(and(...conditions))
        .orderBy(asc(chartOfAccounts.code));
    });
  }

  async create(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ): Promise<AccountRecord> {
    const dto = parseWithZod(CreateAccountSchema, rawBody);
    const dbType = mapDtoAccountTypeToDb(dto.type);
    const normalBalance = dto.normalBalance ?? defaultNormalBalance(dbType);

    try {
      return await this.db.withTenant(businessId, async (tx) => {
        if (dto.parentAccountId) {
          const parent = await tx
            .select({ id: chartOfAccounts.id })
            .from(chartOfAccounts)
            .where(
              and(
                eq(chartOfAccounts.businessId, businessId),
                eq(chartOfAccounts.id, dto.parentAccountId),
              ),
            )
            .limit(1);
          if (!parent[0]) {
            throw new ApiException(
              HttpStatus.NOT_FOUND,
              ErrorCodes.NOT_FOUND,
              'Parent account not found in this business',
            );
          }
        }

        const [created] = await tx
          .insert(chartOfAccounts)
          .values({
            businessId,
            code: dto.code,
            name: dto.name,
            accountType: dbType,
            normalBalance,
            parentAccountId: dto.parentAccountId ?? null,
            isSystem: false,
            isActive: true,
          })
          .returning();

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'account.created',
          entityType: 'chart_of_account',
          entityId: created!.id,
          correlationId,
          metadata: { code: created!.code, name: created!.name, accountType: created!.accountType },
        });

        return created!;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Account code '${dto.code}' already exists in this business`,
        );
      }
      throw error;
    }
  }

  /** Renames or (de)activates an account. Code and type stay fixed because history relies on them. */
  async update(
    businessId: string,
    accountId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ): Promise<AccountRecord> {
    if (!isUuid(accountId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid accountId');
    }
    const dto = parseWithZod(UpdateAccountSchema, rawBody);

    return this.db.withTenant(businessId, async (tx) => {
      const where = and(eq(chartOfAccounts.businessId, businessId), eq(chartOfAccounts.id, accountId));
      const [existing] = await tx.select().from(chartOfAccounts).where(where).limit(1).for('update');
      if (!existing) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Account not found');
      }

      if (dto.isActive === false && existing.isActive) {
        if (existing.isSystem) {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ErrorCodes.CONFLICT,
            `System account ${existing.code} is required for automatic postings and cannot be deactivated`,
          );
        }
        const res = await tx.execute(sql`
          SELECT COALESCE(SUM(jl.debit_paise - jl.credit_paise), 0) AS balance
          FROM journal_lines jl
          WHERE jl.business_id = ${businessId} AND jl.account_id = ${accountId}
        `);
        if (BigInt((res.rows[0] as { balance: string }).balance) !== 0n) {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ErrorCodes.CONFLICT,
            `Account ${existing.code} still has a balance; move it before deactivating`,
          );
        }
      }

      const [updated] = await tx
        .update(chartOfAccounts)
        .set({
          name: dto.name ?? existing.name,
          isActive: dto.isActive ?? existing.isActive,
          updatedAt: new Date(),
        })
        .where(where)
        .returning();
      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'account.updated',
        entityType: 'chart_of_account',
        entityId: accountId,
        correlationId,
        metadata: {
          before: { name: existing.name, isActive: existing.isActive },
          after: { name: updated!.name, isActive: updated!.isActive },
        },
      });
      return updated!;
    });
  }

  async getByCodeInTx(
    tx: DbTransaction,
    businessId: string,
    code: string,
  ): Promise<AccountRecord> {
    const rows = await tx
      .select()
      .from(chartOfAccounts)
      .where(and(eq(chartOfAccounts.businessId, businessId), eq(chartOfAccounts.code, code)))
      .limit(1);
    const account = rows[0];
    if (!account) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        `System account with code '${code}' not found in this business`,
      );
    }
    return account;
  }
}
