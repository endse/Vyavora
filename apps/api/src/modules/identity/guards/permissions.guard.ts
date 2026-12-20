import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiException } from '../../../common/api.exception';
import { ErrorCodes } from '../../../common/error-codes';
import type { AuthenticatedRequest } from '../auth.types';
import { PERMISSIONS_METADATA_KEY } from '../decorators/auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[] | undefined>(
      PERMISSIONS_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const granted = new Set(req.auth?.permissions ?? []);
    const missing = required.filter((perm) => !granted.has(perm));

    if (missing.length > 0) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.FORBIDDEN,
        `Missing required permissions: ${missing.join(', ')}`,
        { details: { missing } },
      );
    }

    return true;
  }
}
