import { z } from 'zod';

export const RegisterSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(7).max(20).optional(),
});
export type RegisterDto = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
  totpCode: z
    .string()
    .regex(/^\d{6}$/, 'TOTP code must be exactly 6 digits')
    .optional(),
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
