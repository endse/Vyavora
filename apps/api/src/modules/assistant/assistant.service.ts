import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AssistantMessageRequestSchema, type AssistantComponentId } from '@vyavora/contracts';
import { and, asc, desc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { assistantMessages, assistantThreads } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { ReportsService } from '../accounting/reports.service';
import { DashboardService } from '../commerce/dashboard.service';
import { InventoryService } from '../commerce/inventory.service';

interface IntentResult {
  intent: 'sales' | 'stock' | 'approvals' | 'customers' | 'expenses' | 'invoices' | 'accounting';
  source: 'python-agent' | 'deterministic-router';
}

function classifyLocally(text: string): IntentResult['intent'] {
  const q = text.toLowerCase();
  if (/approv|pending|stocktake|shortage/.test(q)) return 'approvals';
  if (/stock|inventory|reorder|low|fifo|sku/.test(q)) return 'stock';
  if (/customer|overdue|receivable|udhar|due|ledger/.test(q)) return 'customers';
  if (/expense|spend|rent|utility|bill pay/.test(q)) return 'expenses';
  if (/invoice|supplier|grn|purchase/.test(q)) return 'invoices';
  if (/trial|balance|p&l|profit|account|gst/.test(q)) return 'accounting';
  return 'sales';
}

@Injectable()
export class AssistantService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(DashboardService) private readonly dashboard: DashboardService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  private async routeIntent(text: string): Promise<IntentResult> {
    const agentUrl = process.env['AGENT_SERVICE_URL'];
    if (agentUrl) {
      try {
        const res = await fetch(`${agentUrl.replace(/\/+$/, '')}/internal/v1/route-intent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(1500),
        });
        if (res.ok) {
          const data = (await res.json()) as { intent?: IntentResult['intent'] };
          if (data.intent) {
            return { intent: data.intent, source: 'python-agent' };
          }
        }
      } catch {
        // Fallback to local deterministic read-only intent router when Python agent isn't up.
      }
    }
    return { intent: classifyLocally(text), source: 'deterministic-router' };
  }

  async sendMessage(businessId: string, userId: string, rawBody: unknown) {
    const dto = parseWithZod(AssistantMessageRequestSchema, rawBody);
    const { intent, source } = await this.routeIntent(dto.text);

    const dash = await this.dashboard.getDashboard(businessId);
    const approvalsRes = await this.dashboard.listApprovals(businessId);
    const valuation = await this.inventory.getValuation(businessId);
    const tb = await this.reports.getTrialBalanceExact(businessId);

    const fmtRs = (paise: number) =>
      `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: paise % 100 === 0 ? 0 : 2 })}`;

    let replyText = '';
    let componentId: AssistantComponentId = 'BusinessKPI';
    let componentPayload: Record<string, unknown> = {};

    if (intent === 'approvals') {
      const pending = approvalsRes.approvals.filter((a) => a.status === 'pending');
      componentId = 'ApprovalCard';
      replyText = pending.length
        ? `You have ${pending.length} pending approval${pending.length === 1 ? '' : 's'} ready for review.`
        : 'All approvals are clear right now. Zero pending stocktakes or shortages.';
      componentPayload = { pendingCount: pending.length, items: pending.slice(0, 5) };
    } else if (intent === 'stock') {
      componentId = 'StockAlert';
      replyText = `Current FIFO stock valuation is ${fmtRs(valuation.totalValuePaise)} across ${dash.kpis.productCount} products (${dash.kpis.openShortageCount} open shortages).`;
      componentPayload = {
        totalValuePaise: valuation.totalValuePaise,
        productCount: dash.kpis.productCount,
        openShortageCount: dash.kpis.openShortageCount,
      };
    } else if (intent === 'customers') {
      componentId = 'CustomerLedger';
      replyText = `Receivables stand at ${fmtRs(dash.kpis.receivablesPaise)} across ${dash.kpis.customerCount} customers.`;
      componentPayload = {
        receivablesPaise: dash.kpis.receivablesPaise,
        customerCount: dash.kpis.customerCount,
      };
    } else if (intent === 'expenses') {
      componentId = 'ExpenseSummary';
      replyText = `Total recorded expenses are ${fmtRs(dash.kpis.expensesPaise)} across ${dash.kpis.expenseCount} entries.`;
      componentPayload = {
        expensesPaise: dash.kpis.expensesPaise,
        expenseCount: dash.kpis.expenseCount,
      };
    } else if (intent === 'invoices') {
      componentId = 'InvoiceReview';
      replyText = `Supplier payables total ${fmtRs(dash.kpis.payablesPaise)} across ${dash.kpis.supplierCount} suppliers.`;
      componentPayload = {
        payablesPaise: dash.kpis.payablesPaise,
        supplierCount: dash.kpis.supplierCount,
      };
    } else if (intent === 'accounting') {
      componentId = 'BusinessKPI';
      replyText = `Trial Balance is ${tb.isBalanced ? 'balanced' : 'out of balance'} at ${fmtRs(tb.totalDebitsPaise)} total debits.`;
      componentPayload = {
        isBalanced: tb.isBalanced,
        totalDebitsPaise: tb.totalDebitsPaise,
        totalCreditsPaise: tb.totalCreditsPaise,
      };
    } else {
      componentId = 'SalesChart';
      replyText = `Net sales total ${fmtRs(dash.kpis.salesPaise)} across ${dash.kpis.salesCount} invoices. Estimated profit is ${fmtRs(dash.kpis.profitPaise)}.`;
      componentPayload = {
        salesPaise: dash.kpis.salesPaise,
        profitPaise: dash.kpis.profitPaise,
        dailyTrend: dash.dailyTrend,
      };
    }

    const activitySteps = [
      { id: 'route', title: `Classified intent: ${intent}`, detail: `Router: ${source} (read-only ADR-002)`, status: 'done' },
      { id: 'query', title: 'Queried live PostgreSQL 17', detail: 'Executed under tenant FORCE RLS scope', status: 'done' },
      { id: 'render', title: `Selected ${componentId}`, detail: 'Typed AG-UI component registry payload', status: 'done' },
    ];

    return this.db.withTenant(businessId, async (tx) => {
      let threadId = dto.threadId;
      if (!threadId) {
        const [thread] = await tx
          .insert(assistantThreads)
          .values({
            businessId,
            userId,
            title: dto.text.slice(0, 60),
            channel: dto.channel,
          })
          .returning();
        threadId = thread!.id;
      } else {
        await tx
          .update(assistantThreads)
          .set({ updatedAt: new Date() })
          .where(and(eq(assistantThreads.businessId, businessId), eq(assistantThreads.id, threadId)));
      }

      await tx.insert(assistantMessages).values({
        businessId,
        threadId,
        role: 'owner',
        text: dto.text,
      });

      const [agentMsg] = await tx
        .insert(assistantMessages)
        .values({
          businessId,
          threadId,
          role: 'agent',
          text: replyText,
          componentId,
          componentPayload,
          activitySteps,
        })
        .returning();

      return {
        threadId,
        intent,
        routerSource: source,
        message: {
          id: agentMsg!.id,
          role: 'agent' as const,
          text: replyText,
          componentId,
          componentPayload,
          activitySteps,
          createdAt: agentMsg!.createdAt,
        },
      };
    });
  }

  async listThreads(businessId: string, userId: string) {
    const rows = await this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(assistantThreads)
        .where(and(eq(assistantThreads.businessId, businessId), eq(assistantThreads.userId, userId)))
        .orderBy(desc(assistantThreads.updatedAt))
        .limit(30),
    );
    return { threads: rows };
  }

  async getThreadMessages(businessId: string, threadId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const tFound = await tx
        .select()
        .from(assistantThreads)
        .where(and(eq(assistantThreads.businessId, businessId), eq(assistantThreads.id, threadId)))
        .limit(1);
      if (!tFound[0]) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Thread not found');
      }
      const messages = await tx
        .select()
        .from(assistantMessages)
        .where(and(eq(assistantMessages.businessId, businessId), eq(assistantMessages.threadId, threadId)))
        .orderBy(asc(assistantMessages.createdAt));
      return { thread: tFound[0], messages };
    });
  }
}
