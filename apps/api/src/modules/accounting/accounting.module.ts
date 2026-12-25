import { Module } from '@nestjs/common';
import { AccountingBootstrapService } from './accounting-bootstrap.service';
import { AccountingController } from './accounting.controller';
import { AccountsService } from './accounts.service';
import { CashBankService } from './cash-bank.service';
import { CloseChecklistService } from './close-checklist.service';
import { JournalService } from './journal.service';
import { PeriodsService } from './periods.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { SequenceService } from './sequence.service';
import { SubledgerService } from './subledger.service';

@Module({
  controllers: [AccountingController, ReportsController],
  providers: [
    SequenceService,
    AccountingBootstrapService,
    AccountsService,
    CloseChecklistService,
    PeriodsService,
    JournalService,
    CashBankService,
    SubledgerService,
    ReportsService,
  ],
  exports: [
    AccountingBootstrapService,
    ReportsService,
    JournalService,
    AccountsService,
    CashBankService,
    SequenceService,
    PeriodsService,
    SubledgerService,
  ],
})
export class AccountingModule {}
