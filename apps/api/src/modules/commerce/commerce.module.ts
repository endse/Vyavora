import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { BusinessModule } from '../business/business.module';
import { BillService } from './bill.service';
import { BooksController } from './books.controller';
import { BooksWorkbookService } from './books-workbook.service';
import { CatalogService } from './catalog.service';
import { CommerceController } from './commerce.controller';
import { CollectionsService } from './collections.service';
import { CounterpartiesService } from './counterparties.service';
import { CustomerHistoryService } from './customer-history.service';
import { DayEndService } from './day-end.service';
import { DashboardService } from './dashboard.service';
import { DevSeederController } from './dev-seeder.controller';
import { ExpensesService } from './expenses.service';
import { InventoryService } from './inventory.service';
import { MoneyService } from './money.service';
import { OpeningService } from './opening.service';
import { ParityService } from './parity.service';
import { PhotoBillsService } from './photo-bills.service';
import { PaymentRequestsController } from './payment-requests.controller';
import { PaymentRequestsService } from './payment-requests.service';
import { ProductImportService } from './product-import.service';
import { ProcurementService } from './procurement.service';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { SalesService } from './sales.service';
import { ShopReportsService } from './shop-reports.service';
import { StatementService } from './statement.service';
import { StockService } from './stock.service';
import { UnpaidBillsService } from './unpaid-bills.service';

@Module({
  imports: [AccountingModule, BusinessModule],
  controllers: [CommerceController, PurchasesController, BooksController, PaymentRequestsController, DevSeederController],
  providers: [
    BillService,
    UnpaidBillsService,
    CollectionsService,
    PaymentRequestsService,
    StatementService,
    CustomerHistoryService,
    PhotoBillsService,
    CounterpartiesService,
    CatalogService,
    StockService,
    InventoryService,
    SalesService,
    ProcurementService,
    PurchasesService,
    ProductImportService,
    ExpensesService,
    MoneyService,
    DayEndService,
    ShopReportsService,
    BooksWorkbookService,
    OpeningService,
    DashboardService,
    ParityService,
  ],
  exports: [
    MoneyService,
    DayEndService,
    PhotoBillsService,
    BillService,
    CustomerHistoryService,
    UnpaidBillsService,
    ShopReportsService,
    CollectionsService,
    PaymentRequestsService,
    PurchasesService,
    StatementService,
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
