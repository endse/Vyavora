import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ApplyAdvanceSchema,
  IsoDateSchema,
  RecordReceiptSchema,
  type RecordReceiptDto,
  type RecordSupplierPaymentDto,
  RecordSupplierPaymentSchema,
  RefundAdvanceSchema,
  ReverseSubledgerDocumentSchema,
} from '@vyavora/contracts';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  businessCustomers,
  businessSuppliers,
  subledgerAllocations,
  subledgerDocuments,
} from '../../database/schema';
import { AccountsService } from './accounts.service';
import { allocateOldestFirst, type OpenDocument, type ResolvedAllocation } from './allocation';
import { isPgUniqueViolation, isUuid, parseWithZod } from './accounting.types';
import { CashBankService } from './cash-bank.service';
import { STARTER_COA_CODES } from './coa-template';
import { JournalService, type JournalLineInput, type SerializedJournalEntry } from './journal.service';
import { SequenceService } from './sequence.service';

const ExtendedCreateSubledgerInvoiceSchema = z
  .object({
    subledgerType: z.enum(['AR', 'AP']),
    counterpartyId: z.string().uuid(),
    invoiceNumber: z.string().trim().min(1).max(64),
    invoiceDate: IsoDateSchema,
    dueDate: IsoDateSchema.optional(),
    totalPaise: z.number().refine((v) => Number.isSafeInteger(v) && v > 0, 'totalPaise must be a positive safe integer'),
    taxPaise: z.number().refine((v) => Number.isSafeInteger(v) && v >= 0, 'taxPaise must be a non-negative safe integer').optional(),
    cgstPaise: z.number().refine((v) => Number.isSafeInteger(v) && v >= 0).optional(),
    sgstPaise: z.number().refine((v) => Number.isSafeInteger(v) && v >= 0).optional(),
    igstPaise: z.number().refine((v) => Number.isSafeInteger(v) && v >= 0).optional(),
    offsetAccountId: z.string().uuid().optional(),
    useGrni: z.boolean().optional(),
    currency: z.literal('INR').default('INR'),
    memo: z.string().trim().max(500).optional(),
  })
  .refine((inv) => (inv.taxPaise ?? 0) <= inv.totalPaise, {
    message: 'taxPaise cannot exceed totalPaise',
  })
  .superRefine((inv, ctx) => {
    const { cgstPaise = 0, sgstPaise = 0, igstPaise = 0, taxPaise } = inv;
    const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    const split = [inv.cgstPaise, inv.sgstPaise, inv.igstPaise].some((v) => v !== undefined);
    if (!split) return;
    if (taxPaise !== undefined && cgstPaise + sgstPaise + igstPaise !== taxPaise) {
      fail('CGST, SGST and IGST must add up to taxPaise');
    }
    if (igstPaise > 0 && cgstPaise + sgstPaise > 0) {
      fail('A document carries either IGST or CGST with SGST, not both');
    }
    // The halves are equal in law; a rupee covers line-by-line rounding on supplier bills.
    if (Math.abs(cgstPaise - sgstPaise) > 100) fail('CGST and SGST must be equal');
  });

/** Documents that settle others; the rest (invoices, bills) are settled by them. */
const SOURCE_DOC_TYPES = new Set(['RECEIPT', 'PAYMENT', 'ADVANCE', 'CREDIT_NOTE', 'DEBIT_NOTE']);

export interface SerializedSubledgerAllocation {
  id: string;
  businessId: string;
  sourceDocId: string;
  targetDocId: string;
  amountPaise: number;
  journalEntryId: string | null;
  createdAt: string;
}

function serializeAllocation(
  row: typeof subledgerAllocations.$inferSelect,
): SerializedSubledgerAllocation {
  return {
    id: row.id,
    businessId: row.businessId,
    sourceDocId: row.sourceDocId,
    targetDocId: row.targetDocId,
    amountPaise: bigintToPaise(row.amountPaise),
    journalEntryId: row.journalEntryId,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface DerivedSubledgerDocument {
  id: string;
  businessId: string;
  ledgerType: string;
  docType: string;
  docNumber: string;
  partyType: string;
  partyId: string;
  journalEntryId: string;
  docDate: string;
  dueDate: string | null;
  totalPaise: number;
  allocatedPaise: number;
  remainingPaise: number;
  createdAt: string;
}

@Injectable()
export class SubledgerService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CashBankService) private readonly cashBank: CashBankService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  private async getAllocatedTotalAsTargetInTx(
    tx: DbTransaction,
    businessId: string,
    targetDocId: string,
  ): Promise<bigint> {
    const res = await tx.execute(sql`
      SELECT COALESCE(SUM(amount_paise), 0) AS total
      FROM subledger_allocations
      WHERE business_id = ${businessId}
        AND target_doc_id = ${targetDocId}
    `);
    return BigInt((res.rows[0] as { total?: string | bigint } | undefined)?.total ?? 0);
  }

  private async getAllocatedTotalAsSourceInTx(
    tx: DbTransaction,
    businessId: string,
    sourceDocId: string,
  ): Promise<bigint> {
    const res = await tx.execute(sql`
      SELECT COALESCE(SUM(amount_paise), 0) AS total
      FROM subledger_allocations
      WHERE business_id = ${businessId}
        AND source_doc_id = ${sourceDocId}
    `);
    return BigInt((res.rows[0] as { total?: string | bigint } | undefined)?.total ?? 0);
  }

  /** Party ids are not foreign keys, because one column holds both kinds, so they are checked here. */
  private async requirePartyInTx(
    tx: DbTransaction,
    businessId: string,
    partyType: 'CUSTOMER' | 'SUPPLIER',
    partyId: string,
  ): Promise<void> {
    const table = partyType === 'CUSTOMER' ? businessCustomers : businessSuppliers;
    const [found] = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.businessId, businessId), eq(table.id, partyId)))
      .limit(1);
    if (!found) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        partyType === 'CUSTOMER' ? 'Customer not found' : 'Supplier not found',
      );
    }
  }

  /**
   * Locks a customer's advances and picks the oldest unused money, ignoring any received
   * after `onOrBefore`: money cannot be used before it arrived.
   */
  private async takeAdvancesInTx(
    tx: DbTransaction,
    businessId: string,
    customerId: string,
    amountPaise: bigint,
    onOrBefore?: string,
  ): Promise<{ slices: ResolvedAllocation[]; latestDate: string; remainingPaise: bigint }> {
    const docs = await tx
      .select()
      .from(subledgerDocuments)
      .where(
        and(
          eq(subledgerDocuments.businessId, businessId),
          eq(subledgerDocuments.ledgerType, 'AR'),
          eq(subledgerDocuments.docType, 'ADVANCE'),
          eq(subledgerDocuments.partyId, customerId),
          onOrBefore ? lte(subledgerDocuments.docDate, onOrBefore) : undefined,
        ),
      )
      .orderBy(asc(subledgerDocuments.docDate), asc(subledgerDocuments.createdAt))
      .for('update');

    const slices: ResolvedAllocation[] = [];
    let latestDate = '';
    let available = 0n;
    let needed = amountPaise;
    for (const doc of docs) {
      const unused =
        doc.totalPaise - (await this.getAllocatedTotalAsSourceInTx(tx, businessId, doc.id));
      if (unused <= 0n) continue;
      available += unused;
      if (needed <= 0n) continue;
      const slice = needed < unused ? needed : unused;
      slices.push({ docId: doc.id, amountPaise: slice });
      latestDate = doc.docDate;
      needed -= slice;
    }
    if (needed > 0n) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Insufficient customer advance balance${onOrBefore ? ` on ${onOrBefore}` : ''} (available=${bigintToPaise(available)}, requested=${bigintToPaise(amountPaise)})`,
      );
    }
    return { slices, latestDate, remainingPaise: available - amountPaise };
  }

  /**
   * Locks the documents being settled, then checks or computes how much each one receives.
   * Without the lock two concurrent receipts could each see, and consume, the same balance.
   */
  private async resolveAllocationsInTx(
    tx: DbTransaction,
    input: {
      businessId: string;
      docType: 'INVOICE' | 'BILL';
      partyId: string;
      amountPaise: bigint;
      asOf: string;
      requested: 'OLDEST_FIRST' | ReadonlyArray<{ invoiceId: string; amountPaise: number }>;
    },
  ): Promise<ResolvedAllocation[]> {
    const { businessId, docType, requested } = input;
    if (requested !== 'OLDEST_FIRST' && requested.length === 0) return [];

    const conditions = [
      eq(subledgerDocuments.businessId, businessId),
      eq(subledgerDocuments.ledgerType, docType === 'INVOICE' ? 'AR' : 'AP'),
      eq(subledgerDocuments.docType, docType),
      eq(subledgerDocuments.partyId, input.partyId),
    ];
    if (requested === 'OLDEST_FIRST') {
      conditions.push(lte(subledgerDocuments.docDate, input.asOf));
    } else {
      conditions.push(inArray(subledgerDocuments.id, requested.map((r) => r.invoiceId)));
    }

    // Always lock in id order so overlapping settlements queue up rather than deadlock.
    const docs = await tx
      .select()
      .from(subledgerDocuments)
      .where(and(...conditions))
      .orderBy(asc(subledgerDocuments.id))
      .for('update');

    const open: OpenDocument[] = [];
    for (const doc of docs) {
      const allocated = await this.getAllocatedTotalAsTargetInTx(tx, businessId, doc.id);
      open.push({
        docId: doc.id,
        docNumber: doc.docNumber,
        dueDate: doc.dueDate ?? doc.docDate,
        docDate: doc.docDate,
        remainingPaise: doc.totalPaise - allocated,
      });
    }

    if (requested === 'OLDEST_FIRST') {
      return allocateOldestFirst(open, input.amountPaise);
    }

    const byId = new Map(open.map((d) => [d.docId, d]));
    return requested.map((request) => {
      const doc = byId.get(request.invoiceId.toLowerCase());
      if (!doc) {
        throw new ApiException(
          HttpStatus.NOT_FOUND,
          ErrorCodes.NOT_FOUND,
          docType === 'INVOICE'
            ? `AR invoice ${request.invoiceId} not found for this customer`
            : `AP bill ${request.invoiceId} not found for this supplier`,
        );
      }
      const amountPaise = paiseToBigint(request.amountPaise);
      if (amountPaise > doc.remainingPaise) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Allocation (${request.amountPaise}) exceeds remaining balance (${bigintToPaise(doc.remainingPaise)}) on ${docType.toLowerCase()} ${doc.docNumber}`,
        );
      }
      if (docType === 'INVOICE' && doc.docDate > input.asOf) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.VALIDATION_ERROR,
          `Invoice ${doc.docNumber} is dated after this receipt; record the money as an advance and apply it later`,
        );
      }
      return { docId: doc.docId, amountPaise };
    });
  }

  private serializeDoc(
    doc: typeof subledgerDocuments.$inferSelect,
    allocatedPaise: bigint,
  ): DerivedSubledgerDocument {
    const remaining = doc.totalPaise - allocatedPaise;
    return {
      id: doc.id,
      businessId: doc.businessId,
      ledgerType: doc.ledgerType,
      docType: doc.docType,
      docNumber: doc.docNumber,
      partyType: doc.partyType,
      partyId: doc.partyId,
      journalEntryId: doc.journalEntryId,
      docDate: doc.docDate,
      dueDate: doc.dueDate,
      totalPaise: bigintToPaise(doc.totalPaise),
      allocatedPaise: bigintToPaise(allocatedPaise),
      remainingPaise: bigintToPaise(remaining > 0n ? remaining : 0n),
      createdAt: doc.createdAt.toISOString(),
    };
  }

  async createInvoiceOrBill(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{ document: DerivedSubledgerDocument; journal: SerializedJournalEntry }> {
    const dto = parseWithZod(ExtendedCreateSubledgerInvoiceSchema, rawBody);
    const taxPaise = dto.taxPaise ?? 0;

    const hasExplicitTax =
      dto.cgstPaise !== undefined || dto.sgstPaise !== undefined || dto.igstPaise !== undefined;
    const cgst = dto.cgstPaise ?? (hasExplicitTax ? 0 : Math.ceil(taxPaise / 2));
    const sgst = dto.sgstPaise ?? (hasExplicitTax ? 0 : Math.floor(taxPaise / 2));
    const igst = dto.igstPaise ?? 0;
    const taxTotal = cgst + sgst + igst;

    if (taxTotal > dto.totalPaise) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'Sum of GST components cannot exceed totalPaise',
      );
    }
    const netAmountPaise = dto.totalPaise - taxTotal;
    if (netAmountPaise <= 0) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'Net taxable amount (totalPaise - taxPaise) must be > 0',
      );
    }

    const execute = async (tx: DbTransaction) => {
      await this.requirePartyInTx(
        tx,
        businessId,
        dto.subledgerType === 'AR' ? 'CUSTOMER' : 'SUPPLIER',
        dto.counterpartyId,
      );
      try {
        const lines: JournalLineInput[] = [];
        let docType: 'INVOICE' | 'BILL';
        let partyType: 'CUSTOMER' | 'SUPPLIER';
        let sourceType: string;
        let eventType: string;

        if (dto.subledgerType === 'AR') {
          docType = 'INVOICE';
          partyType = 'CUSTOMER';
          sourceType = 'AR_INVOICE';
          eventType = 'accounting.subledger.invoice_posted.v1';

          const arAccount = await this.accounts.getByCodeInTx(
            tx,
            businessId,
            STARTER_COA_CODES.ACCOUNTS_RECEIVABLE,
          );
          const revenueAccountId =
            dto.offsetAccountId ??
            (await this.accounts.getByCodeInTx(tx, businessId, STARTER_COA_CODES.SALES_REVENUE)).id;

          lines.push({
            accountId: arAccount.id,
            debitPaise: dto.totalPaise,
            creditPaise: 0,
            memo: dto.memo ?? `AR Invoice ${dto.invoiceNumber}`,
            partyType: 'CUSTOMER',
            partyId: dto.counterpartyId,
          });
          lines.push({
            accountId: revenueAccountId,
            debitPaise: 0,
            creditPaise: netAmountPaise,
            memo: dto.memo ?? `Sales revenue ${dto.invoiceNumber}`,
          });

          if (cgst > 0) {
            const outCgst = await this.accounts.getByCodeInTx(
              tx,
              businessId,
              STARTER_COA_CODES.OUTPUT_CGST,
            );
            lines.push({
              accountId: outCgst.id,
              debitPaise: 0,
              creditPaise: cgst,
              memo: `Output CGST ${dto.invoiceNumber}`,
            });
          }
          if (sgst > 0) {
            const outSgst = await this.accounts.getByCodeInTx(
              tx,
              businessId,
              STARTER_COA_CODES.OUTPUT_SGST,
            );
            lines.push({
              accountId: outSgst.id,
              debitPaise: 0,
              creditPaise: sgst,
              memo: `Output SGST ${dto.invoiceNumber}`,
            });
          }
          if (igst > 0) {
            const outIgst = await this.accounts.getByCodeInTx(
              tx,
              businessId,
              STARTER_COA_CODES.OUTPUT_IGST,
            );
            lines.push({
              accountId: outIgst.id,
              debitPaise: 0,
              creditPaise: igst,
              memo: `Output IGST ${dto.invoiceNumber}`,
            });
          }
        } else {
          docType = 'BILL';
          partyType = 'SUPPLIER';
          sourceType = 'AP_BILL';
          eventType = 'accounting.subledger.bill_posted.v1';

          const apAccount = await this.accounts.getByCodeInTx(
            tx,
            businessId,
            STARTER_COA_CODES.ACCOUNTS_PAYABLE,
          );
          const debitAccountId =
            dto.offsetAccountId ??
            (
              await this.accounts.getByCodeInTx(
                tx,
                businessId,
                dto.useGrni ? STARTER_COA_CODES.GRNI : STARTER_COA_CODES.OPERATING_EXPENSES,
              )
            ).id;

          lines.push({
            accountId: debitAccountId,
            debitPaise: netAmountPaise,
            creditPaise: 0,
            memo: dto.memo ?? `AP Bill ${dto.invoiceNumber}`,
          });

          if (cgst > 0) {
            const inCgst = await this.accounts.getByCodeInTx(
              tx,
              businessId,
              STARTER_COA_CODES.INPUT_CGST,
            );
            lines.push({
              accountId: inCgst.id,
              debitPaise: cgst,
              creditPaise: 0,
              memo: `Input CGST ${dto.invoiceNumber}`,
            });
          }
          if (sgst > 0) {
            const inSgst = await this.accounts.getByCodeInTx(
              tx,
              businessId,
              STARTER_COA_CODES.INPUT_SGST,
            );
            lines.push({
              accountId: inSgst.id,
              debitPaise: sgst,
              creditPaise: 0,
              memo: `Input SGST ${dto.invoiceNumber}`,
            });
          }
          if (igst > 0) {
            const inIgst = await this.accounts.getByCodeInTx(
              tx,
              businessId,
              STARTER_COA_CODES.INPUT_IGST,
            );
            lines.push({
              accountId: inIgst.id,
              debitPaise: igst,
              creditPaise: 0,
              memo: `Input IGST ${dto.invoiceNumber}`,
            });
          }

          lines.push({
            accountId: apAccount.id,
            debitPaise: 0,
            creditPaise: dto.totalPaise,
            memo: dto.memo ?? `AP Bill ${dto.invoiceNumber}`,
            partyType: 'SUPPLIER',
            partyId: dto.counterpartyId,
          });
        }

        const journal = await this.journals.postJournalInTx(tx, {
          businessId,
          actorId,
          correlationId,
          entryDate: dto.invoiceDate,
          description: `${dto.subledgerType === 'AR' ? 'AR Invoice' : 'AP Bill'} ${dto.invoiceNumber}`,
          sourceType,
          eventTypeOverride: eventType,
          lines,
        });

        const [doc] = await tx
          .insert(subledgerDocuments)
          .values({
            businessId,
            ledgerType: dto.subledgerType,
            docType,
            docNumber: dto.invoiceNumber,
            partyType,
            partyId: dto.counterpartyId,
            journalEntryId: journal.id,
            docDate: dto.invoiceDate,
            dueDate: dto.dueDate ?? dto.invoiceDate,
            totalPaise: paiseToBigint(dto.totalPaise),
          })
          .returning();

        return {
          document: this.serializeDoc(doc!, 0n),
          journal,
        };
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ErrorCodes.CONFLICT,
            `Document number '${dto.invoiceNumber}' already exists`,
          );
        }
        throw error;
      }
    };

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'subledger.invoice', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  async recordReceipt(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{
    journal: SerializedJournalEntry;
    receipt: DerivedSubledgerDocument;
    advanceDocument: DerivedSubledgerDocument | null;
    allocations: SerializedSubledgerAllocation[];
  }> {
    const dto = parseWithZod(RecordReceiptSchema, rawBody);

    const execute = (tx: DbTransaction) =>
      this.recordReceiptInTx(tx, { businessId, actorId, correlationId }, dto);

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'subledger.receipt', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  /** recordReceipt inside a transaction the caller already has. */
  async recordReceiptInTx(
    tx: DbTransaction,
    actor: { businessId: string; actorId: string; correlationId: string },
    dto: RecordReceiptDto,
  ) {
    const { businessId, actorId, correlationId } = actor;
    await this.requirePartyInTx(tx, businessId, 'CUSTOMER', dto.customerId);
    const cashLedgerAccountId = await this.cashBank.resolveLedgerAccountIdInTx(
      tx,
      businessId,
      dto.cashBankAccountId,
    );

    const allocations = await this.resolveAllocationsInTx(tx, {
      businessId,
      docType: 'INVOICE',
      partyId: dto.customerId,
      amountPaise: paiseToBigint(dto.amountPaise),
      asOf: dto.receiptDate,
      requested: dto.allocationStrategy === 'OLDEST_FIRST' ? 'OLDEST_FIRST' : (dto.allocations ?? []),
    });
    const allocatedTotal = allocations.reduce((sum, a) => sum + a.amountPaise, 0n);

    const receiptAmount = paiseToBigint(dto.amountPaise);
    const unallocatedAdvance = receiptAmount - allocatedTotal;

    const lines: JournalLineInput[] = [
      {
        accountId: cashLedgerAccountId,
        debitPaise: dto.amountPaise,
        creditPaise: 0,
        memo: dto.memo ?? dto.reference ?? 'Customer receipt',
      },
    ];

    if (allocatedTotal > 0n) {
      const arAccount = await this.accounts.getByCodeInTx(
        tx,
        businessId,
        STARTER_COA_CODES.ACCOUNTS_RECEIVABLE,
      );
      lines.push({
        accountId: arAccount.id,
        debitPaise: 0,
        creditPaise: bigintToPaise(allocatedTotal),
        memo: dto.memo ?? 'AR receipt allocation',
        partyType: 'CUSTOMER',
        partyId: dto.customerId,
      });
    }

    if (unallocatedAdvance > 0n) {
      // CRITICAL: Overpayments go to liability 2200 Customer Advances — NEVER revenue!
      const advAccount = await this.accounts.getByCodeInTx(
        tx,
        businessId,
        STARTER_COA_CODES.CUSTOMER_ADVANCES,
      );
      lines.push({
        accountId: advAccount.id,
        debitPaise: 0,
        creditPaise: bigintToPaise(unallocatedAdvance),
        memo: dto.memo ?? 'Customer overpayment / advance',
        partyType: 'CUSTOMER',
        partyId: dto.customerId,
      });
    }

    const rcptSeq = await this.sequences.nextNumber(tx, businessId, 'RCPT', dto.receiptDate, 'RCPT');

    const journal = await this.journals.postJournalInTx(tx, {
      businessId,
      actorId,
      correlationId,
      entryDate: dto.receiptDate,
      description: `Customer Receipt ${rcptSeq.formatted}${dto.reference ? ` (${dto.reference})` : ''}`,
      sourceType: 'AR_RECEIPT',
      eventTypeOverride: 'accounting.subledger.receipt_posted.v1',
      lines,
    });

    const [receiptDoc] = await tx
      .insert(subledgerDocuments)
      .values({
        businessId,
        ledgerType: 'AR',
        docType: 'RECEIPT',
        docNumber: rcptSeq.formatted,
        partyType: 'CUSTOMER',
        partyId: dto.customerId,
        journalEntryId: journal.id,
        docDate: dto.receiptDate,
        dueDate: dto.receiptDate,
        totalPaise: receiptAmount,
      })
      .returning();

    const insertedAllocations: SerializedSubledgerAllocation[] = [];
    for (const alloc of allocations) {
      const [row] = await tx
        .insert(subledgerAllocations)
        .values({
          businessId,
          sourceDocId: receiptDoc!.id,
          targetDocId: alloc.docId,
          amountPaise: alloc.amountPaise,
          journalEntryId: journal.id,
        })
        .returning();
      insertedAllocations.push(serializeAllocation(row!));
    }

    let advanceDocument: DerivedSubledgerDocument | null = null;
    if (unallocatedAdvance > 0n) {
      const advSeq = await this.sequences.nextNumber(tx, businessId, 'ADV', dto.receiptDate, 'ADV');
      const [advDoc] = await tx
        .insert(subledgerDocuments)
        .values({
          businessId,
          ledgerType: 'AR',
          docType: 'ADVANCE',
          docNumber: advSeq.formatted,
          partyType: 'CUSTOMER',
          partyId: dto.customerId,
          journalEntryId: journal.id,
          docDate: dto.receiptDate,
          dueDate: null,
          totalPaise: unallocatedAdvance,
        })
        .returning();
      advanceDocument = this.serializeDoc(advDoc!, 0n);
    }

    return {
      journal,
      receipt: this.serializeDoc(receiptDoc!, allocatedTotal),
      advanceDocument,
      allocations: insertedAllocations,
    };
  }

  async applyAdvance(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{
    journal: SerializedJournalEntry;
    appliedPaise: number;
    invoiceRemainingPaise: number;
    allocations: SerializedSubledgerAllocation[];
  }> {
    const dto = parseWithZod(ApplyAdvanceSchema, rawBody);

    const execute = async (tx: DbTransaction) => {
      const invRows = await tx
        .select()
        .from(subledgerDocuments)
        .where(
          and(
            eq(subledgerDocuments.businessId, businessId),
            eq(subledgerDocuments.id, dto.invoiceId),
            eq(subledgerDocuments.ledgerType, 'AR'),
            eq(subledgerDocuments.docType, 'INVOICE'),
            eq(subledgerDocuments.partyId, dto.customerId),
          ),
        )
        .limit(1)
        .for('update');

      const inv = invRows[0];
      if (!inv) {
        throw new ApiException(
          HttpStatus.NOT_FOUND,
          ErrorCodes.NOT_FOUND,
          'AR invoice not found for this customer',
        );
      }

      const invAllocated = await this.getAllocatedTotalAsTargetInTx(tx, businessId, inv.id);
      const invRemaining = inv.totalPaise - invAllocated;
      const toApply = paiseToBigint(dto.amountPaise);
      if (toApply > invRemaining) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Advance application (${dto.amountPaise}) exceeds remaining invoice balance (${bigintToPaise(invRemaining)})`,
        );
      }

      if (dto.appliedDate && dto.appliedDate < inv.docDate) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.VALIDATION_ERROR,
          'appliedDate cannot be before the invoice date',
        );
      }
      const { slices, latestDate } = await this.takeAdvancesInTx(
        tx,
        businessId,
        dto.customerId,
        toApply,
        dto.appliedDate,
      );
      const appliedDate = dto.appliedDate ?? (latestDate > inv.docDate ? latestDate : inv.docDate);

      const advAccount = await this.accounts.getByCodeInTx(
        tx,
        businessId,
        STARTER_COA_CODES.CUSTOMER_ADVANCES,
      );
      const arAccount = await this.accounts.getByCodeInTx(
        tx,
        businessId,
        STARTER_COA_CODES.ACCOUNTS_RECEIVABLE,
      );

      const journal = await this.journals.postJournalInTx(tx, {
        businessId,
        actorId,
        correlationId,
        entryDate: appliedDate,
        description: `Apply customer advance to invoice ${inv.docNumber}`,
        sourceType: 'ADVANCE_APPLICATION',
        sourceId: inv.id,
        eventTypeOverride: 'accounting.subledger.advance_applied.v1',
        lines: [
          {
            accountId: advAccount.id,
            debitPaise: dto.amountPaise,
            creditPaise: 0,
            memo: dto.memo ?? `Advance applied to ${inv.docNumber}`,
            partyType: 'CUSTOMER',
            partyId: dto.customerId,
          },
          {
            accountId: arAccount.id,
            debitPaise: 0,
            creditPaise: dto.amountPaise,
            memo: dto.memo ?? `Advance settlement on ${inv.docNumber}`,
            partyType: 'CUSTOMER',
            partyId: dto.customerId,
          },
        ],
      });

      const insertedAllocations: SerializedSubledgerAllocation[] = [];
      for (const slice of slices) {
        const [row] = await tx
          .insert(subledgerAllocations)
          .values({
            businessId,
            sourceDocId: slice.docId,
            targetDocId: inv.id,
            amountPaise: slice.amountPaise,
            journalEntryId: journal.id,
          })
          .returning();
        insertedAllocations.push(serializeAllocation(row!));
      }

      return {
        journal,
        appliedPaise: dto.amountPaise,
        invoiceRemainingPaise: bigintToPaise(invRemaining - toApply),
        allocations: insertedAllocations,
      };
    };

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'subledger.advance.apply', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  /** Pays unused advance money back out. The advance stays on record, consumed by the refund. */
  async refundAdvance(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{
    journal: SerializedJournalEntry;
    refund: DerivedSubledgerDocument;
    advanceRemainingPaise: number;
  }> {
    const dto = parseWithZod(RefundAdvanceSchema, rawBody);

    const execute = async (tx: DbTransaction) => {
      await this.requirePartyInTx(tx, businessId, 'CUSTOMER', dto.customerId);
      const cashLedgerAccountId = await this.cashBank.resolveLedgerAccountIdInTx(
        tx,
        businessId,
        dto.cashBankAccountId,
      );
      const amount = paiseToBigint(dto.amountPaise);
      const { slices, remainingPaise } = await this.takeAdvancesInTx(
        tx,
        businessId,
        dto.customerId,
        amount,
        dto.refundDate,
      );
      const advAccount = await this.accounts.getByCodeInTx(
        tx,
        businessId,
        STARTER_COA_CODES.CUSTOMER_ADVANCES,
      );
      const seq = await this.sequences.nextNumber(tx, businessId, 'RFND', dto.refundDate);

      const journal = await this.journals.postJournalInTx(tx, {
        businessId,
        actorId,
        correlationId,
        entryDate: dto.refundDate,
        description: `Advance refund ${seq.formatted}: ${dto.reason}`,
        sourceType: 'ADVANCE_REFUND',
        eventTypeOverride: 'accounting.subledger.advance_refunded.v1',
        lines: [
          {
            accountId: advAccount.id,
            debitPaise: dto.amountPaise,
            creditPaise: 0,
            memo: dto.reason,
            partyType: 'CUSTOMER',
            partyId: dto.customerId,
          },
          {
            accountId: cashLedgerAccountId,
            debitPaise: 0,
            creditPaise: dto.amountPaise,
            memo: dto.reference ?? 'Customer advance refund',
          },
        ],
      });

      const [refund] = await tx
        .insert(subledgerDocuments)
        .values({
          businessId,
          ledgerType: 'AR',
          docType: 'REFUND',
          docNumber: seq.formatted,
          partyType: 'CUSTOMER',
          partyId: dto.customerId,
          journalEntryId: journal.id,
          docDate: dto.refundDate,
          dueDate: null,
          totalPaise: amount,
        })
        .returning();
      await tx.insert(subledgerAllocations).values(
        slices.map((slice) => ({
          businessId,
          sourceDocId: slice.docId,
          targetDocId: refund!.id,
          amountPaise: slice.amountPaise,
          journalEntryId: journal.id,
        })),
      );

      return {
        journal,
        refund: this.serializeDoc(refund!, amount),
        advanceRemainingPaise: bigintToPaise(remainingPaise),
      };
    };

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'subledger.advance.refund', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  async recordSupplierPayment(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{
    journal: SerializedJournalEntry;
    payment: DerivedSubledgerDocument;
    allocations: SerializedSubledgerAllocation[];
  }> {
    const dto = parseWithZod(RecordSupplierPaymentSchema, rawBody);

    const execute = (tx: DbTransaction) =>
      this.recordSupplierPaymentInTx(tx, { businessId, actorId, correlationId }, dto);

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'subledger.payment', body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  /** recordSupplierPayment inside a transaction the caller already has. */
  async recordSupplierPaymentInTx(
    tx: DbTransaction,
    actor: { businessId: string; actorId: string; correlationId: string },
    dto: RecordSupplierPaymentDto,
  ) {
    const { businessId, actorId, correlationId } = actor;
    await this.requirePartyInTx(tx, businessId, 'SUPPLIER', dto.supplierId);
    const cashLedgerAccountId = await this.cashBank.resolveLedgerAccountIdInTx(
      tx,
      businessId,
      dto.cashBankAccountId,
    );

    const allocations = await this.resolveAllocationsInTx(tx, {
      businessId,
      docType: 'BILL',
      partyId: dto.supplierId,
      amountPaise: paiseToBigint(dto.amountPaise),
      asOf: dto.paymentDate,
      requested: dto.allocationStrategy === 'OLDEST_FIRST' ? 'OLDEST_FIRST' : (dto.allocations ?? []),
    });
    const allocatedTotal = allocations.reduce((sum, a) => sum + a.amountPaise, 0n);

    const apAccount = await this.accounts.getByCodeInTx(
      tx,
      businessId,
      STARTER_COA_CODES.ACCOUNTS_PAYABLE,
    );
    const paySeq = await this.sequences.nextNumber(tx, businessId, 'PAY', dto.paymentDate, 'PAY');

    const journal = await this.journals.postJournalInTx(tx, {
      businessId,
      actorId,
      correlationId,
      entryDate: dto.paymentDate,
      description: `Supplier Payment ${paySeq.formatted}${dto.reference ? ` (${dto.reference})` : ''}`,
      sourceType: 'AP_PAYMENT',
      eventTypeOverride: 'accounting.subledger.payment_posted.v1',
      lines: [
        {
          accountId: apAccount.id,
          debitPaise: dto.amountPaise,
          creditPaise: 0,
          memo: dto.memo ?? 'Supplier payment',
          partyType: 'SUPPLIER',
          partyId: dto.supplierId,
        },
        {
          accountId: cashLedgerAccountId,
          debitPaise: 0,
          creditPaise: dto.amountPaise,
          memo: dto.memo ?? dto.reference ?? 'Supplier payment outflow',
        },
      ],
    });

    const [paymentDoc] = await tx
      .insert(subledgerDocuments)
      .values({
        businessId,
        ledgerType: 'AP',
        docType: 'PAYMENT',
        docNumber: paySeq.formatted,
        partyType: 'SUPPLIER',
        partyId: dto.supplierId,
        journalEntryId: journal.id,
        docDate: dto.paymentDate,
        dueDate: dto.paymentDate,
        totalPaise: paiseToBigint(dto.amountPaise),
      })
      .returning();

    const insertedAllocations: SerializedSubledgerAllocation[] = [];
    for (const alloc of allocations) {
      const [row] = await tx
        .insert(subledgerAllocations)
        .values({
          businessId,
          sourceDocId: paymentDoc!.id,
          targetDocId: alloc.docId,
          amountPaise: alloc.amountPaise,
          journalEntryId: journal.id,
        })
        .returning();
      insertedAllocations.push(serializeAllocation(row!));
    }

    return {
      journal,
      payment: this.serializeDoc(paymentDoc!, allocatedTotal),
      allocations: insertedAllocations,
    };
  }

  /**
   * Cancels an unsettled invoice or bill: reverses its journal and settles the document with a
   * full-value credit/debit note, so ledger, subledger and ageing move together.
   */
  async reverseDocument(
    businessId: string,
    docId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
    idempotencyKey?: string,
  ): Promise<{
    document: DerivedSubledgerDocument;
    note: DerivedSubledgerDocument;
    reversalJournal: SerializedJournalEntry;
  }> {
    if (!isUuid(docId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid docId');
    }
    const dto = parseWithZod(ReverseSubledgerDocumentSchema, rawBody);

    const execute = async (tx: DbTransaction) => {
      return this.reverseDueInTx(tx, { businessId, actorId, correlationId }, docId, dto, ['AR_INVOICE', 'AP_BILL']);
    };

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const result = await this.idempotency.execute({
        businessId,
        actorId,
        idempotencyKey: idempotencyKey.trim(),
        payload: { op: 'subledger.reverse', docId, body: dto },
        responseStatus: HttpStatus.CREATED,
        handler: execute,
      });
      return result.response;
    }

    return this.db.withTenant(businessId, execute);
  }

  async isSettledInTx(tx: DbTransaction, businessId: string, docId: string): Promise<boolean> {
    return (await this.getAllocatedTotalAsTargetInTx(tx, businessId, docId)) !== 0n;
  }

  /** Takes back an invoice or bill that nothing has settled yet, with a note against it. */
  async reverseDueInTx(
    tx: DbTransaction,
    actor: { businessId: string; actorId: string; correlationId: string },
    docId: string,
    dto: { reason: string; reversalDate?: string },
    allowedSourceTypes: readonly string[],
    /** The number series of the note. GST credit and debit notes keep their own unbroken series. */
    noteSequence?: string,
  ) {
    const { businessId, actorId, correlationId } = actor;
    const [doc] = await tx
      .select()
      .from(subledgerDocuments)
      .where(and(eq(subledgerDocuments.businessId, businessId), eq(subledgerDocuments.id, docId)))
      .limit(1)
      .for('update');
    if (!doc) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Subledger document not found');
    }
    if (doc.docType !== 'INVOICE' && doc.docType !== 'BILL') {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Only invoices and bills can be reversed here, not ${doc.docType}`,
      );
    }
    if ((await this.getAllocatedTotalAsTargetInTx(tx, businessId, doc.id)) > 0n) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `${doc.docNumber} already has settlements against it and cannot be reversed`,
      );
    }
    const reversalDate = dto.reversalDate ?? doc.docDate;
    if (reversalDate < doc.docDate) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'reversalDate cannot be before the document date',
      );
    }

    const { reversalJournal } = await this.journals.reverseJournalInTx(tx, {
      businessId,
      journalId: doc.journalEntryId,
      actorId,
      correlationId,
      reason: dto.reason,
      reversalDate,
      allowedSourceTypes,
    });

    const isInvoice = doc.docType === 'INVOICE';
    const seqType = noteSequence ?? (isInvoice ? 'CN' : 'DN');
    const seq = await this.sequences.nextNumber(tx, businessId, seqType, reversalDate, seqType);
    const [note] = await tx
      .insert(subledgerDocuments)
      .values({
        businessId,
        ledgerType: doc.ledgerType,
        docType: isInvoice ? 'CREDIT_NOTE' : 'DEBIT_NOTE',
        docNumber: seq.formatted,
        partyType: doc.partyType,
        partyId: doc.partyId,
        journalEntryId: reversalJournal.id,
        docDate: reversalDate,
        dueDate: null,
        totalPaise: doc.totalPaise,
      })
      .returning();
    await tx.insert(subledgerAllocations).values({
      businessId,
      sourceDocId: note!.id,
      targetDocId: doc.id,
      amountPaise: doc.totalPaise,
      journalEntryId: reversalJournal.id,
    });

    return {
      document: this.serializeDoc(doc, doc.totalPaise),
      note: this.serializeDoc(note!, doc.totalPaise),
      reversalJournal,
    };
  }

  /**
   * Takes back a customer's receipt or a payment to a supplier. Both stay on record: whatever the
   * money settled is owed again, and the payment itself is used up by the cancellation.
   */
  async cancelSettlementInTx(
    tx: DbTransaction,
    actor: { businessId: string; actorId: string; correlationId: string },
    journalId: string,
    reason: string,
  ) {
    const { businessId } = actor;
    const docs = await tx
      .select()
      .from(subledgerDocuments)
      .where(and(eq(subledgerDocuments.businessId, businessId), eq(subledgerDocuments.journalEntryId, journalId)))
      .orderBy(asc(subledgerDocuments.id))
      .for('update');
    // Money paid ahead before the shop started has no receipt, only the advance.
    const payment =
      docs.find((d) => d.docType === 'RECEIPT' || d.docType === 'PAYMENT') ?? docs.find((d) => d.docType === 'ADVANCE');
    if (!payment) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Payment not found');
    }
    // What a customer paid beyond their bills is held in a document of its own.
    const advance = docs.find((d) => d.docType === 'ADVANCE');
    if (advance && (await this.getAllocatedTotalAsSourceInTx(tx, businessId, advance.id)) !== 0n) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `Part of ${payment.docNumber} was kept as an advance and has been used since, so it cannot be cancelled`,
      );
    }

    const { reversalJournal } = await this.journals.reverseJournalInTx(tx, {
      ...actor,
      journalId,
      reason,
      allowedSourceTypes: ['AR_RECEIPT', 'AP_PAYMENT', 'OPENING_BALANCE'],
    });

    const settled = await tx
      .select()
      .from(subledgerAllocations)
      .where(and(eq(subledgerAllocations.businessId, businessId), eq(subledgerAllocations.sourceDocId, payment.id)));
    const seq = await this.sequences.nextNumber(tx, businessId, 'CAN', payment.docDate, 'CAN');
    const [cancellation] = await tx
      .insert(subledgerDocuments)
      .values({
        businessId,
        ledgerType: payment.ledgerType,
        docType: 'CANCELLATION',
        docNumber: seq.formatted,
        partyType: payment.partyType,
        partyId: payment.partyId,
        journalEntryId: reversalJournal.id,
        docDate: payment.docDate,
        dueDate: null,
        totalPaise: payment.totalPaise,
      })
      .returning();
    const usedUp = (sourceDocId: string, amountPaise: bigint) => ({
      businessId,
      sourceDocId,
      targetDocId: cancellation!.id,
      amountPaise,
      journalEntryId: reversalJournal.id,
    });
    const held = advance?.totalPaise ?? 0n;
    await tx.insert(subledgerAllocations).values([
      // Same date as what it takes back, so a report for any day in between still adds up.
      ...settled.map((a) => ({
        businessId,
        sourceDocId: a.sourceDocId,
        targetDocId: a.targetDocId,
        amountPaise: -a.amountPaise,
        journalEntryId: a.journalEntryId,
      })),
      ...(payment.totalPaise > held ? [usedUp(payment.id, payment.totalPaise - held)] : []),
      ...(advance ? [usedUp(advance.id, held)] : []),
    ]);
    return { cancellation: this.serializeDoc(cancellation!, payment.totalPaise), reversalJournal };
  }

  async listDocuments(
    businessId: string,
    filters?: { type?: string; partyId?: string; docType?: string },
  ): Promise<DerivedSubledgerDocument[]> {
    return this.db.withTenant(businessId, async (tx) => {
      const conditions = [eq(subledgerDocuments.businessId, businessId)];
      if (filters?.type === 'AR' || filters?.type === 'AP') {
        conditions.push(eq(subledgerDocuments.ledgerType, filters.type));
      }
      if (filters?.partyId && isUuid(filters.partyId)) {
        conditions.push(eq(subledgerDocuments.partyId, filters.partyId));
      }
      if (filters?.docType) {
        conditions.push(eq(subledgerDocuments.docType, filters.docType));
      }

      const docs = await tx
        .select()
        .from(subledgerDocuments)
        .where(and(...conditions))
        .orderBy(asc(subledgerDocuments.docDate), asc(subledgerDocuments.createdAt));

      if (docs.length === 0) {
        return [];
      }

      const docIds = docs.map((d) => d.id);
      const targetAllocs = await tx
        .select({
          targetDocId: subledgerAllocations.targetDocId,
          amountPaise: subledgerAllocations.amountPaise,
        })
        .from(subledgerAllocations)
        .where(
          and(
            eq(subledgerAllocations.businessId, businessId),
            inArray(subledgerAllocations.targetDocId, docIds),
          ),
        );
      const sourceAllocs = await tx
        .select({
          sourceDocId: subledgerAllocations.sourceDocId,
          amountPaise: subledgerAllocations.amountPaise,
        })
        .from(subledgerAllocations)
        .where(
          and(
            eq(subledgerAllocations.businessId, businessId),
            inArray(subledgerAllocations.sourceDocId, docIds),
          ),
        );

      const targetMap = new Map<string, bigint>();
      for (const a of targetAllocs) {
        targetMap.set(a.targetDocId, (targetMap.get(a.targetDocId) ?? 0n) + a.amountPaise);
      }
      const sourceMap = new Map<string, bigint>();
      for (const a of sourceAllocs) {
        sourceMap.set(a.sourceDocId, (sourceMap.get(a.sourceDocId) ?? 0n) + a.amountPaise);
      }

      return docs.map((doc) => {
        const isSourceDoc = SOURCE_DOC_TYPES.has(doc.docType);
        const alloc = isSourceDoc ? sourceMap.get(doc.id) ?? 0n : targetMap.get(doc.id) ?? 0n;
        return this.serializeDoc(doc, alloc);
      });
    });
  }

  async getDocumentById(businessId: string, docId: string): Promise<DerivedSubledgerDocument> {
    if (!isUuid(docId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid docId');
    }

    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(subledgerDocuments)
        .where(and(eq(subledgerDocuments.businessId, businessId), eq(subledgerDocuments.id, docId)))
        .limit(1);

      const doc = rows[0];
      if (!doc) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Subledger document not found');
      }

      const isSourceDoc = SOURCE_DOC_TYPES.has(doc.docType);
      const alloc = isSourceDoc
        ? await this.getAllocatedTotalAsSourceInTx(tx, businessId, doc.id)
        : await this.getAllocatedTotalAsTargetInTx(tx, businessId, doc.id);

      return this.serializeDoc(doc, alloc);
    });
  }
}
