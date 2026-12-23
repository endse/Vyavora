import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest as IdentityRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import {
  BusinessScopeGuard,
  JwtAuthGuard,
  PermissionsGuard,
} from '../identity/guards';
import { CatalogService } from './catalog.service';
import { CounterpartiesService } from './counterparties.service';
import { ExpensesService } from './expenses.service';
import { InventoryService } from './inventory.service';
import { ProcurementService } from './procurement.service';
import { SalesService } from './sales.service';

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

  @Post('inventory/repack')
  @RequirePermissions('commerce.inventory.adjust')
  @HttpCode(HttpStatus.CREATED)
  repack(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.inventory.repack(businessId, userId, correlationId, body);
  }

  @Post('stocktakes')
  @RequirePermissions('commerce.inventory.adjust')
  @HttpCode(HttpStatus.CREATED)
  createStocktake(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId } = this.ctx(req);
    return this.inventory.createStocktake(businessId, userId, body);
  }

  @Post('stocktakes/:stocktakeId/count')
  @RequirePermissions('commerce.inventory.adjust')
  @HttpCode(HttpStatus.OK)
  submitStocktakeCount(
    @Req() req: IdentityRequest,
    @Param('stocktakeId') stocktakeId: string,
    @Body() body: unknown,
  ) {
    return this.inventory.submitStocktakeCount(this.ctx(req).businessId, stocktakeId, body);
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

  // --- Procurement: PO, GRN, Bill & Return ---
  @Post('purchase-orders')
  @RequirePermissions('commerce.procurement.write')
  @HttpCode(HttpStatus.CREATED)
  createPo(@Req() req: IdentityRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = this.ctx(req);
    return this.procurement.createPurchaseOrder(businessId, userId, correlationId, body);
  }

  @Get('purchase-orders')
  @RequirePermissions('commerce.procurement.read')
  listPos(@Req() req: IdentityRequest) {
    return this.procurement.listPurchaseOrders(this.ctx(req).businessId);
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
}
