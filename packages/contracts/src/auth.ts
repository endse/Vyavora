import { z } from 'zod';

/** Indian numbers however written, stored as +91XXXXXXXXXX; other countries need their + code. */
export const LoginPhoneSchema = z.string().max(24).transform((raw, ctx) => {
  const compact = raw.replace(/[\s().-]/g, '');
  const indian = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(compact);
  if (indian) return `+91${indian[1]}`;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid mobile number' });
  return z.NEVER;
});

export const RegisterSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(200),
  phone: LoginPhoneSchema.optional(),
});
export type RegisterDto = z.infer<typeof RegisterSchema>;

export const LoginSchema = z
  .object({
    email: z.string().email().max(255).optional(),
    phone: LoginPhoneSchema.optional(),
    password: z.string().min(1).max(128),
    totpCode: z
      .string()
      .regex(/^\d{6}$/, 'TOTP code must be exactly 6 digits')
      .optional(),
  })
  .refine((v) => (v.email === undefined) !== (v.phone === undefined), {
    message: 'Sign in with either an email or a mobile number',
  });
export type LoginDto = z.infer<typeof LoginSchema>;

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshDto = z.infer<typeof RefreshSchema>;

export const TotpVerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'TOTP code must be exactly 6 digits'),
});
export type TotpVerifyDto = z.infer<typeof TotpVerifySchema>;

export const StepUpRequestSchema = z.object({
  action: z.string().trim().min(1).max(120),
  method: z.enum(['totp', 'biometric', 'password']),
  credential: z.string().min(1).max(256),
});
export type StepUpRequestDto = z.infer<typeof StepUpRequestSchema>;
