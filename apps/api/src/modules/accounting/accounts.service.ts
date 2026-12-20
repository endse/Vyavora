import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateAccountSchema } from '@vyavora/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { chartOfAccounts } from '../../database/schema';
import {
  defaultNormalBalance,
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
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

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

  async create(businessId: string, rawBody: unknown): Promise<AccountRecord> {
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
