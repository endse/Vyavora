import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { CurrencyCodeSchema, NonNegativePaiseSchema, PositivePaiseSchema } from './money.js';

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const AccountTypeSchema = z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']);
export type AccountType = z.infer<typeof AccountTypeSchema>;

export const NormalBalanceSchema = z.enum(['DEBIT', 'CREDIT']);
export type NormalBalance = z.infer<typeof NormalBalanceSchema>;

export const CreateAccountSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  type: AccountTypeSchema,
  normalBalance: NormalBalanceSchema.optional(),
  parentAccountId: z.string().uuid().optional(),
  description: z.string().trim().max(500).optional(),
});
export type CreateAccountDto = z.infer<typeof CreateAccountSchema>;

export const UpdateAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.isActive !== undefined, {
    message: 'At least one of name or isActive must be provided',
  });
export type UpdateAccountDto = z.infer<typeof UpdateAccountSchema>;

export const JournalLineInputSchema = z
  .object({
    accountId: z.string().uuid(),
    debitPaise: NonNegativePaiseSchema,
    creditPaise: NonNegativePaiseSchema,
    memo: z.string().trim().max(300).optional(),
  })
  .refine(
    (line) =>
      (line.debitPaise > 0 && line.creditPaise === 0) ||
      (line.creditPaise > 0 && line.debitPaise === 0),
    {
      message: 'Each journal line must have either a positive debitPaise OR a positive creditPaise (not both, not neither)',
    },
  );
export type JournalLineInputDto = z.infer<typeof JournalLineInputSchema>;

export const CreateJournalSchema = z
  .object({
    entryDate: IsoDateSchema,
    description: z.string().trim().min(1).max(500),
    currency: CurrencyCodeSchema.default('INR'),
    sourceType: z.string().trim().min(1).max(64).optional(),
    sourceId: z.string().uuid().optional(),
    memo: z.string().trim().max(500).optional(),
    lines: z.array(JournalLineInputSchema).min(2),
  })
  .refine(
    (journal) => {
      const totalDebit = journal.lines.reduce((sum, line) => sum + line.debitPaise, 0);
      const totalCredit = journal.lines.reduce((sum, line) => sum + line.creditPaise, 0);
      return Number.isSafeInteger(totalDebit) && Number.isSafeInteger(totalCredit) && totalDebit > 0 && totalDebit === totalCredit;
    },
    {
      message: 'Journal entry must be balanced (sum of debitPaise must equal sum of creditPaise and be > 0)',
    },
  );
export type CreateJournalDto = z.infer<typeof CreateJournalSchema>;

export const ReverseJournalSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  reversalDate: IsoDateSchema.optional(),
});
export type ReverseJournalDto = z.infer<typeof ReverseJournalSchema>;

export const ClosePeriodSchema = z.object({
  periodId: z.string().uuid(),
  notes: z.string().trim().max(500).optional(),
});
export type ClosePeriodDto = z.infer<typeof ClosePeriodSchema>;

export const ReopenPeriodSchema = z.object({
  periodId: z.string().uuid(),
  reason: z.string().trim().min(1).max(500),
  stepUpToken: z.string().min(1).optional(),
  approvalId: z.string().uuid().optional(),
});
export type ReopenPeriodDto = z.infer<typeof ReopenPeriodSchema>;

export const ReverseSubledgerDocumentSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  reversalDate: IsoDateSchema.optional(),
});
export type ReverseSubledgerDocumentDto = z.infer<typeof ReverseSubledgerDocumentSchema>;

export const OpenFiscalYearSchema = z.object({
  /** Any date inside the fiscal year whose 12 monthly periods should exist. */
  referenceDate: IsoDateSchema,
});
export type OpenFiscalYearDto = z.infer<typeof OpenFiscalYearSchema>;

export const SubledgerTypeSchema = z.enum(['AR', 'AP']);
export type SubledgerType = z.infer<typeof SubledgerTypeSchema>;

export const CreateSubledgerInvoiceSchema = z
  .object({
    subledgerType: SubledgerTypeSchema,
    counterpartyId: z.string().uuid(),
    invoiceNumber: z.string().trim().min(1).max(64),
    invoiceDate: IsoDateSchema,
    dueDate: IsoDateSchema.optional(),
    totalPaise: PositivePaiseSchema,
    taxPaise: NonNegativePaiseSchema.default(0),
    currency: CurrencyCodeSchema.default('INR'),
    memo: z.string().trim().max(500).optional(),
  })
  .refine((inv) => inv.taxPaise <= inv.totalPaise, {
    message: 'taxPaise cannot exceed totalPaise',
  });
export type CreateSubledgerInvoiceDto = z.infer<typeof CreateSubledgerInvoiceSchema>;

export const PaymentAllocationInputSchema = z.object({
  invoiceId: z.string().uuid(),
  amountPaise: PositivePaiseSchema,
});
export type PaymentAllocationInputDto = z.infer<typeof PaymentAllocationInputSchema>;

/**
 * How a receipt/payment settles open documents. Omitted (or SPECIFIED) uses `allocations`
 * exactly as given; OLDEST_FIRST lets the server settle the oldest due documents first.
 */
export const AllocationStrategySchema = z.enum(['SPECIFIED', 'OLDEST_FIRST']);
export type AllocationStrategy = z.infer<typeof AllocationStrategySchema>;

function hasUniqueTargets(allocations: ReadonlyArray<{ invoiceId: string }>): boolean {
  return new Set(allocations.map((a) => a.invoiceId.toLowerCase())).size === allocations.length;
}

function strategyMatchesAllocations(input: {
  allocationStrategy?: AllocationStrategy | undefined;
  allocations: ReadonlyArray<unknown>;
}): boolean {
  return input.allocationStrategy !== 'OLDEST_FIRST' || input.allocations.length === 0;
}

function hasValidAllocationSum(amountPaise: number, allocations: ReadonlyArray<{ amountPaise: number }>): boolean {
  const allocatedSum = allocations.reduce((sum, item) => sum + item.amountPaise, 0);
  return Number.isSafeInteger(allocatedSum) && allocatedSum <= amountPaise;
}

export const RecordReceiptSchema = z
  .object({
    customerId: z.string().uuid(),
    cashBankAccountId: z.string().uuid(),
    amountPaise: PositivePaiseSchema,
    receiptDate: IsoDateSchema,
    allocations: z.array(PaymentAllocationInputSchema).default([]),
    allocationStrategy: AllocationStrategySchema.optional(),
    reference: z.string().trim().max(120).optional(),
    memo: z.string().trim().max(500).optional(),
  })
  .refine((receipt) => hasValidAllocationSum(receipt.amountPaise, receipt.allocations), {
    message: 'Total allocated paise cannot exceed receipt amountPaise',
  })
  .refine((receipt) => hasUniqueTargets(receipt.allocations), {
    message: 'Each document may appear only once in allocations',
  })
  .refine(strategyMatchesAllocations, {
    message: 'allocations must be empty when allocationStrategy is OLDEST_FIRST',
  });
export type RecordReceiptDto = z.infer<typeof RecordReceiptSchema>;

export const ApplyAdvanceSchema = z.object({
  customerId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  amountPaise: PositivePaiseSchema,
  appliedDate: IsoDateSchema.optional(),
  memo: z.string().trim().max(500).optional(),
});
export type ApplyAdvanceDto = z.infer<typeof ApplyAdvanceSchema>;

/** Pays unused advance money back to the customer. */
export const RefundAdvanceSchema = z.object({
  customerId: z.string().uuid(),
  cashBankAccountId: z.string().uuid(),
  amountPaise: PositivePaiseSchema,
  refundDate: IsoDateSchema,
  reason: z.string().trim().min(1).max(300),
  reference: z.string().trim().max(120).optional(),
});
export type RefundAdvanceDto = z.infer<typeof RefundAdvanceSchema>;

export const RecordSupplierPaymentSchema = z
  .object({
    supplierId: z.string().uuid(),
    cashBankAccountId: z.string().uuid(),
    amountPaise: PositivePaiseSchema,
    paymentDate: IsoDateSchema,
    allocations: z.array(PaymentAllocationInputSchema).default([]),
    allocationStrategy: AllocationStrategySchema.optional(),
    reference: z.string().trim().max(120).optional(),
    memo: z.string().trim().max(500).optional(),
  })
  .refine((payment) => hasValidAllocationSum(payment.amountPaise, payment.allocations), {
    message: 'Total allocated paise cannot exceed supplier payment amountPaise',
  })
  .refine((payment) => hasUniqueTargets(payment.allocations), {
    message: 'Each document may appear only once in allocations',
  })
  .refine(strategyMatchesAllocations, {
    message: 'allocations must be empty when allocationStrategy is OLDEST_FIRST',
  });
export type RecordSupplierPaymentDto = z.infer<typeof RecordSupplierPaymentSchema>;

export const CreateCashBankAccountSchema = z.object({
  type: z.enum(['CASH', 'BANK']),
  name: z.string().trim().min(1).max(160),
  ledgerAccountId: z.string().uuid(),
  currency: CurrencyCodeSchema.default('INR'),
  bankName: z.string().trim().max(160).optional(),
  accountNumberLast4: z
    .string()
    .regex(/^\d{4}$/, 'accountNumberLast4 must be exactly 4 digits')
    .optional(),
  ifscCode: z.string().regex(IFSC_REGEX, 'Invalid IFSC code format').optional(),
});
export type CreateCashBankAccountDto = z.infer<typeof CreateCashBankAccountSchema>;
