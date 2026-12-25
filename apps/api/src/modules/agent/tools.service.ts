import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AGENT_TOOLS, type AssistantComponentId } from '@vyavora/contracts';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { ReportsService } from '../accounting/reports.service';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CatalogService } from '../commerce/catalog.service';
import { CounterpartiesService } from '../commerce/counterparties.service';
import { DashboardService } from '../commerce/dashboard.service';
import { ExpensesService } from '../commerce/expenses.service';
import { InventoryService } from '../commerce/inventory.service';
import { ParityService } from '../commerce/parity.service';
import { AgentActionsService, WRITE_TOOL_ACTIONS } from './actions.service';
import { rupees, type AgentContext, type RecordRef } from './agent-util';

export interface ToolResult {
  summary: string;
  componentId: AssistantComponentId;
  payload: Record<string, unknown>;
  refs: RecordRef[];
}

@Injectable()
export class AgentToolsService {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(CounterpartiesService) private readonly counterparties: CounterpartiesService,
    @Inject(ParityService) private readonly parity: ParityService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(DashboardService) private readonly dashboard: DashboardService,
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(AgentActionsService) private readonly actions: AgentActionsService,
  ) {}

  /**
   * The only way a model can touch data. Permissions are checked here on every call, whatever was
   * offered to the model, and the input schema refuses unknown fields.
   */
  async run(ctx: AgentContext & { email: string }, toolId: string, rawArgs: unknown): Promise<ToolResult> {
    const tool = AGENT_TOOLS.find((t) => t.id === toolId);
    if (!tool) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Unknown tool');
    if (!tool.permissions.every((p) => ctx.permissions.includes(p))) {
      throw new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'Your role does not have access to this information.');
    }
    const parsed = tool.input.safeParse(rawArgs);
    if (!parsed.success) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Tool arguments are not valid', {
        details: { issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) },
      });
    }
    const args = parsed.data as Record<string, any>;

    const action = WRITE_TOOL_ACTIONS[toolId];
    if (action) {
      const prepared = await this.actions.prepare(ctx, action, args);
      return {
        summary: `${prepared.preview.title}${prepared.amountPaise === null ? '' : ` for ${rupees(prepared.amountPaise)}`} is waiting for approval. Nothing has been recorded yet.`,
        componentId: 'ApprovalCard',
        payload: { action: prepared },
        refs: [{ type: 'action', id: prepared.id, label: prepared.preview.title }],
      };
    }
    return this.read(ctx.businessId, toolId, args);
  }

  private async read(businessId: string, toolId: string, args: Record<string, any>): Promise<ToolResult> {
    const today = getCurrentIstDateString();
    const report = (id: string, label: string): RecordRef => ({ type: 'report', id, label });
    const matches = (query: string, ...fields: Array<string | null | undefined>) =>
      fields.some((f) => f?.toLowerCase().includes(query.toLowerCase()));

    const found = (
      kind: RecordRef['type'],
      componentId: AssistantComponentId,
      items: Array<{ id: string; label: string } & Record<string, unknown>>,
    ): ToolResult => ({
      summary:
        items.length === 0
          ? `No matching ${kind} found.`
          : items.length === 1
            ? `Found ${items[0]!.label}.`
            : `Found ${items.length}: ${items.map((i) => i.label).join(', ')}. Which one do you mean?`,
      componentId,
      payload: { items },
      refs: items.map((i) => ({ type: kind, id: i.id, label: i.label })),
    });

    switch (toolId) {
      case 'search_customers': {
        const res = await this.parity.listCustomersPaginated(businessId, { q: args['query'], limit: '5' });
        return found('customer', 'CustomerLedger', res.items.customers.map((c) => ({ id: c.id, label: c.displayName, phone: c.phone })));
      }
      case 'search_suppliers': {
        const { suppliers } = await this.counterparties.listSuppliers(businessId);
        const hits = suppliers.filter((s) => matches(args['query'], s.displayName, s.phone)).slice(0, 5);
        return found('supplier', 'InvoiceReview', hits.map((s) => ({ id: s.id, label: s.displayName })));
      }
      case 'search_products': {
        const { products } = await this.catalog.listProducts(businessId);
        const hits = products
          .flatMap((p) => p.variants.map((v) => ({ id: v.id, label: `${p.name} - ${v.name}`, sku: v.sku, pricePaise: v.sellingPricePaise })))
          .filter((v) => matches(args['query'], v.label, v.sku))
          .slice(0, 8);
        return found('product', 'StockAlert', hits);
      }
      case 'list_expense_categories': {
        const { categories } = await this.expenses.listCategories(businessId);
        return {
          summary: `Expense categories: ${categories.map((c) => c.name).join(', ')}.`,
          componentId: 'ExpenseSummary',
          payload: { items: categories.map((c) => ({ id: c.id, label: c.name })) },
          refs: [],
        };
      }
      case 'get_customer_ledger':
      case 'prepare_customer_reminder': {
        const { customer, ledger } = await this.parity.getCustomerDetail(businessId, args['customerId']);
        const owed = rupees(customer.outstandingPaise);
        const ref: RecordRef = { type: 'customer', id: customer.id, label: customer.displayName };
        if (toolId === 'get_customer_ledger') {
          return {
            summary: `${customer.displayName} owes ${owed} as of ${today}.`,
            componentId: 'CustomerLedger',
            payload: { customerId: customer.id, outstandingPaise: customer.outstandingPaise, asOf: today, entries: ledger.slice(0, 10) },
            refs: [ref],
          };
        }
        const message = `Namaste ${customer.displayName}, a friendly reminder that ${owed} is pending on your account. Kindly arrange the payment. Thank you.`;
        return {
          summary:
            customer.outstandingPaise > 0
              ? `Reminder text (not sent): "${message}"`
              : `${customer.displayName} owes nothing, so no reminder is needed.`,
          componentId: 'CustomerLedger',
          payload: { customerId: customer.id, reminderText: customer.outstandingPaise > 0 ? message : null },
          refs: [ref],
        };
      }
      case 'get_receivables_ageing': {
        const ageing = await this.reports.getAgeing(businessId, 'AR', args['asOf']);
        const asOf = args['asOf'] ?? today;
        return {
          summary: `Customers owe ${rupees(ageing.totalOutstandingPaise)} as of ${asOf}; ${rupees(ageing.buckets['90+'])} of it is more than 90 days overdue.`,
          componentId: 'CustomerLedger',
          payload: { asOf, receivablesPaise: ageing.totalOutstandingPaise, buckets: ageing.buckets },
          refs: [report('receivables-ageing', `Receivables ageing as of ${asOf}`)],
        };
      }
      case 'get_supplier_statement': {
        const { supplier } = await this.parity.getSupplierDetail(businessId, args['supplierId']);
        const ageing = await this.reports.getAgeing(businessId, 'AP');
        const owed = ageing.items.filter((i) => i.partyId === supplier.id).reduce((t, i) => t + i.outstandingPaise, 0);
        return {
          summary: `You owe ${supplier.displayName} ${rupees(owed)} as of ${today}.`,
          componentId: 'InvoiceReview',
          payload: { supplierId: supplier.id, payablesPaise: owed, asOf: today },
          refs: [{ type: 'supplier', id: supplier.id, label: supplier.displayName }],
        };
      }
      case 'get_inventory_position': {
        const valuation = await this.inventory.getValuation(businessId);
        const { products } = await this.catalog.listProducts(businessId);
        const names = new Map(products.flatMap((p) => p.variants.map((v) => [v.id, `${p.name} - ${v.name}`] as const)));
        const positions = valuation.positions
          .filter((p) => !args['variantId'] || p.variantId === args['variantId'])
          .map((p) => ({ ...p, name: names.get(p.variantId) ?? p.variantId }));
        const value = positions.reduce((t, p) => t + p.valuePaise, 0);
        const only = args['variantId'] ? positions[0] : undefined;
        return {
          summary: args['variantId']
            ? only
              ? `${only.name}: ${Number(only.quantityOnHand)} on hand, valued at ${rupees(value)} (FIFO).`
              : 'No stock on hand for that item.'
            : `Stock on hand is valued at ${rupees(value)} (FIFO) across ${positions.length} items.`,
          componentId: 'StockAlert',
          payload: { totalValuePaise: value, positions: positions.slice(0, 20), asOf: today },
          refs: [report('inventory-valuation', 'Stock valuation')],
        };
      }
      case 'get_sales_summary': {
        const from = args['from'] ?? args['to'] ?? today;
        const to = args['to'] ?? today;
        const totals = await this.dashboard.getPeriodTotals(businessId, from, to);
        const period = from === to ? `on ${from}` : `from ${from} to ${to}`;
        return {
          summary: `Net sales ${period} are ${rupees(totals.salesPaise)} across ${totals.salesCount} invoices.`,
          componentId: 'SalesChart',
          payload: { salesPaise: totals.salesPaise, salesCount: totals.salesCount, from, to },
          refs: [report('sales-summary', `Sales ${period}`)],
        };
      }
      case 'get_profitability_report': {
        const pl = await this.reports.getProfitLoss(businessId, args['from'], args['to']);
        return {
          summary: `Estimated profit from ${args['from']} to ${args['to']} is ${rupees(pl.netProfitPaise)}: income ${rupees(pl.totalIncomePaise)}, costs and expenses ${rupees(pl.totalExpensePaise)}.`,
          componentId: 'BusinessKPI',
          payload: {
            from: args['from'], to: args['to'], estimate: true, profitPaise: pl.netProfitPaise,
            incomePaise: pl.totalIncomePaise, expensesPaise: pl.totalExpensePaise,
          },
          refs: [report('profit-loss', `Profit and loss ${args['from']} to ${args['to']}`)],
        };
      }
      case 'get_purchase_history': {
        const { bills } = await this.dashboard.listSupplierBills(businessId);
        const hits = bills.filter((b) => !args['supplierId'] || b.supplierId === args['supplierId']).slice(0, 10);
        return {
          summary: hits.length
            ? `Recent supplier bills: ${hits.map((b) => `${b.billNumber} on ${b.billDate} for ${rupees(b.totalPaise)}`).join('; ')}.`
            : 'No supplier bills found.',
          componentId: 'InvoiceReview',
          payload: { bills: hits },
          refs: [report('supplier-bills', 'Supplier bills')],
        };
      }
      case 'get_expense_summary': {
        const from = args['from'] ?? `${today.slice(0, 7)}-01`;
        const to = args['to'] ?? today;
        const totals = await this.dashboard.getPeriodTotals(businessId, from, to);
        return {
          summary: `Expenses from ${from} to ${to} are ${rupees(totals.expensesPaise)} across ${totals.expenseCount} entries.`,
          componentId: 'ExpenseSummary',
          payload: { expensesPaise: totals.expensesPaise, expenseCount: totals.expenseCount, from, to },
          refs: [report('expenses', `Expenses ${from} to ${to}`)],
        };
      }
      default:
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Unknown tool');
    }
  }
}
