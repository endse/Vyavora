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
import { STEP_UP_SCOPE_METADATA_KEY } from '../decorators/auth.decorators';
import { TotpService } from '../totp.service';

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TotpService) private readonly totpService: TotpService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredScope = this.reflector.getAllAndOverride<string | undefined>(
      STEP_UP_SCOPE_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredScope) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Authentication required before step-up verification',
      );
    }

    const stepUpToken = req.header('x-step-up-token')?.trim();
    if (!stepUpToken) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.STEP_UP_REQUIRED,
        `X-Step-Up-Token is required for action "${requiredScope}"`,
      );
    }

    this.totpService.verifyStepUpToken(stepUpToken, req.auth.userId, requiredScope);
    const existing = req.auth.stepUpVerifiedScopes ?? [];
    if (!existing.includes(requiredScope)) {
      req.auth = {
        ...req.auth,
        stepUpVerifiedScopes: [...existing, requiredScope],
      };
    }
    return true;
  }
}
