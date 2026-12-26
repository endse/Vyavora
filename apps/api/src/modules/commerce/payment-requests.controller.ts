import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_ATTACHMENT_BYTES } from '@vyavora/contracts';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { PaymentRequestsService } from './payment-requests.service';

/** Being paid by the shop's own UPI QR. */
@Controller('commerce')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class PaymentRequestsController {
  constructor(@Inject(PaymentRequestsService) private readonly payments: PaymentRequestsService) {}

  private actor(req: AuthenticatedRequest) {
    const auth = req.auth!;
    return { businessId: auth.businessId!, actorId: auth.userId, correlationId: req.correlationId ?? 'unknown' };
  }

  @Get('upi')
  @RequirePermissions('business.read')
  upi(@Req() req: AuthenticatedRequest) {
    return this.payments.getUpi(req.auth!.businessId!);
  }

  @Put('upi')
  @RequirePermissions('business.manage')
  setUpi(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.payments.setUpi(this.actor(req), body);
  }

  @Post('upi/read-qr')
  @RequirePermissions('business.manage')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1, fields: 5, fieldSize: 1024 } }))
  readQr(@UploadedFile() file?: { buffer: Buffer }) {
    return this.payments.readQr(file?.buffer);
  }

  @Get('upi/test-qr')
  @RequirePermissions('business.manage')
  testQr(@Req() req: AuthenticatedRequest) {
    return this.payments.testQr(req.auth!.businessId!);
  }

  @Post('upi/checked')
  @RequirePermissions('business.manage')
  @HttpCode(HttpStatus.OK)
  checked(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.payments.markChecked(this.actor(req), body);
  }

  @Post('upi/qr')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.OK)
  counterQr(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.payments.counterQr(req.auth!.businessId!, body);
  }

  @Get('business-card')
  @RequirePermissions('business.read')
  async card(@Req() req: AuthenticatedRequest) {
    const { card } = await this.payments.shopCard(req.auth!.businessId!);
    return { card };
  }

  @Get('business-card.png')
  @RequirePermissions('business.read')
  async cardPicture(@Req() req: AuthenticatedRequest) {
    return new StreamableFile(await this.payments.shopCardPicture(req.auth!.businessId!), { type: 'image/png', disposition: 'attachment; filename="business-card.png"' });
  }

  @Get('payment-requests')
  @RequirePermissions('accounting.reports.read')
  list(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.payments.list(req.auth!.businessId!, query);
  }

  @Post('payment-requests')
  @RequirePermissions('accounting.reports.read', 'accounting.subledger.write')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.payments.create(this.actor(req), body);
  }

  @Get('payment-requests/:id')
  @RequirePermissions('accounting.reports.read')
  get(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.get(req.auth!.businessId!, id);
  }

  @Post('payment-requests/:id/close')
  @RequirePermissions('accounting.reports.read', 'accounting.subledger.write')
  @HttpCode(HttpStatus.OK)
  close(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.payments.close(this.actor(req), id, body);
  }
}
