import type { CorrelatedRequest } from '../../common/correlation.middleware';

export interface AuthContext {
  userId: string;
  email: string;
  sessionId: string;
  businessId?: string;
  membershipId?: string;
  roles?: string[];
  permissions?: string[];
  stepUpVerifiedScopes?: string[];
}

export interface AuthenticatedRequest extends CorrelatedRequest {
  auth?: AuthContext;
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  email: string;
  typ: 'access';
  iat?: number;
  exp?: number;
}

export interface StepUpTokenPayload {
  sub: string;
  scope: string;
  typ: 'step_up';
  iat?: number;
  exp?: number;
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_DAYS = 30;
export const STEP_UP_TOKEN_TTL_SECONDS = 5 * 60; // 5 minutes

export function getJwtSecret(): string {
  const secret = process.env['JWT_SECRET'];
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('JWT_SECRET environment variable must be set in production');
  }
  return 'vyavora-dev-jwt-secret-change-in-production-32ch';
}

export function getStepUpSecret(): string {
  const secret = process.env['STEP_UP_SECRET'];
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('STEP_UP_SECRET environment variable must be set in production');
  }
  return 'vyavora-dev-step-up-secret-change-in-prod-32ch';
}
