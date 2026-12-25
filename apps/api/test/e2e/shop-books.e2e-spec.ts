import 'reflect-metadata';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExpenseList, MoneyBook } from '@vyavora/contracts';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const DAY = '2026-05-10';
const LATER = '2026-05-12';
const key = () => ({ 'idempotency-key': crypto.randomUUID() });

/** Expenses, money moves and cancelling, as the shop's screens do them. */
describe('Shop books', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let types: Record<string, string>;
  let supplierId: string;
  let customerId: string;

  const post = (url: string, body: object, headers: Record<string, string> = key()) =>
    call('post', `/commerce/${url}`, headers).send(body);
  const made = async (url: string, body: object) => {
    const res = await post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data;
  };
  const get = async (url: string) => (await call('get', `/commerce/${url}`).expect(200)).body.data;
  const book = (from = DAY, to = LATER): Promise<MoneyBook> => get(`books/money?from=${from}&to=${to}`);
  const expenseList = (): Promise<ExpenseList> => get(`books/expenses?from=${DAY}&to=${LATER}`);
  const cancel = (entryId: string, reason = 'Typed twice') => post(`books/entries/${entryId}/cancel`, { reason });
  const expense = (extra: object = {}) => ({ typeId: types['Rent'], date: DAY, amountPaise: 90000, mode: 'CASH', note: short(), ...extra });

  /** Every figure the owner sees that a wrong entry could disturb. */
  async function everything() {
    const report = async (url: string) => (await call('get', `/reports/${url}`).expect(200)).body.data;
    const [tb, pl, bs, ar, ap, sales, purchases, customers, suppliers, money, spent, dash] = await Promise.all([
      report(`trial-balance?asOf=${LATER}`),
      report(`profit-loss?from=${DAY}&to=${LATER}`),
      report(`balance-sheet?asOf=${LATER}`),
      report(`ageing?type=AR&asOf=${LATER}`),
      report(`ageing?type=AP&asOf=${LATER}`),
      report(`gst-register?type=SALES&from=${DAY}&to=${LATER}`),
      report(`gst-register?type=PURCHASE&from=${DAY}&to=${LATER}`),
      get('customers'),
      get('suppliers'),
      book(),
      expenseList(),
      get('dashboard'),
    ]);
    expect(tb.isBalanced).toBe(true);
    return {
      balances: Object.fromEntries(
        tb.accounts
          .map((a: { code: string; debitBalancePaise: number; creditBalancePaise: number }) => [a.code, a.debitBalancePaise - a.creditBalancePaise])
          .filter(([, paise]: [string, number]) => paise !== 0),
      ),
      profit: pl.netProfitPaise,
      assets: bs.totalAssetsPaise,
      customersOwe: ar.totalOutstandingPaise,
      oweSuppliers: ap.totalOutstandingPaise,
      outputGst: [sales.totals, sales.unlistedTaxPaise],
      inputGst: [purchases.totals, purchases.unlistedTaxPaise],
      dues: [...customers.customers, ...suppliers.suppliers].map((p: { outstandingPaise: number }) => p.outstandingPaise),
      cash: money.cash,
      bank: money.bank,
      spent: [spent.totalPaise, spent.byType],
      home: [dash.kpis.expensesPaise, dash.kpis.expenseCount, dash.kpis.profitPaise, dash.kpis.receivablesPaise, dash.kpis.payablesPaise],
    };
  }

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('books-owner');
    shop = await api.createShop(owner, `Books ${short()}`);
    call = api.as(owner, shop.id);
    await call('patch', `/businesses/${shop.id}`).send({ gstin: '27AAAAA0000A1Z5' });
    const listed = (await get('books/expense-types')).types as Array<{ id: string; name: string }>;
    types = Object.fromEntries(listed.map((t) => [t.name, t.id]));
    supplierId = (await made('suppliers', { displayName: 'Verma Repairs', gstin: '27BBBBB0000B1Z5' })).id;
    customerId = (await made('customers', { displayName: 'Ramesh' })).id;
    // Something to disturb: goods, a bill on credit, and money in both places.
    await made('books/money/moves', { kind: 'OWNER_ADDED', place: 'CASH', date: DAY, amountPaise: 1000000 });
    await made('books/money/moves', { kind: 'OWNER_ADDED', place: 'BANK', date: DAY, amountPaise: 2000000 });
    const item = (await made('products', {
      name: 'Hammer', taxRatePercent: '18.0000', unitCode: 'PCS',
      variants: [{ name: 'Standard', sellingPricePaise: 29500, priceIncludesTax: true }],
    })).variants[0].id;
    await made('purchases', { supplierId, supplierInvoiceNumber: 'V-1', billDate: DAY, lines: [{ variantId: item, quantity: '10', pricePaise: 20000 }] });
    await made('sales', {
      customerId, saleDate: DAY, lines: [{ variantId: item, quantity: '2', unitPricePaise: 29500 }],
      tenders: [{ tenderType: 'UPI', amountPaise: 9000 }, { tenderType: 'CREDIT', amountPaise: 50000 }],
    });
  });
  afterAll(async () => {
    await api.app.close();
  });

  it('starts a new shop with the usual kinds of expense, and takes the owner\'s own', async () => {
    const { types: before } = await get('books/expense-types');
    expect(before.map((t: { name: string }) => t.name)).toEqual([
      'Rent', 'Electricity', 'Wages', 'Transport', 'Tea and Snacks', 'Repairs', 'Phone and Internet', 'Packing', 'Bank Charges', 'Other',
    ]);
    const [a, b] = await Promise.all([made('books/expense-types', { name: 'Temple' }), made('books/expense-types', { name: 'Cleaning' })]);
    expect(a.id).not.toBe(b.id);
    expect((await post('books/expense-types', { name: 'temple' })).status).toBe(409);

    await made('books/expenses', expense({ typeId: a.id, amountPaise: 5100, note: undefined }));
    const pl = (await call('get', `/reports/profit-loss?from=${DAY}&to=${DAY}`).expect(200)).body.data;
    expect(JSON.stringify(pl)).toContain('"Temple"');
  });

  it('keeps UPI in the bank for bills, payments, refunds and expenses', async () => {
    const before = (await everything()).balances;
    await made('payments/received', { customerId, mode: 'UPI', amountPaise: 10000, date: DAY });
    await made('payments/made', { supplierId, mode: 'UPI', amountPaise: 3000, date: DAY });
    await made('books/expenses', expense({ mode: 'UPI', amountPaise: 2000 }));
    const after = (await everything()).balances;
    expect(after['1020'] - before['1020']).toBe(5000);
    expect(after['1030'] ?? 0).toBe(0);
  });

  it('works out the GST in an expense and claims it only from a GST bill', async () => {
    const before = await everything();
    const saved = await made('books/expenses', expense({
      typeId: types['Transport'], amountPaise: 23600, mode: 'BANK', supplierId, taxRatePercent: '18.0000',
    }));
    expect(saved).toMatchObject({ subtotalPaise: 20000, cgstPaise: 1800, sgstPaise: 1800, igstPaise: 0, totalPaise: 23600 });
    const after = await everything();
    expect(after.profit - before.profit).toBe(-20000);
    expect(after.balances['1310'] - before.balances['1310']).toBe(1800);

    const plain = (await made('suppliers', { displayName: `No GST ${short()}` })).id;
    for (const extra of [{ taxRatePercent: '18.0000' }, { taxRatePercent: '18.0000', supplierId: plain }]) {
      const res = await post('books/expenses', expense(extra));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('GST number');
    }
    // A rate of 0 is just an expense without GST.
    expect(await made('books/expenses', expense({ taxRatePercent: '0' }))).toMatchObject({ cgstPaise: 0, totalPaise: 90000 });
  });

  it('refuses what cannot be right, in words the owner can act on', async () => {
    expect((await post('books/expenses', expense({ mode: 'LATER' }))).body.error.message).toBe('Choose who this will be paid to');
    expect((await post('books/expenses', expense({ date: '2099-01-01' }))).status).toBe(400);
    expect((await post('books/expenses', expense({ typeId: crypto.randomUUID() }))).status).toBe(404);
    expect((await post('books/money/moves', { kind: 'OWNER_TOOK', date: DAY, amountPaise: 100 })).status).toBe(400);
    expect((await post('books/money/moves', { kind: 'CASH_TO_BANK', place: 'CASH', date: DAY, amountPaise: 100 })).status).toBe(400);
    await call('get', `/commerce/books/money?from=${LATER}&to=${DAY}`).expect(400);
  });

  it('asks before saving the same expense twice, unless the first was cancelled', async () => {
    const body = expense({ note: `Same ${short()}` });
    const first = await made('books/expenses', body);
    expect((await post('books/expenses', body)).status).toBe(409);
    await made('books/expenses', { ...body, confirmDuplicate: true });
    expect((await cancel(first.journalEntryId)).status).toBe(201);

    const other = expense({ note: `Once ${short()}` });
    expect((await cancel((await made('books/expenses', other)).journalEntryId)).status).toBe(201);
    await made('books/expenses', other);
  });

  it('saves an expense once however often it is sent', async () => {
    const [body, sameKey] = [expense(), key()];
    const all = await Promise.all([1, 2, 3].map(() => post('books/expenses', body, sameKey)));
    const ids = new Set(all.filter((r) => r.status === 201).map((r) => r.body.data.id));
    expect(ids.size).toBe(1);
    expect((await expenseList()).expenses.filter((e) => e.note === (body as { note: string }).note)).toHaveLength(1);
  });

  it('moves money between the drawer, the bank and the owner without touching profit', async () => {
    const before = await everything();
    await made('books/money/moves', { kind: 'CASH_TO_BANK', date: DAY, amountPaise: 100000 });
    await made('books/money/moves', { kind: 'OWNER_TOOK', place: 'CASH', date: DAY, amountPaise: 50000, note: 'Home' });
    await made('books/money/moves', { kind: 'OWNER_ADDED', place: 'BANK', date: LATER, amountPaise: 200000 });
    const after = await everything();
    expect(after.cash.endPaise - before.cash.endPaise).toBe(-150000);
    expect(after.bank.endPaise - before.bank.endPaise).toBe(300000);
    expect(after.profit).toBe(before.profit);
    expect(after.balances['3150'] - (before.balances['3150'] ?? 0)).toBe(50000);
    expect(after.balances['3100'] - before.balances['3100']).toBe(-200000);

    const shown = await book();
    expect(shown.entries.find((e) => e.note === 'Home')).toMatchObject({ title: 'Owner took money', cashPaise: -50000, bankPaise: 0, canCancel: true });
    // The second day starts where the first ended.
    expect((await book(LATER, LATER)).cash.startPaise).toBe((await book(DAY, DAY)).cash.endPaise);
  });

  describe('cancelling', () => {
    const cases: Array<[string, () => Promise<string>]> = [
      ['a cash expense', async () => (await made('books/expenses', expense())).journalEntryId],
      ['a GST expense', async () => (await made('books/expenses', expense({ mode: 'UPI', supplierId, taxRatePercent: '18' }))).journalEntryId],
      ['an expense to be paid later', async () => (await made('books/expenses', expense({ mode: 'LATER', supplierId, taxRatePercent: '18' }))).journalEntryId],
      ['cash put in the bank', async () => (await made('books/money/moves', { kind: 'CASH_TO_BANK', date: DAY, amountPaise: 7000 })).entryId],
      ['money the owner took', async () => (await made('books/money/moves', { kind: 'OWNER_TOOK', place: 'BANK', date: DAY, amountPaise: 7000 })).entryId],
      ['money the owner added', async () => (await made('books/money/moves', { kind: 'OWNER_ADDED', place: 'CASH', date: DAY, amountPaise: 7000 })).entryId],
      ['a customer payment', async () => entryOf((await made('payments/received', { customerId, mode: 'CASH', amountPaise: 12345, date: LATER })).number)],
      ['a customer payment with extra kept as an advance', async () => entryOf((await made('payments/received', { customerId, mode: 'UPI', amountPaise: 900000, date: LATER })).number)],
      ['a supplier payment', async () => entryOf((await made('payments/made', { supplierId, mode: 'CASH', amountPaise: 4321, date: LATER })).number)],
      ['a supplier payment with extra', async () => entryOf((await made('payments/made', { supplierId, mode: 'BANK', amountPaise: 900000, date: LATER })).number)],
    ];
    const entryOf = async (number: string) => (await book()).entries.find((e) => e.number === number && !e.isCancellation)!.id;

    it.each(cases)('%s puts every total back', async (_name, save) => {
      const before = await everything();
      const entryId = await save();
      expect(await everything()).not.toEqual(before);
      expect((await cancel(entryId, 'Wrong: typed twice')).status).toBe(201);
      expect(await everything()).toEqual(before);
      expect((await cancel(entryId)).body.error.message).toBe('This was already cancelled');
    });

    it('keeps the wrong entry and its opposite in the book, with the reason', async () => {
      const { journalEntryId, expenseNumber } = await made('books/expenses', expense({ amountPaise: 8800 }));
      await cancel(journalEntryId, 'Wrong: paid by brother');
      const both = (await book()).entries.filter((e) => e.number === expenseNumber);
      expect(both.map((e) => [e.cashPaise, e.isCancellation, e.canCancel, e.cancelled])).toEqual([
        [8800, true, false, 'Wrong: paid by brother'],
        [-8800, false, false, 'Wrong: paid by brother'],
      ]);
      expect((await expenseList()).expenses.find((e) => e.number === expenseNumber)?.cancelled).toBe('Wrong: paid by brother');
    });

    it('needs a reason, and leaves bills to be corrected with a return', async () => {
      const { entries } = await book();
      const sale = entries.find((e) => e.type === 'SALE')!;
      expect(sale.canCancel).toBe(false);
      expect((await cancel(sale.id)).status).toBe(409);
      expect((await cancel(entries.find((e) => e.canCancel)!.id, '  ')).status).toBe(400);
      expect((await cancel(crypto.randomUUID())).status).toBe(404);
    });

    it('wants the payment cancelled before the expense it paid', async () => {
      const before = await everything();
      const other = (await made('suppliers', { displayName: `Painter ${short()}` })).id;
      const { journalEntryId } = await made('books/expenses', expense({ mode: 'LATER', supplierId: other, amountPaise: 50000 }));
      const paid = await made('payments/made', { supplierId: other, mode: 'CASH', amountPaise: 20000, date: DAY });
      const listed = (await expenseList()).expenses.find((e) => e.entryId === journalEntryId);
      expect(listed).toMatchObject({ mode: 'LATER', duePaise: 30000 });
      expect((await cancel(journalEntryId)).body.error.message).toContain('Cancel the payment first');
      expect((await cancel(await entryOf(paid.number))).status).toBe(201);
      expect((await cancel(journalEntryId)).status).toBe(201);
      const after = await everything();
      expect({ ...after, dues: after.dues.filter((d: number) => d !== 0).sort() }).toEqual({ ...before, dues: before.dues.filter((d: number) => d !== 0).sort() });
    });

    it('keeps an advance that has been used', async () => {
      const buyer = (await made('customers', { displayName: `Buyer ${short()}` })).id;
      const { number } = await made('payments/received', { customerId: buyer, mode: 'CASH', amountPaise: 5000, date: DAY });
      await call('post', '/accounting/subledger/advances/refund', key())
        .send({ customerId: buyer, amountPaise: 5000, refundDate: DAY, cashBankAccountId: shop.accounts['1010'], reason: 'Not needed' })
        .expect(201);
      const entryId = await entryOf(number);
      const res = await cancel(entryId);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('has been used since');
    });

    it('undoes a payment once when two people cancel it together', async () => {
      const before = await everything();
      const { number } = await made('payments/received', { customerId, mode: 'CASH', amountPaise: 3300, date: DAY });
      const id = await entryOf(number);
      const statuses = (await Promise.all([cancel(id), cancel(id), cancel(id)])).map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409]);
      expect(await everything()).toEqual(before);
    });

    it('shows a cancelled payment in the customer\'s history, ending at what they owe', async () => {
      const { number } = await made('payments/received', { customerId, mode: 'CASH', amountPaise: 2500, date: LATER });
      await cancel(await entryOf(number));
      const items = (await call('get', `/commerce/customers/${customerId}/history`).expect(200)).body.data;
      expect(items.slice(0, 2).map((i: { type: string; dueChangePaise: number }) => [i.type, i.dueChangePaise])).toEqual([
        ['PAYMENT_CANCELLED', 2500], ['PAYMENT', -2500],
      ]);
      const { customers } = await get('customers');
      expect(items[0].balancePaise).toBe(customers.find((c: { id: string }) => c.id === customerId).outstandingPaise);
    });

    it('shows the supplier bill as unpaid again, without the cancelled payment', async () => {
      const seller = (await made('suppliers', { displayName: `Seller ${short()}` })).id;
      const { products } = await get('products');
      const bill = await made('purchases', {
        supplierId: seller, supplierInvoiceNumber: short(), billDate: DAY,
        lines: [{ variantId: products[0].variants[0].id, quantity: '1', pricePaise: 10000 }], payment: { mode: 'CASH', amountPaise: 4000 },
      });
      expect(bill).toMatchObject({ duePaise: 6000, settlements: [{ amountPaise: 4000 }] });
      await cancel(await entryOf(bill.settlements[0].number));
      expect(await get(`purchases/${bill.id}`)).toMatchObject({ duePaise: 10000, settlements: [] });
    });

    it('is for the owner, not the person at the counter', async () => {
      const cashier = await api.addMember(owner, shop, 'books-cashier', shop.roleIds['CASHIER']!);
      const as = api.as(cashier, shop.id);
      const { journalEntryId } = await made('books/expenses', expense());
      await as('post', `/commerce/books/entries/${journalEntryId}/cancel`, key()).send({ reason: 'x' }).expect(403);
      await as('post', '/commerce/books/money/moves', key()).send({ kind: 'OWNER_TOOK', place: 'CASH', date: DAY, amountPaise: 100 }).expect(403);
      const stranger = await api.register('books-stranger');
      const theirs = await api.createShop(stranger, `Other ${short()}`);
      await api.as(stranger, theirs.id)('post', `/commerce/books/entries/${journalEntryId}/cancel`, key()).send({ reason: 'x' }).expect(404);
    });
  });
});
