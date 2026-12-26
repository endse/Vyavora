import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest as IdentityRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import {
  BusinessScopeGuard,
  JwtAuthGuard,
  PermissionsGuard,
} from '../identity/guards';
import { BillService } from './bill.service';
import { CatalogService } from './catalog.service';
import { CollectionsService } from './collections.service';
import { CounterpartiesService } from './counterparties.service';
import { CustomerHistoryService } from './customer-history.service';
import { DashboardService } from './dashboard.service';
import { ExpensesService } from './expenses.service';
import { InventoryService } from './inventory.service';
import { ParityService } from './parity.service';
import { PhotoBillsService } from './photo-bills.service';
import { ProcurementService } from './procurement.service';
import { ProductImportService } from './product-import.service';
import { SalesService } from './sales.service';
import { StatementService } from './statement.service';

@Controller('commerce')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class CommerceController {
  constructor(
    @Inject(CounterpartiesService) private readonly counterparties: CounterpartiesService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(ProcurementService) private readonly procurement: ProcurementService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(DashboardService) private readonly dashboard: DashboardService,
    @Inject(ParityService) private readonly parity: ParityService,
    @Inject(BillService) private readonly bills: BillService,
    @Inject(ProductImportService) private readonly productImport: ProductImportService,
    @Inject(PhotoBillsService) private readonly photoBills: PhotoBillsService,
    @Inject(CustomerHistoryService) private readonly history: CustomerHistoryService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(StatementService) private readonly statements: StatementService,
  ) {}

  private ctx(req: IdentityRequest) {
    const auth = req.auth!;
    return {
      businessId: auth.businessId!,
      userId: auth.userId,
      permissions: auth.permissions ?? [],
      correlationId: req.correlationId ?? 'unknown',
      idempotencyKey: req.header('idempotency-key'),
    };
  }

  // --- Customers & Suppliers ---
  @Post('customers')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  createCustomer(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.counterparties.createCustomer(businessId, userId, correlationId, body);
  }

  @Get('customers')
  @RequirePermissions('commerce.catalog.read')
  listCustomers(@Req() req: IdentityRequest) {
    return this.counterparties.listCustomers(this.ctx(req).businessId);
  }

  @Get('customers/lookup')
  @RequirePermissions('commerce.catalog.read')
  lookupCustomer(@Req() req: IdentityRequest, @Query('phone') phone: string) {
    return this.counterparties.lookupCustomerByPhone(this.ctx(req).businessId, phone ?? '');
  }

  @Post('suppliers')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  createSupplier(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.counterparties.createSupplier(businessId, userId, correlationId, body);
  }

  @Get('suppliers')
  @RequirePermissions('commerce.catalog.read')
  listSuppliers(@Req() req: IdentityRequest) {
    return this.counterparties.listSuppliers(this.ctx(req).businessId);
  }

  // --- UOMs, Locations & Catalogue ---
  @Post('uoms')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  createUom(@Req() req: IdentityRequest, @Body() body: unknown) {
    return this.catalog.createUom(this.ctx(req).businessId, body);
  }

  @Get('uoms')
  @RequirePermissions('commerce.catalog.read')
  listUoms(@Req() req: IdentityRequest) {
    return this.catalog.listUoms(this.ctx(req).businessId);
  }

  @Post('uoms/conversions')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  createUomConversion(@Req() req: IdentityRequest, @Body() body: unknown) {
    return this.catalog.createUomConversion(this.ctx(req).businessId, body);
  }

  @Get('locations')
  @RequirePermissions('commerce.inventory.read')
  listLocations(@Req() req: IdentityRequest) {
    return this.catalog.listLocations(this.ctx(req).businessId);
  }

  @Post('products')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  createProduct(@Req() req: IdentityRequest, @Body() body: unknown) {
    return this.catalog.createProduct(this.ctx(req).businessId, body);
  }

  @Post('products/import')
  @RequirePermissions('commerce.catalog.write', 'commerce.inventory.adjust', 'accounting.journals.write')
  @HttpCode(HttpStatus.CREATED)
  importProducts(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.productImport.importProducts(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Get('products')
  @RequirePermissions('commerce.catalog.read')
  listProducts(@Req() req: IdentityRequest) {
    return this.catalog.listProducts(this.ctx(req).businessId);
  }

  @Get('variants/by-barcode/:barcode')
  @RequirePermissions('commerce.catalog.read')
  findByBarcode(@Req() req: IdentityRequest, @Param('barcode') barcode: string) {
    return this.catalog.findVariantByBarcode(this.ctx(req).businessId, barcode);
  }

  @Get('price-lists')
  @RequirePermissions('commerce.catalog.read')
  listPriceLists(@Req() req: IdentityRequest) {
    return this.catalog.listPriceLists(this.ctx(req).businessId);
  }

  @Post('price-lists')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  createPriceList(@Req() req: IdentityRequest, @Body() body: unknown) {
    return this.catalog.createPriceList(this.ctx(req).businessId, body);
  }

  @Put('price-lists/:priceListId/items')
  @RequirePermissions('commerce.catalog.write')
  setPriceListItems(
    @Req() req: IdentityRequest,
    @Param('priceListId') priceListId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.catalog.setPriceListItems(businessId, userId, correlationId, priceListId, body);
  }

  // --- Inventory, Valuation, Shortages, Stocktakes & Repack ---
  @Get('inventory/valuation')
  @RequirePermissions('commerce.inventory.read')
  getValuation(@Req() req: IdentityRequest) {
    return this.inventory.getValuation(this.ctx(req).businessId);
  }

  @Get('inventory/shortages')
  @RequirePermissions('commerce.inventory.read')
  listShortages(@Req() req: IdentityRequest) {
    return this.inventory.listShortages(this.ctx(req).businessId);
  }

  @Get('inventory/batches')
  @RequirePermissions('commerce.inventory.read')
  listBatches(@Req() req: IdentityRequest, @Query('variantId') variantId?: string) {
    return this.inventory.listBatches(this.ctx(req).businessId, variantId);
  }

  @Post('inventory/opening-stock')
  @RequirePermissions('commerce.inventory.adjust', 'accounting.journals.write')
  @HttpCode(HttpStatus.CREATED)
  createOpeningStock(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.inventory.createOpeningStock(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Post('inventory/repack')
  @RequirePermissions('commerce.inventory.adjust')
  @HttpCode(HttpStatus.CREATED)
  repack(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.inventory.repack(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Post('stocktakes')
  @RequirePermissions('commerce.inventory.adjust')
  @HttpCode(HttpStatus.CREATED)
  createStocktake(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.inventory.createStocktake(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Get('stocktakes/:stocktakeId')
  @RequirePermissions('commerce.inventory.read')
  getStocktake(@Req() req: IdentityRequest, @Param('stocktakeId') stocktakeId: string) {
    const { businessId, permissions } = this.ctx(req);
    return this.inventory.getStocktake(businessId, stocktakeId, permissions);
  }

  @Post('stocktakes/:stocktakeId/recount')
  @RequirePermissions('commerce.stocktake.approve')
  @HttpCode(HttpStatus.OK)
  requestRecount(
    @Req() req: IdentityRequest,
    @Param('stocktakeId') stocktakeId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.inventory.requestRecount(businessId, stocktakeId, userId, correlationId, body);
  }

  @Post('stocktakes/:stocktakeId/cancel')
  @RequirePermissions('commerce.stocktake.approve')
  @HttpCode(HttpStatus.OK)
  cancelStocktake(
    @Req() req: IdentityRequest,
    @Param('stocktakeId') stocktakeId: string,
    @Body() body?: { notes?: unknown },
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    const notes = typeof body?.notes === 'string' ? body.notes.slice(0, 500) : undefined;
    return this.inventory.cancelStocktake(businessId, stocktakeId, userId, correlationId, notes);
  }

  @Post('stocktakes/:stocktakeId/count')
  @RequirePermissions('commerce.inventory.adjust')
  @HttpCode(HttpStatus.OK)
  submitStocktakeCount(
    @Req() req: IdentityRequest,
    @Param('stocktakeId') stocktakeId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.inventory.submitStocktakeCount(businessId, stocktakeId, userId, correlationId, body);
  }

  @Post('stocktakes/:stocktakeId/approve')
  @RequirePermissions('commerce.stocktake.approve')
  @HttpCode(HttpStatus.OK)
  approveStocktake(
    @Req() req: IdentityRequest,
    @Param('stocktakeId') stocktakeId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.inventory.approveStocktake(
      businessId,
      stocktakeId,
      userId,
      correlationId,
      body,
      idempotencyKey,
    );
  }

  // --- Sales & POS ---
  @Post('sales/quote')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.OK)
  quoteSale(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, permissions } = this.ctx(req);
    return this.sales.quoteSale(businessId, permissions, body);
  }

  @Post('sales')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.CREATED)
  createSale(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, permissions, correlationId, idempotencyKey } = this.ctx(req);
    return this.sales.createSale(businessId, userId, permissions, correlationId, body, idempotencyKey);
  }

  @Get('sales')
  @RequirePermissions('commerce.sales.read')
  listSales(@Req() req: IdentityRequest) {
    return this.sales.listSales(this.ctx(req).businessId);
  }

  @Post('sales/:saleId/returns')
  @RequirePermissions('commerce.sales.return')
  @HttpCode(HttpStatus.CREATED)
  createSalesReturn(
    @Req() req: IdentityRequest,
    @Param('saleId') saleId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.sales.createReturn(businessId, saleId, userId, correlationId, body, idempotencyKey);
  }

  // --- Photographed paper bills waiting to be typed in ---
  @Post('photo-bills')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.CREATED)
  createPhotoBill(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.photoBills.create(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Get('photo-bills')
  @RequirePermissions('commerce.sales.read')
  listPhotoBills(
    @Req() req: IdentityRequest,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.photoBills.list(this.ctx(req).businessId, { status, limit, cursor });
  }

  @Get('photo-bills/:photoBillId')
  @RequirePermissions('commerce.sales.read')
  getPhotoBill(@Req() req: IdentityRequest, @Param('photoBillId') photoBillId: string) {
    return this.photoBills.get(this.ctx(req).businessId, photoBillId);
  }

  @Patch('photo-bills/:photoBillId')
  @RequirePermissions('commerce.sales.write')
  updatePhotoBill(@Req() req: IdentityRequest, @Param('photoBillId') photoBillId: string, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.photoBills.update(businessId, userId, correlationId, photoBillId, body);
  }

  @Post('photo-bills/:photoBillId/discard')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.OK)
  discardPhotoBill(@Req() req: IdentityRequest, @Param('photoBillId') photoBillId: string) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.photoBills.setDiscarded(businessId, userId, correlationId, photoBillId, true);
  }

  @Post('photo-bills/:photoBillId/restore')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.OK)
  restorePhotoBill(@Req() req: IdentityRequest, @Param('photoBillId') photoBillId: string) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.photoBills.setDiscarded(businessId, userId, correlationId, photoBillId, false);
  }

  // --- Procurement: PO, GRN, Bill & Return ---
  @Post('purchase-orders')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  createPo(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.procurement.createPurchaseOrder(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Get('purchase-orders')
  @RequirePermissions('commerce.procurement.read')
  listPos(@Req() req: IdentityRequest) {
    return this.procurement.listPurchaseOrders(this.ctx(req).businessId);
  }

  @Get('purchase-orders/:poId')
  @RequirePermissions('commerce.procurement.read')
  getPo(@Req() req: IdentityRequest, @Param('poId') poId: string) {
    return this.procurement.getPurchaseOrder(this.ctx(req).businessId, poId);
  }

  @Post('purchase-orders/:poId/accept')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.OK)
  acceptPo(@Req() req: IdentityRequest, @Param('poId') poId: string, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.procurement.acceptPurchaseOrder(businessId, userId, correlationId, poId, body);
  }

  @Post('purchase-orders/:poId/cancel')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.OK)
  cancelPo(@Req() req: IdentityRequest, @Param('poId') poId: string, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.procurement.endPurchaseOrder(businessId, userId, correlationId, poId, 'CANCEL', body);
  }

  @Post('purchase-orders/:poId/close')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.OK)
  closePo(@Req() req: IdentityRequest, @Param('poId') poId: string, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.procurement.endPurchaseOrder(businessId, userId, correlationId, poId, 'CLOSE', body);
  }

  @Post('goods-receipts')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  createGrn(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.procurement.createGoodsReceipt(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Post('supplier-bills')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  createSupplierBill(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.procurement.createSupplierBill(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Post('purchase-returns')
  @RequirePermissions('commerce.procurement.return')
  @HttpCode(HttpStatus.CREATED)
  createPurchaseReturn(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.procurement.createPurchaseReturn(businessId, userId, correlationId, body, idempotencyKey);
  }

  // --- Expenses ---
  @Post('expense-categories')
  @RequirePermissions('commerce.expenses.write')
  @HttpCode(HttpStatus.CREATED)
  createExpenseCategory(@Req() req: IdentityRequest, @Body() body: unknown) {
    return this.expenses.createCategory(this.ctx(req).businessId, body);
  }

  @Get('expense-categories')
  @RequirePermissions('commerce.expenses.read')
  listExpenseCategories(@Req() req: IdentityRequest) {
    return this.expenses.listCategories(this.ctx(req).businessId);
  }

  @Post('expenses')
  @RequirePermissions('commerce.expenses.write')
  @HttpCode(HttpStatus.CREATED)
  createExpense(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId, idempotencyKey } = this.ctx(req);
    return this.expenses.createExpense(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Get('expenses')
  @RequirePermissions('commerce.expenses.read')
  listExpenses(@Req() req: IdentityRequest) {
    return this.expenses.listExpenses(this.ctx(req).businessId);
  }

  // --- Read Models: Dashboard, Lists & Unified Approvals ---
  @Get('dashboard')
  @RequirePermissions('commerce.catalog.read')
  getDashboard(@Req() req: IdentityRequest) {
    const { businessId, permissions } = this.ctx(req);
    return this.dashboard.getDashboard(businessId, permissions);
  }

  @Get('supplier-bills')
  @RequirePermissions('commerce.procurement.read')
  listSupplierBills(@Req() req: IdentityRequest) {
    return this.dashboard.listSupplierBills(this.ctx(req).businessId);
  }

  @Get('goods-receipts')
  @RequirePermissions('commerce.procurement.read')
  listGoodsReceipts(@Req() req: IdentityRequest) {
    return this.dashboard.listGoodsReceipts(this.ctx(req).businessId);
  }

  @Get('stocktakes')
  @RequirePermissions('commerce.inventory.read')
  listStocktakes(@Req() req: IdentityRequest) {
    return this.dashboard.listStocktakes(this.ctx(req).businessId);
  }

  @Get('approvals')
  @RequirePermissions('commerce.inventory.read')
  listApprovals(@Req() req: IdentityRequest) {
    return this.dashboard.listApprovals(this.ctx(req).businessId);
  }

  @Post('approvals/:kind/:entityId/resolve')
  @RequirePermissions('commerce.stocktake.approve')
  @HttpCode(HttpStatus.OK)
  resolveApproval(
    @Req() req: IdentityRequest,
    @Param('kind') kind: string,
    @Param('entityId') entityId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.parity.resolveApproval(businessId, kind, entityId, userId, correlationId, body);
  }

  // --- Detail & Partial Update Parity Endpoints (REST /api-patterns) ---
  @Get('customers/paginated')
  @RequirePermissions('commerce.catalog.read')
  listCustomersPaginated(
    @Req() req: IdentityRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('q') q?: string,
  ) {
    return this.parity.listCustomersPaginated(this.ctx(req).businessId, { limit, cursor, q });
  }

  @Get('customers/similar')
  @RequirePermissions('commerce.catalog.read')
  similarCustomers(@Req() req: IdentityRequest, @Query('name') name?: string) {
    return this.collections.similar(this.ctx(req).businessId, name ?? '');
  }

  @Get('customers/:customerId/contact-settings')
  @RequirePermissions('commerce.catalog.read')
  getContactSettings(@Req() req: IdentityRequest, @Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.collections.contactSettings(this.ctx(req).businessId, customerId);
  }

  @Put('customers/:customerId/contact-settings')
  @RequirePermissions('commerce.catalog.write')
  setContactSettings(@Req() req: IdentityRequest, @Param('customerId', ParseUUIDPipe) customerId: string, @Body() body: unknown) {
    const { businessId, userId: actorId, correlationId } = this.ctx(req);
    return this.collections.setContactSettings({ businessId, actorId, correlationId }, customerId, body);
  }

  @Get('customers/:customerId/promise')
  @RequirePermissions('accounting.reports.read')
  getPromise(@Req() req: IdentityRequest, @Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.collections.promise(this.ctx(req).businessId, customerId);
  }

  @Put('customers/:customerId/promise')
  @RequirePermissions('accounting.reports.read', 'accounting.subledger.write')
  setPromise(@Req() req: IdentityRequest, @Param('customerId', ParseUUIDPipe) customerId: string, @Body() body: unknown) {
    const { businessId, userId: actorId, correlationId } = this.ctx(req);
    return this.collections.setPromise({ businessId, actorId, correlationId }, customerId, body);
  }

  @Get('customers/:customerId/statement')
  @RequirePermissions('accounting.reports.read')
  customerStatement(@Req() req: IdentityRequest, @Param('customerId', ParseUUIDPipe) customerId: string, @Query() query: unknown) {
    return this.statements.read(this.ctx(req).businessId, 'CUSTOMER', customerId, query);
  }

  @Get('customers/:customerId/statement.pdf')
  @RequirePermissions('accounting.reports.read')
  customerStatementPdf(@Req() req: IdentityRequest, @Param('customerId', ParseUUIDPipe) customerId: string, @Query() query: unknown) {
    return this.statementFile(req, 'CUSTOMER', customerId, query);
  }

  @Get('suppliers/:supplierId/statement')
  @RequirePermissions('accounting.reports.read')
  supplierStatement(@Req() req: IdentityRequest, @Param('supplierId', ParseUUIDPipe) supplierId: string, @Query() query: unknown) {
    return this.statements.read(this.ctx(req).businessId, 'SUPPLIER', supplierId, query);
  }

  @Get('suppliers/:supplierId/statement.pdf')
  @RequirePermissions('accounting.reports.read')
  supplierStatementPdf(@Req() req: IdentityRequest, @Param('supplierId', ParseUUIDPipe) supplierId: string, @Query() query: unknown) {
    return this.statementFile(req, 'SUPPLIER', supplierId, query);
  }

  private async statementFile(req: IdentityRequest, who: 'CUSTOMER' | 'SUPPLIER', partyId: string, query: unknown) {
    const { pdf, fileName } = await this.statements.render(this.ctx(req).businessId, who, partyId, query);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: `attachment; filename="${fileName}"` });
  }

  @Get('customers/:customerId')
  @RequirePermissions('commerce.catalog.read')
  getCustomerDetail(@Req() req: IdentityRequest, @Param('customerId') customerId: string) {
    return this.parity.getCustomerDetail(this.ctx(req).businessId, customerId);
  }

  @Get('customers/:customerId/history')
  @RequirePermissions('commerce.sales.read')
  getCustomerHistory(
    @Req() req: IdentityRequest,
    @Param('customerId') customerId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.history.getHistory(this.ctx(req).businessId, customerId, { limit, cursor });
  }

  @Patch('customers/:customerId')
  @RequirePermissions('commerce.catalog.write')
  updateCustomer(
    @Req() req: IdentityRequest,
    @Param('customerId') customerId: string,
    @Body() body: unknown,
  ) {
    return this.parity.updateCustomer(this.ctx(req).businessId, customerId, body);
  }

  @Get('suppliers/:supplierId')
  @RequirePermissions('commerce.catalog.read')
  getSupplierDetail(@Req() req: IdentityRequest, @Param('supplierId') supplierId: string) {
    return this.parity.getSupplierDetail(this.ctx(req).businessId, supplierId);
  }

  @Patch('suppliers/:supplierId')
  @RequirePermissions('commerce.catalog.write')
  updateSupplier(
    @Req() req: IdentityRequest,
    @Param('supplierId') supplierId: string,
    @Body() body: unknown,
  ) {
    return this.parity.updateSupplier(this.ctx(req).businessId, supplierId, body);
  }

  @Get('products/:productId')
  @RequirePermissions('commerce.catalog.read')
  getProductDetail(@Req() req: IdentityRequest, @Param('productId') productId: string) {
    return this.parity.getProductDetail(this.ctx(req).businessId, productId);
  }

  @Patch('products/:productId')
  @RequirePermissions('commerce.catalog.write')
  updateProduct(
    @Req() req: IdentityRequest,
    @Param('productId') productId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.parity.updateProduct(businessId, productId, userId, correlationId, body);
  }

  @Get('sales/:saleId')
  @RequirePermissions('commerce.sales.read')
  getSaleDetail(@Req() req: IdentityRequest, @Param('saleId') saleId: string) {
    return this.parity.getSaleDetail(this.ctx(req).businessId, saleId);
  }

  @Post('sales/:saleId/customer')
  @RequirePermissions('commerce.sales.write')
  @HttpCode(HttpStatus.OK)
  setSaleCustomer(@Req() req: IdentityRequest, @Param('saleId') saleId: string, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.sales.setCustomer(businessId, saleId, userId, correlationId, body);
  }

  @Patch('sales/:saleId/notes')
  @RequirePermissions('commerce.sales.write')
  updateSaleNotes(@Req() req: IdentityRequest, @Param('saleId') saleId: string, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.parity.updateSaleNotes(businessId, saleId, userId, correlationId, body);
  }

  @Get('sales/:saleId/bill.pdf')
  @RequirePermissions('commerce.sales.read')
  async getSaleBill(
    @Req() req: IdentityRequest,
    @Param('saleId') saleId: string,
    @Query('paper') paper?: string,
  ): Promise<StreamableFile> {
    const bill = await this.bills.renderSaleBill(this.ctx(req).businessId, saleId, paper);
    return new StreamableFile(bill.pdf, {
      type: 'application/pdf',
      disposition: `inline; filename="${bill.fileName}"`,
    });
  }

  @Get('supplier-bills/:billId')
  @RequirePermissions('commerce.procurement.read')
  getSupplierBillDetail(@Req() req: IdentityRequest, @Param('billId') billId: string) {
    return this.parity.getSupplierBillDetail(this.ctx(req).businessId, billId);
  }

  @Patch('supplier-bills/:billId/review-status')
  @RequirePermissions('commerce.procurement.write')
  updateSupplierBillReview(
    @Req() req: IdentityRequest,
    @Param('billId') billId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.parity.updateSupplierBillReview(businessId, billId, userId, correlationId, body);
  }

  @Get('expenses/paginated')
  @RequirePermissions('commerce.expenses.read')
  listExpensesPaginated(
    @Req() req: IdentityRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.parity.listExpensesPaginated(this.ctx(req).businessId, { limit, cursor });
  }

  // --- User Preferences (Theme, Voice Language, Dashboard Arrangement) ---
  @Get('preferences')
  @RequirePermissions('commerce.catalog.read')
  getPreferences(@Req() req: IdentityRequest) {
    const { businessId, userId } = this.ctx(req);
    return this.parity.getPreferences(businessId, userId);
  }

  @Put('preferences')
  @RequirePermissions('commerce.catalog.read')
  updatePreferences(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId } = this.ctx(req);
    return this.parity.updatePreferences(businessId, userId, body);
  }
}
