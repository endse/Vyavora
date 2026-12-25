import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AssistantComponentId } from '@vyavora/contracts';
import { and, asc, desc, eq } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { assistantMessages, assistantThreads } from '../../database/schema';
import { isUuid } from '../accounting/accounting.types';
import { ReportsService } from '../accounting/reports.service';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { DashboardService } from '../commerce/dashboard.service';
import { InventoryService } from '../commerce/inventory.service';
import { hasTopicAccess, parsePeriod, type AssistantIntent } from './assistant-rules';

interface IntentResult {
  intent: AssistantIntent;
  source: 'python-agent' | 'deterministic-router';
}

function classifyLocally(text: string): AssistantIntent {
  const q = text.toLowerCase();
  if (/approv|pending|stocktake|shortage/.test(q)) return 'approvals';
  if (/stock|inventory|reorder|low|fifo|sku|maal/.test(q)) return 'stock';
  if (/customer|overdue|receivable|udhar|due|ledger|baki/.test(q)) return 'customers';
  if (/expense|spend|rent|utility|bill pay|kharcha/.test(q)) return 'expenses';
  if (/invoice|supplier|grn|purchase/.test(q)) return 'invoices';
  if (/trial|balance|p&l|profit|account|gst|hisab/.test(q)) return 'accounting';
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
          const data = (await res.json()) as { intent?: AssistantIntent };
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

  /** The keyword answer used when no model is available. Stores nothing. */
  async fallback(businessId: string, permissions: readonly string[], question: string) {
    const { intent, source } = await this.routeIntent(question);
    const answer = hasTopicAccess(intent, permissions)
      ? await this.answer(businessId, permissions, intent, question)
      : {
          text: 'Your role does not have access to this information. Ask the business owner if you need it.',
          componentId: 'AIInsightCard' as AssistantComponentId,
          payload: { restricted: true, topic: intent } as Record<string, unknown>,
        };
    const activitySteps = [
      { id: 'route', title: `Classified intent: ${intent}`, detail: `Router: ${source} (read-only ADR-002)`, status: 'done' as const },
      {
        id: 'query',
        title: answer.payload['restricted'] ? 'Checked your permissions' : 'Queried live business records',
        detail: answer.payload['restricted'] ? 'No data was read' : 'Executed under tenant FORCE RLS scope',
        status: 'done' as const,
      },
      { id: 'render', title: `Selected ${answer.componentId}`, detail: 'Typed AG-UI component registry payload', status: 'done' as const },
    ];
    return { intent, source, answer, activitySteps };
  }

  async requireOwnThread(businessId: string, userId: string, threadId: string) {
    await this.db.withTenant(businessId, (tx) => this.requireOwnThreadInTx(tx, businessId, userId, threadId));
  }

  /** Reads only what the topic needs; the caller has already checked access to the topic. */
  private async answer(
    businessId: string,
    permissions: readonly string[],
    intent: AssistantIntent,
    question: string,
  ): Promise<{ text: string; componentId: AssistantComponentId; payload: Record<string, unknown> }> {
    const rs = (paise: number | null) =>
      paise === null
        ? '—'
        : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: paise % 100 === 0 ? 0 : 2 })}`;

    if (intent === 'approvals') {
      const pending = (await this.dashboard.listApprovals(businessId)).approvals.filter((a) => a.status === 'pending');
      return {
        componentId: 'ApprovalCard',
        text: pending.length
          ? `You have ${pending.length} pending approval${pending.length === 1 ? '' : 's'} ready for review.`
          : 'All approvals are clear right now. Zero pending stocktakes or shortages.',
        payload: { pendingCount: pending.length, items: pending.slice(0, 5) },
      };
    }

    if (intent === 'accounting') {
      const tb = await this.reports.getTrialBalanceExact(businessId);
      return {
        componentId: 'BusinessKPI',
        text: `Trial Balance is ${tb.isBalanced ? 'balanced' : 'out of balance'} at ${rs(tb.totalDebitsPaise)} total debits.`,
        payload: {
          isBalanced: tb.isBalanced,
          totalDebitsPaise: tb.totalDebitsPaise,
          totalCreditsPaise: tb.totalCreditsPaise,
        },
      };
    }

    const period = parsePeriod(question, getCurrentIstDateString());

    if (intent === 'expenses' && period) {
      const totals = await this.dashboard.getPeriodTotals(businessId, period.from, period.to);
      return {
        componentId: 'ExpenseSummary',
        text: `Expenses ${period.label} are ${rs(totals.expensesPaise)} across ${totals.expenseCount} entries.`,
        payload: { expensesPaise: totals.expensesPaise, expenseCount: totals.expenseCount, ...period },
      };
    }

    const dash = await this.dashboard.getDashboard(businessId, permissions);
    const k = dash.kpis;

    if (intent === 'stock') {
      const valuation = await this.inventory.getValuation(businessId);
      return {
        componentId: 'StockAlert',
        text: `Current FIFO stock valuation is ${rs(valuation.totalValuePaise)} across ${k.productCount} products (${k.openShortageCount} open shortages).`,
        payload: {
          totalValuePaise: valuation.totalValuePaise,
          productCount: k.productCount,
          openShortageCount: k.openShortageCount,
        },
      };
    }
    if (intent === 'customers') {
      return {
        componentId: 'CustomerLedger',
        text: `Receivables stand at ${rs(k.receivablesPaise)} across ${k.customerCount} customers, as of today.`,
        payload: { receivablesPaise: k.receivablesPaise, customerCount: k.customerCount },
      };
    }
    if (intent === 'expenses') {
      return {
        componentId: 'ExpenseSummary',
        text: `Total recorded expenses to date are ${rs(k.expensesPaise)} across ${k.expenseCount} entries.`,
        payload: { expensesPaise: k.expensesPaise, expenseCount: k.expenseCount },
      };
    }
    if (intent === 'invoices') {
      return {
        componentId: 'InvoiceReview',
        text: `Supplier payables total ${rs(k.payablesPaise)} across ${k.supplierCount} suppliers, as of today.`,
        payload: { payablesPaise: k.payablesPaise, supplierCount: k.supplierCount },
      };
    }

    const totals = period
      ? await this.dashboard.getPeriodTotals(businessId, period.from, period.to)
      : { salesPaise: k.salesPaise, salesCount: k.salesCount, profitPaise: k.profitPaise };
    const profitPaise = k.profitPaise === null ? null : totals.profitPaise;
    const when = period ? period.label : 'to date';
    return {
      componentId: 'SalesChart',
      text:
        `Net sales ${when} are ${rs(totals.salesPaise)} across ${totals.salesCount} invoices.` +
        (profitPaise === null ? '' : ` Estimated profit is ${rs(profitPaise)}.`),
      payload: {
        salesPaise: totals.salesPaise,
        profitPaise,
        dailyTrend: dash.dailyTrend,
        ...(period ?? {}),
      },
    };
  }

  private async requireOwnThreadInTx(tx: DbTransaction, businessId: string, userId: string, threadId: string) {
    const [thread] = isUuid(threadId)
      ? await tx
          .select()
          .from(assistantThreads)
          .where(
            and(
              eq(assistantThreads.businessId, businessId),
              eq(assistantThreads.userId, userId),
              eq(assistantThreads.id, threadId),
            ),
          )
          .limit(1)
      : [];
    if (!thread) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Thread not found');
    }
    return thread;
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

  async getThreadMessages(businessId: string, userId: string, threadId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const thread = await this.requireOwnThreadInTx(tx, businessId, userId, threadId);
      const messages = await tx
        .select()
        .from(assistantMessages)
        .where(and(eq(assistantMessages.businessId, businessId), eq(assistantMessages.threadId, threadId)))
        .orderBy(asc(assistantMessages.createdAt));
      return { thread, messages };
    });
  }
}
