import { Module } from '@nestjs/common';
import { AccountingBootstrapService } from '../accounting/accounting-bootstrap.service';
import { AccountingModule } from '../accounting/accounting.module';
import { ReportsService } from '../accounting/reports.service';
import { BusinessController, OwnerSummaryController } from './business.controller';
import { BusinessService } from './business.service';
import {
  ACCOUNTING_BOOTSTRAP_HOOK,
  OWNER_SUMMARY_PROVIDER,
} from './business.tokens';

export * from './business.tokens';
export * from './rbac-catalog';
export { BusinessService } from './business.service';

@Module({
  imports: [AccountingModule],
  controllers: [BusinessController, OwnerSummaryController],
  providers: [
    BusinessService,
    {
      provide: ACCOUNTING_BOOTSTRAP_HOOK,
      useExisting: AccountingBootstrapService,
    },
    {
      provide: OWNER_SUMMARY_PROVIDER,
      useFactory: (reports: ReportsService) => ({
        getBusinessSummary: (businessId: string) => reports.getBusinessSummary(businessId),
      }),
      inject: [ReportsService],
    },
  ],
  exports: [BusinessService],
})
export class BusinessModule {}
