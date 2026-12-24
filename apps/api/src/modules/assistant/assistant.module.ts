import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { CommerceModule } from '../commerce/commerce.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';

@Module({
  imports: [AccountingModule, CommerceModule],
  controllers: [AssistantController],
  providers: [AssistantService],
  exports: [AssistantService],
})
export class AssistantModule {}
