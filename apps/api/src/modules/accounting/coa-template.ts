export interface CoaTemplateAccount {
  code: string;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  normalBalance: 'DEBIT' | 'CREDIT';
  isSystem: boolean;
}

export const STARTER_COA_CODES = {
  CASH: '1010',
  BANK: '1020',
  PAYMENT_CLEARING: '1030',
  ACCOUNTS_RECEIVABLE: '1100',
  INVENTORY: '1200',
  INPUT_CGST: '1310',
  INPUT_SGST: '1320',
  INPUT_IGST: '1330',
  ACCOUNTS_PAYABLE: '2100',
  GRNI: '2150',
  CUSTOMER_ADVANCES: '2200',
  OUTPUT_CGST: '2310',
  OUTPUT_SGST: '2320',
  OUTPUT_IGST: '2330',
  OWNERS_CAPITAL: '3100',
  OWNERS_DRAWINGS: '3150',
  RETAINED_EARNINGS: '3200',
  SALES_REVENUE: '4100',
  SALES_RETURNS_DISCOUNTS: '4200',
  COGS: '5100',
  OPERATING_EXPENSES: '5200',
  INVENTORY_SHRINKAGE: '5300',
  CASH_SHORT_AND_EXTRA: '5400',
} as const;

/** Kinds of expense every shop starts with. Each has its own account, so profit is shown by kind. */
export const STARTER_EXPENSE_TYPES: ReadonlyArray<{ code: string; name: string }> = [
  { code: '5210', name: 'Rent' },
  { code: '5220', name: 'Electricity' },
  { code: '5230', name: 'Wages' },
  { code: '5240', name: 'Transport' },
  { code: '5250', name: 'Tea and Snacks' },
  { code: '5260', name: 'Repairs' },
  { code: '5270', name: 'Phone and Internet' },
  { code: '5280', name: 'Packing' },
  { code: '5290', name: 'Bank Charges' },
  { code: STARTER_COA_CODES.OPERATING_EXPENSES, name: 'Other' },
];

export const INDIAN_RETAIL_WHOLESALE_COA: ReadonlyArray<CoaTemplateAccount> = [
  // Assets
  { code: STARTER_COA_CODES.CASH, name: 'Cash', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.BANK, name: 'Bank', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.PAYMENT_CLEARING, name: 'Payment Clearing', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.ACCOUNTS_RECEIVABLE, name: 'Accounts Receivable', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.INVENTORY, name: 'Inventory', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.INPUT_CGST, name: 'Input CGST', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.INPUT_SGST, name: 'Input SGST', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.INPUT_IGST, name: 'Input IGST', accountType: 'ASSET', normalBalance: 'DEBIT', isSystem: true },

  // Liabilities
  { code: STARTER_COA_CODES.ACCOUNTS_PAYABLE, name: 'Accounts Payable', accountType: 'LIABILITY', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.GRNI, name: 'Goods Received Not Invoiced (GRNI)', accountType: 'LIABILITY', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.CUSTOMER_ADVANCES, name: 'Customer Advances', accountType: 'LIABILITY', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.OUTPUT_CGST, name: 'Output CGST', accountType: 'LIABILITY', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.OUTPUT_SGST, name: 'Output SGST', accountType: 'LIABILITY', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.OUTPUT_IGST, name: 'Output IGST', accountType: 'LIABILITY', normalBalance: 'CREDIT', isSystem: true },

  // Equity
  { code: STARTER_COA_CODES.OWNERS_CAPITAL, name: "Owner's Capital", accountType: 'EQUITY', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.OWNERS_DRAWINGS, name: "Owner's Drawings", accountType: 'EQUITY', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.RETAINED_EARNINGS, name: 'Retained Earnings', accountType: 'EQUITY', normalBalance: 'CREDIT', isSystem: true },

  // Income
  { code: STARTER_COA_CODES.SALES_REVENUE, name: 'Sales Revenue', accountType: 'INCOME', normalBalance: 'CREDIT', isSystem: true },
  { code: STARTER_COA_CODES.SALES_RETURNS_DISCOUNTS, name: 'Sales Returns & Discounts', accountType: 'INCOME', normalBalance: 'DEBIT', isSystem: true },

  // Expenses
  { code: STARTER_COA_CODES.COGS, name: 'Cost of Goods Sold', accountType: 'EXPENSE', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.OPERATING_EXPENSES, name: 'Operating Expenses', accountType: 'EXPENSE', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.INVENTORY_SHRINKAGE, name: 'Inventory Shrinkage & Adjustments', accountType: 'EXPENSE', normalBalance: 'DEBIT', isSystem: true },
  { code: STARTER_COA_CODES.CASH_SHORT_AND_EXTRA, name: 'Cash Short and Extra', accountType: 'EXPENSE', normalBalance: 'DEBIT', isSystem: true },
  ...STARTER_EXPENSE_TYPES.filter((t) => t.code !== STARTER_COA_CODES.OPERATING_EXPENSES).map(
    (t): CoaTemplateAccount => ({ ...t, accountType: 'EXPENSE', normalBalance: 'DEBIT', isSystem: true }),
  ),
];

export const DEFAULT_DOCUMENT_TYPES = [
  { docType: 'JRN', prefix: 'JRN' },
  { docType: 'INV', prefix: 'INV' },
  { docType: 'BILL', prefix: 'BILL' },
  { docType: 'RCPT', prefix: 'RCPT' },
  { docType: 'PAY', prefix: 'PAY' },
  { docType: 'ADV', prefix: 'ADV' },
  { docType: 'CN', prefix: 'CN' },
  { docType: 'DN', prefix: 'DN' },
  { docType: 'PO', prefix: 'PO' },
  { docType: 'GRN', prefix: 'GRN' },
  { docType: 'ST', prefix: 'ST' },
  { docType: 'EXP', prefix: 'EXP' },
] as const;
