import { z } from 'zod';
import { CurrencyCodeSchema } from './money.js';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const CreateBusinessSchema = z.object({
  legalName: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(200),
  timezone: z.string().trim().min(1).max(64).default('Asia/Kolkata'),
  baseCurrency: CurrencyCodeSchema.default('INR'),
  gstin: z.string().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
  pan: z.string().regex(PAN_REGEX, 'Invalid PAN format').optional(),
});
export type CreateBusinessDto = z.infer<typeof CreateBusinessSchema>;

export const UpdateBusinessSchema = z
  .object({
    legalName: z.string().trim().min(1).max(200).optional(),
    displayName: z.string().trim().min(1).max(200).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    baseCurrency: CurrencyCodeSchema.optional(),
    gstin: z.string().regex(GSTIN_REGEX, 'Invalid GSTIN format').optional(),
    pan: z.string().regex(PAN_REGEX, 'Invalid PAN format').optional(),
    /** Address and phone are printed on bills. */
    address: z.string().trim().min(1).max(500).nullable().optional(),
    phone: z.string().trim().min(5).max(40).nullable().optional(),
    /** Marks printed bills "Trial copy" while the shop still issues its real bills elsewhere. */
    billTrialCopy: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the business',
  });
export type UpdateBusinessDto = z.infer<typeof UpdateBusinessSchema>;

export const InviteMemberSchema = z.object({
  email: z.string().email().max(255),
  roleId: z.string().uuid(),
});
export type InviteMemberDto = z.infer<typeof InviteMemberSchema>;

export const CreateRoleSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  permissions: z.array(z.string().trim().min(1)).min(1),
});
export type CreateRoleDto = z.infer<typeof CreateRoleSchema>;

export const UpdateRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    permissions: z.array(z.string().trim().min(1)).min(1).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one of name, description, or permissions must be provided',
  });
export type UpdateRoleDto = z.infer<typeof UpdateRoleSchema>;

export const UpdatePolicySchema = z.object({
  policyKey: z.string().trim().min(1).max(120),
  value: z.record(z.string(), z.unknown()),
  effectiveFrom: z.string().datetime({ offset: true }).optional(),
});
export type UpdatePolicyDto = z.infer<typeof UpdatePolicySchema>;
