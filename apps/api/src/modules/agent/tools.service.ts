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
  drawerDifference,
  gstOf,
  gstRateLabel,
  gstRates,
  isRunningLow,
  MESSAGE_KIND_LABELS,
  messageLine,
  qtyText,
  shopCardMissing,
  shopCardShows,
  shopItems,
  signInText,
  reminderStatusText,
  skipText,
  type AnswerStatus,
  type AssistantComponentId,
  type CollectGroup,
  type DayStatus,
  type MoneySide,
  type PaymentRequestStatus,
  type PhotoBillStatus,
} from '@vyavora/contracts';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { ReportsService } from '../accounting/reports.service';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CatalogService } from '../commerce/catalog.service';
import { CollectionsService } from '../commerce/collections.service';
import { CounterpartiesService } from '../commerce/counterparties.service';
import { DashboardService } from '../commerce/dashboard.service';
import { DayEndService } from '../commerce/day-end.service';
import { ExpensesService } from '../commerce/expenses.service';
import { InventoryService } from '../commerce/inventory.service';
import { MoneyService } from '../commerce/money.service';
import { ParityService } from '../commerce/parity.service';
import { PaymentRequestsService } from '../commerce/payment-requests.service';
import { PhotoBillsService } from '../commerce/photo-bills.service';
import { SalesService } from '../commerce/sales.service';
import { ShopReportsService } from '../commerce/shop-reports.service';
import { StatementService } from '../commerce/statement.service';
import { AnswersService } from '../messaging/answers.service';
import { MorningService } from '../messaging/morning.service';
import { NotificationsService } from '../messaging/notifications.service';
import { RemindersService } from '../messaging/reminders.service';
import { AgentActionsService, WRITE_TOOL_ACTIONS } from './actions.service';
import { rupees, type AgentContext, type RecordRef } from './agent-util';

const DAY_STATUS_TEXT: Record<DayStatus, string> = {
  OPEN: 'not closed yet', DONE: 'closed', CHANGED: 'changed after it was closed',
};
const PAPER_BILL_TEXT: Record<PhotoBillStatus, string> = {
  PENDING: 'waiting to be typed in', COMPLETED: 'typed in', DISCARDED: 'taken off the list',
};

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
    @Inject(MorningService) private readonly morning: MorningService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(PhotoBillsService) private readonly photoBills: PhotoBillsService,
    @Inject(MoneyService) private readonly money: MoneyService,
    @Inject(DayEndService) private readonly dayEnd: DayEndService,
    @Inject(ShopReportsService) private readonly shopReports: ShopReportsService,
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

    const range = (from: string): { from: string; to: string } => {
      const to: string = args['to'] ?? today;
      const start: string = args['from'] ?? (args['to'] ? `${to.slice(0, 7)}-01` : from);
      if (start > to) throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'The first date must not be after the last');
      return { from: start, to };
    };
    const monthStart = `${today.slice(0, 7)}-01`;
    const between = ({ from, to }: { from: string; to: string }) => (from === to ? `on ${from}` : `from ${from} to ${to}`);
    const more = (total: number, shown: number) => (total > shown ? `; and ${total - shown} more` : '');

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
      case 'get_morning_summary': {
        const lines = await this.morning.lines(businessId);
        return {
          summary: lines.length ? `Waiting for you now: ${lines.join('; ')}.` : 'Nothing waits for you now.',
          componentId: 'BusinessKPI',
          payload: { lines },
          refs: [],
        };
      }
      case 'get_business_card': {
        const { card } = await this.payments.shopCard(businessId);
        const missing = shopCardMissing(card);
        return {
          summary: `The business card of ${card.name} is ready with the ${shopCardShows(card).join(', ')}.${missing.length ? ` ${missing.join(' ')}` : ''} Open Settings, then Business card, to see and share it. Nothing has been sent.`,
          componentId: 'BusinessKPI',
          payload: { card, missing },
          refs: [],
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
      case 'find_bills': {
        const { sales } = await this.sales.listSales(businessId);
        const hits = sales.filter(
          (s) => (!args['customerId'] || s.customerId === args['customerId']) && (!args['billNumber'] || matches(args['billNumber'], s.invoiceNumber, s.paperBillNumber)),
        );
        const shown = hits.slice(0, 10).map(({ id, invoiceNumber, paperBillNumber, customerId, customerName, buyerName, saleDate, totalPaise, status }) => ({
          id, invoiceNumber, paperBillNumber, customerId, customerName: customerName ?? buyerName ?? 'Walk-in', saleDate, totalPaise, status,
        }));
        return {
          summary: shown.length
            ? `${hits.length} ${hits.length === 1 ? 'bill' : 'bills'}, newest first: ${shown
                .map((s) => `${s.invoiceNumber} on ${s.saleDate}, ${s.customerName}, ${rupees(s.totalPaise)}`)
                .join('; ')}${more(hits.length, shown.length)}.`
            : 'No matching bill found.',
          componentId: 'InvoiceReview',
          payload: { bills: shown },
          refs: shown.map((s): RecordRef => ({ type: 'bill', id: s.id, label: s.invoiceNumber })),
        };
      }
      case 'get_bill': {
        const s = await this.parity.getSaleDetail(businessId, args['saleId']);
        const items = s.lines.map((l) => ({
          id: l.id, name: l.description, quantity: qtyText(l.quantity), returned: qtyText(l.returnedBaseQty),
          unitCode: l.unitCode, unitPricePaise: l.unitPricePaise, totalPaise: l.lineTotalPaise,
        }));
        const customerName = s.customerName ?? s.buyerName ?? 'Walk-in';
        return {
          summary: `Bill ${s.invoiceNumber} on ${s.saleDate} for ${customerName}: ${rupees(s.totalPaise)}, ${s.duePaise > 0 ? `${rupees(s.duePaise)} still unpaid` : 'nothing unpaid'}. Items: ${items
            .map((i) => `${i.name} × ${i.quantity}, ${rupees(i.totalPaise)}${Number(i.returned) ? ` (${i.returned} already returned)` : ''}`)
            .join('; ')}.`,
          componentId: 'InvoiceReview',
          payload: { saleId: s.id, invoiceNumber: s.invoiceNumber, saleDate: s.saleDate, customerName, totalPaise: s.totalPaise, duePaise: s.duePaise, items },
          refs: [
            { type: 'bill', id: s.id, label: s.invoiceNumber },
            ...items.map((i): RecordRef => ({ type: 'bill_item', id: i.id, label: `${i.name} × ${i.quantity}` })),
          ],
        };
      }
      case 'list_paper_bills': {
        const status = (args['status'] ?? 'PENDING') as PhotoBillStatus;
        const { items, pagination } = await this.photoBills.list(businessId, { status, limit: '10' });
        const what = PAPER_BILL_TEXT[status];
        return {
          summary: items.length
            ? `${items.length}${pagination.hasMore ? ' or more' : ''} paper ${items.length === 1 ? 'bill' : 'bills'} ${what}, newest first: ${items
                .map((b) => [b.paperBillNumber ? `number ${b.paperBillNumber}` : 'no number', b.customerName, b.billDate ? `dated ${b.billDate}` : `photo from ${b.createdAt.slice(0, 10)}`].filter(Boolean).join(', '))
                .join('; ')}.`
            : `No paper bills ${what}.`,
          componentId: 'InvoiceReview',
          payload: { status, bills: items },
          refs: [report('paper-bills', 'Paper bills')],
        };
      }
      case 'list_low_stock': {
        const [{ products }, { shortages }] = await Promise.all([this.catalog.listProducts(businessId), this.inventory.listShortages(businessId)]);
        const items = shopItems(products);
        const low = items.filter(isRunningLow).map((i) => ({ variantId: i.variantId, name: i.name, onHand: qtyText(i.onHandQty), limit: qtyText(i.lowStockQty!), unitCode: i.unitCode }));
        const names = new Map(products.flatMap((p) => p.variants.map((v) => [v.id, `${p.name} - ${v.name}`] as const)));
        const missing = new Map<string, number>();
        for (const s of shortages.filter((x) => x.status === 'OPEN')) {
          missing.set(s.variantId, (missing.get(s.variantId) ?? 0) + Number(s.shortageQty) - Number(s.settledQty));
        }
        const oversold = [...missing].map(([variantId, qty]) => ({ variantId, name: names.get(variantId) ?? variantId, missing: qtyText(qty.toFixed(6)) }));
        const [showLow, showOversold] = [low.slice(0, 15), oversold.slice(0, 10)];
        return {
          summary: [
            low.length
              ? `${low.length} ${low.length === 1 ? 'item is' : 'items are'} running low: ${showLow.map((i) => `${i.name}, ${i.onHand} left (limit ${i.limit})`).join('; ')}${more(low.length, showLow.length)}.`
              : 'No item is at or below its limit. Only items with a limit are checked.',
            ...(oversold.length
              ? [`Sold without enough stock in the books: ${showOversold.map((i) => `${i.name}, ${i.missing} missing`).join('; ')}${more(oversold.length, showOversold.length)}.`]
              : []),
          ].join(' '),
          componentId: 'StockAlert',
          payload: { low: showLow, oversold: showOversold, asOf: today },
          refs: [...showLow, ...showOversold].map((i): RecordRef => ({ type: 'product', id: i.variantId, label: i.name })),
        };
      }
      case 'get_money_book': {
        const dates = range(today);
        const book = await this.money.book(businessId, dates.from, dates.to);
        const side = (name: string, s: MoneySide) => `${name}: ${rupees(s.startPaise)} at the start, ${rupees(s.inPaise)} in, ${rupees(s.outPaise)} out, ${rupees(s.endPaise)} at the end`;
        return {
          summary: `Money ${between(book)}. ${side('Cash', book.cash)}. ${side('Bank and UPI', book.bank)}.`,
          componentId: 'BusinessKPI',
          payload: { ...book, entries: book.entries.slice(0, 20), entryCount: book.entries.length },
          refs: [report('money-book', `Cash and bank book ${between(book)}`)],
        };
      }
      case 'get_day_end': {
        const day = await this.dayEnd.read(businessId, args['date'] ?? today);
        const { bills, cash } = day.figures;
        const difference = day.saved && drawerDifference(day.saved.countedPaise, day.saved.expectedPaise);
        return {
          summary: [
            `${day.date} is ${DAY_STATUS_TEXT[day.status]}. ${bills.count} ${bills.count === 1 ? 'bill' : 'bills'} for ${rupees(bills.totalPaise)}.`,
            `The drawer should hold ${rupees(cash.end)}.`,
            ...(day.saved ? [`${rupees(day.saved.countedPaise)} was counted${difference ? `, ${rupees(Math.abs(day.saved.differencePaise))} ${day.saved.differencePaise < 0 ? 'short' : 'extra'}` : ', which was exact'}.`] : []),
          ].join(' '),
          componentId: 'BusinessKPI',
          payload: { ...day },
          refs: [report('day-end', `Day end ${day.date}`)],
        };
      }
      case 'list_day_ends': {
        const dates = range(monthStart);
        const { days } = await this.dayEnd.list(businessId, dates.from, dates.to);
        const of = (status: DayStatus) => days.filter((d) => d.status === status);
        const named = (status: DayStatus) => (of(status).length ? `: ${of(status).slice(0, 10).map((d) => d.date).join(', ')}${more(of(status).length, 10)}` : '');
        const off = days.filter((d) => d.differencePaise);
        return {
          summary: days.length
            ? [
                `Days with entries ${between(dates)}: ${of('DONE').length} closed, ${of('OPEN').length} not closed${named('OPEN')}, ${of('CHANGED').length} changed after closing${named('CHANGED')}.`,
                ...(off.length ? [`Cash did not match on ${off.slice(0, 10).map((d) => `${d.date}, ${rupees(Math.abs(d.differencePaise!))} ${d.differencePaise! < 0 ? 'short' : 'extra'}`).join('; ')}${more(off.length, 10)}.`] : []),
              ].join(' ')
            : `Nothing was entered ${between(dates)}.`,
          componentId: 'BusinessKPI',
          payload: { ...dates, days: days.slice(0, 31) },
          refs: [report('day-ends', `Day ends ${between(dates)}`)],
        };
      }
      case 'get_gst_summary': {
        const dates = range(monthStart);
        const gst = await this.shopReports.gst(businessId, dates.from, dates.to);
        const side = (what: string, s: typeof gst.sales) => {
          const rates = gstRates(s.byRate).filter((r) => gstOf(r) !== 0);
          return `GST on ${what} ${rupees(gstOf(s.total))}${rates.length ? ` (${rates.map((r) => `${gstRateLabel(r.ratePercent)}: ${rupees(gstOf(r))}`).join(', ')})` : ''}`;
        };
        return {
          summary: `${between(dates).replace(/^./, (c) => c.toUpperCase())}: ${side('sales', gst.sales)}; ${side('purchases', gst.purchases)}. The difference is ${rupees(gst.differencePaise)}. The CA decides what is payable.`,
          componentId: 'BusinessKPI',
          payload: { ...dates, salesTotal: gst.sales.total, purchasesTotal: gst.purchases.total, salesByRate: gstRates(gst.sales.byRate), purchasesByRate: gstRates(gst.purchases.byRate), differencePaise: gst.differencePaise },
          refs: [report('gst-summary', `GST ${between(dates)}`)],
        };
      }
      case 'get_balance_sheet': {
        const asOf = args['asOf'] ?? today;
        const sheet = await this.reports.getBalanceSheet(businessId, asOf);
        const { assets, liabilities, equity, totalAssetsPaise, totalLiabilitiesPaise, totalEquityWithNetProfitPaise, currentPeriodNetProfitPaise, isBalanced } = sheet;
        const list = (rows: typeof assets) => (rows.length ? ` (${rows.map((r) => `${r.name} ${rupees(r.balancePaise)}`).join(', ')})` : '');
        return {
          summary: `On ${asOf} the business has ${rupees(totalAssetsPaise)}${list(assets)} and owes ${rupees(totalLiabilitiesPaise)}${list(liabilities)}. The owner’s part is ${rupees(totalEquityWithNetProfitPaise)}.${isBalanced ? '' : ' The books do not balance. Tell your accountant.'}`,
          componentId: 'BusinessKPI',
          payload: { asOf, assets, liabilities, equity, totalAssetsPaise, totalLiabilitiesPaise, totalEquityPaise: totalEquityWithNetProfitPaise, profitPaise: currentPeriodNetProfitPaise, isBalanced },
          refs: [report('balance-sheet', `Balance sheet on ${asOf}`)],
        };
      }
      default:
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Unknown tool');
    }
  }
}
