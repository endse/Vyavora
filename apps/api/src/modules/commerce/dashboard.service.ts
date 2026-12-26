import { Inject, Injectable } from '@nestjs/common';
import type { AnswerKind } from '@vyavora/contracts';
import { desc, eq, sql } from 'drizzle-orm';
import { bigintToPaise } from '../../common/money';
import { DatabaseService } from '../../database/database.service';
import {
  goodsReceipts,
  inventoryShortages,
  stocktakes,
  supplierBills,
} from '../../database/schema';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CollectionsService } from './collections.service';
import { outstandingByPartyInTx } from './counterparties.service';
import { DayEndService } from './day-end.service';
import { InventoryService } from './inventory.service';

/** Expenses that still count: cancelling one reverses its journal. */
const liveExpenses = sql`(SELECT x.* FROM expenses x
  JOIN journal_entries j ON j.business_id = x.business_id AND j.id = x.journal_entry_id AND j.status = 'POSTED') e`;

@Injectable()
export class DashboardService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(DayEndService) private readonly dayEnds: DayEndService,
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

  /** Net sales, cost and expenses between two business dates, inclusive. */
  async getPeriodTotals(businessId: string, from: string, to: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT
          (SELECT COALESCE(SUM(total_paise - cgst_paise - sgst_paise - igst_paise), 0) FROM sales
              WHERE business_id = ${businessId} AND sale_date BETWEEN ${from} AND ${to})
            - (SELECT COALESCE(SUM(total_paise - tax_paise), 0) FROM sales_returns
              WHERE business_id = ${businessId} AND return_date BETWEEN ${from} AND ${to}) AS sales_paise,
          (SELECT COALESCE(SUM(cogs_paise), 0) FROM sales
              WHERE business_id = ${businessId} AND sale_date BETWEEN ${from} AND ${to})
            - (SELECT COALESCE(SUM(cogs_reversed_paise), 0) FROM sales_returns
              WHERE business_id = ${businessId} AND return_date BETWEEN ${from} AND ${to}) AS cogs_paise,
          (SELECT COALESCE(SUM(subtotal_paise), 0) FROM ${liveExpenses}
              WHERE business_id = ${businessId} AND expense_date BETWEEN ${from} AND ${to}) AS expenses_paise,
          (SELECT COUNT(*)::int FROM sales
              WHERE business_id = ${businessId} AND sale_date BETWEEN ${from} AND ${to}) AS sales_count,
          (SELECT COUNT(*)::int FROM ${liveExpenses}
              WHERE business_id = ${businessId} AND expense_date BETWEEN ${from} AND ${to}) AS expense_count
      `);
      const r = (res.rows[0] ?? {}) as Record<string, string | number>;
      const salesPaise = bigintToPaise(BigInt(r.sales_paise ?? 0));
      const cogsPaise = bigintToPaise(BigInt(r.cogs_paise ?? 0));
      const expensesPaise = bigintToPaise(BigInt(r.expenses_paise ?? 0));
      return {
        salesPaise,
        expensesPaise,
        profitPaise: salesPaise - cogsPaise - expensesPaise,
        salesCount: Number(r.sales_count ?? 0),
        expenseCount: Number(r.expense_count ?? 0),
      };
    });
  }

  /**
   * Headline figures for the home screen. A figure the caller may not see is `null`,
   * never zero, so "no access" cannot be read as "nothing owed".
   */
  async getDashboard(businessId: string, permissions: readonly string[]) {
    const can = (code: string) => permissions.includes(code);
    const seeSales = can('commerce.sales.read');
    const seeFinancials = can('accounting.reports.read');
    const seeExpenses = can('commerce.expenses.read');
    const seeStock = can('commerce.inventory.read');
    const seeProfit = seeSales && seeFinancials && seeExpenses;
    const only = <T>(allowed: boolean, value: T): T | null => (allowed ? value : null);
    const valuation = await this.inventory.getValuation(businessId);
    const collect = seeFinancials ? await this.collections.collect(businessId) : null;
    return this.db.withTenant(businessId, async (tx) => {
      const kpiRes = await tx.execute(sql`
        SELECT
          (SELECT COALESCE(SUM(total_paise - cgst_paise - sgst_paise - igst_paise), 0) FROM sales WHERE business_id = ${businessId})
            - (SELECT COALESCE(SUM(total_paise - tax_paise), 0) FROM sales_returns WHERE business_id = ${businessId}) AS net_sales_paise,
          (SELECT COALESCE(SUM(cogs_paise), 0) FROM sales WHERE business_id = ${businessId})
            - (SELECT COALESCE(SUM(cogs_reversed_paise), 0) FROM sales_returns WHERE business_id = ${businessId}) AS net_cogs_paise,
          (SELECT COUNT(*)::int FROM sales WHERE business_id = ${businessId}) AS sales_count,
          (SELECT COALESCE(SUM(subtotal_paise), 0) FROM ${liveExpenses} WHERE business_id = ${businessId}) AS total_expenses_paise,
          (SELECT COALESCE(SUM(d.total_paise - COALESCE((
              SELECT SUM(a.amount_paise) FROM subledger_allocations a
              WHERE a.business_id = d.business_id AND a.target_doc_id = d.id), 0)), 0)
            FROM subledger_documents d WHERE d.business_id = ${businessId} AND d.doc_type = 'BILL')
            - (SELECT COALESCE(SUM(d.total_paise - COALESCE((
                SELECT SUM(a.amount_paise) FROM subledger_allocations a
                WHERE a.business_id = d.business_id AND a.source_doc_id = d.id), 0)), 0)
              FROM subledger_documents d WHERE d.business_id = ${businessId} AND d.doc_type IN ('DEBIT_NOTE', 'PAYMENT')) AS payables_paise,
          (SELECT COUNT(*)::int FROM business_customers WHERE business_id = ${businessId}) AS customer_count,
          (SELECT COUNT(*)::int FROM business_suppliers WHERE business_id = ${businessId}) AS supplier_count,
          (SELECT COUNT(*)::int FROM products WHERE business_id = ${businessId}) AS product_count,
          (SELECT COUNT(*)::int FROM inventory_shortages WHERE business_id = ${businessId} AND status = 'OPEN') AS open_shortage_count,
          (SELECT COUNT(*)::int FROM stocktakes WHERE business_id = ${businessId} AND status IN ('DRAFT','OPEN','COUNTED')) AS pending_stocktake_count,
          (SELECT COUNT(*)::int FROM photo_bills WHERE business_id = ${businessId} AND status = 'PENDING') AS photo_bill_count,
          (SELECT COUNT(*)::int FROM payment_requests WHERE business_id = ${businessId} AND status = 'WAITING' AND link_id IS NULL) AS waiting_qr_count,
          (SELECT COUNT(*)::int FROM customer_answers WHERE business_id = ${businessId} AND status = 'WAITING') AS answer_count,
          (SELECT COUNT(*)::int FROM product_variants v
            JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id AND p.status = 'ACTIVE'
            WHERE v.business_id = ${businessId} AND v.is_active AND v.reorder_level >= COALESCE((
              SELECT SUM(l.remaining_qty) FROM inventory_cost_layers l
              WHERE l.business_id = v.business_id AND l.variant_id = v.id AND l.remaining_qty > 0), 0)) AS running_low_count
      `);
      const k = (kpiRes.rows[0] ?? {}) as Record<string, string | number>;

      // The same figure as the customer list: one customer's extra money never hides another's debt.
      const receivablesPaise = [...(await outstandingByPartyInTx(tx, businessId, 'AR')).values()].reduce((sum, due) => sum + Math.max(0, due), 0);

      const today = getCurrentIstDateString();
      const todayRes = await tx.execute(sql`
        SELECT COUNT(DISTINCT s.id)::int AS bill_count, COALESCE(SUM(t.amount_paise), 0) AS total,
          COALESCE(SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'CASH'), 0) AS cash,
          COALESCE(SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'UPI'), 0) AS upi,
          COALESCE(SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'CARD'), 0) AS card,
          COALESCE(SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'BANK'), 0) AS bank,
          COALESCE(SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'CREDIT'), 0) AS credit
        FROM sales s
        JOIN sale_tenders t ON t.business_id = s.business_id AND t.sale_id = s.id
        WHERE s.business_id = ${businessId} AND s.sale_date = ${today}
      `);
      const day = (todayRes.rows[0] ?? {}) as Record<string, string | number>;
      const dayPaise = (key: string) => bigintToPaise(BigInt(day[key] ?? 0));
      const money = seeFinancials ? await this.dayEnds.todayInTx(tx, businessId, today) : null;
      const trendRes = await tx.execute(sql`
        WITH days AS (
          SELECT generate_series(${today}::date - 6, ${today}::date, INTERVAL '1 day')::date AS day
        )
        SELECT
          d.day::text AS date,
          COALESCE((SELECT SUM(s.total_paise - s.cgst_paise - s.sgst_paise - s.igst_paise) FROM sales s
              WHERE s.business_id = ${businessId} AND s.sale_date = d.day), 0)
            - COALESCE((SELECT SUM(r.total_paise - r.tax_paise) FROM sales_returns r
              WHERE r.business_id = ${businessId} AND r.return_date = d.day), 0) AS sales_paise,
          COALESCE((SELECT SUM(e.subtotal_paise) FROM ${liveExpenses}
              WHERE e.business_id = ${businessId} AND e.expense_date = d.day), 0) AS expenses_paise,
          COALESCE((SELECT SUM(s.cogs_paise) FROM sales s
              WHERE s.business_id = ${businessId} AND s.sale_date = d.day), 0)
            - COALESCE((SELECT SUM(r.cogs_reversed_paise) FROM sales_returns r
              WHERE r.business_id = ${businessId} AND r.return_date = d.day), 0) AS cogs_paise
        FROM days d
        ORDER BY d.day ASC
      `);

      const first = seeFinancials
        ? ((await tx.execute(sql`
            SELECT a.id, c.display_name AS "customerName", a.kind, a.amount_paise::text AS amount
            FROM customer_answers a JOIN business_customers c ON c.business_id = a.business_id AND c.id = a.customer_id
            WHERE a.business_id = ${businessId} AND a.status = 'WAITING' ORDER BY a.created_at, a.id LIMIT 1
          `)).rows[0] as { id: string; customerName: string; kind: AnswerKind; amount: string | null } | undefined)
        : undefined;

      const totalSalesPaise = bigintToPaise(BigInt(k.net_sales_paise ?? 0));
      const totalCogsPaise = bigintToPaise(BigInt(k.net_cogs_paise ?? 0));
      const totalExpensesPaise = bigintToPaise(BigInt(k.total_expenses_paise ?? 0));
      const estimatedProfitPaise = totalSalesPaise - totalCogsPaise - totalExpensesPaise;

      // Also include expense count cleanly
      const expCountRes = await tx.execute(sql`SELECT COUNT(*)::int AS count FROM ${liveExpenses} WHERE business_id = ${businessId}`);

      return {
        businessId,
        currency: 'INR' as const,
        kpis: {
          salesPaise: only(seeSales, totalSalesPaise),
          cogsPaise: only(seeFinancials, totalCogsPaise),
          expensesPaise: only(seeExpenses, totalExpensesPaise),
          profitPaise: only(seeProfit, estimatedProfitPaise),
          receivablesPaise: only(seeFinancials, receivablesPaise),
          payablesPaise: only(seeFinancials, bigintToPaise(BigInt(k.payables_paise ?? 0))),
          inventoryValuePaise: only(seeStock, valuation.totalValuePaise),
          salesCount: only(seeSales, Number(k.sales_count ?? 0)),
          expenseCount: only(seeExpenses, Number((expCountRes.rows[0] as { count: number }).count)),
          customerCount: Number(k.customer_count ?? 0),
          supplierCount: Number(k.supplier_count ?? 0),
          productCount: Number(k.product_count ?? 0),
          openShortageCount: Number(k.open_shortage_count ?? 0),
          pendingStocktakeCount: Number(k.pending_stocktake_count ?? 0),
          /** Photographed paper bills still to be typed in. */
          photoBillsToCompleteCount: only(seeSales, Number(k.photo_bill_count ?? 0)),
          /** Customers whose money is late or due today. */
          toCollectCount: collect?.toCollectCount ?? null,
          /** Payment QRs still waiting for someone to say whether the money arrived. */
          paymentsToCheckCount: only(seeFinancials, Number(k.waiting_qr_count ?? 0)),
          /** What customers said on the payment page that nobody has settled. */
          answersToSettleCount: only(seeFinancials, Number(k.answer_count ?? 0)),
          /** Items at or under the limit their owner set. */
          runningLowCount: only(seeStock, Number(k.running_low_count ?? 0)),
        },
        /** Bills dated today as customers paid them: GST included, before any returns. */
        today: only(seeSales, {
          date: today,
          billCount: Number(day.bill_count ?? 0),
          totalPaise: dayPaise('total'),
          cashPaise: dayPaise('cash'),
          upiPaise: dayPaise('upi'),
          cardPaise: dayPaise('card'),
          bankPaise: dayPaise('bank'),
          creditPaise: dayPaise('credit'),
        }),
        /** What came in today, old dues included, exactly as Day end counts it. */
        moneyIn: money?.moneyIn ?? null,
        dayToClose: money?.dayToClose ?? null,
        firstAnswer: first ? { id: first.id, customerName: first.customerName, kind: first.kind, amountPaise: first.amount === null ? null : Number(first.amount) } : null,
        dailyTrend: (trendRes.rows as Array<Record<string, string>>).map((r) => {
          const s = bigintToPaise(BigInt(r.sales_paise ?? 0));
          const e = bigintToPaise(BigInt(r.expenses_paise ?? 0));
          const c = bigintToPaise(BigInt(r.cogs_paise ?? 0));
          return {
            date: r.date ?? '',
            salesPaise: only(seeSales, s),
            expensesPaise: only(seeExpenses, e),
            profitPaise: only(seeProfit, s - c - e),
          };
        }),
      };
    });
  }
}
