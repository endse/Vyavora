import { describe, expect, it } from 'vitest';
import {
  ApplyAdvanceSchema,
  ClosePeriodSchema,
  CreateAccountSchema,
  CreateBusinessSchema,
  CreateCashBankAccountSchema,
  CreateJournalSchema,
  CreateRoleSchema,
  CreateSubledgerInvoiceSchema,
  InviteMemberSchema,
  IsoDateSchema,
  LoginPhoneSchema,
  LoginSchema,
  RecordReceiptSchema,
  RecordSupplierPaymentSchema,
  RefreshSchema,
  RegisterSchema,
  ReopenPeriodSchema,
  ReverseJournalSchema,
  StepUpRequestSchema,
  TotpVerifySchema,
  UpdateBusinessSchema,
  UpdatePolicySchema,
} from '../src/index.js';

const UUID = {
  cash: '11111111-1111-4111-8111-111111111111',
  sales: '22222222-2222-4222-8222-222222222222',
  tax: '33333333-3333-4333-8333-333333333333',
  customer: '44444444-4444-4444-8444-444444444444',
  supplier: '55555555-5555-4555-8555-555555555555',
  invoice: '66666666-6666-4666-8666-666666666666',
  period: '77777777-7777-4777-8777-777777777777',
  role: '88888888-8888-4888-8888-888888888888',
  bankLedger: '99999999-9999-4999-8999-999999999999',
};

describe('auth DTO contracts', () => {
  it('validates RegisterSchema and rejects weak password or invalid email', () => {
    expect(
      RegisterSchema.parse({
        email: 'owner@vyavora.in',
        password: 'StrongPassword#2026',
        fullName: 'Chirag Yadav',
      }).email,
    ).toBe('owner@vyavora.in');
    expect(
      RegisterSchema.safeParse({
        email: 'not-an-email',
        password: 'StrongPassword#2026',
        fullName: 'Chirag',
      }).success,
    ).toBe(false);
    expect(
      RegisterSchema.safeParse({
        email: 'owner@vyavora.in',
        password: 'short',
        fullName: 'Chirag',
      }).success,
    ).toBe(false);
  });

  it('validates LoginSchema and RefreshSchema', () => {
    expect(
      LoginSchema.parse({ email: 'owner@vyavora.in', password: 'StrongPassword#2026' }).email,
    ).toBe('owner@vyavora.in');
    expect(RefreshSchema.parse({ refreshToken: 'tok_refresh_123' }).refreshToken).toBe(
      'tok_refresh_123',
    );
    expect(RefreshSchema.safeParse({ refreshToken: '' }).success).toBe(false);
  });

  it('validates TotpVerifySchema strictly as 6 digits', () => {
    expect(TotpVerifySchema.parse({ code: '123456' }).code).toBe('123456');
    expect(TotpVerifySchema.safeParse({ code: '12345' }).success).toBe(false);
    expect(TotpVerifySchema.safeParse({ code: '12345a' }).success).toBe(false);
  });

  it('validates StepUpRequestSchema', () => {
    expect(
      StepUpRequestSchema.parse({
        action: 'accounting.period.reopen',
        method: 'totp',
        credential: '654321',
      }).method,
    ).toBe('totp');
    expect(
      StepUpRequestSchema.safeParse({
        action: 'accounting.period.reopen',
        method: 'sms_otp',
        credential: '654321',
      }).success,
    ).toBe(false);
  });
});

describe('business DTO contracts', () => {
  it('validates CreateBusinessSchema and enforces INR baseCurrency', () => {
    const biz = CreateBusinessSchema.parse({
      legalName: 'Shree Ganesh Traders Pvt Ltd',
      displayName: 'Ganesh Traders',
      timezone: 'Asia/Kolkata',
      baseCurrency: 'INR',
      gstin: '06AABCU9603R1ZM',
    });
    expect(biz.baseCurrency).toBe('INR');

    expect(
      CreateBusinessSchema.safeParse({
        legalName: 'US Corp',
        displayName: 'US',
        timezone: 'UTC',
        baseCurrency: 'USD',
      }).success,
    ).toBe(false);
  });

  it('validates UpdateBusinessSchema', () => {
    expect(UpdateBusinessSchema.parse({ displayName: 'Ganesh Supermart' }).displayName).toBe(
      'Ganesh Supermart',
    );
    expect(UpdateBusinessSchema.safeParse({ baseCurrency: 'EUR' }).success).toBe(false);
    // Clearing the address or phone takes it off the bill.
    expect(UpdateBusinessSchema.parse({ address: null, phone: null, billTrialCopy: true })).toEqual({
      address: null,
      phone: null,
      billTrialCopy: true,
    });
  });

  it('validates InviteMemberSchema, CreateRoleSchema, and UpdatePolicySchema', () => {
    expect(
      InviteMemberSchema.parse({ email: 'cashier@vyavora.in', roleId: UUID.role }).roleId,
    ).toBe(UUID.role);

    expect(
      CreateRoleSchema.parse({
        name: 'Accountant',
        permissions: ['accounting.journal.create', 'accounting.journal.post'],
      }).permissions,
    ).toHaveLength(2);
    expect(CreateRoleSchema.safeParse({ name: 'Empty', permissions: [] }).success).toBe(false);

    expect(
      UpdatePolicySchema.parse({
        policyKey: 'journal.approval_threshold_paise',
        value: { maxAutoPostPaise: 5000000 },
      }).policyKey,
    ).toBe('journal.approval_threshold_paise');
  });
});

describe('accounting DTO contracts', () => {
  it('validates CreateAccountSchema', () => {
    expect(
      CreateAccountSchema.parse({
        code: '1001',
        name: 'Cash on Hand',
        type: 'ASSET',
      }).type,
    ).toBe('ASSET');
    expect(
      CreateAccountSchema.safeParse({
        code: '9999',
        name: 'Invalid',
        type: 'CRYPTO',
      }).success,
    ).toBe(false);
  });

  it('validates balanced CreateJournalSchema with >= 2 lines and integer paise', () => {
    const valid = CreateJournalSchema.parse({
      entryDate: '2026-12-20',
      description: 'Cash sale with 18% GST',
      currency: 'INR',
      lines: [
        { accountId: UUID.cash, debitPaise: 118000, creditPaise: 0 },
        { accountId: UUID.sales, debitPaise: 0, creditPaise: 100000 },
        { accountId: UUID.tax, debitPaise: 0, creditPaise: 18000 },
      ],
    });
    expect(valid.lines).toHaveLength(3);
  });

  it('rejects CreateJournalSchema when fewer than 2 lines, unbalanced, float, or both debit & credit', () => {
    expect(
      CreateJournalSchema.safeParse({
        entryDate: '2026-12-20',
        description: 'Single line',
        currency: 'INR',
        lines: [{ accountId: UUID.cash, debitPaise: 1000, creditPaise: 0 }],
      }).success,
    ).toBe(false);

    expect(
      CreateJournalSchema.safeParse({
        entryDate: '2026-12-20',
        description: 'Unbalanced',
        currency: 'INR',
        lines: [
          { accountId: UUID.cash, debitPaise: 1000, creditPaise: 0 },
          { accountId: UUID.sales, debitPaise: 0, creditPaise: 999 },
        ],
      }).success,
    ).toBe(false);

    expect(
      CreateJournalSchema.safeParse({
        entryDate: '2026-12-20',
        description: 'Float amount',
        currency: 'INR',
        lines: [
          { accountId: UUID.cash, debitPaise: 100.5, creditPaise: 0 },
          { accountId: UUID.sales, debitPaise: 0, creditPaise: 100.5 },
        ],
      }).success,
    ).toBe(false);

    expect(
      CreateJournalSchema.safeParse({
        entryDate: '2026-12-20',
        description: 'Both debit and credit on same line',
        currency: 'INR',
        lines: [
          { accountId: UUID.cash, debitPaise: 500, creditPaise: 500 },
          { accountId: UUID.sales, debitPaise: 0, creditPaise: 0 },
        ],
      }).success,
    ).toBe(false);
  });

  it('validates ReverseJournalSchema, ClosePeriodSchema, and ReopenPeriodSchema', () => {
    expect(ReverseJournalSchema.parse({ reason: 'Duplicate entry' }).reason).toBe(
      'Duplicate entry',
    );
    expect(ReverseJournalSchema.safeParse({ reason: '' }).success).toBe(false);

    expect(ClosePeriodSchema.parse({ periodId: UUID.period }).periodId).toBe(UUID.period);
    expect(
      ReopenPeriodSchema.parse({
        periodId: UUID.period,
        reason: 'Audit adjustment approved by owner',
      }).reason,
    ).toContain('Audit');
    expect(ReopenPeriodSchema.safeParse({ periodId: UUID.period, reason: '' }).success).toBe(false);
  });

  it('validates subledger invoice, receipt, advance, supplier payment, and cash/bank schemas', () => {
    expect(
      CreateSubledgerInvoiceSchema.parse({
        subledgerType: 'AR',
        counterpartyId: UUID.customer,
        invoiceNumber: 'INV-2026-001',
        invoiceDate: '2026-12-20',
        totalPaise: 118000,
        taxPaise: 18000,
        currency: 'INR',
      }).totalPaise,
    ).toBe(118000);

    expect(
      RecordReceiptSchema.parse({
        customerId: UUID.customer,
        cashBankAccountId: UUID.cash,
        amountPaise: 150000,
        receiptDate: '2026-12-20',
        allocations: [{ invoiceId: UUID.invoice, amountPaise: 100000 }],
      }).amountPaise,
    ).toBe(150000);

    // Reject over-allocation
    expect(
      RecordReceiptSchema.safeParse({
        customerId: UUID.customer,
        cashBankAccountId: UUID.cash,
        amountPaise: 50000,
        receiptDate: '2026-12-20',
        allocations: [{ invoiceId: UUID.invoice, amountPaise: 60000 }],
      }).success,
    ).toBe(false);

    // Reject the same invoice listed twice
    expect(
      RecordReceiptSchema.safeParse({
        customerId: UUID.customer,
        cashBankAccountId: UUID.cash,
        amountPaise: 50000,
        receiptDate: '2026-12-20',
        allocations: [
          { invoiceId: UUID.invoice, amountPaise: 20000 },
          { invoiceId: UUID.invoice, amountPaise: 20000 },
        ],
      }).success,
    ).toBe(false);

    // OLDEST_FIRST is computed by the server, so explicit allocations contradict it
    for (const [allocations, ok] of [
      [[], true],
      [[{ invoiceId: UUID.invoice, amountPaise: 100 }], false],
    ] as const) {
      expect(
        RecordReceiptSchema.safeParse({
          customerId: UUID.customer,
          cashBankAccountId: UUID.cash,
          amountPaise: 50000,
          receiptDate: '2026-12-20',
          allocationStrategy: 'OLDEST_FIRST',
          allocations,
        }).success,
      ).toBe(ok);
    }

    expect(
      ApplyAdvanceSchema.parse({
        customerId: UUID.customer,
        invoiceId: UUID.invoice,
        amountPaise: 50000,
      }).amountPaise,
    ).toBe(50000);

    expect(
      RecordSupplierPaymentSchema.parse({
        supplierId: UUID.supplier,
        cashBankAccountId: UUID.bankLedger,
        amountPaise: 80000,
        paymentDate: '2026-12-20',
        allocations: [{ invoiceId: UUID.invoice, amountPaise: 80000 }],
      }).amountPaise,
    ).toBe(80000);

    expect(
      RecordSupplierPaymentSchema.safeParse({
        supplierId: UUID.supplier,
        cashBankAccountId: UUID.bankLedger,
        amountPaise: 40000,
        paymentDate: '2026-12-20',
        allocations: [{ invoiceId: UUID.invoice, amountPaise: 50000 }],
      }).success,
    ).toBe(false);

    expect(
      CreateCashBankAccountSchema.parse({
        type: 'BANK',
        name: 'HDFC Current Account',
        ledgerAccountId: UUID.bankLedger,
        currency: 'INR',
        bankName: 'HDFC Bank',
        accountNumberLast4: '4321',
        ifscCode: 'HDFC0001234',
      }).type,
    ).toBe('BANK');
  });
});

describe('sign-in and dates', () => {
  it('stores one form of a mobile number and refuses anything else', () => {
    for (const written of ['9876543210', '09876543210', '+91 98765 43210', '91-9876543210']) {
      expect(LoginPhoneSchema.parse(written)).toBe('+919876543210');
    }
    expect(LoginPhoneSchema.parse('9123456789')).toBe('+919123456789');
    expect(LoginPhoneSchema.parse('+44 7700 900123')).toBe('+447700900123');
    for (const bad of ['12345', '5876543210', 'owner', '']) {
      expect(LoginPhoneSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('takes an email or a mobile number, never both or neither', () => {
    const password = 'x';
    expect(LoginSchema.safeParse({ email: 'a@b.in', password }).success).toBe(true);
    expect(LoginSchema.safeParse({ phone: '9876543210', password }).success).toBe(true);
    expect(LoginSchema.safeParse({ password }).success).toBe(false);
    expect(LoginSchema.safeParse({ email: 'a@b.in', phone: '9876543210', password }).success).toBe(false);
  });

  it('refuses dates that do not exist', () => {
    expect(IsoDateSchema.safeParse('2028-02-29').success).toBe(true);
    for (const bad of ['2026-02-29', '2026-13-01', '26-01-01']) {
      expect(IsoDateSchema.safeParse(bad).success).toBe(false);
    }
  });
});
