import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  phone: text('phone').unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const businesses = pgTable(
  'businesses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    legalName: text('legal_name').notNull(),
    displayName: text('display_name').notNull(),
    gstin: text('gstin'),
    pan: text('pan'),
    address: text('address'),
    phone: text('phone'),
    billTrialCopy: boolean('bill_trial_copy').notNull().default(true),
    upiId: text('upi_id'),
    upiName: text('upi_name'),
    upiMerchantCode: text('upi_merchant_code'),
    upiCheckedAt: timestamp('upi_checked_at', { withTimezone: true }),
    baseCurrency: char('base_currency', { length: 3 }).notNull().default('INR'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    fiscalYearStartMonth: smallint('fiscal_year_start_month').notNull().default(4),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('chk_businesses_currency_inr', sql`${t.baseCurrency} = 'INR'`),
    check(
      'chk_businesses_fy_start_month',
      sql`${t.fiscalYearStartMonth} >= 1 AND ${t.fiscalYearStartMonth} <= 12`,
    ),
  ],
);

export const businessMemberships = pgTable(
  'business_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_business_memberships_biz_user').on(t.businessId, t.userId),
    unique('uq_business_memberships_biz_id').on(t.businessId, t.id),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_roles_biz_name').on(t.businessId, t.name),
    unique('uq_roles_biz_id').on(t.businessId, t.id),
  ],
);

export const permissions = pgTable('permissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    roleId: uuid('role_id').notNull(),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'restrict' }),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    foreignKey({
      columns: [t.businessId, t.roleId],
      foreignColumns: [roles.businessId, roles.id],
      name: 'fk_role_permissions_biz_role',
    }),
  ],
);

export const membershipRoles = pgTable(
  'membership_roles',
  {
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    membershipId: uuid('membership_id').notNull(),
    roleId: uuid('role_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.roleId] }),
    foreignKey({
      columns: [t.businessId, t.membershipId],
      foreignColumns: [businessMemberships.businessId, businessMemberships.id],
      name: 'fk_membership_roles_biz_membership',
    }),
    foreignKey({
      columns: [t.businessId, t.roleId],
      foreignColumns: [roles.businessId, roles.id],
      name: 'fk_membership_roles_biz_role',
    }),
  ],
);

export const businessPolicies = pgTable(
  'business_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    policyKey: text('policy_key').notNull(),
    version: integer('version').notNull().default(1),
    configJson: jsonb('config_json').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdByActorId: uuid('created_by_actor_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_business_policies_biz_key_ver').on(t.businessId, t.policyKey, t.version)],
);

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').references(() => businesses.id, { onDelete: 'set null' }),
  refreshTokenFamilyId: uuid('refresh_token_family_id').defaultRandom().notNull(),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  previousTokenHash: text('previous_token_hash'),
  deviceInfo: jsonb('device_info').notNull().default({}),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  rotatedAt: timestamp('rotated_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const securityAlerts = pgTable('security_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  deviceInfo: jsonb('device_info').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
});

export const mfaFactors = pgTable('mfa_factors', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  factorType: text('factor_type').notNull().default('TOTP'),
  secretEncrypted: text('secret_encrypted').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
