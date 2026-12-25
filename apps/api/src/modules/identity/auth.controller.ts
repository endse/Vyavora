import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  LoginSchema,
  RefreshSchema,
  RegisterSchema,
  StepUpRequestSchema,
  TotpVerifySchema,
} from '@vyavora/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { AuthService } from './auth.service';
import type { AuthContext, AuthenticatedRequest } from './auth.types';
import { CurrentAuth } from './decorators/auth.decorators';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { TotpService } from './totp.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      { details: { issues: parsed.error.issues } },
    );
  }
  return parsed.data;
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(TotpService) private readonly totpService: TotpService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const dto = parseBody(RegisterSchema, body);
    return this.authService.register(dto, {
      userAgent: req.header('user-agent') ?? null,
    });
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const dto = parseBody(LoginSchema, body);
    return this.authService.login(dto, {
      userAgent: req.header('user-agent') ?? null,
    });
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const dto = parseBody(RefreshSchema, body);
    return this.authService.refresh(dto, {
      userAgent: req.header('user-agent') ?? null,
    });
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  async listSessions(@CurrentAuth() auth: AuthContext) {
    const sessions = await this.authService.listSessions(auth.userId);
    return { sessions };
  }

  @Delete('sessions/:sessionId')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ) {
    if (!UUID_REGEX.test(sessionId)) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'Invalid sessionId UUID',
      );
    }
    await this.authService.revokeSession(auth.userId, sessionId);
    return { revoked: true, sessionId };
  }

  @Get('alerts')
  @UseGuards(JwtAuthGuard)
  async listAlerts(@CurrentAuth() auth: AuthContext) {
    return { alerts: await this.authService.listAlerts(auth.userId) };
  }

  @Post('alerts/:alertId/acknowledge')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async acknowledgeAlert(@CurrentAuth() auth: AuthContext, @Param('alertId') alertId: string) {
    if (!UUID_REGEX.test(alertId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid alertId UUID');
    }
    await this.authService.acknowledgeAlert(auth.userId, alertId);
    return { acknowledged: true, alertId };
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentAuth() auth: AuthContext) {
    await this.authService.logout(auth.userId, auth.sessionId);
    return { loggedOut: true };
  }

  @Post('mfa/totp/setup')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async setupTotp(@CurrentAuth() auth: AuthContext) {
    return this.totpService.setupTotp(auth.userId, auth.email);
  }

  @Post('mfa/totp/verify')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async verifyTotp(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    const dto = parseBody(TotpVerifySchema, body);
    return this.totpService.verifyAndActivateTotp(auth.userId, auth.email, dto.code);
  }

  @Get('mfa')
  @UseGuards(JwtAuthGuard)
  async mfaStatus(@CurrentAuth() auth: AuthContext) {
    return { totp: await this.totpService.getTotpStatus(auth.userId) };
  }

  @Post('mfa/totp/disable')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async disableTotp(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    const dto = parseBody(TotpVerifySchema, body);
    await this.authService.disableTotp(auth.userId, auth.email, dto.code);
    return { disabled: true };
  }

  @Post('step-up')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async stepUp(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    const dto = parseBody(StepUpRequestSchema, body);
    return this.authService.performStepUp(auth.userId, auth.email, dto);
  }
}
