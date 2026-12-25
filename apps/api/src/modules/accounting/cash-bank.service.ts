import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { cashBankAccounts, chartOfAccounts } from '../../database/schema';
import { isPgUniqueViolation, parseWithZod } from './accounting.types';

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const RegisterCashBankAccountSchema = z.object({
  type: z.enum(['CASH', 'BANK', 'CLEARING']),
  name: z.string().trim().min(1).max(160),
  ledgerAccountId: z.string().uuid(),
  currency: z.literal('INR').default('INR'),
  bankName: z.string().trim().max(160).optional(),
  accountNumberLast4: z
    .string()
    .regex(/^\d{4}$/, 'accountNumberLast4 must be exactly 4 digits')
    .optional(),
  ifscCode: z.string().regex(IFSC_REGEX, 'Invalid IFSC code format').optional(),
});

export interface CashBankAccountRecord {
  id: string;
  businessId: string;
  accountId: string;
  accountKind: string;
  name: string;
  bankName: string | null;
  accountMask: string | null;
  ifsc: string | null;
  isActive: boolean;
  createdAt: Date;
}

@Injectable()
export class CashBankService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(businessId: string): Promise<CashBankAccountRecord[]> {
    return this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(cashBankAccounts)
        .where(eq(cashBankAccounts.businessId, businessId))
        .orderBy(asc(cashBankAccounts.createdAt)),
    );
  }

  async register(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ): Promise<CashBankAccountRecord> {
    const dto = parseWithZod(RegisterCashBankAccountSchema, rawBody);

    try {
      return await this.db.withTenant(businessId, async (tx) => {
        const coaRows = await tx
          .select()
          .from(chartOfAccounts)
          .where(
            and(
              eq(chartOfAccounts.businessId, businessId),
              eq(chartOfAccounts.id, dto.ledgerAccountId),
            ),
          )
          .limit(1);

        const coa = coaRows[0];
        if (!coa) {
          throw new ApiException(
            HttpStatus.NOT_FOUND,
            ErrorCodes.NOT_FOUND,
            'Ledger account not found in this business',
          );
        }
        if (coa.accountType !== 'ASSET') {
          throw new ApiException(
            HttpStatus.BAD_REQUEST,
            ErrorCodes.VALIDATION_ERROR,
            'Cash/Bank/Clearing account must be linked to an ASSET ledger account',
          );
        }

        const [created] = await tx
          .insert(cashBankAccounts)
          .values({
            businessId,
            accountId: dto.ledgerAccountId,
            accountKind: dto.type,
            name: dto.name,
            bankName: dto.bankName ?? null,
            accountMask: dto.accountNumberLast4 ? `XXXX${dto.accountNumberLast4}` : null,
            ifsc: dto.ifscCode ?? null,
            isActive: true,
          })
          .returning();

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'cash_bank_account.registered',
          entityType: 'cash_bank_account',
          entityId: created!.id,
          correlationId,
          metadata: { name: created!.name, kind: created!.accountKind, ledgerCode: coa.code },
        });

        return created!;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'This ledger account is already registered as a cash/bank/clearing account',
        );
      }
      throw error;
    }
  }

  /**
   * Resolves a cashBankAccountId (accepting either cash_bank_accounts.id or chart_of_accounts.id)
   * into the underlying ledger accountId within the tenant-scoped transaction.
   */
  async resolveLedgerAccountIdInTx(
    tx: DbTransaction,
    businessId: string,
    cashBankAccountId: string,
  ): Promise<string> {
    const rows = await tx
      .select({ accountId: cashBankAccounts.accountId, isActive: cashBankAccounts.isActive })
      .from(cashBankAccounts)
      .where(
        and(
          eq(cashBankAccounts.businessId, businessId),
          or(
            eq(cashBankAccounts.id, cashBankAccountId),
            eq(cashBankAccounts.accountId, cashBankAccountId),
          ),
        ),
      )
      .limit(1);

    const found = rows[0];
    if (found) {
      if (!found.isActive) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.VALIDATION_ERROR,
          'Selected cash/bank account is inactive',
        );
      }
      return found.accountId;
    }

    // Fallback: allow directly specifying an active ASSET ledger account belonging to this business
    const coaRows = await tx
      .select({ id: chartOfAccounts.id, accountType: chartOfAccounts.accountType, isActive: chartOfAccounts.isActive })
      .from(chartOfAccounts)
      .where(
        and(
          eq(chartOfAccounts.businessId, businessId),
          eq(chartOfAccounts.id, cashBankAccountId),
        ),
      )
      .limit(1);

    const coa = coaRows[0];
    if (!coa || !coa.isActive || coa.accountType !== 'ASSET') {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        'Cash/Bank/Clearing account not found in this business',
      );
    }
    return coa.id;
  }
}
