import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  ExpenseTypeSchema,
  ShopExpenseSchema,
  type ExpenseList,
  type ShopExpense,
} from '@vyavora/contracts';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService } from '../../database/database.service';
import {
  businesses,
  businessSuppliers,
  chartOfAccounts,
  expenseCategories,
  expenses,
  journalEntries,
  subledgerDocuments,
} from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { isPgUniqueViolation, parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES } from '../accounting/coa-template';
import { JournalService, type JournalLineInput } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { conflict, invalid, notFound, notInFuture } from './commerce-errors';
import { computeInclusiveLineTax, resolveTaxMode } from './commerce-rules';
import { splitGstPaise } from './pricing-tax';
import type { PostingActor } from './procurement.service';

/** The shop's own kinds of expense get accounts from here up. */
const OWN_TYPE_CODES = { first: 5501, last: 5999 };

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
            // One that was cancelled is no duplicate.
            .innerJoin(
              journalEntries,
              and(
                eq(journalEntries.businessId, expenses.businessId),
                eq(journalEntries.id, expenses.journalEntryId),
                eq(journalEntries.status, 'POSTED'),
              ),
            )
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
            : dto.paymentMode === 'BANK' || dto.paymentMode === 'UPI'
              ? STARTER_COA_CODES.BANK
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
            taxRatePercent: dto.taxRatePercent ?? null,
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

  /** An expense as the shop's screen enters it: one amount, GST included, and how it was paid. */
  async addShopExpense(actor: PostingActor, rawBody: unknown, idempotencyKey?: string) {
    const dto = parseWithZod(ShopExpenseSchema, rawBody);
    notInFuture(dto.date);
    const { businessId } = actor;
    const { type, supplier, gstin } = await this.db.withTenant(businessId, async (tx) => {
      const [type] = await tx
        .select({ name: expenseCategories.name })
        .from(expenseCategories)
        .where(and(eq(expenseCategories.businessId, businessId), eq(expenseCategories.id, dto.typeId)));
      const [supplier] = dto.supplierId
        ? await tx
            .select({ gstin: businessSuppliers.gstin })
            .from(businessSuppliers)
            .where(and(eq(businessSuppliers.businessId, businessId), eq(businessSuppliers.id, dto.supplierId)))
        : [];
      const [business] = await tx.select({ gstin: businesses.gstin }).from(businesses).where(eq(businesses.id, businessId));
      return { type, supplier, gstin: business?.gstin };
    });
    if (!type) throw notFound('Kind of expense not found');
    if (dto.supplierId && !supplier) throw notFound('Supplier not found');
    if (dto.mode === 'LATER' && !supplier) throw invalid('Choose who this will be paid to');

    const hasGst = Number(dto.taxRatePercent ?? 0) > 0;
    if (hasGst && !supplier?.gstin) {
      throw invalid("Add the supplier's GST number first. Without it the GST on their bill cannot be claimed");
    }
    const { taxMode } = resolveTaxMode({
      requested: hasGst ? undefined : 'EXEMPT',
      sellerGstin: supplier?.gstin ?? null,
      placeOfSupply: gstin?.slice(0, 2),
    });
    const tax = computeInclusiveLineTax({ netPaise: dto.amountPaise, taxRatePercent: dto.taxRatePercent ?? '0', taxMode });
    return this.createExpense(
      businessId,
      actor.actorId,
      actor.correlationId,
      {
        expenseDate: dto.date,
        categoryId: dto.typeId,
        supplierId: dto.supplierId,
        description: dto.note || type.name,
        taxMode,
        subtotalPaise: tax.taxablePaise,
        taxPaise: tax.taxPaise,
        ...(hasGst ? { taxRatePercent: dto.taxRatePercent } : {}),
        ...(dto.mode === 'LATER' ? { paymentStatus: 'UNPAID' } : { paymentStatus: 'PAID', paymentMode: dto.mode }),
        reference: dto.reference,
        confirmDuplicate: dto.confirmDuplicate,
      },
      idempotencyKey,
    );
  }

  async listTypes(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => ({
      types: await tx
        .select({ id: expenseCategories.id, name: expenseCategories.name })
        .from(expenseCategories)
        .where(and(eq(expenseCategories.businessId, businessId), eq(expenseCategories.isActive, true)))
        // "Other" is the first account but the last choice.
        .orderBy(sql`${expenseCategories.code} = ${STARTER_COA_CODES.OPERATING_EXPENSES}`, asc(expenseCategories.code)),
    }));
  }

  /** The owner's own kind of expense, with an account of its own so the profit report shows it. */
  async addType(businessId: string, rawBody: unknown) {
    const { name } = parseWithZod(ExpenseTypeSchema, rawBody);
    return this.db.withTenant(businessId, async (tx) => {
      // Two people adding a kind at once would otherwise pick the same code.
      await tx.execute(sql`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`);
      const [same] = await tx
        .select({ id: expenseCategories.id })
        .from(expenseCategories)
        .where(and(eq(expenseCategories.businessId, businessId), sql`lower(${expenseCategories.name}) = lower(${name})`));
      if (same) throw conflict(`${name} is already in the list`);
      const res = await tx.execute(sql`
        SELECT MIN(n)::text AS code FROM generate_series(${OWN_TYPE_CODES.first}::int, ${OWN_TYPE_CODES.last}::int) n
        WHERE NOT EXISTS (SELECT 1 FROM chart_of_accounts a WHERE a.business_id = ${businessId} AND a.code = n::text)
          AND NOT EXISTS (SELECT 1 FROM expense_categories c WHERE c.business_id = ${businessId} AND c.code = n::text)
      `);
      const code = (res.rows[0] as { code: string | null }).code;
      if (!code) throw conflict('There are too many kinds of expense already');
      const [account] = await tx
        .insert(chartOfAccounts)
        .values({ businessId, code, name, accountType: 'EXPENSE', normalBalance: 'DEBIT', isSystem: false, isActive: true })
        .returning({ id: chartOfAccounts.id });
      const [type] = await tx
        .insert(expenseCategories)
        .values({ businessId, code, name, expenseAccountId: account!.id })
        .returning({ id: expenseCategories.id, name: expenseCategories.name });
      return type!;
    });
  }

  /** Expenses between two dates, newest first. Cancelled ones are listed but not added up. */
  async listShopExpenses(businessId: string, from: string, to: string): Promise<ExpenseList> {
    const rows = await this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT e.id, e.journal_entry_id AS "entryId", e.expense_number AS number, e.expense_date::text AS date,
          c.name AS "typeName", NULLIF(e.description, c.name) AS note, s.display_name AS "supplierName",
          CASE WHEN e.payment_status = 'UNPAID' THEN 'LATER' ELSE e.payment_mode END AS mode,
          e.total_paise AS "amountPaise", e.cgst_paise + e.sgst_paise + e.igst_paise AS "taxPaise",
          CASE WHEN d.id IS NULL THEN 0 ELSE d.total_paise - COALESCE((SELECT SUM(a.amount_paise) FROM subledger_allocations a
            WHERE a.business_id = d.business_id AND a.target_doc_id = d.id), 0) END AS "duePaise",
          regexp_replace(r.description, '^Reversal of [^:]*: ', '') AS cancelled
        FROM expenses e
        JOIN expense_categories c ON c.business_id = e.business_id AND c.id = e.category_id
        JOIN journal_entries j ON j.business_id = e.business_id AND j.id = e.journal_entry_id
        LEFT JOIN journal_entries r ON r.business_id = j.business_id AND r.id = j.reversed_by_entry_id
        LEFT JOIN business_suppliers s ON s.business_id = e.business_id AND s.id = e.supplier_id
        LEFT JOIN subledger_documents d ON d.business_id = e.business_id AND d.id = e.ap_document_id
        WHERE e.business_id = ${businessId} AND e.expense_date BETWEEN ${from} AND ${to}
        ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
      `);
      return res.rows as unknown as Array<ShopExpense & Record<'amountPaise' | 'taxPaise' | 'duePaise', unknown>>;
    });
    const list: ShopExpense[] = rows.map((r) => ({
      ...r,
      amountPaise: Number(r.amountPaise),
      taxPaise: Number(r.taxPaise),
      duePaise: Number(r.duePaise),
    }));
    const byType = new Map<string, number>();
    for (const e of list) if (e.cancelled === null) byType.set(e.typeName, (byType.get(e.typeName) ?? 0) + e.amountPaise);
    return {
      from,
      to,
      totalPaise: [...byType.values()].reduce((sum, paise) => sum + paise, 0),
      byType: [...byType].map(([name, amountPaise]) => ({ name, amountPaise })).sort((a, b) => b.amountPaise - a.amountPaise),
      expenses: list,
    };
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
