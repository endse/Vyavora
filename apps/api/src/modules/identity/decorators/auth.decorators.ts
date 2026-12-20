import {
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  SetMetadata,
} from '@nestjs/common';
import { ApiException } from '../../../common/api.exception';
import { ErrorCodes } from '../../../common/error-codes';
import type { AuthContext, AuthenticatedRequest } from '../auth.types';

export const PERMISSIONS_METADATA_KEY = 'vyavora:required_permissions';
export const STEP_UP_SCOPE_METADATA_KEY = 'vyavora:step_up_scope';

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_METADATA_KEY, permissions);

export const RequireStepUp = (actionScope: string) =>
  SetMetadata(STEP_UP_SCOPE_METADATA_KEY, actionScope);

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Authentication context is missing',
      );
    }
    return req.auth;
  },
);
