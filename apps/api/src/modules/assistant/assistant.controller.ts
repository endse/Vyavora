import { Controller, Get, Inject, Param, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { AssistantService } from './assistant.service';

@Controller('assistant')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly assistant: AssistantService) {}

  @Get('threads')
  @RequirePermissions('agent.use')
  listThreads(@Req() req: AuthenticatedRequest) {
    return this.assistant.listThreads(req.auth!.businessId!, req.auth!.userId);
  }

  @Get('threads/:threadId/messages')
  @RequirePermissions('agent.use')
  getThreadMessages(@Req() req: AuthenticatedRequest, @Param('threadId') threadId: string) {
    return this.assistant.getThreadMessages(req.auth!.businessId!, req.auth!.userId, threadId);
  }
}
