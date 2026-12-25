import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateExpenseCategorySchema, CreateExpenseSchema } from '@vyavora/contracts';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService } from '../../database/database.service';
import { expenseCategories, expenses, subledgerDocuments } from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { splitGstPaise } from './pricing-tax';

@Injectable()
export class ExpensesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async createCategory(businessId: string, rawBody: unknown) {
    const dto = parseWithZod(CreateExpenseCategorySchema, rawBody);
    try {
      return await this.db.withTenant(businessId, async (tx) => {
        const expAccId = dto.expenseAccountId
          ? dto.expenseAccountId
          : (await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.OPERATING_EXPENSES)).id;
        const [row] = await tx
          .insert(expenseCategories)
          .values({
            businessId,
            code: dto.code.toUpperCase(),
            name: dto.name,
            expenseAccountId: expAccId,
          })
          .returning();
        return row!;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'Expense category code already exists');
      }
      throw error;
    }
  }

  async listCategories(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(expenseCategories)
        .where(eq(expenseCategories.businessId, businessId))
        .orderBy(asc(expenseCategories.code)),
    );
    return { categories: rows };
  }

  async createExpense(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ) {
    const dto = parseWithZod(CreateExpenseSchema, rawBody);
    if (dto.paymentStatus === 'UNPAID' && !dto.supplierId) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'An unpaid expense needs the supplier it is owed to',
      );
    }
    const key = idempotencyKey ?? crypto.randomUUID();

    const res = await this.idempotency.execute({
      businessId,
      actorId,
      idempotencyKey: key,
      payload: dto,
      responseStatus: HttpStatus.CREATED,
      handler: async (tx) => {
        const catRows = await tx
          .select()
          .from(expenseCategories)
          .where(
            and(
              eq(expenseCategories.businessId, businessId),
              eq(expenseCategories.id, dto.categoryId),
            ),
          )
          .limit(1);
        const cat = catRows[0];
        if (!cat) {
          throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Expense category not found');
        }

        if (!dto.confirmDuplicate) {
          const [match] = await tx
            .select({ expenseNumber: expenses.expenseNumber })
            .from(expenses)
            .where(
              and(
                eq(expenses.businessId, businessId),
                eq(expenses.categoryId, dto.categoryId),
                eq(expenses.expenseDate, dto.expenseDate),
                sql`lower(${expenses.description}) = lower(${dto.description})`,
                eq(expenses.totalPaise, paiseToBigint(dto.subtotalPaise + dto.taxPaise)),
                dto.supplierId ? eq(expenses.supplierId, dto.supplierId) : isNull(expenses.supplierId),
              ),
            )
            .limit(1);
          if (match) {
            throw new ApiException(
              HttpStatus.CONFLICT,
              ErrorCodes.CONFLICT,
              `This looks like expense ${match.expenseNumber}; send confirmDuplicate to post it anyway`,
              { details: { expenseNumber: match.expenseNumber } },
            );
          }
        }

        const seq = await this.sequences.nextNumber(tx, businessId, 'EXP', dto.expenseDate);
        const expId = crypto.randomUUID();
        const taxMode = dto.taxMode ?? 'EXEMPT';
        const taxPaise = dto.taxPaise ?? 0;
        const paymentStatus = dto.paymentStatus ?? 'PAID';
        const taxSplit = splitGstPaise(taxPaise, taxMode);
        const totalPaise = dto.subtotalPaise + taxPaise;

        const inCgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_CGST);
        const inSgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_SGST);
        const inIgst = await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.INPUT_IGST);

        const creditCode =
          paymentStatus === 'UNPAID'
            ? STARTER_COA_CODES.ACCOUNTS_PAYABLE
            : dto.paymentMode === 'BANK'
              ? STARTER_COA_CODES.BANK
              : dto.paymentMode === 'UPI'
                ? STARTER_COA_CODES.PAYMENT_CLEARING
                : STARTER_COA_CODES.CASH;
        const creditAcc = await this.accounts.getByCodeInTx(tx, businessId, creditCode);

        const jrnLines: JournalLineInput[] = [
          { accountId: cat.expenseAccountId, debitPaise: dto.subtotalPaise, creditPaise: 0 },
        ];
        if (taxSplit.cgstPaise > 0) {
          jrnLines.push({ accountId: inCgst.id, debitPaise: taxSplit.cgstPaise, creditPaise: 0 });
        }
        if (taxSplit.sgstPaise > 0) {
          jrnLines.push({ accountId: inSgst.id, debitPaise: taxSplit.sgstPaise, creditPaise: 0 });
        }
        if (taxSplit.igstPaise > 0) {
          jrnLines.push({ accountId: inIgst.id, debitPaise: taxSplit.igstPaise, creditPaise: 0 });
        }
        jrnLines.push({
          accountId: creditAcc.id,
          debitPaise: 0,
          creditPaise: totalPaise,
          partyType: paymentStatus === 'UNPAID' && dto.supplierId ? 'SUPPLIER' : null,
          partyId: paymentStatus === 'UNPAID' ? dto.supplierId ?? null : null,
        });

        const jrn = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.expenseDate,
          description: `Expense ${seq.formatted}: ${dto.description}`,
          sourceType: 'EXPENSE',
          sourceId: expId,
          lines: jrnLines,
        });

        let apDocId: string | null = null;
        if (paymentStatus === 'UNPAID' && dto.supplierId) {
          const [apDoc] = await tx
            .insert(subledgerDocuments)
            .values({
              businessId,
              ledgerType: 'AP',
              docType: 'BILL',
              docNumber: seq.formatted,
              partyType: 'SUPPLIER',
              partyId: dto.supplierId,
              journalEntryId: jrn.id,
              docDate: dto.expenseDate,
              dueDate: dto.dueDate ?? dto.expenseDate,
              totalPaise: paiseToBigint(totalPaise),
            })
            .returning();
          apDocId = apDoc!.id;
        }

        const [expRow] = await tx
          .insert(expenses)
          .values({
            id: expId,
            businessId,
            expenseNumber: seq.formatted,
            expenseDate: dto.expenseDate,
            categoryId: dto.categoryId,
            supplierId: dto.supplierId ?? null,
            description: dto.description,
            taxMode,
            subtotalPaise: paiseToBigint(dto.subtotalPaise),
            cgstPaise: paiseToBigint(taxSplit.cgstPaise),
            sgstPaise: paiseToBigint(taxSplit.sgstPaise),
            igstPaise: paiseToBigint(taxSplit.igstPaise),
            totalPaise: paiseToBigint(totalPaise),
            paymentStatus,
            paymentMode: paymentStatus === 'PAID' ? (dto.paymentMode ?? 'CASH') : null,
            reference: dto.reference ?? null,
            journalEntryId: jrn.id,
            apDocumentId: apDocId,
            createdByActorId: actorId,
          })
          .returning();

        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'EXPENSE_POSTED',
          entityType: 'expense',
          entityId: expId,
          correlationId,
          metadata: {
            expenseNumber: seq.formatted,
            totalPaise,
            confirmedDuplicate: dto.confirmDuplicate,
          },
        });

        await this.outbox.enqueue(tx, {
          eventId: crypto.randomUUID(),
          eventType: 'expenses.expense.posted.v1',
          occurredAt: new Date().toISOString(),
          businessId,
          actor: { type: 'user', id: actorId },
          aggregate: { type: 'expense', id: expId, version: 1 },
          correlationId,
          causationId: expId,
          data: { expenseId: expId, expenseNumber: seq.formatted, totalPaise },
        });

        return {
          id: expRow!.id,
          expenseNumber: expRow!.expenseNumber,
          subtotalPaise: dto.subtotalPaise,
          cgstPaise: taxSplit.cgstPaise,
          sgstPaise: taxSplit.sgstPaise,
          igstPaise: taxSplit.igstPaise,
          totalPaise,
          paymentStatus: expRow!.paymentStatus,
          journalEntryId: jrn.id,
          apDocumentId: apDocId,
        };
      },
    });

    return res.response;
  }

  async listExpenses(businessId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(expenses)
        .where(eq(expenses.businessId, businessId))
        .orderBy(desc(expenses.createdAt)),
    );
    return {
      expenses: rows.map((e) => ({
        id: e.id,
        expenseNumber: e.expenseNumber,
        expenseDate: e.expenseDate,
        description: e.description,
        totalPaise: bigintToPaise(e.totalPaise),
        paymentStatus: e.paymentStatus,
      })),
    };
  }
}
