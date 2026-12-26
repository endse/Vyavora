import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AGENT_TOOLS,
  ANSWER_STATUS_LABELS,
  CHANNEL_LABELS,
  COLLECT_GROUPS,
  COLLECT_GROUP_LABELS,
  LANGUAGE_LABELS,
  PAYMENT_REQUEST_LABELS,
  answerTitle,
  collectNote,
  customerNumberText,
  MESSAGE_KIND_LABELS,
  messageLine,
  signInText,
  reminderStatusText,
  skipText,
  type AnswerStatus,
  type AssistantComponentId,
  type CollectGroup,
  type PaymentRequestStatus,
} from '@vyavora/contracts';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { ReportsService } from '../accounting/reports.service';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CatalogService } from '../commerce/catalog.service';
import { CollectionsService } from '../commerce/collections.service';
import { CounterpartiesService } from '../commerce/counterparties.service';
import { DashboardService } from '../commerce/dashboard.service';
import { ExpensesService } from '../commerce/expenses.service';
import { InventoryService } from '../commerce/inventory.service';
import { ParityService } from '../commerce/parity.service';
import { PaymentRequestsService } from '../commerce/payment-requests.service';
import { StatementService } from '../commerce/statement.service';
import { AnswersService } from '../messaging/answers.service';
import { NotificationsService } from '../messaging/notifications.service';
import { RemindersService } from '../messaging/reminders.service';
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
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(PaymentRequestsService) private readonly payments: PaymentRequestsService,
    @Inject(StatementService) private readonly statements: StatementService,
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(RemindersService) private readonly reminders: RemindersService,
    @Inject(AnswersService) private readonly answers: AnswersService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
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
    return this.read(ctx, toolId, args);
  }

  private async read({ businessId, userId }: AgentContext, toolId: string, args: Record<string, any>): Promise<ToolResult> {
    const today = getCurrentIstDateString();
    const report = (id: string, label: string): RecordRef => ({ type: 'report', id, label });
    const matches = (query: string, ...fields: Array<string | null | undefined>) =>
      fields.some((f) => f?.toLowerCase().includes(query.toLowerCase()));

    /** Two people may share a name, so the number always goes with it. */
    const named = (name: string, number: number) => `${name} (${customerNumberText(number)})`;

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
        return found('customer', 'CustomerLedger', res.items.customers.map((c) => ({ id: c.id, label: named(c.displayName, c.customerNumber), phone: c.phone })));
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
        const ref: RecordRef = { type: 'customer', id: customer.id, label: named(customer.displayName, customer.customerNumber) };
        if (toolId === 'get_customer_ledger') {
          return {
            summary: `${ref.label} owes ${owed} as of ${today}.`,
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
              : `${ref.label} owes nothing, so no reminder is needed.`,
          componentId: 'CustomerLedger',
          payload: { customerId: customer.id, reminderText: customer.outstandingPaise > 0 ? message : null },
          refs: [ref],
        };
      }
      case 'list_dues_to_collect': {
        const list = await this.collections.collect(businessId);
        const rows = list.rows.filter((r) => (args['group'] ? r.group === args['group'] : r.group === 'LATE' || r.group === 'TODAY'));
        const what = args['group'] ? COLLECT_GROUP_LABELS[args['group'] as CollectGroup].toLowerCase() : 'late or due today';
        const shown = rows.slice(0, 10);
        const total = rows.reduce((sum, r) => sum + r.duePaise, 0);
        const people = `${rows.length} ${rows.length === 1 ? 'customer' : 'customers'}`;
        return {
          summary: rows.length
            ? `${people} ${what}, owing ${rupees(total)} in all: ${shown
                .map((r) => `${named(r.name, r.customerNumber)} ${rupees(r.duePaise)}, ${collectNote(r)}`)
                .join('; ')}${rows.length > shown.length ? `; and ${rows.length - shown.length} more` : ''}.`
            : `No customer is ${what}.`,
          componentId: 'CustomerLedger',
          payload: {
            asOf: list.asOf, totalPaise: total, rows: shown,
            counts: Object.fromEntries(COLLECT_GROUPS.map((g) => [g, list.rows.filter((r) => r.group === g).length])),
          },
          refs: [
            ...shown.map((r): RecordRef => ({ type: 'customer', id: r.customerId, label: named(r.name, r.customerNumber) })),
            report('collect-dues', 'Collect dues'),
          ],
        };
      }
      case 'get_customer_history': {
        const to = args['to'] ?? today;
        const from = args['from'] ?? `${to.slice(0, 7)}-01`;
        const s = await this.statements.read(businessId, 'CUSTOMER', args['customerId'], { from, to });
        const label = named(s.name, s.customerNumber!);
        const sum = (side: 'addedPaise' | 'takenPaise') => s.lines.reduce((total, l) => total + l[side], 0);
        const owes = (paise: number) => (paise < 0 ? `had paid ${rupees(-paise)} ahead` : `owed ${rupees(paise)}`);
        return {
          summary: `${label} ${owes(s.openingPaise)} before ${from}. From ${from} to ${to}: ${rupees(sum('addedPaise'))} billed and ${rupees(sum('takenPaise'))} paid or returned, in ${s.lines.length} entries. At the end they ${owes(s.closingPaise)}.`,
          componentId: 'CustomerLedger',
          // The newest entries, when there are too many to show.
          payload: { ...s, lines: s.lines.slice(-20), entryCount: s.lines.length },
          refs: [{ type: 'customer', id: s.partyId, label }],
        };
      }
      case 'get_customer_contact_settings': {
        const [{ customer }, settings] = await Promise.all([
          this.parity.getCustomerDetail(businessId, args['customerId']),
          this.collections.contactSettings(businessId, args['customerId']),
        ]);
        const label = named(customer.displayName, customer.customerNumber);
        const allowed = settings.channels.filter((c) => c.allowed).map((c) => CHANNEL_LABELS[c.channel]);
        const askAgain = settings.channels.filter((c) => c.askAgain).map((c) => CHANNEL_LABELS[c.channel]);
        return {
          summary: [
            `Reminders are ${settings.remindersOn ? 'on' : 'off'} for ${label}.`,
            allowed.length ? `They agreed to ${allowed.join(', ')}, in that order, in ${LANGUAGE_LABELS[settings.language]}.` : 'They have not agreed to any messages.',
            ...(askAgain.length ? [`Their number or address changed, so ask again for ${askAgain.join(', ')}.`] : []),
          ].join(' '),
          componentId: 'CustomerLedger',
          payload: { ...settings },
          refs: [{ type: 'customer', id: customer.id, label }],
        };
      }
      case 'list_payment_requests': {
        const status = (args['status'] ?? 'WAITING') as PaymentRequestStatus;
        const { requests } = await this.payments.list(businessId, { status });
        const shown = requests.slice(0, 10);
        const total = requests.reduce((sum, r) => sum + r.amountPaise, 0);
        const what = PAYMENT_REQUEST_LABELS[status].toLowerCase();
        return {
          summary: requests.length
            ? `${requests.length} QR ${requests.length === 1 ? 'payment' : 'payments'} ${what}, for ${rupees(total)} in all: ${shown
                .map((r) => `${named(r.customerName, r.customerNumber)} ${rupees(r.amountPaise)}`)
                .join('; ')}${requests.length > shown.length ? `; and ${requests.length - shown.length} more` : ''}.${
                status === 'WAITING' ? ' A person has to check whether the money arrived.' : ''}`
            : `No QR payments: ${what}.`,
          componentId: 'CustomerLedger',
          payload: { status, totalPaise: total, requests: shown },
          refs: [
            ...shown.map((r): RecordRef => ({ type: 'customer', id: r.customerId, label: named(r.customerName, r.customerNumber) })),
            report('qr-payments', 'QR payments'),
          ],
        };
      }
      case 'list_customer_messages': {
        const { customer } = await this.parity.getCustomerDetail(businessId, args['customerId']);
        const { messages } = await this.reminders.messages(businessId, customer.id);
        const label = named(customer.displayName, customer.customerNumber);
        const shown = messages.slice(0, 10);
        return {
          summary: shown.length
            ? `Messages to ${label}, newest first: ${shown.map((m) => `${m.createdAt.slice(0, 10)} ${MESSAGE_KIND_LABELS[m.kind]}, ${messageLine(m)}, ${rupees(m.amountPaise)}${m.why ? ` (${m.why})` : ''}`).join('; ')}.`
            : `No messages to ${label} yet.`,
          componentId: 'CustomerLedger',
          payload: { messages: shown },
          refs: [{ type: 'customer', id: customer.id, label }],
        };
      }
      case 'explain_reminder_status': {
        const { customer } = await this.parity.getCustomerDetail(businessId, args['customerId']);
        const { status } = await this.reminders.messages(businessId, customer.id);
        const label = named(customer.displayName, customer.customerNumber);
        return {
          summary: `${label} owes ${rupees(status.duePaise)}. ${reminderStatusText(status)} By hand: ${status.byHand.send ? `can go now by ${CHANNEL_LABELS[status.channel!]}.` : skipText(status.byHand)} ${status.sentCount} of at most ${status.maxCount} reminders sent for this due.`,
          componentId: 'CustomerLedger',
          payload: { ...status },
          refs: [{ type: 'customer', id: customer.id, label }],
        };
      }
      case 'get_customer_page_access': {
        const { customer } = await this.parity.getCustomerDetail(businessId, args['customerId']);
        const { openLinks, lastSignIn } = (await this.reminders.messages(businessId, customer.id)).status;
        const label = named(customer.displayName, customer.customerNumber);
        return {
          summary: `${label}: ${signInText(lastSignIn, (at) => `on ${at.slice(0, 10)}`)} ${openLinks} payment ${openLinks === 1 ? 'link still works' : 'links still work'}.`,
          componentId: 'CustomerLedger',
          payload: { openLinks, lastSignIn },
          refs: [{ type: 'customer', id: customer.id, label }],
        };
      }
      case 'list_customer_answers': {
        const status = (args['status'] ?? 'WAITING') as AnswerStatus;
        const { answers } = await this.answers.list(businessId, { status, ...(args['customerId'] ? { customerId: args['customerId'] } : {}) });
        const shown = answers.slice(0, 10);
        return {
          summary: shown.length
            ? `${answers.length} customer ${answers.length === 1 ? 'answer' : 'answers'}, ${ANSWER_STATUS_LABELS[status].toLowerCase()}: ${shown
                .map((a) => `${answerTitle(a)} (${customerNumberText(a.customerNumber)}${a.proofCount || a.upiReference ? ', proof added' : ''})`)
                .join('; ')}${answers.length > shown.length ? `; and ${answers.length - shown.length} more` : ''}.${status === 'WAITING' ? ' A person has to check the bank or UPI app.' : ''}`
            : `No customer answers: ${ANSWER_STATUS_LABELS[status].toLowerCase()}.`,
          componentId: 'CustomerLedger',
          payload: { status, answers: shown },
          refs: shown.map((a): RecordRef => ({ type: 'customer', id: a.customerId, label: named(a.customerName, a.customerNumber) })),
        };
      }
      case 'list_notifications': {
        const { unread, notifications } = await this.notifications.list({ businessId, userId });
        const shown = notifications.slice(0, 10);
        return {
          summary: shown.length ? `${unread} not read. Newest first: ${shown.map((n) => n.title).join('; ')}.` : 'No notifications.',
          componentId: 'CustomerLedger',
          payload: { unread, notifications: shown },
          refs: [],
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
