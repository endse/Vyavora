import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { AssistantService } from './assistant.service';

@Controller('assistant')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly assistant: AssistantService) {}

  @Post('messages')
  @RequirePermissions('commerce.catalog.read')
  @HttpCode(HttpStatus.CREATED)
  sendMessage(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.assistant.sendMessage(req.auth!.businessId!, req.auth!.userId, body);
  }

  @Get('threads')
  @RequirePermissions('commerce.catalog.read')
  listThreads(@Req() req: AuthenticatedRequest) {
    return this.assistant.listThreads(req.auth!.businessId!, req.auth!.userId);
  }

  @Get('threads/:threadId/messages')
  @RequirePermissions('commerce.catalog.read')
  getThreadMessages(@Req() req: AuthenticatedRequest, @Param('threadId') threadId: string) {
    return this.assistant.getThreadMessages(req.auth!.businessId!, threadId);
  }
}
