import { Body, Controller, Get, Header, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { UnpaidBillsService } from '../commerce/unpaid-bills.service';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { AnswersService } from './answers.service';
import { NotificationsService } from './notifications.service';
import { RemindersService } from './reminders.service';

const actorOf = (req: AuthenticatedRequest) => ({ businessId: req.auth!.businessId!, actorId: req.auth!.userId, correlationId: req.correlationId ?? 'unknown' });
const callerOf = (req: AuthenticatedRequest) => ({ ...actorOf(req), permissions: req.auth!.permissions ?? [] });
const meOf = (req: AuthenticatedRequest) => ({ businessId: req.auth!.businessId!, userId: req.auth!.userId });

/** Reminders to customers, what they answer, and telling the owner. */
@Controller('commerce')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class MessagingController {
  constructor(
    @Inject(RemindersService) private readonly reminders: RemindersService,
    @Inject(AnswersService) private readonly answers: AnswersService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(UnpaidBillsService) private readonly unpaid: UnpaidBillsService,
  ) {}

  @Get('reminders/rules')
  @RequirePermissions('commerce.messages.read')
  rules(@Req() req: AuthenticatedRequest) {
    return this.reminders.getRules(req.auth!.businessId!);
  }

  @Put('reminders/rules')
  @RequirePermissions('commerce.messages.read', 'policies.manage')
  setRules(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.reminders.setRules(actorOf(req), body);
  }

  @Post('reminders/review')
  @RequirePermissions('commerce.messages.send')
  @HttpCode(HttpStatus.OK)
  review(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.reminders.review(req.auth!.businessId!, body);
  }

  @Post('reminders/send')
  @RequirePermissions('commerce.messages.send')
  @HttpCode(HttpStatus.OK)
  send(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.reminders.send(actorOf(req), body);
  }

  @Get('customers/:customerId/messages')
  @RequirePermissions('commerce.messages.read')
  messages(@Req() req: AuthenticatedRequest, @Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.reminders.messages(req.auth!.businessId!, customerId);
  }

  @Put('customers/:customerId/reminder-pause')
  @RequirePermissions('commerce.messages.read', 'commerce.messages.send')
  pause(@Req() req: AuthenticatedRequest, @Param('customerId', ParseUUIDPipe) customerId: string, @Body() body: unknown) {
    return this.reminders.pause(actorOf(req), customerId, body);
  }

  @Post('customers/:customerId/links/switch-off')
  @RequirePermissions('commerce.messages.read', 'commerce.messages.send')
  @HttpCode(HttpStatus.OK)
  switchOff(@Req() req: AuthenticatedRequest, @Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.reminders.switchOffLinks(actorOf(req), customerId);
  }

  @Get('customers/:customerId/unpaid-bills.pdf')
  @RequirePermissions('accounting.reports.read')
  @Header('Cache-Control', 'private, no-store')
  async unpaidBills(@Req() req: AuthenticatedRequest, @Param('customerId', ParseUUIDPipe) customerId: string, @Query('paper') paper?: string) {
    const { pdf, fileName } = await this.unpaid.render(req.auth!.businessId!, customerId, paper);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: `inline; filename="${fileName}"`, length: pdf.length });
  }

  @Get('answers')
  @RequirePermissions('accounting.reports.read')
  list(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.answers.list(req.auth!.businessId!, query);
  }

  @Get('answers/:id')
  @RequirePermissions('accounting.reports.read')
  answer(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.answers.get(callerOf(req), id);
  }

  @Post('answers/:id/settle')
  @RequirePermissions('accounting.reports.read', 'accounting.subledger.write')
  @HttpCode(HttpStatus.OK)
  settle(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.answers.settle(actorOf(req), callerOf(req), id, body);
  }

  @Post('answers/:id/tell')
  @RequirePermissions('commerce.messages.send')
  @HttpCode(HttpStatus.OK)
  tell(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.reminders.tell(actorOf(req), id);
  }

  @Get('notifications')
  @RequirePermissions('business.read')
  mine(@Req() req: AuthenticatedRequest) {
    return this.notifications.list(meOf(req));
  }

  @Post('notifications/read')
  @RequirePermissions('business.read')
  @HttpCode(HttpStatus.OK)
  read(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.notifications.markRead(meOf(req), body);
  }

  @Get('notifications/settings')
  @RequirePermissions('business.read')
  settings(@Req() req: AuthenticatedRequest) {
    return this.notifications.getSettings(meOf(req));
  }

  @Put('notifications/settings')
  @RequirePermissions('business.read')
  setSettings(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.notifications.setSettings(meOf(req), body);
  }

  @Put('notifications/device')
  @RequirePermissions('business.read')
  device(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.notifications.registerDevice(req.auth!.userId, req.auth!.sessionId, body);
  }
}
