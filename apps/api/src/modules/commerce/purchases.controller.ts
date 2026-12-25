import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { PurchasesService } from './purchases.service';
import { SalesService } from './sales.service';

@Controller('commerce')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class PurchasesController {
  constructor(
    @Inject(PurchasesService) private readonly purchases: PurchasesService,
    @Inject(SalesService) private readonly sales: SalesService,
  ) {}

  private actor(req: AuthenticatedRequest) {
    const auth = req.auth!;
    return { businessId: auth.businessId!, actorId: auth.userId, correlationId: req.correlationId ?? 'unknown' };
  }

  @Get('purchases')
  @RequirePermissions('commerce.procurement.read')
  overview(@Req() req: AuthenticatedRequest) {
    return this.purchases.overview(req.auth!.businessId!);
  }

  /** What a bill comes to, without saving anything. */
  @Post('purchases/quote')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.OK)
  quote(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.purchases.quote(req.auth!.businessId!, body);
  }

  @Post('purchases')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const mayPay = (req.auth!.permissions ?? []).includes('accounting.subledger.write');
    return this.purchases.create(this.actor(req), body, req.header('idempotency-key'), mayPay);
  }

  @Post('purchases/receive')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  receive(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.purchases.receive(this.actor(req), body, req.header('idempotency-key'));
  }

  @Get('purchases/receipts/:grnId')
  @RequirePermissions('commerce.procurement.read')
  receipt(@Req() req: AuthenticatedRequest, @Param('grnId', ParseUUIDPipe) grnId: string) {
    return this.purchases.receiptDetail(req.auth!.businessId!, grnId);
  }

  @Get('purchases/:billId')
  @RequirePermissions('commerce.procurement.read')
  detail(@Req() req: AuthenticatedRequest, @Param('billId', ParseUUIDPipe) billId: string) {
    return this.purchases.detail(req.auth!.businessId!, billId);
  }

  @Post('purchases/:billId/returns')
  @RequirePermissions('commerce.procurement.return')
  @HttpCode(HttpStatus.CREATED)
  returnGoods(@Req() req: AuthenticatedRequest, @Param('billId', ParseUUIDPipe) billId: string, @Body() body: unknown) {
    return this.purchases.returnGoods(this.actor(req), billId, body, req.header('idempotency-key'));
  }

  @Post('purchases/:billId/returns/preview')
  @RequirePermissions('commerce.procurement.return')
  @HttpCode(HttpStatus.OK)
  previewReturn(@Req() req: AuthenticatedRequest, @Param('billId', ParseUUIDPipe) billId: string, @Body() body: unknown) {
    return this.purchases.returnGoods(this.actor(req), billId, body, undefined, true);
  }

  @Post('sales/:id/returns/preview')
  @RequirePermissions('commerce.sales.return')
  @HttpCode(HttpStatus.OK)
  previewSaleReturn(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) saleId: string, @Body() body: unknown) {
    const { businessId, actorId, correlationId } = this.actor(req);
    return this.sales.createReturn(businessId, saleId, actorId, correlationId, body, undefined, true);
  }

  @Post('payments/received')
  @RequirePermissions('accounting.subledger.write')
  @HttpCode(HttpStatus.CREATED)
  received(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.purchases.receivePayment(this.actor(req), body, req.header('idempotency-key'));
  }

  // Money leaves the business, so being allowed to take a customer's payment is not enough.
  @Post('payments/made')
  @RequirePermissions('accounting.subledger.write', 'commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  made(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.purchases.paySupplier(this.actor(req), body, req.header('idempotency-key'));
  }
}
