import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { BusinessModule } from '../business/business.module';
import { CatalogService } from './catalog.service';
import { CommerceController } from './commerce.controller';
import { CounterpartiesService } from './counterparties.service';
import { DashboardService } from './dashboard.service';
import { DevSeederController } from './dev-seeder.controller';
import { ExpensesService } from './expenses.service';
import { InventoryService } from './inventory.service';
import { ParityService } from './parity.service';
import { ProcurementService } from './procurement.service';
import { SalesService } from './sales.service';
import { StockService } from './stock.service';

@Module({
  imports: [AccountingModule, BusinessModule],
  controllers: [CommerceController, DevSeederController],
  providers: [
    CounterpartiesService,
    CatalogService,
    StockService,
    InventoryService,
    SalesService,
    ProcurementService,
    ExpensesService,
    DashboardService,
    ParityService,
  ],
  exports: [
    CounterpartiesService,
    CatalogService,
    InventoryService,
    SalesService,
    ProcurementService,
    ExpensesService,
    DashboardService,
    ParityService,
  ],
})
export class CommerceModule {}
