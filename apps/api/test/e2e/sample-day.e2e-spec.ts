import 'reflect-metadata';
import crypto from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import readExcelFile from 'read-excel-file/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  balanceLines, gstOf, gstRates, profitLines,
  type DayEnd, type DayEndSummary, type DueReport, type GstAmounts, type GstSummary, type MoneyBook, type StockReport,
} from '@vyavora/contracts';
import { short, startApi, type Api } from './support';

const DAY = '2026-05-20';
const NEXT = '2026-05-21';
const rupees = (n: number) => Math.round(n * 100);

/** The hand-worked day in "reports/Stage C sample day.md", with May dates. Its figures are the expected ones. */
describe('Sample day', () => {
  let api: Api;
  let call: ReturnType<Api['as']>;
  let ramesh: string;
  let sharma: string;
  const item: Record<string, string> = {};

  const send = (url: string, body: object) =>
    call('post', `/commerce/${url}`, { 'idempotency-key': crypto.randomUUID() }).send(body);
  const made = async (url: string, body: object) => {
    const res = await send(url, body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const get = async (url: string) => {
    const res = await call('get', url);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBe(200);
    return res.body.data;
  };
  const dayEnd = (date = DAY): Promise<DayEnd> => get(`/commerce/books/day-end?date=${date}`);
  const close = (counted: number, expected: number, extra: object = {}) =>
    send('books/day-end', { date: DAY, countedPaise: rupees(counted), expectedPaise: rupees(expected), ...extra });
  const balances = async (asOf = DAY): Promise<Record<string, number>> => {
    const tb = await get(`/reports/trial-balance?asOf=${asOf}`);
    expect(tb.isBalanced).toBe(true);
    return Object.fromEntries(tb.accounts.map((a: { code: string; debitBalancePaise: number; creditBalancePaise: number }) => [a.code, a.debitBalancePaise - a.creditBalancePaise]));
  };

  beforeAll(async () => {
    api = await startApi();
    const owner = await api.register('sample-owner');
    const shop = await api.createShop(owner, `Sample ${short()}`);
    call = api.as(owner, shop.id);
    await call('patch', `/businesses/${shop.id}`).send({ gstin: '27AAAAA0000A1Z5' }).expect(200);
    ramesh = (await made('customers', { displayName: 'Ramesh' })).id;
    sharma = (await made('suppliers', { displayName: 'Sharma Traders', gstin: '27BBBBB0000B1Z5' })).id;
    const verma = (await made('suppliers', { displayName: 'Verma Repairs' })).id;
    const transport = (await made('suppliers', { displayName: 'City Transport', gstin: '27CCCCC0000C1Z5' })).id;

    // Opening balances
    for (const body of [
      { kind: 'CASH', amountPaise: rupees(5000) },
      { kind: 'BANK', amountPaise: rupees(40000) },
      { kind: 'CUSTOMER', partyId: ramesh, amountPaise: rupees(1500), dueSince: '2026-04-01' },
      { kind: 'SUPPLIER', partyId: sharma, amountPaise: rupees(3000), dueSince: '2026-05-10' },
    ]) await made('books/opening', { asOf: DAY, ...body });
    await made('products/import', {
      asOfDate: DAY, costIncludesTax: false,
      rows: [
        { name: 'Hammer', hsnSac: '8205', taxRatePercent: '18.0000', unitCode: 'PCS', costPaise: rupees(200), openingQty: '10' },
        { name: 'Paint', hsnSac: '3209', taxRatePercent: '18.0000', unitCode: 'PCS', costPaise: rupees(400), openingQty: '5' },
        { name: 'Rope', hsnSac: '5607', taxRatePercent: '5.0000', unitCode: 'MTR', costPaise: rupees(10), openingQty: '100' },
      ],
    });
    const { products } = await get('/commerce/products');
    for (const p of products as Array<{ name: string; variants: Array<{ id: string }> }>) item[p.name] = p.variants[0]!.id;
    expect((await get('/commerce/books/opening')).ownerPaise).toBe(rupees(48500));

    // 1 to 6
    await made('purchases', {
      supplierId: sharma, supplierInvoiceNumber: 'ST-77', billDate: DAY,
      lines: [{ variantId: item['Hammer'], quantity: '10', pricePaise: rupees(200) }],
    });
    const sell = (lines: Array<[string, string, number]>, tenders: Array<[string, number]>, customerId?: string) =>
      made('sales', {
        saleDate: DAY, ...(customerId ? { customerId } : {}),
        lines: lines.map(([name, quantity, price]) => ({ variantId: item[name], quantity, unitPricePaise: rupees(price), priceIncludesTax: true })),
        tenders: tenders.map(([tenderType, amount]) => ({ tenderType, amountPaise: rupees(amount) })),
      });
    const billA = await sell([['Hammer', '2', 295]], [['CASH', 590]]);
    await sell([['Paint', '1', 590], ['Rope', '20', 15.75]], [['UPI', 905]]);
    await sell([['Hammer', '3', 295]], [['CASH', 385], ['CREDIT', 500]], ramesh);
    await made('payments/received', { customerId: ramesh, mode: 'UPI', amountPaise: rupees(1000), date: DAY });
    const bill = await get(`/commerce/sales/${billA.id ?? billA.sale?.id}`);
    await made(`sales/${bill.id}/returns`, {
      returnDate: DAY, reason: 'Not needed', refundMode: 'CASH',
      lines: [{ saleLineId: bill.lines[0].id, quantity: '1', disposition: 'RESTOCK' }],
    });
    // 7 to 15
    await made('payments/made', { supplierId: sharma, mode: 'CASH', amountPaise: rupees(2000), date: DAY });
    const { types } = await get('/commerce/books/expense-types');
    const spend = (name: string, amount: number, mode: string, extra: object = {}) =>
      made('books/expenses', {
        typeId: types.find((t: { name: string }) => t.name === name).id, date: DAY, amountPaise: rupees(amount), mode, ...extra,
      });
    await spend('Tea and Snacks', 60, 'CASH');
    await spend('Transport', 236, 'UPI', { supplierId: transport, taxRatePercent: '18.0000' });
    await spend('Electricity', 1200, 'BANK');
    await spend('Repairs', 500, 'LATER', { supplierId: verma });
    await spend('Rent', 900, 'CASH');
    const listed = await get(`/commerce/books/expenses?from=${DAY}&to=${DAY}`);
    const rent = listed.expenses.find((e: { typeName: string }) => e.typeName === 'Rent');
    await made(`books/entries/${rent.entryId}/cancel`, { reason: 'Entered by mistake' });
    await made('books/money/moves', { kind: 'CASH_TO_BANK', date: DAY, amountPaise: rupees(1000) });
    await made('books/money/moves', { kind: 'OWNER_TOOK', place: 'CASH', date: DAY, amountPaise: rupees(500) });
    await made('books/money/moves', { kind: 'OWNER_ADDED', place: 'BANK', date: DAY, amountPaise: rupees(2000) });
  });
  afterAll(async () => {
    await api.app.close();
  });

  it('expects ₹2,120 in the drawer and shows how the day got there', async () => {
    const { status, saved, figures } = await dayEnd();
    expect([status, saved]).toEqual(['OPEN', null]);
    expect(figures).toEqual({
      cash: {
        start: rupees(5000), sales: rupees(975), received: 0, refunds: rupees(-295), suppliers: rupees(-2000), expenses: rupees(-60),
        toBank: rupees(-1000), fromBank: 0, ownerTook: rupees(-500), ownerAdded: 0, other: 0, end: rupees(2120),
      },
      bank: {
        start: rupees(40000), sales: rupees(905), received: rupees(1000), refunds: 0, suppliers: 0, expenses: rupees(-1436),
        toBank: rupees(1000), fromBank: 0, ownerTook: 0, ownerAdded: rupees(2000), other: 0, end: rupees(43469),
      },
      bills: {
        count: 3, totalPaise: rupees(2380), cashPaise: rupees(975), upiPaise: rupees(905), otherPaise: 0,
        creditPaise: rupees(500), returnsPaise: rupees(295),
      },
    });
  });

  it('records a difference only after the owner agrees, and only against the figures they saw', async () => {
    const asked = await close(2110, 2120);
    expect(asked.status).toBe(409);
    expect(asked.body.error).toMatchObject({ message: 'The drawer is ₹10.00 short. Confirm to record it', details: { differencePaise: -1000 } });
    const stale = await close(2110, 2110);
    expect(stale.status).toBe(409);
    expect(stale.body.error.details).toMatchObject({ expectedPaise: rupees(2120) });
    expect((await dayEnd()).status).toBe('OPEN');
    expect((await balances())['5400'] ?? 0).toBe(0);

    const done = await close(2110, 2120, { confirmDifference: true, note: 'Coins' });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({
      status: 'DONE', changes: [], figures: { cash: { end: rupees(2120) } },
      saved: { version: 1, expectedPaise: rupees(2120), countedPaise: rupees(2110), differencePaise: -1000, note: 'Coins' },
    });
  });

  it('leaves the books with the figures worked out by hand', async () => {
    const b = await balances();
    expect([b['1010'], b['1020'], b['1030'] ?? 0]).toEqual([rupees(2110), rupees(43469), 0]);
    expect([b['1100'], b['2100'], b['1200']]).toEqual([rupees(1000), rupees(-3860), rupees(5600)]);
    expect([b['2310'], b['2320'], b['1310'], b['1320']]).toEqual([rupees(-142.5), rupees(-142.5), rupees(198), rupees(198)]);
    expect([b['3100'], b['3150'], b['5400']]).toEqual([rupees(-50500), rupees(500), rupees(10)]);
    expect([b['4100'], b['4200'], b['5100']]).toEqual([rupees(-2050), rupees(250), rupees(1400)]);
    expect((await get(`/reports/profit-loss?from=${DAY}&to=${DAY}`)).netProfitPaise).toBe(rupees(-1570));
    expect(await get(`/reports/balance-sheet?asOf=${DAY}`)).toMatchObject({ isBalanced: true, totalAssetsPaise: rupees(52575) });
    const book: MoneyBook = await get(`/commerce/books/money?from=${DAY}&to=${DAY}`);
    expect([book.cash.endPaise, book.bank.endPaise]).toEqual([rupees(2110), rupees(43469)]);
    expect(book.entries.find((e) => e.type === 'DAY_END')).toMatchObject({ title: 'Cash short at day end', cashPaise: -1000, canCancel: false });
  });

  it('gives reports in plain words with the same figures', async () => {
    const lines = (all: Array<{ label: string; paise: number }>) => Object.fromEntries(all.map((l) => [l.label, l.paise / 100]));
    expect(lines(profitLines(await get(`/reports/profit-loss?from=${DAY}&to=${DAY}`)))).toEqual({
      'Sales before GST': 2050, 'Goods returned': -250, 'Cost of goods sold': -1400, 'Profit on goods': 400,
      Electricity: -1200, Transport: -200, 'Tea and Snacks': -60, Repairs: -500, 'Cash Short and Extra': -10, Loss: -1570,
    });
    const { has, from } = balanceLines(await get(`/reports/balance-sheet?asOf=${DAY}`));
    expect(lines(has)).toEqual({
      Cash: 2110, Bank: 43469, 'Customers owe': 1000, 'Stock at cost': 5600, 'GST paid on purchases': 396, Total: 52575,
    });
    expect(lines(from)).toEqual({
      'Owed to suppliers': 3860, 'GST on sales': 285, "Owner's money put in": 50500, 'Taken by the owner': -500, 'Loss so far': -1570, Total: 52575,
    });

    const customers: DueReport = await get(`/commerce/books/dues?who=CUSTOMERS&asOf=${DAY}`);
    // The payment went against the oldest money first, so ₹500 of it is since 1 April and ₹500 is new.
    expect(customers).toMatchObject({
      totalPaise: rupees(1000), aheadPaise: 0, ages: { '0-30': rupees(500), '31-60': rupees(500), '61-90': 0, '90+': 0 },
      parties: [{ name: 'Ramesh', duePaise: rupees(1000), oldestDays: 49 }],
    });
    const suppliers: DueReport = await get(`/commerce/books/dues?who=SUPPLIERS&asOf=${DAY}`);
    expect([suppliers.totalPaise, suppliers.parties.map((p) => [p.name, p.duePaise])]).toEqual([
      rupees(3860), [['Sharma Traders', rupees(3360)], ['Verma Repairs', rupees(500)]],
    ]);
    const stock: StockReport = await get('/commerce/books/stock');
    expect([stock.totalPaise, stock.items.map((i) => [i.name, Number(i.quantity), i.valuePaise])]).toEqual([
      rupees(5600), [['Hammer', 16, rupees(3200)], ['Paint', 4, rupees(1600)], ['Rope', 80, rupees(800)]],
    ]);
  });

  it("tells the same story in the customer's history", async () => {
    const lines: Array<Record<string, unknown>> = await get(`/commerce/customers/${ramesh}/history`);
    expect(lines.map((l) => [l.type, l.balancePaise, l.account])).toEqual([
      ['PAYMENT', rupees(1000), 'Bank'],
      ['BILL', rupees(2000), null],
      ['OPENING', rupees(1500), null],
    ]);
  });

  it('splits GST by rate and by HSN', async () => {
    const gst: GstSummary = await get(`/commerce/books/gst?from=${DAY}&to=${DAY}`);
    const row = (a: GstAmounts) => [a.taxablePaise / 100, a.cgstPaise / 100, a.sgstPaise / 100, a.igstPaise / 100];
    expect(gstRates(gst.sales.byRate).map((r) => [r.ratePercent, ...row(r)])).toEqual([[18, 1500, 135, 135, 0], [5, 300, 7.5, 7.5, 0]]);
    expect(gstRates(gst.purchases.byRate).map((r) => [r.ratePercent, ...row(r)])).toEqual([[18, 2200, 198, 198, 0], [0, 1760, 0, 0, 0]]);
    expect(gst.sales.byHsn.map((r) => [r.hsn, r.name, r.unitCode, Number(r.quantity), ...row(r)])).toEqual([
      ['3209', 'Paint', 'PCS', 1, 500, 45, 45, 0], ['5607', 'Rope', 'MTR', 20, 300, 7.5, 7.5, 0], ['8205', 'Hammer', 'PCS', 4, 1000, 90, 90, 0],
    ]);
    expect(gst.purchases.byHsn[0]).toMatchObject({ hsn: '8205', taxablePaise: rupees(2000) });
    expect([gstOf(gst.sales.total), gstOf(gst.purchases.total), gst.differencePaise]).toEqual([rupees(285), rupees(396), rupees(-111)]);
  });

  it('puts the same figures in one Excel file for the CA', async () => {
    const res = await call('get', `/commerce/books/books.xlsx?from=${DAY}&to=${DAY}`).buffer(true).parse((r, done) => {
      const parts: Buffer[] = [];
      r.on('data', (part: Buffer) => parts.push(part));
      r.on('end', () => done(null, Buffer.concat(parts)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="Sample-.*-books-2026-05-20-to-2026-05-20\.xlsx"$/);
    if (process.env['KEEP_WORKBOOK']) writeFileSync(process.env['KEEP_WORKBOOK'], res.body as Buffer);
    const file = Object.fromEntries((await readExcelFile(res.body as Buffer)).map((s) => [s.sheet, s.data]));
    expect(Object.keys(file)).toEqual([
      'Summary', 'GST sales', 'GST purchases', 'GST by rate', 'GST by HSN', 'Trial balance', 'Profit and loss',
      'Balance sheet', 'Dues', 'Expenses', 'Cash and bank', 'Stock',
    ]);
    const totals = (sheet: string) => file[sheet]!.filter((r) => r[0] === 'Total').map((r) => r.filter((v) => typeof v === 'number'));
    expect(totals('GST sales')).toEqual([[1800, 142.5, 142.5, 0, 2085]]);
    expect(totals('GST purchases')).toEqual([[3960, 198, 198, 0, 4356]]);
    expect(totals('GST by rate')).toEqual([[1800, 142.5, 142.5, 0], [3960, 198, 198, 0]]);
    expect(totals('GST by HSN')).toEqual([[1800, 142.5, 142.5, 0], [3960, 198, 198, 0]]);
    expect(totals('Balance sheet')).toEqual([[52575], [52575]]);
    expect(totals('Dues')).toEqual([[1000, 500, 500, 0, 0], [3860, 3860, 0, 0, 0]]);
    expect(totals('Expenses')).toEqual([[36, 1996]]);
    expect(totals('Cash and bank')).toEqual([[2110, 43469]]);
    expect(totals('Stock')).toEqual([[5600]]);
    const [debit, credit] = totals('Trial balance')[0]!;
    expect(debit).toBe(credit);
    expect(file['Profit and loss']!.at(-1)).toEqual(['Loss', -1570]);
    expect(file['GST sales']![2]![0]).toEqual(new Date(`${DAY}T00:00:00Z`));
    // Each total is also a formula. One that starts with "=" would make Excel offer to repair the file.
    const sheet2 = strFromU8(unzipSync(new Uint8Array(res.body as Buffer))['xl/worksheets/sheet2.xml']!);
    expect(sheet2).toContain('<f>SUM(F3:F6)</f><v>1800</v>');
    expect(JSON.stringify(file)).not.toMatch(/undefined|NaN|\[object/);
  });

  it('starts the next day with what was counted', async () => {
    const next = await dayEnd(NEXT);
    expect(next.status).toBe('OPEN');
    expect(next.figures.cash).toMatchObject({ start: rupees(2110), end: rupees(2110) });
  });

  it('accepts a late entry, shows what changed, and closes again with the right difference', async () => {
    // The missing ₹10 was tea nobody wrote down.
    const { types } = await get('/commerce/books/expense-types');
    const tea = types.find((t: { name: string }) => t.name === 'Tea and Snacks').id;
    await made('books/expenses', { typeId: tea, date: DAY, amountPaise: 1000, mode: 'CASH', note: 'Late' });
    const changed = await dayEnd();
    expect(changed.status).toBe('CHANGED');
    expect(changed.changes).toEqual([
      { label: 'Cash: expenses', was: rupees(-60), now: rupees(-70), isMoney: true },
      { label: 'Cash: at the end', was: rupees(2120), now: rupees(2110), isMoney: true },
    ]);
    expect(changed.saved).toMatchObject({ version: 1, differencePaise: -1000 });

    const exact = await close(2110, 2110);
    expect(exact.body.data).toMatchObject({ status: 'DONE', saved: { version: 2, differencePaise: 0 } });
    const b = await balances();
    expect([b['1010'], b['5400'] ?? 0]).toEqual([rupees(2110), 0]);
  });

  it('records extra cash too, and lists the days', async () => {
    const extra = await close(2115, 2110, { confirmDifference: true });
    expect(extra.body.data.saved).toMatchObject({ version: 3, differencePaise: 500 });
    expect((await balances())['5400']).toBe(-500);
    expect((await dayEnd(NEXT)).figures.cash.start).toBe(rupees(2115));

    const { days } = (await get(`/commerce/books/day-ends?from=2026-05-01&to=${NEXT}`)) as { days: DayEndSummary[] };
    expect(days).toEqual([
      { date: NEXT, status: 'OPEN', billCount: 0, billsPaise: 0, expectedPaise: rupees(2115), countedPaise: null, differencePaise: null },
      { date: DAY, status: 'DONE', billCount: 3, billsPaise: rupees(2380), expectedPaise: rupees(2110), countedPaise: rupees(2115), differencePaise: 500 },
    ]);
  });

  it('records the difference once when a day is closed twice at the same moment, and refuses a day to come', async () => {
    const body = { date: NEXT, countedPaise: rupees(2100), expectedPaise: rupees(2115), confirmDifference: true };
    const [a, b] = await Promise.all([send('books/day-end', body), send('books/day-end', body)]);
    // The second sees the same expected cash, because the count itself never changes it.
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await balances(NEXT))['1010']).toBe(rupees(2100));
    expect((await send('books/day-end', { ...body, date: '2099-01-01' })).status).toBe(400);
    expect((await send('books/day-end', { ...body, countedPaise: -1 })).status).toBe(400);
  });

  it('keeps every report in step with the books through an untidy day', async () => {
    // Odd paise, a customer in another state with a GST number, money paid ahead, and goods sent back.
    const anil = (await made('customers', { displayName: 'Anil', gstin: '29DDDDD0000D1Z5' })).id;
    const sale = (name: string, quantity: string, price: number, extra: object) =>
      made('sales', { saleDate: NEXT, lines: [{ variantId: item[name], quantity, unitPricePaise: price, priceIncludesTax: true }], ...extra });
    const sold = await sale('Paint', '1', 33333, { customerId: anil, tenders: [{ tenderType: 'CREDIT', amountPaise: 33333 }] });
    await sale('Rope', '7.5', 1577, { tenders: [{ tenderType: 'CASH', amountPaise: 11828 }] });
    await sale('Hammer', '3', 9999, { tenders: [{ tenderType: 'UPI', amountPaise: 29997 }] });
    await made('payments/received', { customerId: anil, mode: 'UPI', amountPaise: 50000, date: NEXT });
    const bill = await get(`/commerce/sales/${sold.id}`);
    await made(`sales/${sold.id}/returns`, {
      returnDate: NEXT, reason: 'Wrong colour', refundMode: 'CASH', lines: [{ saleLineId: bill.lines[0].id, quantity: '1', disposition: 'RESTOCK' }],
    });
    const bought = await made('purchases', {
      supplierId: sharma, supplierInvoiceNumber: 'ST-78', billDate: NEXT,
      lines: [
        { variantId: item['Hammer'], quantity: '3', pricePaise: 20333 },
        { variantId: item['Rope'], quantity: '11.25', pricePaise: 977 },
      ],
    });
    const billId = bought.id ?? bought.bill.id;
    const { lines: billLines } = await get(`/commerce/purchases/${billId}`);
    await made(`purchases/${billId}/returns`, { returnDate: NEXT, reason: 'Broken', lines: [{ lineId: billLines[0].id, quantity: '1' }] });

    for (const [from, to] of [[DAY, DAY], [NEXT, NEXT], [DAY, NEXT]] as const) {
      const gst: GstSummary = await get(`/commerce/books/gst?from=${from}&to=${to}`);
      for (const [type, side] of [['SALES', gst.sales], ['PURCHASE', gst.purchases]] as const) {
        const register = await get(`/reports/gst-register?type=${type}&from=${from}&to=${to}`);
        const sum = (rows: GstAmounts[], key: keyof GstAmounts) => rows.reduce((n, r) => n + r[key], 0);
        for (const key of ['cgstPaise', 'sgstPaise', 'igstPaise'] as const) {
          expect([sum(side.byRate, key), sum(side.byHsn, key), side.total[key]], `${type} ${key}`).toEqual(Array(3).fill(register.ledger[key]));
        }
        expect([sum(side.byRate, 'taxablePaise'), sum(side.byHsn, 'taxablePaise')]).toEqual(Array(2).fill(register.totals.taxablePaise));
        // Nothing is left unexplained but the round-off of a supplier's bill, which has no tax.
        for (const r of side.byRate.filter((x) => x.ratePercent === null)) {
          expect(gstOf(r)).toBe(0);
          expect(Math.abs(r.taxablePaise)).toBeLessThan(100);
        }
      }
    }
    const gst: GstSummary = await get(`/commerce/books/gst?from=${NEXT}&to=${NEXT}`);
    // Sold to and taken back from Anil in one day, so nothing of it is left.
    expect(gst.sales.byRate.some((r) => r.registered)).toBe(false);

    for (const day of [DAY, NEXT]) {
      const b = await balances(day);
      const customers: DueReport = await get(`/commerce/books/dues?who=CUSTOMERS&asOf=${day}`);
      const suppliers: DueReport = await get(`/commerce/books/dues?who=SUPPLIERS&asOf=${day}`);
      expect(customers.totalPaise - customers.aheadPaise).toBe(b['1100']! + (b['2200'] ?? 0));
      expect(suppliers.totalPaise - suppliers.aheadPaise).toBe(-b['2100']!);
      const { has, from } = balanceLines(await get(`/reports/balance-sheet?asOf=${day}`));
      expect(has.at(-1)!.paise).toBe(from.at(-1)!.paise);
    }
    expect((await get('/commerce/books/stock')).totalPaise).toBe((await balances(NEXT))['1200']);
    const now: DueReport = await get(`/commerce/books/dues?who=CUSTOMERS&asOf=${NEXT}`);
    expect(now.ahead).toMatchObject([{ name: 'Anil' }]);
    // Yesterday's figures are still yesterday's.
    expect((await get(`/commerce/books/dues?who=CUSTOMERS&asOf=${DAY}`)).totalPaise).toBe(rupees(1000));
  });
});
