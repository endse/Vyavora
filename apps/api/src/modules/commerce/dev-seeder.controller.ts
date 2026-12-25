import crypto from 'node:crypto';
import { Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { BusinessService } from '../business/business.service';
import { AuthService } from '../identity/auth.service';
import { CatalogService } from './catalog.service';
import { CounterpartiesService } from './counterparties.service';
import { ExpensesService } from './expenses.service';
import { InventoryService } from './inventory.service';
import { ProcurementService } from './procurement.service';
import { SalesService } from './sales.service';

const OWNER_PERMS = [
  'business.read',
  'business.manage',
  'commerce.catalog.read',
  'commerce.catalog.write',
  'commerce.inventory.read',
  'commerce.inventory.adjust',
  'commerce.stocktake.approve',
  'commerce.sales.read',
  'commerce.sales.write',
  'commerce.sales.discount_override',
  'commerce.sales.return',
  'commerce.procurement.read',
  'commerce.procurement.write',
  'commerce.procurement.return',
  'commerce.expenses.read',
  'commerce.expenses.write',
];

@Controller('dev')
export class DevSeederController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(BusinessService) private readonly businesses: BusinessService,
    @Inject(CounterpartiesService) private readonly counterparties: CounterpartiesService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ProcurementService) private readonly procurement: ProcurementService,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
  ) {}

  @Post('seed-demo-store')
  @HttpCode(HttpStatus.CREATED)
  async seedDemoStore() {
    if (
      process.env['NODE_ENV'] === 'production' ||
      process.env['ENABLE_DEV_DEMO_SEEDER'] === 'false'
    ) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.FORBIDDEN,
        'Demo store seeder is disabled in production',
      );
    }

    const nonce = crypto.randomBytes(4).toString('hex');
    const corr = crypto.randomUUID();
    const today = new Date().toISOString().slice(0, 10);
    const email = `demo-${nonce}@vyavora.local`;
    const password = 'StrongPassword#2026';

    const reg = await this.auth.register(
      { email, fullName: 'Rajesh Sharma', password },
      { correlationId: corr },
    );
    const userId = reg.user.id;
    const bizRes = await this.businesses.createBusiness(
      userId,
      {
        displayName: 'Sharma General Store',
        legalName: `Sharma General Store ${nonce} Pvt Ltd`,
        baseCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        fiscalYearStartMonth: 4,
      },
      corr,
    );
    const businessId = bizRes.business.id;

    // Seed real customers, suppliers, UOMs, products, GRNs, supplier bills, sales, stocktake & expenses
    const c1 = await this.counterparties.createCustomer(businessId, userId, corr, {
      displayName: 'Mehta Provision Store',
      phone: `+919820${Math.floor(100000 + Math.random() * 899999)}`,
      creditLimitPaise: 500000,
    });
    const c2 = await this.counterparties.createCustomer(businessId, userId, corr, {
      displayName: 'Sita General Store',
      phone: `+919876${Math.floor(100000 + Math.random() * 899999)}`,
      creditLimitPaise: 400000,
    });
    const s1 = await this.counterparties.createSupplier(businessId, userId, corr, {
      displayName: 'Bharat Oil Mills',
      gstin: '27AAPFU0939F1ZV',
      creditTermsDays: 30,
    });
    const pcs = await this.catalog.createUom(businessId, {
      code: 'PCS',
      name: 'Pieces',
      dimension: 'COUNT',
      isBase: true,
    });
    const p1 = await this.catalog.createProduct(businessId, {
      name: 'Mustard Oil 1L',
      hsnSac: '1514',
      taxRatePercent: '18.0000',
      baseUomId: pcs.id,
      variants: [
        { sku: `OIL-1L-${nonce}`, name: '1L Bottle', sellingPricePaise: 20000, purchasePricePaise: 12000 },
      ],
    });
    const p2 = await this.catalog.createProduct(businessId, {
      name: 'Basmati Rice 5kg',
      hsnSac: '1006',
      taxRatePercent: '5.0000',
      baseUomId: pcs.id,
      variants: [
        { sku: `RICE-5K-${nonce}`, name: '5kg Bag', sellingPricePaise: 48000, purchasePricePaise: 34000 },
      ],
    });

    const v1 = p1.variants[0]!.id;
    const v2 = p2.variants[0]!.id;

    const grn = await this.procurement.createGoodsReceipt(
      businessId,
      userId,
      corr,
      {
        supplierId: s1.id,
        receiptDate: today,
        lines: [
          { variantId: v1, quantity: '40.000000', unitCostPaise: 12000, batchCode: 'B1' },
          { variantId: v2, quantity: '20.000000', unitCostPaise: 34000, batchCode: 'R1' },
        ],
      },
      `demo-grn-${nonce}`,
    );

    await this.procurement.createSupplierBill(
      businessId,
      userId,
      corr,
      {
        supplierId: s1.id,
        supplierInvoiceNumber: `BOM-${nonce}-1`,
        billDate: today,
        grnId: grn.id,
        taxMode: 'INTRASTATE',
        subtotalPaise: 1160000,
        taxPaise: 120400,
      },
      `demo-bill-${nonce}`,
    );

    await this.sales.createSale(
      businessId,
      userId,
      OWNER_PERMS,
      corr,
      {
        customerId: c1.id,
        saleDate: today,
        taxMode: 'INTRASTATE',
        lines: [
          { variantId: v1, quantity: '10.000000', unitPricePaise: 20000, discountPaise: 0 },
          { variantId: v2, quantity: '5.000000', unitPricePaise: 48000, discountPaise: 0 },
        ],
        tenders: [
          { tenderType: 'CASH', amountPaise: 248000 },
          { tenderType: 'CREDIT', amountPaise: 240000 },
        ],
      },
      `demo-sale1-${nonce}`,
    );

    await this.sales.createSale(
      businessId,
      userId,
      OWNER_PERMS,
      corr,
      {
        customerId: c2.id,
        saleDate: today,
        taxMode: 'INTRASTATE',
        lines: [{ variantId: v1, quantity: '6.000000', unitPricePaise: 20000, discountPaise: 0 }],
        tenders: [{ tenderType: 'UPI', amountPaise: 141600 }],
      },
      `demo-sale2-${nonce}`,
    );

    const cat = await this.expenses.createCategory(businessId, {
      code: 'OPS',
      name: 'Store Operations',
    });
    await this.expenses.createExpense(
      businessId,
      userId,
      corr,
      {
        expenseDate: today,
        categoryId: cat.id,
        description: 'Electricity & store upkeep',
        taxMode: 'EXEMPT',
        subtotalPaise: 85000,
        taxPaise: 0,
        paymentStatus: 'PAID',
        paymentMode: 'CASH',
      },
      `demo-exp-${nonce}`,
    );

    await this.inventory.createStocktake(businessId, userId, corr, {
      stocktakeDate: today,
      blindCount: true,
      variantIds: [v2],
      notes: 'Monthly cycle count',
    });

    return {
      accessToken: reg.accessToken,
      refreshToken: reg.refreshToken,
      user: reg.user,
      business: bizRes.business,
      passwordHint: password,
    };
  }
}
