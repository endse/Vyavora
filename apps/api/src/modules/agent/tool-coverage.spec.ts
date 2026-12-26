import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { AGENT_TOOLS, MAX_AGENT_TOOLS } from '@vyavora/contracts';
import { describe, expect, it } from 'vitest';
import { BooksController } from '../commerce/books.controller';
import { CommerceController } from '../commerce/commerce.controller';
import { PaymentRequestsController } from '../commerce/payment-requests.controller';
import { PurchasesController } from '../commerce/purchases.controller';
import { CustomerPageController } from '../messaging/customer-page.controller';
import { MessagingController } from '../messaging/messaging.controller';
import { PayController } from '../messaging/pay.controller';

// Every shop feature is either open to the assistant through a tool, or says here why it is not.
// Adding a route without a line below fails this test.
const LATER = 'No tool yet, and none planned so far';
const SETUP = 'Set up once by the owner on screen';
const PERSON = 'Corrects or decides something, so a person does it on screen';
const COUNT = 'People count the stock; the tool request_stocktake_adjustment only starts it';
const SUPPLIER_MONEY = 'Paying suppliers stays with people (decided in Phase 3)';
const PAPER = 'A photo or file the person handles on screen';
const CUSTOMER_PAGE = 'For customers, who never get the assistant (PD-101)';
const PART = 'A step of the screen, not a feature of its own';

type Cover = { tool: string } | { none: string };
const tool = (id: string): Cover => ({ tool: id });
const none = (why: string): Cover => ({ none: why });

const COVERAGE: Record<string, Cover> = {
  // Customers and dues
  'GET commerce/customers': tool('search_customers'),
  'GET commerce/customers/paginated': tool('search_customers'),
  'GET commerce/customers/lookup': tool('search_customers'),
  'GET commerce/customers/similar': none(PART),
  'POST commerce/customers': none(LATER),
  'GET commerce/customers/:customerId': tool('get_customer_ledger'),
  'PATCH commerce/customers/:customerId': none(LATER),
  'GET commerce/customers/:customerId/history': tool('get_customer_history'),
  'GET commerce/customers/:customerId/statement': tool('get_customer_history'),
  'GET commerce/customers/:customerId/statement.pdf': none(PAPER),
  'GET commerce/customers/:customerId/contact-settings': tool('get_customer_contact_settings'),
  'PUT commerce/customers/:customerId/contact-settings': none('Records the customer’s own permission, so the person who heard it enters it'),
  'GET commerce/customers/:customerId/promise': tool('list_dues_to_collect'),
  'PUT commerce/customers/:customerId/promise': tool('record_promise_to_pay'),
  'GET commerce/books/collect': tool('list_dues_to_collect'),
  'GET commerce/books/dues': tool('get_receivables_ageing'),
  'POST commerce/payments/received': tool('stage_customer_receipt'),
  'GET commerce/payment-requests': tool('list_payment_requests'),
  'GET commerce/payment-requests/:id': tool('list_payment_requests'),
  'POST commerce/payment-requests': tool('prepare_payment_request'),
  'POST commerce/payment-requests/:id/close': none('Whether money came is for a person to check'),
  'GET commerce/upi': none(SETUP),
  'PUT commerce/upi': none(SETUP),
  'POST commerce/upi/read-qr': none(SETUP),
  'GET commerce/upi/test-qr': none(SETUP),
  'POST commerce/upi/checked': none('Only the person who saw the ₹1 arrive may say so'),
  'POST commerce/upi/qr': none(PART),
  'GET commerce/business-card': tool('get_business_card'),
  'GET commerce/business-card.png': tool('get_business_card'),

  // Reminders, answers and notifications
  'GET commerce/reminders/rules': none(SETUP),
  'PUT commerce/reminders/rules': none(SETUP),
  'POST commerce/reminders/review': tool('send_customer_reminder'),
  'POST commerce/reminders/send': tool('send_customer_reminder'),
  'GET commerce/customers/:customerId/messages': tool('list_customer_messages'),
  'PUT commerce/customers/:customerId/reminder-pause': tool('pause_customer_reminders'),
  'POST commerce/customers/:customerId/links/switch-off': tool('switch_off_customer_links'),
  'GET commerce/customers/:customerId/unpaid-bills.pdf': none(PAPER),
  'GET commerce/answers': tool('list_customer_answers'),
  'GET commerce/answers/:id': tool('list_customer_answers'),
  'POST commerce/answers/:id/settle': tool('settle_customer_answer'),
  'POST commerce/answers/:id/tell': none(PERSON),
  'GET commerce/notifications': tool('list_notifications'),
  'POST commerce/notifications/read': none('Reading one is for the person it was sent to'),
  'GET commerce/notifications/settings': none(SETUP),
  'PUT commerce/notifications/settings': none(SETUP),
  'PUT commerce/notifications/device': none(PART),
  'GET pay/:token//': none(CUSTOMER_PAGE),
  'POST pay/:token/qr': none(CUSTOMER_PAGE),
  'POST pay/:token/paid': none(CUSTOMER_PAGE),
  'POST pay/:token/paid-earlier': none(CUSTOMER_PAGE),
  'POST pay/:token/wrong': none(CUSTOMER_PAGE),
  'POST pay/:token/later': none(CUSTOMER_PAGE),
  'POST pay/:token/answers/:answerId/number': none(CUSTOMER_PAGE),
  'POST pay/:token/answers/:answerId/photo': none(CUSTOMER_PAGE),
  'POST pay/:token/my/code': none(CUSTOMER_PAGE),
  'POST pay/:token/my/open': none(CUSTOMER_PAGE),
  'GET pay/:token/my/page': none(CUSTOMER_PAGE),
  'GET pay/:token/my/history': none(CUSTOMER_PAGE),
  'GET pay/:token/my/bills/:saleId.pdf': none(CUSTOMER_PAGE),
  'GET pay/:token/my/unpaid-bills.pdf': none(CUSTOMER_PAGE),
  'GET pay/:token/my/statement.pdf': none(CUSTOMER_PAGE),
  'PUT pay/:token/my/settings': none(CUSTOMER_PAGE),
  'POST pay/:token/my/leave': none(CUSTOMER_PAGE),

  // Suppliers and purchases
  'GET commerce/suppliers': tool('search_suppliers'),
  'POST commerce/suppliers': none(LATER),
  'GET commerce/suppliers/:supplierId': tool('get_supplier_statement'),
  'PATCH commerce/suppliers/:supplierId': none(LATER),
  'GET commerce/suppliers/:supplierId/statement': tool('get_supplier_statement'),
  'GET commerce/suppliers/:supplierId/statement.pdf': none(PAPER),
  'POST commerce/payments/made': none(SUPPLIER_MONEY),
  'POST commerce/purchase-orders': tool('prepare_supplier_purchase_order'),
  'GET commerce/purchase-orders': none(LATER),
  'GET commerce/purchase-orders/:poId': none(LATER),
  'POST commerce/purchase-orders/:poId/accept': none(PERSON),
  'POST commerce/purchase-orders/:poId/cancel': none(PERSON),
  'POST commerce/purchase-orders/:poId/close': none(PERSON),
  'POST commerce/goods-receipts': none('Goods must be checked by the person who received them'),
  'GET commerce/goods-receipts': none(LATER),
  'POST commerce/supplier-bills': none('Entered from the paper bill on screen'),
  'GET commerce/supplier-bills': tool('get_purchase_history'),
  'GET commerce/supplier-bills/:billId': tool('get_purchase_history'),
  'PATCH commerce/supplier-bills/:billId/review-status': none(PERSON),
  'POST commerce/purchase-returns': none(PERSON),
  'GET commerce/purchases': tool('get_purchase_history'),
  'GET commerce/purchases/:billId': tool('get_purchase_history'),
  'POST commerce/purchases': none('Entered from the paper bill on screen'),
  'POST commerce/purchases/quote': none(PART),
  'POST commerce/purchases/receive': none('Goods must be checked by the person who received them'),
  'GET commerce/purchases/receipts/:grnId': none(LATER),
  'POST commerce/purchases/:billId/returns': none(PERSON),
  'POST commerce/purchases/:billId/returns/preview': none(PART),

  // Sales
  'POST commerce/sales': tool('create_sale_draft'),
  'POST commerce/sales/quote': none(PART),
  'GET commerce/sales': tool('find_bills'),
  'GET commerce/sales/:saleId': tool('get_bill'),
  'POST commerce/sales/:saleId/returns': tool('prepare_sales_return'),
  'POST commerce/sales/:id/returns/preview': none(PART),
  'POST commerce/sales/:saleId/customer': none(PERSON),
  'PATCH commerce/sales/:saleId/notes': none(LATER),
  'GET commerce/sales/:saleId/bill.pdf': none(PAPER),
  'POST commerce/photo-bills': none(PAPER),
  'GET commerce/photo-bills': tool('list_paper_bills'),
  'GET commerce/photo-bills/:photoBillId': none(PAPER),
  'PATCH commerce/photo-bills/:photoBillId': none(PAPER),
  'POST commerce/photo-bills/:photoBillId/discard': none(PERSON),
  'POST commerce/photo-bills/:photoBillId/restore': none(PERSON),

  // Items and stock
  'GET commerce/products': tool('search_products'),
  'GET commerce/products/:productId': tool('search_products'),
  'GET commerce/variants/by-barcode/:barcode': tool('search_products'),
  'POST commerce/products': none(LATER),
  'PATCH commerce/products/:productId': tool('prepare_price_change'),
  'POST commerce/products/import': none(SETUP),
  'POST commerce/uoms': none(SETUP),
  'GET commerce/uoms': none(PART),
  'POST commerce/uoms/conversions': none(SETUP),
  'GET commerce/locations': none(PART),
  'GET commerce/price-lists': none(LATER),
  'POST commerce/price-lists': none(SETUP),
  'PUT commerce/price-lists/:priceListId/items': none(SETUP),
  'GET commerce/inventory/valuation': tool('get_inventory_position'),
  'GET commerce/books/stock': tool('get_inventory_position'),
  'GET commerce/inventory/shortages': tool('list_low_stock'),
  'GET commerce/inventory/batches': none(LATER),
  'POST commerce/inventory/opening-stock': none(SETUP),
  'POST commerce/inventory/repack': none(PERSON),
  'POST commerce/stocktakes': tool('request_stocktake_adjustment'),
  'GET commerce/stocktakes': none(COUNT),
  'GET commerce/stocktakes/:stocktakeId': none(COUNT),
  'POST commerce/stocktakes/:stocktakeId/recount': none(COUNT),
  'POST commerce/stocktakes/:stocktakeId/cancel': none(COUNT),
  'POST commerce/stocktakes/:stocktakeId/count': none(COUNT),
  'POST commerce/stocktakes/:stocktakeId/approve': none(COUNT),

  // Money and books
  'GET commerce/expense-categories': tool('list_expense_categories'),
  'POST commerce/expense-categories': none(SETUP),
  'GET commerce/expenses': tool('get_expense_summary'),
  'GET commerce/expenses/paginated': tool('get_expense_summary'),
  'POST commerce/expenses': tool('stage_expense_draft'),
  'GET commerce/books/expense-types': tool('list_expense_categories'),
  'POST commerce/books/expense-types': none(SETUP),
  'GET commerce/books/expenses': tool('get_expense_summary'),
  'POST commerce/books/expenses': tool('stage_expense_draft'),
  'GET commerce/books/money': tool('get_money_book'),
  'POST commerce/books/money/moves': tool('prepare_money_move'),
  'GET commerce/books/opening': none(SETUP),
  'POST commerce/books/opening': none(SETUP),
  'GET commerce/books/day-end': tool('get_day_end'),
  'GET commerce/books/day-ends': tool('list_day_ends'),
  'POST commerce/books/day-end': none('The person who counted the cash enters it'),
  'GET commerce/books/gst': tool('get_gst_summary'),
  'GET commerce/books/books.xlsx': none(PAPER),
  'POST commerce/books/entries/:entryId/cancel': none(PERSON),

  // Shop
  'GET commerce/dashboard': tool('get_morning_summary'),
  'GET commerce/approvals': none(PERSON),
  'POST commerce/approvals/:kind/:entityId/resolve': none(PERSON),
  'GET commerce/preferences': none(SETUP),
  'PUT commerce/preferences': none(SETUP),
};

function routes(): string[] {
  return [CommerceController, PurchasesController, BooksController, PaymentRequestsController, MessagingController, PayController, CustomerPageController].flatMap((controller) => {
    const base = Reflect.getMetadata('path', controller) as string;
    return Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
      if (name === 'constructor') return [];
      const handler = (controller.prototype as unknown as Record<string, object>)[name]!;
      const path = Reflect.getMetadata('path', handler) as string | undefined;
      if (path === undefined) return [];
      return [`${RequestMethod[Reflect.getMetadata('method', handler) as number]} ${base}/${path}`];
    });
  });
}

describe('what the assistant can reach', () => {
  it('has a tool, or a written reason for none, for every shop feature', () => {
    const all = routes();
    expect(all.length).toBeGreaterThan(80);
    expect(all.filter((r) => !COVERAGE[r])).toEqual([]);
  });

  it('stays within what the model service accepts in one request', () => {
    const planner = readFileSync(path.resolve(__dirname, '../../../../agent/src/vyavora_agent/planner.py'), 'utf8');
    expect(planner).toContain(`tools: list[Tool] = Field(max_length=${MAX_AGENT_TOOLS})`);
    expect(AGENT_TOOLS.length).toBeLessThanOrEqual(MAX_AGENT_TOOLS);
  });

  it('lists nothing that no longer exists', () => {
    const all = new Set(routes());
    const ids = new Set(AGENT_TOOLS.map((t) => t.id));
    expect(Object.keys(COVERAGE).filter((r) => !all.has(r))).toEqual([]);
    expect(Object.values(COVERAGE).filter((c) => 'tool' in c && !ids.has(c.tool))).toEqual([]);
  });
});
