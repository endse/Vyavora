export const PERMISSION_CATALOG = [
  { code: 'business.read', description: 'View business profile, roles, and active policies' },
  { code: 'business.manage', description: 'Update business settings and legal metadata' },
  { code: 'members.manage', description: 'Invite, update, and revoke business memberships' },
  { code: 'roles.manage', description: 'Create and manage custom business roles' },
  { code: 'policies.manage', description: 'Create new versions of business policies' },
  { code: 'accounting.accounts.read', description: 'View chart of accounts and cash/bank accounts' },
  { code: 'accounting.accounts.write', description: 'Create and update chart of accounts' },
  { code: 'accounting.journals.read', description: 'View journal entries and general ledger lines' },
  { code: 'accounting.journals.write', description: 'Create and post double-entry journal entries' },
  { code: 'accounting.journals.reverse', description: 'Post reversing journal entries' },
  { code: 'accounting.periods.manage', description: 'Create and close accounting periods' },
  { code: 'accounting.periods.reopen', description: 'Reopen closed accounting periods with step-up' },
  { code: 'accounting.subledger.write', description: 'Record AR/AP invoices, bills, receipts, and payments' },
  { code: 'accounting.reports.read', description: 'Read trial balance, P&L, balance sheet, and statements' },
] as const;

export type PermissionCode = (typeof PERMISSION_CATALOG)[number]['code'];

const ALL_PERMISSION_CODES: PermissionCode[] = PERMISSION_CATALOG.map((p) => p.code);

export interface PredefinedRoleSpec {
  name: string;
  description: string;
  permissions: PermissionCode[];
}

export const PREDEFINED_ROLES: PredefinedRoleSpec[] = [
  {
    name: 'OWNER',
    description: 'Full control over business, security, policies, and accounting',
    permissions: ALL_PERMISSION_CODES,
  },
  {
    name: 'MANAGER',
    description: 'Day-to-day business operations, staff management, and accounting control',
    permissions: [
      'business.read',
      'members.manage',
      'policies.manage',
      'accounting.accounts.read',
      'accounting.accounts.write',
      'accounting.journals.read',
      'accounting.journals.write',
      'accounting.journals.reverse',
      'accounting.periods.manage',
      'accounting.subledger.write',
      'accounting.reports.read',
    ],
  },
  {
    name: 'ACCOUNTANT',
    description: 'Full ledger, subledger, period close, and reporting access',
    permissions: [
      'business.read',
      'accounting.accounts.read',
      'accounting.accounts.write',
      'accounting.journals.read',
      'accounting.journals.write',
      'accounting.journals.reverse',
      'accounting.periods.manage',
      'accounting.subledger.write',
      'accounting.reports.read',
    ],
  },
  {
    name: 'CASHIER',
    description: 'Front-desk billing, receipts, and basic ledger visibility',
    permissions: [
      'business.read',
      'accounting.accounts.read',
      'accounting.journals.read',
      'accounting.subledger.write',
    ],
  },
  {
    name: 'VIEWER',
    description: 'Read-only access to business info and financial reports',
    permissions: [
      'business.read',
      'accounting.accounts.read',
      'accounting.journals.read',
      'accounting.reports.read',
    ],
  },
];
