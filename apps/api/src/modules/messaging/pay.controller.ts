import { Body, Controller, Get, Header, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Req, UploadedFile, UseGuards, UseInterceptors, type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_ATTACHMENT_BYTES } from '@vyavora/contracts';
import type { CorrelatedRequest } from '../../common/correlation.middleware';
import { PageLimits } from './page-limits';
import { PayPageService } from './pay-page.service';

/** Counted before anything is read or any photo is taken in. */
@Injectable()
export class PageLimitGuard implements CanActivate {
  constructor(@Inject(PageLimits) private readonly limits: PageLimits) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<CorrelatedRequest>();
    await this.limits.allow(req.ip ?? 'unknown', String(req.params['token']), req.method === 'GET' ? 'read' : 'write');
    return true;
  }
}

/** The payment page a reminder opens. It has no sign-in: the private link is all it asks for. */
@Controller('pay/:token')
@UseGuards(PageLimitGuard)
export class PayController {
  constructor(@Inject(PayPageService) private readonly pay: PayPageService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  page(@Req() req: CorrelatedRequest, @Param('token') token: string) {
    return this.pay.page(token, req.correlationId!);
  }

  @Post('qr')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  qr(@Req() req: CorrelatedRequest, @Param('token') token: string, @Body() body: unknown) {
    return this.pay.qr(token, req.correlationId!, body);
  }

  @Post('paid')
  @HttpCode(HttpStatus.OK)
  paid(@Req() req: CorrelatedRequest, @Param('token') token: string, @Body() body: unknown) {
    return this.pay.sayPaid(token, req.correlationId!, body);
  }

  @Post('paid-earlier')
  @HttpCode(HttpStatus.OK)
  paidEarlier(@Req() req: CorrelatedRequest, @Param('token') token: string, @Body() body: unknown) {
    return this.pay.sayPaidEarlier(token, req.correlationId!, body);
  }

  @Post('wrong')
  @HttpCode(HttpStatus.OK)
  wrong(@Req() req: CorrelatedRequest, @Param('token') token: string, @Body() body: unknown) {
    return this.pay.sayWrong(token, req.correlationId!, body);
  }

  @Post('later')
  @HttpCode(HttpStatus.OK)
  later(@Req() req: CorrelatedRequest, @Param('token') token: string, @Body() body: unknown) {
    return this.pay.sayLater(token, req.correlationId!, body);
  }

  @Post('answers/:answerId/number')
  @HttpCode(HttpStatus.OK)
  number(@Req() req: CorrelatedRequest, @Param('token') token: string, @Param('answerId', ParseUUIDPipe) answerId: string, @Body() body: unknown) {
    return this.pay.addNumber(token, req.correlationId!, answerId, body);
  }

  @Post('answers/:answerId/photo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1, fields: 5, fieldSize: 1024 } }))
  photo(
    @Req() req: CorrelatedRequest, @Param('token') token: string, @Param('answerId', ParseUUIDPipe) answerId: string,
    @UploadedFile() file?: { originalname: string; buffer: Buffer },
  ) {
    return this.pay.addPhoto(token, req.correlationId!, answerId, file ? { fileName: file.originalname, bytes: file.buffer } : null);
  }
}
