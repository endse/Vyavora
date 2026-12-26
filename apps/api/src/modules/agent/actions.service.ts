import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AGENT_POLICY_KEY,
  AGENT_TOOLS,
  ANSWER_STATUS_LABELS,
  AgentPolicySchema,
  CHANNEL_LABELS,
  MOVE_LABELS,
  moveTakesFrom,
  MoneyMoveSchema,
  PAYMENT_LABELS,
  REFUND_LABELS,
  SETTLE_NOTES,
  answerTitle,
  canStillArrive,
  customerNumberText,
  qtyText,
  skipText,
  type AgentActionType,
  type AgentPolicy,
  type AgentToolDefinition,
  type MoneyMoveKind,
  type PaymentMode,
  type SettleWay,
} from '@vyavora/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { agentActionDecisions, agentActions, businessPolicies } from '../../database/schema';
import { isUuid, parseWithZod } from '../accounting/accounting.types';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CatalogService } from '../commerce/catalog.service';
import { CollectionsService } from '../commerce/collections.service';
import { CounterpartiesService } from '../commerce/counterparties.service';
import { ExpensesService } from '../commerce/expenses.service';
import { InventoryService } from '../commerce/inventory.service';
import { MoneyService } from '../commerce/money.service';
import { ParityService } from '../commerce/parity.service';
import { ProcurementService } from '../commerce/procurement.service';
import { PaymentRequestsService } from '../commerce/payment-requests.service';
import { PurchasesService } from '../commerce/purchases.service';
import { SalesService } from '../commerce/sales.service';
import { AnswersService } from '../messaging/answers.service';
import { RemindersService } from '../messaging/reminders.service';
import { TotpService } from '../identity/totp.service';
import { hashOf, rupees, rupeesToPaise, type AgentContext } from './agent-util';

export const WRITE_TOOL_ACTIONS: Record<string, AgentActionType> = {
  create_sale_draft: 'SALE',
  stage_customer_receipt: 'CUSTOMER_RECEIPT',
  stage_expense_draft: 'EXPENSE',
  prepare_supplier_purchase_order: 'PURCHASE_ORDER',
  request_stocktake_adjustment: 'STOCKTAKE',
  record_promise_to_pay: 'CUSTOMER_PROMISE',
  prepare_payment_request: 'PAYMENT_REQUEST',
  send_customer_reminder: 'CUSTOMER_REMINDER',
  pause_customer_reminders: 'REMINDER_PAUSE',
  settle_customer_answer: 'ANSWER_SETTLEMENT',
  switch_off_customer_links: 'LINKS_OFF',
  prepare_sales_return: 'SALES_RETURN',
  prepare_money_move: 'MONEY_MOVE',
  prepare_price_change: 'PRICE_CHANGE',
};

const allowed = (policy: AgentPolicy, type: AgentActionType) => policy.enabled && policy.actions[type].mode !== 'PROHIBITED';

/** Reading is always possible; a write only while the owner allows that kind of action. */
export function mayOffer(policy: AgentPolicy, tool: AgentToolDefinition): boolean {
  const type = WRITE_TOOL_ACTIONS[tool.id];
  return !type || allowed(policy, type);
}

/** Whoever approves must hold the permission needed to do the same thing by hand. */
export function permissionsFor(type: AgentActionType): readonly string[] {
  const toolId = Object.keys(WRITE_TOOL_ACTIONS).find((id) => WRITE_TOOL_ACTIONS[id] === type);
  return AGENT_TOOLS.find((t) => t.id === toolId)!.permissions;
}

export interface ActionPreview {
  title: string;
  amountPaise: number | null;
  rows: Array<{ label: string; value: string }>;
  warnings: string[];
}

export interface ActionActor {
  businessId: string;
  userId: string;
  email: string;
  permissions: string[];
}

const ApproveSchema = z
  .object({ payloadHash: z.string().min(1), totpCode: z.string().regex(/^\d{6}$/).optional(), comment: z.string().trim().max(500).optional() })
  .strict();
const RejectSchema = z.object({ comment: z.string().trim().max(500).optional() }).strict();

/** An EXECUTING action older than this was interrupted and may be retried with the same key. */
const STUCK_AFTER_MS = 60_000;

const invalid = (message: string) => new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message);
const conflict = (message: string) => new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, message);
const forbidden = (message: string) => new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, message);
const notFound = (what: string) => new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, `${what} not found`);

type Row = typeof agentActions.$inferSelect;
type Input = Record<string, any>;

@Injectable()
export class AgentActionsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(ProcurementService) private readonly procurement: ProcurementService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(CounterpartiesService) private readonly counterparties: CounterpartiesService,
    @Inject(ParityService) private readonly parity: ParityService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(PaymentRequestsService) private readonly payments: PaymentRequestsService,
    @Inject(PurchasesService) private readonly purchases: PurchasesService,
    @Inject(MoneyService) private readonly money: MoneyService,
    @Inject(RemindersService) private readonly reminders: RemindersService,
    @Inject(AnswersService) private readonly answers: AnswersService,
    @Inject(TotpService) private readonly totp: TotpService,
  ) {}

  /** A missing policy means the safe default (a person approves). A broken one blocks writes. */
  async getPolicy(businessId: string): Promise<{ policy: AgentPolicy; version: number }> {
    const [row] = await this.db.withTenant(businessId, (tx) =>
      tx
        .select()
        .from(businessPolicies)
        .where(
          and(
            eq(businessPolicies.businessId, businessId),
            eq(businessPolicies.policyKey, AGENT_POLICY_KEY),
            eq(businessPolicies.isActive, true),
          ),
        )
        .limit(1),
    );
    const parsed = AgentPolicySchema.safeParse(row?.configJson ?? {});
    const autonomous = parsed.success && Object.values(parsed.data.actions).some((a) => a.mode === 'AUTONOMOUS_WITHIN_POLICY');
    return {
      // Autonomous posting is not built, so a policy asking for it is treated as broken.
      policy: parsed.success && !autonomous ? parsed.data : AgentPolicySchema.parse({ enabled: false }),
      version: row?.version ?? 0,
    };
  }

  // ---- Preparing -----------------------------------------------------------

  /** Turns the model's arguments into the exact request a person would send. */
  private async toPayload(ctx: ActionActor, type: AgentActionType, args: Input): Promise<Input> {
    const today = getCurrentIstDateString();

    if (type === 'SALE') {
      const base = {
        ...(args['customerId'] ? { customerId: args['customerId'] } : {}),
        saleDate: today,
        lines: (args['lines'] as Input[]).map((l) => ({
          variantId: l['variantId'],
          quantity: l['quantity'],
          discountPaise: l['discountRupees'] ? rupeesToPaise(l['discountRupees']) : 0,
        })),
      };
      const quote = await this.sales.quoteSale(ctx.businessId, ctx.permissions, base);
      return { ...base, tenders: [{ tenderType: args['tenderType'], amountPaise: quote.totalPaise }] };
    }
    if (type === 'CUSTOMER_RECEIPT') {
      if (args['paymentRequestId'] && args['paymentMode'] !== 'UPI') throw invalid('Money that came by a UPI QR is received by UPI');
      return {
        customerId: args['customerId'],
        mode: args['paymentMode'],
        amountPaise: rupeesToPaise(args['amountRupees']),
        date: today,
        ...(args['reference'] ? { reference: args['reference'] } : {}),
        ...(args['paymentRequestId'] ? { paymentRequestId: args['paymentRequestId'] } : {}),
        ...(args['answerId'] ? { answerId: args['answerId'] } : {}),
      };
    }
    if (type === 'EXPENSE') {
      return {
        expenseDate: today,
        categoryId: args['categoryId'],
        description: args['description'],
        taxMode: 'EXEMPT',
        subtotalPaise: rupeesToPaise(args['amountRupees']),
        taxPaise: 0,
        paymentStatus: 'PAID',
        paymentMode: args['paymentMode'],
      };
    }
    if (type === 'PURCHASE_ORDER') {
      const costs = await this.purchaseCosts(ctx.businessId);
      return {
        supplierId: args['supplierId'],
        orderDate: today,
        lines: (args['lines'] as Input[]).map((l) => {
          const unitCostPaise = l['unitCostRupees'] ? rupeesToPaise(l['unitCostRupees']) : costs.get(l['variantId']);
          if (!unitCostPaise) throw invalid('I do not know the unit cost of one item. Tell me the cost per unit.');
          return { variantId: l['variantId'], quantity: l['quantity'], unitCostPaise };
        }),
      };
    }
    if (type === 'PAYMENT_REQUEST') {
      const ask = { customerId: args['customerId'], ...(args['amountRupees'] ? { amountPaise: rupeesToPaise(args['amountRupees']) } : {}) };
      // The amount shown for approval is the amount asked, whatever is owed by then.
      return { ...ask, amountPaise: (await this.payments.check(ctx.businessId, ask)).amountPaise };
    }
    if (type === 'CUSTOMER_PROMISE') {
      return {
        customerId: args['customerId'],
        promisedOn: args['promisedOn'],
        ...(args['amountRupees'] ? { amountPaise: rupeesToPaise(args['amountRupees']) } : {}),
        ...(args['note'] ? { note: args['note'] } : {}),
      };
    }
    if (type === 'CUSTOMER_REMINDER') {
      const [reminder] = (await this.reminders.review(ctx.businessId, { customerIds: [args['customerId']] })).reminders;
      return { customerId: args['customerId'], amountPaise: reminder!.duePaise };
    }
    if (type === 'REMINDER_PAUSE') {
      return { customerId: args['customerId'], paused: true, ...(args['until'] ? { until: args['until'] } : {}), ...(args['reason'] ? { reason: args['reason'] } : {}) };
    }
    if (type === 'LINKS_OFF') return { customerId: args['customerId'] };
    if (type === 'SALES_RETURN') {
      return {
        saleId: args['saleId'],
        returnDate: today,
        reason: args['reason'],
        ...(args['refundMode'] ? { refundMode: args['refundMode'] } : {}),
        lines: (args['lines'] as Input[]).map((l) => ({ saleLineId: l['saleLineId'], quantity: l['quantity'], disposition: l['goods'] })),
      };
    }
    if (type === 'MONEY_MOVE') {
      return parseWithZod(MoneyMoveSchema, {
        kind: args['kind'], date: today, amountPaise: rupeesToPaise(args['amountRupees']),
        ...(args['place'] ? { place: args['place'] } : {}), ...(args['note'] ? { note: args['note'] } : {}),
      });
    }
    if (type === 'PRICE_CHANGE') {
      const { product, variant } = await this.pricedItem(ctx.businessId, args['variantId']);
      return {
        productId: product.id, variantId: variant.id,
        fromPricePaise: variant.sellingPricePaise, sellingPricePaise: rupeesToPaise(args['priceRupees']),
      };
    }
    if (type === 'ANSWER_SETTLEMENT') return { answerId: args['answerId'], as: args['as'] };
    return {
      stocktakeDate: today,
      blindCount: true,
      variantIds: args['variantIds'],
      ...(args['note'] ? { notes: args['note'] } : {}),
    };
  }

  private caller({ businessId, userId, permissions }: ActionActor, correlationId = 'assistant') {
    return { businessId, actorId: userId, permissions, correlationId };
  }

  /** An item sold in several variants has a price for each, and those are changed on screen. */
  private async pricedItem(businessId: string, variantId: string) {
    const { products } = await this.catalog.listProducts(businessId);
    const product = products.find((p) => p.variants.some((v) => v.id === variantId));
    if (!product) throw notFound('Item');
    if (product.variants.length > 1) throw invalid(`${product.name} is sold in several variants. Change its prices on the item's own screen`);
    return { product, variant: product.variants[0]! };
  }

  private async purchaseCosts(businessId: string): Promise<Map<string, number>> {
    const { products } = await this.catalog.listProducts(businessId);
    return new Map(products.flatMap((p) => p.variants.map((v) => [v.id, v.purchasePricePaise] as const)));
  }

  private async variantNames(businessId: string): Promise<Map<string, string>> {
    const { products } = await this.catalog.listProducts(businessId);
    return new Map(products.flatMap((p) => p.variants.map((v) => [v.id, `${p.name} - ${v.name}`] as const)));
  }

  /**
   * Describes a payload from current records without changing anything. It is rebuilt at approval:
   * if a price, balance, name or total has moved, the two descriptions differ and approval stops.
   */
  private async describe(actor: ActionActor, type: AgentActionType, payload: Input): Promise<ActionPreview> {
    const businessId = actor.businessId;
    const row = (label: string, value: string) => ({ label, value });

    if (type === 'SALE') {
      const { tenders, ...quoteBody } = payload;
      const quote = await this.sales.quoteSale(businessId, actor.permissions, quoteBody);
      const tender = (tenders as Input[])[0]!;
      return {
        title: 'Record a sale',
        amountPaise: quote.totalPaise,
        rows: [
          row('Customer', quote.buyerName ?? 'Walk-in'),
          ...quote.lines.map((l) => row(`${l.description} × ${l.quantity}`, rupees(l.lineTotalPaise))),
          row('GST', rupees(quote.cgstPaise + quote.sgstPaise + quote.igstPaise)),
          row('Payment', String(tender['tenderType'])),
          row('Total', rupees(quote.totalPaise)),
          row('Date', String(payload['saleDate'])),
        ],
        warnings: quote.warnings,
      };
    }
    if (type === 'CUSTOMER_RECEIPT') {
      const { customer } = await this.parity.getCustomerDetail(businessId, payload['customerId']);
      const request = payload['paymentRequestId'] ? await this.payments.get(businessId, payload['paymentRequestId']) : null;
      if (request && request.customerId !== customer.id) throw invalid('This QR was made for another customer');
      if (request && !canStillArrive(request.status)) throw conflict('The money for this QR is already recorded');
      const answer = payload['answerId'] ? await this.answers.get(this.caller(actor), payload['answerId']) : null;
      if (answer && (answer.customerId !== customer.id || answer.kind === 'AMOUNT_WRONG')) throw invalid('This customer did not say that they paid');
      if (answer && (answer.status === 'ARRIVED' || answer.status === 'ALREADY_RECORDED')) throw conflict('The money for this is already recorded');
      if (answer?.paymentRequestId && payload['mode'] !== 'UPI') throw invalid('Money that came by a UPI QR is received by UPI');
      const waiting = request || answer
        ? null
        : (await this.payments.list(businessId, { status: 'WAITING' })).requests.find((r) => r.customerId === customer.id);
      const after = customer.outstandingPaise - payload['amountPaise'];
      return {
        title: 'Record money received',
        amountPaise: payload['amountPaise'],
        rows: [
          row('Customer', `${customer.displayName} (${customerNumberText(customer.customerNumber)})`),
          row('Amount', rupees(payload['amountPaise'])),
          ...(request ? [row('By QR', `${rupees(request.amountPaise)}, ${request.reference}`)] : []),
          ...(answer ? [row('They told you', answerTitle(answer))] : []),
          row('Received by', PAYMENT_LABELS[payload['mode'] as PaymentMode]),
          row('Owes now', rupees(customer.outstandingPaise)),
          row('Date', payload['date']),
        ],
        warnings: [
          ...(after < 0 ? [`${rupees(-after)} more than is owed will be kept as an advance`] : []),
          ...(request || answer ? ['Approve only after you have seen this money in the bank or UPI app'] : []),
          ...(waiting ? [`A QR for ${rupees(waiting.amountPaise)} is still waiting. If this money came by it, record it from that QR instead`] : []),
        ],
      };
    }
    if (type === 'EXPENSE') {
      const { categories } = await this.expenses.listCategories(businessId);
      const category = categories.find((c) => c.id === payload['categoryId']);
      if (!category) throw notFound('Expense category');
      return {
        title: 'Record an expense',
        amountPaise: payload['subtotalPaise'],
        rows: [
          row('Category', category.name),
          row('For', payload['description']),
          row('Amount', rupees(payload['subtotalPaise'])),
          row('Paid by', payload['paymentMode']),
          row('GST', 'Not claimed'),
          row('Date', payload['expenseDate']),
        ],
        warnings: [],
      };
    }
    if (type === 'CUSTOMER_PROMISE') {
      const { customerId, ...promise } = payload;
      const { displayName, customerNumber, duePaise, amountPaise } = await this.collections.checkPromise(businessId, customerId, promise);
      return {
        title: 'Note a promise to pay',
        // No money moves, so the limit for a second approver does not apply.
        amountPaise: null,
        rows: [
          row('Customer', `${displayName} (${customerNumberText(customerNumber)})`),
          row('Will pay', rupees(amountPaise)),
          row('On', payload['promisedOn']),
          row('Owes now', rupees(duePaise)),
          ...(payload['note'] ? [row('Note', payload['note'])] : []),
        ],
        warnings: ['What they owe does not change'],
      };
    }
    if (type === 'PAYMENT_REQUEST') {
      const ask = await this.payments.check(businessId, payload);
      return {
        title: 'Make a UPI QR',
        // It only asks, so the limit for a second approver does not apply.
        amountPaise: null,
        rows: [
          row('Customer', `${ask.displayName} (${customerNumberText(ask.customerNumber)})`),
          row('Asks for', rupees(ask.amountPaise)),
          row('Owes now', rupees(ask.owedPaise)),
        ],
        warnings: [
          'It records no payment. Someone still checks that the money arrived',
          ...(ask.waitingPaise !== null && ask.waitingPaise !== ask.amountPaise ? [`It replaces the QR for ${rupees(ask.waitingPaise)}`] : []),
        ],
      };
    }
    if (type === 'CUSTOMER_REMINDER') {
      const [r] = (await this.reminders.review(businessId, { customerIds: [payload['customerId']] })).reminders;
      if (!r!.check.send) throw conflict(`${r!.name}: ${skipText(r!.check)}`);
      return {
        title: 'Send a payment reminder',
        // No money moves, so the limit for a second approver does not apply.
        amountPaise: null,
        rows: [
          row('Customer', `${r!.name} (${customerNumberText(r!.customerNumber)})`), row('Owes now', rupees(r!.duePaise)),
          row('Goes by', `${CHANNEL_LABELS[r!.channel!]} to ${r!.contact}`), row('Message', r!.text),
        ],
        warnings: ['It goes to the customer as soon as you approve'],
      };
    }
    if (type === 'REMINDER_PAUSE') {
      const { customer } = await this.parity.getCustomerDetail(businessId, payload['customerId']);
      if (payload['until'] && payload['until'] <= getCurrentIstDateString()) throw invalid('Choose a day after today');
      return {
        title: 'Pause a customer’s reminders',
        amountPaise: null,
        rows: [
          row('Customer', `${customer.displayName} (${customerNumberText(customer.customerNumber)})`), row('Until', payload['until'] ?? 'Someone ends the pause'),
          ...(payload['reason'] ? [row('Why', payload['reason'])] : []),
        ],
        warnings: ['What they owe does not change'],
      };
    }
    if (type === 'LINKS_OFF') {
      const { customer } = await this.parity.getCustomerDetail(businessId, payload['customerId']);
      const { status } = await this.reminders.messages(businessId, customer.id);
      if (!status.openLinks) throw conflict(`${customer.displayName} has no payment link that still works`);
      return {
        title: 'Switch off a customer’s payment links',
        amountPaise: null,
        rows: [row('Customer', `${customer.displayName} (${customerNumberText(customer.customerNumber)})`), row('Links that stop', String(status.openLinks))],
        warnings: ['Every link sent to them stops working, and their own page closes', 'What they owe does not change'],
      };
    }
    if (type === 'ANSWER_SETTLEMENT') {
      const answer = await this.answers.check(this.caller(actor), payload['answerId'], payload['as']);
      return {
        title: 'Settle what a customer said',
        amountPaise: null,
        rows: [
          row('Customer', `${answer.customerName} (${customerNumberText(answer.customerNumber)})`), row('They said', answerTitle(answer)),
          ...(answer.note ? [row('Their note', answer.note)] : []), row('Close it as', ANSWER_STATUS_LABELS[payload['as'] as SettleWay]),
          row('Owes now', rupees(answer.duePaise)),
        ],
        warnings: ['It records no money', SETTLE_NOTES[payload['as'] as SettleWay]],
      };
    }
    if (type === 'SALES_RETURN') {
      const { saleId, ...body } = payload;
      const sale = await this.parity.getSaleDetail(businessId, saleId);
      const result = await this.sales.createReturn(businessId, saleId, actor.userId, 'assistant', body, undefined, true);
      const lines = new Map(sale.lines.map((l) => [l.id, l]));
      return {
        title: 'Take goods back',
        amountPaise: result.totalPaise,
        rows: [
          row('Bill', `${sale.invoiceNumber}, ${sale.saleDate}`),
          row('Customer', sale.customerName ?? sale.buyerName ?? 'Walk-in'),
          ...(payload['lines'] as Input[]).map((l) =>
            row(`${lines.get(l['saleLineId'])!.description} × ${qtyText(l['quantity'])}`, l['disposition'] === 'RESTOCK' ? 'Back to stock' : 'Damaged, not back to stock')),
          row('Worth, with GST', rupees(result.totalPaise)),
          ...(result.arAppliedPaise ? [row('Taken off what they owe', rupees(result.arAppliedPaise))] : []),
          ...(result.refundMode === 'STORE_CREDIT' ? [row('Kept as their advance', rupees(result.refundPaise))] : []),
          ...(result.refundMode && result.refundMode !== 'STORE_CREDIT' ? [row(`Give back by ${REFUND_LABELS[result.refundMode]}`, rupees(result.refundPaise))] : []),
          row('Why', payload['reason']),
          row('Date', payload['returnDate']),
        ],
        warnings: ['Approve only after you have the goods', ...result.warnings],
      };
    }
    if (type === 'MONEY_MOVE') {
      const today = getCurrentIstDateString();
      const kind = payload['kind'] as MoneyMoveKind;
      const from = moveTakesFrom(kind, payload['place']) === 'BANK' ? 'bank' : 'cash';
      // The balance itself is not shown: it moves with every bill, and would cancel the approval each time.
      const short = kind !== 'OWNER_ADDED' && (await this.money.book(businessId, today, today))[from].endPaise < payload['amountPaise'];
      return {
        title: MOVE_LABELS[kind],
        amountPaise: payload['amountPaise'],
        rows: [
          row('Amount', rupees(payload['amountPaise'])),
          ...(payload['place'] ? [row(kind === 'OWNER_ADDED' ? 'Goes into' : 'Comes from', payload['place'] === 'BANK' ? 'Bank' : 'Cash drawer')] : []),
          ...(payload['note'] ? [row('Note', payload['note'])] : []),
          row('Date', payload['date']),
        ],
        warnings: short ? [`This is more than the books show in the ${from === 'bank' ? 'bank' : 'cash drawer'}`] : [],
      };
    }
    if (type === 'PRICE_CHANGE') {
      const { product, variant } = await this.pricedItem(businessId, payload['variantId']);
      if (payload['sellingPricePaise'] <= 0) throw invalid('The price has to be more than zero');
      if (payload['sellingPricePaise'] === variant.sellingPricePaise) throw conflict(`${product.name} already sells for ${rupees(variant.sellingPricePaise)}`);
      return {
        title: 'Change a selling price',
        // No money moves, so the limit for a second approver does not apply.
        amountPaise: null,
        rows: [
          row('Item', product.name), row('Price now', rupees(variant.sellingPricePaise)), row('New price', rupees(payload['sellingPricePaise'])),
          row('GST', variant.priceIncludesTax ? 'Included in the price' : 'Added to the price'),
        ],
        warnings: ['Bills already made do not change'],
      };
    }
    const names = await this.variantNames(businessId);
    const nameOf = (id: string) => {
      const name = names.get(id);
      if (!name) throw notFound('Item');
      return name;
    };
    if (type === 'PURCHASE_ORDER') {
      const { suppliers } = await this.counterparties.listSuppliers(businessId);
      const supplier = suppliers.find((s) => s.id === payload['supplierId']);
      if (!supplier) throw notFound('Supplier');
      let total = 0;
      const rows = (payload['lines'] as Input[]).map((l) => {
        const lineTotal = Math.round(Number(l['quantity']) * l['unitCostPaise']);
        total += lineTotal;
        return row(`${nameOf(l['variantId'])} × ${l['quantity']} @ ${rupees(l['unitCostPaise'])}`, rupees(lineTotal));
      });
      return {
        title: 'Create a purchase order',
        amountPaise: total,
        rows: [row('Supplier', supplier.displayName), ...rows, row('Expected total', rupees(total)), row('Date', payload['orderDate'])],
        warnings: ['The order is not sent to the supplier'],
      };
    }
    return {
      title: 'Start a stock count',
      amountPaise: null,
      rows: [...(payload['variantIds'] as string[]).map((id) => row('Count', nameOf(id))), row('Date', payload['stocktakeDate'])],
      warnings: ['Stock changes only after people count and approve the difference'],
    };
  }

  async prepare(ctx: AgentContext & { email: string }, type: AgentActionType, args: Input) {
    const { policy, version } = await this.getPolicy(ctx.businessId);
    if (!policy.enabled) throw forbidden('Preparing actions is switched off for this business');
    if (!allowed(policy, type)) throw forbidden('The owner does not allow the assistant to prepare this. Enter it from the usual screen.');
    const payload = await this.toPayload(ctx, type, args);
    const preview = await this.describe(ctx, type, payload);
    const [row] = await this.db.withTenant(ctx.businessId, async (tx) => {
      const rows = await tx
        .insert(agentActions)
        .values({
          businessId: ctx.businessId,
          runId: ctx.runId,
          requestedByUserId: ctx.userId,
          actionType: type,
          payload,
          payloadHash: hashOf({ type, payload, preview }),
          preview,
          amountPaise: preview.amountPaise,
          basisHash: hashOf(preview),
          policyVersion: version,
          expiresAt: new Date(Date.now() + policy.approvalTtlHours * 3_600_000),
        })
        .returning();
      await this.audit.record(tx, {
        businessId: ctx.businessId, actorType: 'AGENT', actorId: ctx.userId, action: 'AGENT_ACTION_PREPARED',
        entityType: 'agent_action', entityId: rows[0]!.id, correlationId: ctx.runId,
        metadata: { actionType: type, onBehalfOf: ctx.userId },
      });
      return rows;
    });
    return this.serialize(row!, policy);
  }

  // ---- Reading -------------------------------------------------------------

  private serialize(row: Row, policy: AgentPolicy) {
    const limit = policy.actions[row.actionType as AgentActionType].secondApproverAbovePaise;
    const expired = row.status === 'PENDING_APPROVAL' && row.expiresAt <= new Date();
    return {
      id: row.id,
      runId: row.runId,
      actionType: row.actionType as AgentActionType,
      status: expired ? 'EXPIRED' : row.status,
      preview: row.preview as ActionPreview,
      amountPaise: row.amountPaise,
      payloadHash: row.payloadHash,
      requestedByUserId: row.requestedByUserId,
      needsSecondApprover: (row.amountPaise ?? 0) > limit,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      result: (row.result ?? null) as { entityType: string; entityId: string; number: string | null } | null,
      errorCode: row.errorCode,
    };
  }

  private async load(businessId: string, actionId: string): Promise<Row> {
    const [row] = isUuid(actionId)
      ? await this.db.withTenant(businessId, (tx) =>
          tx.select().from(agentActions).where(and(eq(agentActions.businessId, businessId), eq(agentActions.id, actionId))),
        )
      : [];
    if (!row) throw notFound('Action');
    return row;
  }

  /** Your own requests, plus those you could approve; activity readers see everything. */
  private canSee(actor: ActionActor, row: Row) {
    return (
      row.requestedByUserId === actor.userId ||
      actor.permissions.includes('agent.activity.read') ||
      permissionsFor(row.actionType as AgentActionType).every((p) => actor.permissions.includes(p))
    );
  }

  async list(actor: ActionActor, status?: string) {
    const { policy } = await this.getPolicy(actor.businessId);
    const rows = await this.db.withTenant(actor.businessId, (tx) =>
      tx
        .select()
        .from(agentActions)
        .where(
          and(eq(agentActions.businessId, actor.businessId), ...(status ? [eq(agentActions.status, status)] : [])),
        )
        .orderBy(desc(agentActions.createdAt))
        .limit(100),
    );
    return { actions: rows.filter((r) => this.canSee(actor, r)).map((r) => this.serialize(r, policy)) };
  }

  async get(actor: ActionActor, actionId: string) {
    const row = await this.load(actor.businessId, actionId);
    if (!this.canSee(actor, row)) throw notFound('Action');
    return this.serialize(row, (await this.getPolicy(actor.businessId)).policy);
  }

  // ---- Deciding ------------------------------------------------------------

  private async close(actor: ActionActor, row: Row, from: string, status: string, errorCode: string | null) {
    await this.db.withTenant(actor.businessId, (tx) =>
      tx
        .update(agentActions)
        .set({ status, errorCode, updatedAt: new Date() })
        .where(and(eq(agentActions.businessId, actor.businessId), eq(agentActions.id, row.id), eq(agentActions.status, from))),
    );
  }

  private async hasOtherApprover(businessId: string, requesterId: string, type: AgentActionType) {
    const needed = permissionsFor(type);
    const res = await this.db.withTenant(businessId, (tx) =>
      tx.execute(sql`
        SELECT m.user_id
        FROM business_memberships m
        JOIN membership_roles mr ON mr.business_id = m.business_id AND mr.membership_id = m.id
        JOIN role_permissions rp ON rp.business_id = mr.business_id AND rp.role_id = mr.role_id
        JOIN permissions p ON p.id = rp.permission_id
        WHERE m.business_id = ${businessId} AND m.status = 'ACTIVE' AND m.user_id <> ${requesterId}
          AND p.code IN (${sql.join(needed.map((c) => sql`${c}`), sql`, `)})
        GROUP BY m.user_id
        HAVING COUNT(DISTINCT p.code) = ${needed.length}
        LIMIT 1
      `),
    );
    return res.rows.length > 0;
  }

  async approve(actor: ActionActor, actionId: string, rawBody: unknown) {
    // Off until the concurrency tests have passed on real PostgreSQL (Phase 3 plan, step 6).
    if (process.env['AGENT_POSTING_ENABLED'] !== 'true') {
      throw conflict('Recording from the assistant is not switched on yet. Enter it from the usual screen.');
    }
    const dto = parseWithZod(ApproveSchema, rawBody);
    const row = await this.load(actor.businessId, actionId);
    if (!this.canSee(actor, row)) throw notFound('Action');
    const type = row.actionType as AgentActionType;
    const missing = permissionsFor(type).filter((p) => !actor.permissions.includes(p));
    if (missing.length) throw forbidden(`You cannot approve this: missing ${missing.join(', ')}`);
    if (dto.payloadHash !== row.payloadHash) throw conflict('This is not the action you were shown. Refresh and check it again.');

    const { policy, version } = await this.getPolicy(actor.businessId);
    if (row.status === 'SUCCEEDED') return this.serialize(row, policy);

    // A retry after an unknown outcome must reuse the approver, who is part of the idempotency key.
    const retry =
      row.status === 'UNKNOWN' || (row.status === 'EXECUTING' && Date.now() - row.updatedAt.getTime() > STUCK_AFTER_MS);
    if (retry) {
      if (row.executingUserId !== actor.userId) throw conflict('Only the person who approved this can retry it');
    } else {
      if (row.status !== 'PENDING_APPROVAL') throw conflict(`This action is already ${row.status.toLowerCase()}`);
      if (row.expiresAt <= new Date()) {
        await this.close(actor, row, row.status, 'EXPIRED', 'TTL');
        throw conflict('This action has expired. Ask the assistant to prepare it again.');
      }
      if (!allowed(policy, type) || version !== row.policyVersion) {
        await this.close(actor, row, row.status, 'EXPIRED', 'POLICY_CHANGED');
        throw conflict('The agent policy changed. Ask the assistant to prepare this again.');
      }
      if ((row.amountPaise ?? 0) > policy.actions[type].secondApproverAbovePaise && row.requestedByUserId === actor.userId) {
        if (await this.hasOtherApprover(actor.businessId, actor.userId, type)) {
          throw forbidden('This is above the limit: someone else has to approve it');
        }
        if (!dto.totpCode || !(await this.totp.verifyActiveTotp(actor.userId, actor.email, dto.totpCode))) {
          throw forbidden('This is above the limit: enter the code from your authenticator app');
        }
      }
      const now = await this.describe(actor, type, row.payload as Input).catch((e: unknown) => {
        if (e instanceof ApiException) return null;
        throw e;
      });
      if (!now || hashOf(now) !== row.basisHash) {
        await this.close(actor, row, row.status, 'EXPIRED', 'BASIS_CHANGED');
        throw conflict('Prices, balances or records changed since this was prepared. Ask the assistant to prepare it again.');
      }
    }

    // Compare-and-swap: of several concurrent approvals exactly one moves the row to EXECUTING.
    const claimed = await this.db.withTenant(actor.businessId, async (tx) => {
      const rows = await tx
        .update(agentActions)
        .set({ status: 'EXECUTING', executingUserId: actor.userId, errorCode: null, updatedAt: new Date() })
        .where(
          and(
            eq(agentActions.businessId, actor.businessId),
            eq(agentActions.id, row.id),
            eq(agentActions.status, row.status),
            // PostgreSQL keeps microseconds and a JS Date only milliseconds, so compare at that precision.
            sql`date_trunc('milliseconds', ${agentActions.updatedAt}) = ${row.updatedAt.toISOString()}::timestamptz`,
          ),
        )
        .returning();
      if (!rows.length) return false;
      if (!retry) {
        await tx.insert(agentActionDecisions).values({
          businessId: actor.businessId, actionId: row.id, userId: actor.userId,
          decision: 'APPROVED', payloadHash: row.payloadHash, comment: dto.comment ?? null,
        });
        await this.audit.record(tx, {
          businessId: actor.businessId, actorType: 'USER', actorId: actor.userId, action: 'AGENT_ACTION_APPROVED',
          entityType: 'agent_action', entityId: row.id, correlationId: row.runId,
          metadata: { actionType: type, preparedByAgentFor: row.requestedByUserId },
        });
      }
      return true;
    });
    if (!claimed) throw conflict('Someone else is already deciding this action');

    try {
      const result = await this.execute(actor, row);
      await this.db.withTenant(actor.businessId, async (tx) => {
        await tx
          .update(agentActions)
          .set({ status: 'SUCCEEDED', result, updatedAt: new Date() })
          .where(and(eq(agentActions.businessId, actor.businessId), eq(agentActions.id, row.id)));
        await this.audit.record(tx, {
          businessId: actor.businessId, actorType: 'AGENT', actorId: row.requestedByUserId, action: 'AGENT_ACTION_EXECUTED',
          entityType: result.entityType, entityId: result.entityId, correlationId: row.runId,
          metadata: { actionId: row.id, approvedBy: actor.userId },
        });
      });
    } catch (error) {
      // A refusal by the business rules is final; anything else may or may not have posted.
      const refused = error instanceof ApiException && error.getStatus() < 500;
      await this.close(actor, row, 'EXECUTING', refused ? 'FAILED' : 'UNKNOWN', refused ? 'REFUSED' : 'OUTCOME_UNKNOWN');
      throw error;
    }
    return this.get(actor, actionId);
  }

  private async execute(actor: ActionActor, row: Row) {
    const { businessId, userId, permissions } = actor;
    const payload = row.payload as Input;
    const key = `agent-action:${row.id}`;
    const done = (entityType: string, entityId: string, number: string | null) => ({ entityType, entityId, number });

    switch (row.actionType as AgentActionType) {
      case 'SALE': {
        const r = await this.sales.createSale(businessId, userId, permissions, row.runId, payload, key);
        return done('sale', r.id, r.invoiceNumber ?? null);
      }
      case 'CUSTOMER_RECEIPT': {
        const r = await this.purchases.receivePayment({ businessId, actorId: userId, correlationId: row.runId }, payload, key);
        return done('subledger_document', r.id, r.number);
      }
      case 'EXPENSE': {
        const r = await this.expenses.createExpense(businessId, userId, row.runId, payload, key);
        return done('expense', r.id, r.expenseNumber ?? null);
      }
      case 'PURCHASE_ORDER': {
        const r = await this.procurement.createPurchaseOrder(businessId, userId, row.runId, payload, key);
        return done('purchase_order', r.id, r.poNumber);
      }
      case 'STOCKTAKE': {
        const r = await this.inventory.createStocktake(businessId, userId, row.runId, payload, key);
        return done('stocktake', r.id, r.stocktakeNumber);
      }
      case 'CUSTOMER_PROMISE': {
        const { customerId, ...promise } = payload;
        await this.collections.setPromise({ businessId, actorId: userId, correlationId: row.runId }, customerId, promise, row.id);
        return done('customer_promise', row.id, null);
      }
      case 'PAYMENT_REQUEST': {
        const r = await this.payments.create({ businessId, actorId: userId, correlationId: row.runId }, payload, row.id);
        return done('payment_request', r.id, r.reference);
      }
      case 'CUSTOMER_REMINDER': {
        const r = await this.reminders.sendApproved({ businessId, actorId: userId, correlationId: row.runId }, payload['customerId'], payload['amountPaise'], row.id);
        return done('customer_message', r.id, null);
      }
      case 'REMINDER_PAUSE': {
        const { customerId, ...pause } = payload;
        await this.reminders.pause({ businessId, actorId: userId, correlationId: row.runId }, customerId, pause);
        return done('business_customer', customerId, null);
      }
      case 'LINKS_OFF': {
        await this.reminders.switchOffLinks({ businessId, actorId: userId, correlationId: row.runId }, payload['customerId']);
        return done('business_customer', payload['customerId'], null);
      }
      case 'SALES_RETURN': {
        const { saleId, ...body } = payload;
        const r = await this.sales.createReturn(businessId, saleId, userId, row.runId, body, key);
        return done('sales_return', r.id, r.creditNoteNumber);
      }
      case 'MONEY_MOVE': {
        const r = await this.money.move({ businessId, actorId: userId, correlationId: row.runId }, payload, key);
        return done('money_move', r.id, r.number);
      }
      case 'PRICE_CHANGE': {
        const { productId, variantId, fromPricePaise, sellingPricePaise } = payload;
        // A retry after an unknown outcome must not undo a price someone set in the meantime.
        const now = (await this.pricedItem(businessId, variantId)).variant.sellingPricePaise;
        if (now !== sellingPricePaise) {
          if (now !== fromPricePaise) throw conflict('The price changed since this was prepared');
          await this.parity.updateProduct(businessId, productId, userId, row.runId, { sellingPricePaise });
        }
        return done('product_variant', variantId, null);
      }
      case 'ANSWER_SETTLEMENT': {
        const { answerId, as } = payload;
        await this.answers.settle({ businessId, actorId: userId, correlationId: row.runId }, this.caller(actor, row.runId), answerId, { as });
        return done('customer_answer', answerId, null);
      }
    }
  }

  async reject(actor: ActionActor, actionId: string, rawBody: unknown) {
    const dto = parseWithZod(RejectSchema, rawBody ?? {});
    const row = await this.load(actor.businessId, actionId);
    const allowed =
      row.requestedByUserId === actor.userId ||
      permissionsFor(row.actionType as AgentActionType).every((p) => actor.permissions.includes(p));
    if (!allowed) throw forbidden('You cannot reject this action');
    const done = await this.db.withTenant(actor.businessId, async (tx) => {
      const rows = await tx
        .update(agentActions)
        .set({ status: 'REJECTED', updatedAt: new Date() })
        .where(
          and(
            eq(agentActions.businessId, actor.businessId),
            eq(agentActions.id, row.id),
            eq(agentActions.status, 'PENDING_APPROVAL'),
          ),
        )
        .returning();
      if (!rows.length) return false;
      await tx.insert(agentActionDecisions).values({
        businessId: actor.businessId, actionId: row.id, userId: actor.userId,
        decision: 'REJECTED', payloadHash: row.payloadHash, comment: dto.comment ?? null,
      });
      await this.audit.record(tx, {
        businessId: actor.businessId, actorType: 'USER', actorId: actor.userId, action: 'AGENT_ACTION_REJECTED',
        entityType: 'agent_action', entityId: row.id, correlationId: row.runId,
      });
      return true;
    });
    if (!done) throw conflict('This action has already been decided');
    return this.get(actor, actionId);
  }
}
