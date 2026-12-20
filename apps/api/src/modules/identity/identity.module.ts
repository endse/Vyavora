import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BusinessScopeGuard } from './guards/business-scope.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { StepUpGuard } from './guards/step-up.guard';
import { TotpService } from './totp.service';

export * from './auth.types';
export * from './decorators/auth.decorators';
export * from './guards';
export { AuthService } from './auth.service';
export { TotpService } from './totp.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    TotpService,
    JwtAuthGuard,
    BusinessScopeGuard,
    PermissionsGuard,
    StepUpGuard,
  ],
  exports: [
    AuthService,
    TotpService,
    JwtAuthGuard,
    BusinessScopeGuard,
    PermissionsGuard,
    StepUpGuard,
  ],
})
export class IdentityModule {}
