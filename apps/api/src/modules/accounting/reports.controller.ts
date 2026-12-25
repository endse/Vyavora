import { Controller, Get, HttpStatus, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import {
  BusinessScopeGuard,
  JwtAuthGuard,
  PermissionsGuard,
} from '../identity/guards';
import { requireAuth, type AuthenticatedRequest } from './accounting.types';
import { ReportsService } from './reports.service';
import { getCurrentIstDateString } from './sequence.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
@RequirePermissions('accounting.reports.read')
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @Get('trial-balance')
  async trialBalance(@Req() req: AuthenticatedRequest, @Query('asOf') asOf?: string) {
    const { businessId } = requireAuth(req);
    return this.reports.getTrialBalanceExact(businessId, asOf);
  }

  @Get('general-ledger')
  async generalLedger(
    @Req() req: AuthenticatedRequest,
    @Query('accountId') accountId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const { businessId } = requireAuth(req);
    if (!accountId) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'accountId query parameter is required',
      );
    }
    const today = getCurrentIstDateString();
    return this.reports.getGeneralLedger(businessId, accountId, from ?? '1970-01-01', to ?? today);
  }

  @Get('profit-loss')
  async profitLoss(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('basis') basis?: string,
  ) {
    const { businessId } = requireAuth(req);
    const normalizedBasis = (basis ?? 'ACCRUAL').toUpperCase();
    if (normalizedBasis !== 'ACCRUAL' && normalizedBasis !== 'CASH') {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        "basis must be 'ACCRUAL' or 'CASH'",
      );
    }
    const today = getCurrentIstDateString();
    return this.reports.getProfitLoss(
      businessId,
      from ?? '1970-01-01',
      to ?? today,
      normalizedBasis,
    );
  }

  @Get('balance-sheet')
  async balanceSheet(@Req() req: AuthenticatedRequest, @Query('asOf') asOf?: string) {
    const { businessId } = requireAuth(req);
    return this.reports.getBalanceSheet(businessId, asOf);
  }

  @Get('cash-flow')
  async cashFlow(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const { businessId } = requireAuth(req);
    const today = getCurrentIstDateString();
    return this.reports.getCashFlow(businessId, from ?? '1970-01-01', to ?? today);
  }

  @Get('gst-register')
  async gstRegister(
    @Req() req: AuthenticatedRequest,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const { businessId } = requireAuth(req);
    const normalizedType = (type ?? '').toUpperCase();
    if (normalizedType !== 'SALES' && normalizedType !== 'PURCHASE') {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        "type must be 'SALES' or 'PURCHASE'",
      );
    }
    return this.reports.getGstRegister(
      businessId,
      normalizedType,
      from ?? '1970-01-01',
      to ?? getCurrentIstDateString(),
    );
  }

  @Get('ageing')
  async ageing(
    @Req() req: AuthenticatedRequest,
    @Query('type') type?: string,
    @Query('asOf') asOf?: string,
  ) {
    const { businessId } = requireAuth(req);
    const normalizedType = (type ?? 'AR').toUpperCase();
    if (normalizedType !== 'AR' && normalizedType !== 'AP') {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        "type must be 'AR' or 'AP'",
      );
    }
    return this.reports.getAgeing(businessId, normalizedType, asOf);
  }
}
