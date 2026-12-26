import 'reflect-metadata';
import crypto from 'node:crypto';
import { AGENT_TOOLS } from '@vyavora/contracts';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgentToolsService } from '../../src/modules/agent/tools.service';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
const TODAY = day(0);

interface Action {
  id: string;
  payloadHash: string;
  amountPaise: number | null;
  preview: { title: string; rows: Array<{ label: string; value: string }>; warnings: string[] };
}

describe('What the assistant can read and prepare for the shop’s books, stock and bills', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let all: string[];
  let item: { id: string; variantId: string };
  let customerId: string;
  let runId: string;

  const send = async (method: 'post' | 'put' | 'patch', url: string, body: object, as = call) => {
    const res = await as(method, url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const read = async (url: string, as = call) => (await as('get', url).expect(200)).body.data;
  const run = (tool: string, args: object = {}, permissions = all, businessId = shop.id) =>
    api.app.get(AgentToolsService, { strict: false }).run(
      { businessId, userId: owner.id, email: owner.email, permissions, runId, sessionId: crypto.randomUUID() }, tool, args,
    );
  const prepare = async (tool: string, args: object) => (await run(tool, args)).payload['action'] as Action;
  const approve = (action: Action, status = 200) =>
    call('post', `/assistant/actions/${action.id}/approve`).send({ payloadHash: action.payloadHash }).expect(status);
  const value = (action: Action, label: string) => action.preview.rows.find((r) => r.label === label)?.value;
  const count = async (table: string) => {
    const res = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT COUNT(*)::int AS n FROM ${sql.identifier(table)} WHERE business_id = ${shop.id}`));
    return (res.rows[0] as { n: number }).n;
  };
  const product = async (name: string, more: object = {}, extra: object[] = []) => {
    const p = await send('post', '/commerce/products', {
      name, taxRatePercent: '18', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 11_800, priceIncludesTax: true, ...more }, ...extra],
    });
    return { id: p.id as string, variantId: p.variants[0].id as string };
  };
  const sell = (quantity: string, tenderType: string, amountPaise: number, who?: string, variantId = item.variantId) =>
    send('post', '/commerce/sales', { saleDate: TODAY, ...(who ? { customerId: who } : {}), lines: [{ variantId, quantity }], tenders: [{ tenderType, amountPaise }] });
  const policy = (value: object) => send('put', `/businesses/${shop.id}/policies`, { policyKey: 'agent.autonomy', value });
  const itemOf = async (saleId: string) => (await run('get_bill', { saleId })).refs.find((r) => r.type === 'bill_item')!.id;

  beforeAll(async () => {
    process.env['AGENT_POSTING_ENABLED'] = 'true';
    api = await startApi();
    owner = await api.register('tools-owner');
    shop = await api.createShop(owner, `Tools ${short()}`);
    call = api.as(owner, shop.id);
    await call('post', '/assistant/messages').send({ text: "Today's sales" }).expect(201);
    const runs = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT id FROM agent_runs WHERE business_id = ${shop.id}`));
    runId = (runs.rows[0] as { id: string }).id;
    all = [...new Set(AGENT_TOOLS.flatMap((t) => t.permissions))];
    item = await product('Steel bucket', { lowStockQty: '95' });
    customerId = (await send('post', '/commerce/customers', { displayName: 'Tool Tara', creditLimitPaise: 100_000_000 })).id;
    const supplierId = (await send('post', '/commerce/suppliers', { displayName: 'Bucket maker' })).id;
    await send('post', '/commerce/purchases', {
      supplierId, supplierInvoiceNumber: 'B-1', billDate: TODAY, lines: [{ variantId: item.variantId, quantity: '100.000000', pricePaise: 5_000 }],
    });
  });
  afterAll(() => api.app.close());

  describe('reading', () => {
    it('gives the same figures as the screens', async () => {
      await sell('2', 'CASH', 23_600);
      await sell('1', 'UPI', 11_800);

      const book = await read(`/commerce/books/money?from=${TODAY}&to=${TODAY}`);
      const money = await run('get_money_book');
      expect(money.payload).toMatchObject({ from: TODAY, to: TODAY, cash: book.cash, bank: book.bank });
      expect(money.summary).toContain('Cash: ₹0 at the start, ₹236 in, ₹0 out, ₹236 at the end');

      const end = await run('get_day_end');
      expect(end.summary).toContain(`${TODAY} is not closed yet. 2 bills for ₹354.`);
      expect(end.summary).toContain('The drawer should hold ₹236.');
      expect((await run('list_day_ends')).summary).toContain(`1 not closed: ${TODAY}`);

      const gst = await read(`/commerce/books/gst?from=${TODAY}&to=${TODAY}`);
      const tax = await run('get_gst_summary', { from: TODAY, to: TODAY });
      expect(tax.payload['differencePaise']).toBe(gst.differencePaise);
      expect(tax.summary).toContain('GST on sales ₹54 (18%: ₹54)');

      const sheet = await read(`/reports/balance-sheet?asOf=${TODAY}`);
      const balance = await run('get_balance_sheet');
      expect(balance.payload).toMatchObject({ totalAssetsPaise: sheet.totalAssetsPaise, totalEquityPaise: sheet.totalEquityWithNetProfitPaise, isBalanced: true });
    });

    it('says how a closed day ended', async () => {
      const { figures } = await read(`/commerce/books/day-end?date=${TODAY}`);
      const expectedPaise = figures.cash.end;
      await send('post', '/commerce/books/day-end', { date: TODAY, expectedPaise, countedPaise: expectedPaise - 1_000, confirmDifference: true });
      expect((await run('get_day_end')).summary).toContain('was counted, ₹10 short.');
      expect((await run('list_day_ends')).summary).toContain(`${TODAY}, ₹10 short`);
    });

    it('lists what runs low and what was sold without stock', async () => {
      expect((await run('list_low_stock')).summary).toContain('No item is at or below its limit');
      await sell('10', 'CASH', 118_000);
      const loose = await product('Loose rope');
      await sell('3', 'CASH', 35_400, undefined, loose.variantId);
      const { summary, refs } = await run('list_low_stock');
      expect(summary).toContain('1 item is running low: Steel bucket, 87 left (limit 95)');
      expect(summary).toMatch(/Sold without enough stock in the books: Loose rope.*, 3 missing/);
      expect(refs.map((r) => r.id)).toEqual([item.variantId, loose.variantId]);
    });

    it('finds bills by number and customer, and paper bills waiting', async () => {
      const sale = await sell('2', 'CREDIT', 23_600, customerId);
      const byCustomer = await run('find_bills', { customerId });
      expect(byCustomer.refs).toEqual([{ type: 'bill', id: sale.id, label: sale.invoiceNumber }]);
      expect((await run('find_bills', { billNumber: sale.invoiceNumber.toLowerCase() })).refs[0]!.id).toBe(sale.id);
      expect((await run('find_bills', { billNumber: 'nothing-like-it' })).summary).toBe('No matching bill found.');
      const bill = await run('get_bill', { saleId: sale.id });
      expect(bill.summary).toContain('₹236 still unpaid');
      expect(bill.refs[1]).toMatchObject({ type: 'bill_item' });
      expect(JSON.stringify(bill)).not.toContain('cogs');

      expect((await run('list_paper_bills')).summary).toBe('No paper bills waiting to be typed in.');
      await send('post', '/commerce/photo-bills', { customerId, paperBillNumber: '77' });
      expect((await run('list_paper_bills')).summary).toContain('1 paper bill waiting to be typed in, newest first: number 77, Tool Tara');
    });

    it('needs the permission of the screen, right dates, and stays in its own shop', async () => {
      for (const tool of ['get_money_book', 'get_day_end', 'list_day_ends', 'get_gst_summary', 'get_balance_sheet']) {
        await expect(run(tool, {}, ['commerce.sales.read'])).rejects.toThrow('access');
      }
      await expect(run('find_bills', {}, ['commerce.catalog.read'])).rejects.toThrow('access');
      await expect(run('get_money_book', { from: TODAY, to: day(-1) })).rejects.toThrow('first date');
      const other = await api.createShop(owner, `Other ${short()}`);
      const [mine] = (await run('find_bills')).refs;
      expect((await run('find_bills', {}, all, other.id)).refs).toEqual([]);
      await expect(run('get_bill', { saleId: mine!.id }, all, other.id)).rejects.toThrow('not found');
      expect((await run('get_money_book', {}, all, other.id)).summary).toContain('₹0 at the end');
      expect((await run('list_paper_bills', {}, all, other.id)).refs[0]!.type).toBe('report');
    });
  });

  describe('goods coming back', () => {
    it('shows what would happen, records nothing before approval, and records it once', async () => {
      const sale = await sell('4', 'CREDIT', 47_200, customerId);
      const saleLineId = await itemOf(sale.id);
      const before = await count('sales_returns');
      const action = await prepare('prepare_sales_return', { saleId: sale.id, lines: [{ saleLineId, quantity: '1', goods: 'RESTOCK' }], reason: 'Dented' });
      expect(action.amountPaise).toBe(11_800);
      expect(value(action, 'Taken off what they owe')).toBe('₹118');
      expect(value(action, 'Customer')).toBe('Tool Tara');
      expect(await count('sales_returns')).toBe(before);
      expect((await read(`/commerce/sales/${sale.id}`)).duePaise).toBe(47_200);

      await approve(action);
      await approve(action);
      expect(await count('sales_returns')).toBe(before + 1);
      const after = await read(`/commerce/sales/${sale.id}`);
      expect(after).toMatchObject({ duePaise: 35_400, status: 'PARTIALLY_RETURNED' });
      expect((await run('get_bill', { saleId: sale.id })).summary).toContain('(1 already returned)');
    });

    it('says how money goes back, and refuses more than was sold', async () => {
      const sale = await sell('2', 'CASH', 23_600);
      const saleLineId = await itemOf(sale.id);
      const action = await prepare('prepare_sales_return', { saleId: sale.id, lines: [{ saleLineId, quantity: '2', goods: 'WRITE_OFF' }], reason: 'Broken' });
      expect(value(action, 'Give back by Cash')).toBe('₹236');
      expect(action.preview.rows.map((r) => r.value)).toContain('Damaged, not back to stock');
      const back = { saleId: sale.id, reason: 'x' };
      await expect(run('prepare_sales_return', { ...back, lines: [{ saleLineId, quantity: '3', goods: 'RESTOCK' }] })).rejects.toThrow('exceeds');
      await expect(run('prepare_sales_return', { ...back, refundMode: 'STORE_CREDIT', lines: [{ saleLineId, quantity: '1', goods: 'RESTOCK' }] })).rejects.toThrow('needs a customer');
    });

    it('stops when the bill was paid in between', async () => {
      const buyer = (await send('post', '/commerce/customers', { displayName: 'Paid Pavan', creditLimitPaise: 100_000_000 })).id;
      const sale = await sell('1', 'CREDIT', 11_800, buyer);
      const action = await prepare('prepare_sales_return', { saleId: sale.id, lines: [{ saleLineId: await itemOf(sale.id), quantity: '1', goods: 'RESTOCK' }], reason: 'Wrong size' });
      await send('post', '/commerce/payments/received', { customerId: buyer, mode: 'CASH', amountPaise: 11_800, date: TODAY });
      const before = await count('sales_returns');
      expect((await approve(action, 409)).body.error.message).toContain('changed');
      expect(await count('sales_returns')).toBe(before);
    });
  });

  describe('the shop’s own money', () => {
    it('moves cash to the bank once, after approval', async () => {
      const before = await read(`/commerce/books/money?from=${TODAY}&to=${TODAY}`);
      const action = await prepare('prepare_money_move', { kind: 'CASH_TO_BANK', amountRupees: '100', note: 'SBI' });
      expect(action.preview).toMatchObject({ title: 'Cash put in bank', warnings: [] });
      expect(await count('money_moves')).toBe(0);
      // Another bill in between changes the drawer, but not this move.
      await sell('1', 'CASH', 11_800);
      await approve(action);
      await approve(action);
      expect(await count('money_moves')).toBe(1);
      const after = await read(`/commerce/books/money?from=${TODAY}&to=${TODAY}`);
      expect(after.bank.endPaise - before.bank.endPaise).toBe(10_000);
      expect(after.cash.endPaise - before.cash.endPaise).toBe(1_800);
    });

    it('takes cash out of the bank, and warns by what the bank holds', async () => {
      const before = await read(`/commerce/books/money?from=${TODAY}&to=${TODAY}`);
      const action = await prepare('prepare_money_move', { kind: 'BANK_TO_CASH', amountRupees: '40' });
      expect(action.preview).toMatchObject({ title: 'Cash taken from bank', warnings: [] });
      await approve(action);
      const after = await read(`/commerce/books/money?from=${TODAY}&to=${TODAY}`);
      expect([after.cash.endPaise - before.cash.endPaise, after.bank.endPaise - before.bank.endPaise]).toEqual([4_000, -4_000]);
      const tooMuch = await prepare('prepare_money_move', { kind: 'BANK_TO_CASH', amountRupees: '900000' });
      expect(tooMuch.preview.warnings).toEqual(['This is more than the books show in the bank']);
    });

    it('warns when the books show less, and needs to know where the owner’s money came from', async () => {
      const action = await prepare('prepare_money_move', { kind: 'OWNER_TOOK', place: 'CASH', amountRupees: '900000' });
      expect(action.preview.warnings).toEqual(['This is more than the books show in the cash drawer']);
      expect(value(action, 'Comes from')).toBe('Cash drawer');
      await expect(run('prepare_money_move', { kind: 'OWNER_TOOK', amountRupees: '10' })).rejects.toThrow();
      await expect(run('prepare_money_move', { kind: 'CASH_TO_BANK', place: 'BANK', amountRupees: '10' })).rejects.toThrow();
      await expect(run('prepare_money_move', { kind: 'CASH_TO_BANK', amountRupees: '0' })).rejects.toThrow();
      await expect(run('prepare_money_move', { kind: 'CASH_TO_BANK', amountRupees: '1' }, ['accounting.reports.read'])).rejects.toThrow('access');
    });
  });

  describe('a new price', () => {
    const priceOf = async (id: string) => (await read(`/commerce/products/${id}`)).variants[0].sellingPricePaise;

    it('changes only after approval, and not over a price someone set meanwhile', async () => {
      const p = await product('Brass tap');
      const action = await prepare('prepare_price_change', { variantId: p.variantId, priceRupees: '125.50' });
      expect(value(action, 'Price now')).toBe('₹118');
      expect(value(action, 'New price')).toBe('₹125.50');
      expect(value(action, 'GST')).toBe('Included in the price');
      expect(await priceOf(p.id)).toBe(11_800);
      await approve(action);
      expect(await priceOf(p.id)).toBe(12_550);

      const late = await prepare('prepare_price_change', { variantId: p.variantId, priceRupees: '130' });
      await send('patch', `/commerce/products/${p.id}`, { sellingPricePaise: 14_000 });
      await approve(late, 409);
      expect(await priceOf(p.id)).toBe(14_000);

      // Interrupted after posting: trying again must not bring the older price back.
      const again = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`UPDATE agent_actions SET status = 'UNKNOWN' WHERE id = ${action.id} RETURNING id`));
      expect(again.rows).toHaveLength(1);
      await approve(action, 409);
      expect(await priceOf(p.id)).toBe(14_000);
    });

    it('refuses the same price, no price, and an item sold in several variants', async () => {
      const p = await product('Copper wire');
      await expect(run('prepare_price_change', { variantId: p.variantId, priceRupees: '118' })).rejects.toThrow('already sells');
      await expect(run('prepare_price_change', { variantId: p.variantId, priceRupees: '0' })).rejects.toThrow('more than zero');
      const many = await product('Pipe', { name: 'Half inch' }, [{ name: 'One inch', sellingPricePaise: 20_000 }]);
      await expect(run('prepare_price_change', { variantId: many.variantId, priceRupees: '99' })).rejects.toThrow('several variants');
      await expect(run('prepare_price_change', { variantId: crypto.randomUUID(), priceRupees: '99' })).rejects.toThrow('not found');
    });
  });

  describe('what the owner forbids', () => {
    it('stops only that kind of action', async () => {
      const move = { kind: 'CASH_TO_BANK', amountRupees: '5' };
      const waiting = await prepare('prepare_money_move', move);
      await policy({ actions: { MONEY_MOVE: { mode: 'PROHIBITED' } } });
      await expect(run('prepare_money_move', move)).rejects.toThrow('does not allow');
      await approve(waiting, 409);

      const p = await product('Allowed lamp');
      const action = await prepare('prepare_price_change', { variantId: p.variantId, priceRupees: '99' });
      await approve(action);
      expect((await run('get_money_book')).summary).toContain('Cash');

      // Acting without approval is not built, so a policy that asks for it still stops everything.
      await policy({ actions: { MONEY_MOVE: { mode: 'AUTONOMOUS_WITHIN_POLICY' } } });
      await expect(run('prepare_price_change', { variantId: p.variantId, priceRupees: '90' })).rejects.toThrow('switched off');
      await policy({});
      await prepare('prepare_money_move', move);
    });
  });
});
