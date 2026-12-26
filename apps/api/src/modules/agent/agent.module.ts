import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { AssistantModule } from '../assistant/assistant.module';
import { CommerceModule } from '../commerce/commerce.module';
import { MessagingModule } from '../messaging/messaging.module';
import { AgentActionsService } from './actions.service';
import { AgentController } from './agent.controller';
import { AGENT_PLANNER, HttpPlanner } from './planner';
import { AgentRunsService } from './runs.service';
import { AgentToolsService } from './tools.service';

@Module({
  imports: [AccountingModule, CommerceModule, MessagingModule, AssistantModule],
  controllers: [AgentController],
  providers: [AgentActionsService, AgentToolsService, AgentRunsService, { provide: AGENT_PLANNER, useClass: HttpPlanner }],
})
export class AgentModule {}
