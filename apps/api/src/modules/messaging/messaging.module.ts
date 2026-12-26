import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { BusinessModule } from '../business/business.module';
import { CommerceModule } from '../commerce/commerce.module';
import { StorageModule } from '../storage/storage.module';
import { AnswersService } from './answers.service';
import { CustomerPageController } from './customer-page.controller';
import { CustomerPageService } from './customer-page.service';
import { HooksController } from './hooks.controller';
import { MessagesService } from './messages.service';
import { MessagingController } from './messaging.controller';
import { MessagingWorker } from './messaging.worker';
import { MorningService } from './morning.service';
import { NotificationsService } from './notifications.service';
import { PageLimits } from './page-limits';
import { PageLimitGuard, PayController } from './pay.controller';
import { PayPageService } from './pay-page.service';
import { RemindersService } from './reminders.service';
import { PUSH_SENDER, SENDERS, makePushSender, makeSenders } from './senders';
import { UpdatesService } from './updates.service';

@Module({
  imports: [AccountingModule, BusinessModule, CommerceModule, StorageModule],
  controllers: [MessagingController, PayController, CustomerPageController, HooksController],
  providers: [
    AnswersService, CustomerPageService, MessagesService, MorningService, NotificationsService, PayPageService, RemindersService, UpdatesService, MessagingWorker, PageLimits, PageLimitGuard,
    { provide: SENDERS, useFactory: makeSenders },
    { provide: PUSH_SENDER, useFactory: makePushSender },
  ],
  exports: [AnswersService, MorningService, NotificationsService, RemindersService, MessagingWorker],
})
export class MessagingModule {}
