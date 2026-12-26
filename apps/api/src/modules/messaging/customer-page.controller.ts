import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { PAGE_SESSION_HEADER } from '@vyavora/contracts';
import type { CorrelatedRequest } from '../../common/correlation.middleware';
import { CustomerPageService } from './customer-page.service';
import { PageLimitGuard } from './pay.controller';
import { PayPageService } from './pay-page.service';

const NO_STORE = ['Cache-Control', 'private, no-store'] as const;
const file = ({ pdf, fileName }: { pdf: Buffer; fileName: string }) =>
  new StreamableFile(pdf, { type: 'application/pdf', disposition: `attachment; filename="${fileName}"`, length: pdf.length });

/** A customer's own page. Everything but the first two needs what the code gave, in its own header. */
@Controller('pay/:token/my')
@UseGuards(PageLimitGuard)
export class CustomerPageController {
  constructor(
    @Inject(PayPageService) private readonly pay: PayPageService,
    @Inject(CustomerPageService) private readonly pages: CustomerPageService,
  ) {}

  private link(req: CorrelatedRequest) {
    return this.pay.open(String(req.params['token']), req.correlationId!);
  }

  @Post('code')
  @HttpCode(HttpStatus.OK)
  async code(@Req() req: CorrelatedRequest, @Body() body: unknown) {
    return this.pages.sendCode(await this.link(req), req.ip ?? 'unknown', body);
  }

  @Post('open')
  @HttpCode(HttpStatus.OK)
  @Header(...NO_STORE)
  async open(@Req() req: CorrelatedRequest, @Body() body: unknown) {
    return this.pages.enterCode(await this.link(req), body);
  }

  @Get('page')
  @Header(...NO_STORE)
  async page(@Req() req: CorrelatedRequest, @Headers(PAGE_SESSION_HEADER) session?: string) {
    return this.pages.page(await this.link(req), session);
  }

  @Get('history')
  @Header(...NO_STORE)
  async history(@Req() req: CorrelatedRequest, @Headers(PAGE_SESSION_HEADER) session?: string, @Query('cursor') cursor?: string) {
    return this.pages.history(await this.link(req), session, cursor);
  }

  @Get('bills/:saleId.pdf')
  @Header(...NO_STORE)
  async bill(@Req() req: CorrelatedRequest, @Param('saleId', ParseUUIDPipe) saleId: string, @Headers(PAGE_SESSION_HEADER) session?: string) {
    return file(await this.pages.billPdf(await this.link(req), session, saleId));
  }

  @Get('unpaid-bills.pdf')
  @Header(...NO_STORE)
  async unpaid(@Req() req: CorrelatedRequest, @Headers(PAGE_SESSION_HEADER) session?: string) {
    return file(await this.pages.unpaidPdf(await this.link(req), session));
  }

  @Get('statement.pdf')
  @Header(...NO_STORE)
  async statement(@Req() req: CorrelatedRequest, @Query() query: Record<string, unknown>, @Headers(PAGE_SESSION_HEADER) session?: string) {
    return file(await this.pages.statementPdf(await this.link(req), session, query));
  }

  @Put('settings')
  async settings(@Req() req: CorrelatedRequest, @Body() body: unknown, @Headers(PAGE_SESSION_HEADER) session?: string) {
    return this.pages.setSettings(await this.link(req), session, body);
  }

  @Post('leave')
  @HttpCode(HttpStatus.OK)
  async leave(@Req() req: CorrelatedRequest, @Headers(PAGE_SESSION_HEADER) session?: string) {
    return this.pages.leave(await this.link(req), session);
  }
}
