import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { CatalogService } from './catalog.service';
import { CommerceController } from './commerce.controller';
import { CounterpartiesService } from './counterparties.service';
import { ExpensesService } from './expenses.service';
import { InventoryService } from './inventory.service';
import { ProcurementService } from './procurement.service';
import { SalesService } from './sales.service';

@Module({
  imports: [AccountingModule],
  controllers: [CommerceController],
  providers: [
    CounterpartiesService,
    CatalogService,
    InventoryService,
    SalesService,
    ProcurementService,
    ExpensesService,
  ],
  exports: [
    CounterpartiesService,
    CatalogService,
    InventoryService,
    SalesService,
    ProcurementService,
    ExpensesService,
  ],
})
export class CommerceModule {}
