import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { AccountingModule } from './modules/accounting/accounting.module';
import { BusinessModule } from './modules/business/business.module';
import { CommerceModule } from './modules/commerce/commerce.module';
import { IdentityModule } from './modules/identity/identity.module';

@Module({
  imports: [
    DatabaseModule,
    CommonModule,
    IdentityModule,
    BusinessModule,
    AccountingModule,
    CommerceModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
