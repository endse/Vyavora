import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { bigintToPaise } from '../../common/money';
import { DatabaseService } from '../../database/database.service';
import {
  expenses,
  goodsReceipts,
  inventoryShortages,
  stocktakes,
  supplierBills,
} from '../../database/schema';
import { InventoryService } from './inventory.service';

@Injectable()
export class DashboardService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
  ) {}

  async listSupplierBills(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(supplierBills)
        .where(eq(supplierBills.businessId, businessId))
        .orderBy(desc(supplierBills.createdAt));
      return {
        bills: rows.map((b) => ({
          id: b.id,
          billNumber: b.billNumber,
          supplierInvoiceNumber: b.supplierInvoiceNumber,
          supplierId: b.supplierId,
          grnId: b.grnId,
          billDate: b.billDate,
          dueDate: b.dueDate,
          taxMode: b.taxMode,
          subtotalPaise: bigintToPaise(b.subtotalPaise),
          cgstPaise: bigintToPaise(b.cgstPaise),
          sgstPaise: bigintToPaise(b.sgstPaise),
          igstPaise: bigintToPaise(b.igstPaise),
          totalPaise: bigintToPaise(b.totalPaise),
          journalEntryId: b.journalEntryId,
          createdAt: b.createdAt,
        })),
      };
    });
  }

  async listGoodsReceipts(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(goodsReceipts)
        .where(eq(goodsReceipts.businessId, businessId))
        .orderBy(desc(goodsReceipts.createdAt));
      return {
        goodsReceipts: rows.map((g) => ({
          id: g.id,
          grnNumber: g.grnNumber,
          poId: g.poId,
          supplierId: g.supplierId,
          receiptDate: g.receiptDate,
          totalCostPaise: bigintToPaise(g.totalCostPaise),
          notes: g.notes,
          journalEntryId: g.journalEntryId,
          createdAt: g.createdAt,
        })),
      };
    });
  }

  async listStocktakes(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(stocktakes)
        .where(eq(stocktakes.businessId, businessId))
        .orderBy(desc(stocktakes.createdAt));
      return {
        stocktakes: rows.map((s) => ({
          id: s.id,
          stocktakeNumber: s.stocktakeNumber,
          stocktakeDate: s.stocktakeDate,
          blindCount: s.blindCount,
          status: s.status,
          notes: s.notes,
          adjustmentJournalId: s.adjustmentJournalId,
          createdAt: s.createdAt,
        })),
      };
    });
  }

  async listApprovals(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const stRows = await tx
        .select()
        .from(stocktakes)
        .where(eq(stocktakes.businessId, businessId))
        .orderBy(desc(stocktakes.createdAt))
        .limit(20);

      const shRows = await tx
        .select()
        .from(inventoryShortages)
        .where(eq(inventoryShortages.businessId, businessId))
        .orderBy(desc(inventoryShortages.createdAt))
        .limit(20);

      const approvals = [
        ...stRows.map((st) => ({
          id: `stocktake:${st.id}`,
          kind: 'STOCKTAKE' as const,
          entityId: st.id,
          title: `Stocktake ${st.stocktakeNumber}`,
          detail: st.blindCount ? 'Blind physical count awaiting approval' : 'Physical count review',
          status: st.status === 'APPROVED' ? 'approved' : st.status === 'CANCELLED' ? 'rejected' : 'pending',
          date: st.stocktakeDate,
          amountPaise: 0,
        })),
        ...shRows.map((sh) => ({
          id: `shortage:${sh.id}`,
          kind: 'SHORTAGE' as const,
          entityId: sh.id,
          title: `Inventory Shortage (${sh.shortageQty} units)`,
          detail: `Oversell recorded on ${sh.sourceType} — cost not silently invented`,
          status: sh.status === 'OPEN' ? 'pending' : 'approved',
          date: sh.createdAt.toISOString().slice(0, 10),
          amountPaise: 0,
        })),
      ];

      return { approvals };
    });
  }

  async getDashboard(businessId: string) {
    const valuation = await this.inventory.getValuation(businessId);
    return this.db.withTenant(businessId, async (tx) => {
      const kpiRes = await tx.execute(sql`
        SELECT
          (SELECT COALESCE(SUM(total_paise), 0)::bigint FROM sales WHERE business_id = ${businessId}) AS total_sales_paise,
          (SELECT COALESCE(SUM(cogs_paise), 0)::bigint FROM sales WHERE business_id = ${businessId}) AS total_cogs_paise,
          (SELECT COALESCE(SUM(credit_paise), 0)::bigint FROM sales WHERE business_id = ${businessId}) AS total_credit_sales_paise,
          (SELECT COUNT(*)::int FROM sales WHERE business_id = ${businessId}) AS sales_count,
          (SELECT COALESCE(SUM(total_paise), 0)::bigint FROM expenses WHERE business_id = ${businessId}) AS total_expenses_paise,
          (SELECT COALESCE(SUM(total_paise), 0)::bigint FROM supplier_bills WHERE business_id = ${businessId}) AS total_bills_paise,
          (SELECT COUNT(*)::int FROM business_customers WHERE business_id = ${businessId}) AS customer_count,
          (SELECT COUNT(*)::int FROM business_suppliers WHERE business_id = ${businessId}) AS supplier_count,
          (SELECT COUNT(*)::int FROM products WHERE business_id = ${businessId}) AS product_count,
          (SELECT COUNT(*)::int FROM inventory_shortages WHERE business_id = ${businessId} AND status = 'OPEN') AS open_shortage_count,
          (SELECT COUNT(*)::int FROM stocktakes WHERE business_id = ${businessId} AND status IN ('DRAFT','OPEN','COUNTED')) AS pending_stocktake_count
      `);
      const k = (kpiRes.rows[0] ?? {}) as Record<string, string | number>;

      const trendRes = await tx.execute(sql`
        WITH days AS (
          SELECT generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, '1 day')::date AS day
        )
        SELECT
          d.day::text AS date,
          COALESCE((SELECT SUM(s.total_paise) FROM sales s WHERE s.business_id = ${businessId} AND s.sale_date = d.day), 0)::bigint AS sales_paise,
          COALESCE((SELECT SUM(e.total_paise) FROM expenses e WHERE e.business_id = ${businessId} AND e.expense_date = d.day), 0)::bigint AS expenses_paise,
          COALESCE((SELECT SUM(s.cogs_paise) FROM sales s WHERE s.business_id = ${businessId} AND s.sale_date = d.day), 0)::bigint AS cogs_paise
        FROM days d
        ORDER BY d.day ASC
      `);

      const totalSalesPaise = bigintToPaise(BigInt(k.total_sales_paise ?? 0));
      const totalCogsPaise = bigintToPaise(BigInt(k.total_cogs_paise ?? 0));
      const totalExpensesPaise = bigintToPaise(BigInt(k.total_expenses_paise ?? 0));
      const estimatedProfitPaise = totalSalesPaise - totalCogsPaise - totalExpensesPaise;

      // Also include expense count cleanly
      const expCountRes = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(expenses)
        .where(eq(expenses.businessId, businessId));

      return {
        businessId,
        currency: 'INR' as const,
        kpis: {
          salesPaise: totalSalesPaise,
          cogsPaise: totalCogsPaise,
          expensesPaise: totalExpensesPaise,
          profitPaise: estimatedProfitPaise,
          receivablesPaise: bigintToPaise(BigInt(k.total_credit_sales_paise ?? 0)),
          payablesPaise: bigintToPaise(BigInt(k.total_bills_paise ?? 0)),
          inventoryValuePaise: valuation.totalValuePaise,
          salesCount: Number(k.sales_count ?? 0),
          expenseCount: Number(expCountRes[0]?.count ?? 0),
          customerCount: Number(k.customer_count ?? 0),
          supplierCount: Number(k.supplier_count ?? 0),
          productCount: Number(k.product_count ?? 0),
          openShortageCount: Number(k.open_shortage_count ?? 0),
          pendingStocktakeCount: Number(k.pending_stocktake_count ?? 0),
        },
        dailyTrend: (trendRes.rows as Array<Record<string, string>>).map((r) => {
          const s = bigintToPaise(BigInt(r.sales_paise ?? 0));
          const e = bigintToPaise(BigInt(r.expenses_paise ?? 0));
          const c = bigintToPaise(BigInt(r.cogs_paise ?? 0));
          return {
            date: r.date ?? '',
            salesPaise: s,
            expensesPaise: e,
            profitPaise: s - c - e,
          };
        }),
      };
    });
  }
}
