import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dayBefore, type DayEnd, type TodayFigures } from '@vyavora/contracts';
import { DatabaseService, type DbTransaction } from '../../src/database/database.service';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const yesterday = dayBefore(today);

/** The Today screen: what came in, and what waits for the owner. */
describe('Today', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let customerId: string;

  const post = async (url: string, body: object, status = 201) => {
    const res = await call('post', url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body.data;
  };
  const addItem = async (extra: object = {}) =>
    post('/commerce/products', { name: `Item ${short()}`, taxRatePercent: '0', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 10000, priceIncludesTax: true, ...extra }] });
  const sell = (saleDate: string, variantId: string, extra: object = {}) =>
    post('/commerce/sales', { saleDate, lines: [{ variantId, quantity: '1.000000' }], ...extra });
  const home = async (as = call): Promise<TodayFigures> => (await as('get', '/commerce/dashboard').expect(200)).body.data;
  const dayEnd = async (date: string): Promise<DayEnd> => (await call('get', `/commerce/books/day-end?date=${date}`).expect(200)).body.data;
  const close = async (date: string) => {
    const { end } = (await dayEnd(date)).figures.cash;
    await post('/commerce/books/day-end', { date, countedPaise: end, expectedPaise: end }, 200);
  };

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('today-owner');
    shop = await api.createShop(owner, `Today ${short()}`);
    call = api.as(owner, shop.id);
    customerId = (await post('/commerce/customers', { displayName: 'Ramesh', creditLimitPaise: 10000000 })).id;
  });
  afterAll(async () => {
    await api.app.close();
  });

  it('starts at zero with nothing waiting', async () => {
    expect(await home()).toMatchObject({ moneyIn: { totalPaise: 0, cashPaise: 0, bankPaise: 0 }, dayToClose: null, kpis: { runningLowCount: 0 } });
  });

  it('counts an old due paid today as money in, and agrees with Day end', async () => {
    const variantId = (await addItem()).variants[0].id;
    // Rs 100 owed since yesterday.
    await sell(yesterday, variantId, { customerId, tenders: [{ tenderType: 'CREDIT', amountPaise: 10000 }] });
    await sell(today, variantId);
    await sell(today, variantId, { customerId, tenders: [{ tenderType: 'UPI', amountPaise: 6000 }, { tenderType: 'CREDIT', amountPaise: 4000 }] });
    const receive = (code: string, amountPaise: number) =>
      post('/accounting/subledger/receipts', { customerId, cashBankAccountId: shop.accounts[code], receiptDate: today, amountPaise, allocationStrategy: 'OLDEST_FIRST' });
    await receive('1010', 7000);
    await receive('1020', 3000);
    // Money going out does not make less come in.
    await post('/commerce/books/money/moves', { kind: 'OWNER_TOOK', place: 'CASH', date: today, amountPaise: 5000 });

    const { today: sold, moneyIn } = await home();
    expect(sold).toMatchObject({ billCount: 2, totalPaise: 20000, creditPaise: 4000 });
    expect(moneyIn).toEqual({ totalPaise: 26000, cashPaise: 17000, bankPaise: 9000 });
    const { cash, bank } = (await dayEnd(today)).figures;
    expect([cash.sales + cash.received, bank.sales + bank.received]).toEqual([moneyIn!.cashPaise, moneyIn!.bankPaise]);
  });

  it('asks for the last day to be closed, and again when it changes afterwards', async () => {
    expect((await home()).dayToClose).toEqual({ date: yesterday, status: 'OPEN' });
    await close(yesterday);
    expect((await home()).dayToClose).toBeNull();
    await sell(yesterday, (await addItem()).variants[0].id);
    expect((await home()).dayToClose).toEqual({ date: yesterday, status: 'CHANGED' });
    await close(yesterday);
    // An older day nobody closed is not brought up once the last one is.
    await sell(dayBefore(yesterday), (await addItem()).variants[0].id);
    expect((await home()).dayToClose).toEqual({ date: yesterday, status: 'CHANGED' });
    await close(yesterday);
    expect((await home()).dayToClose).toBeNull();
  });

  it('says an item is running low only when its owner set a limit', async () => {
    const low = async () => (await home()).kpis.runningLowCount;
    const change = (id: string, body: object) => call('patch', `/commerce/products/${id}`).send(body).expect(200);
    // The items above have no stock and no limit.
    expect(await low()).toBe(0);

    const watched = await addItem({ lowStockQty: '3' });
    expect(watched.variants[0].lowStockQty).toBe('3.000000');
    expect(await low()).toBe(1);
    await change(watched.id, { lowStockQty: null });
    expect(await low()).toBe(0);
    const name = `Stocked ${short()}`;
    await post('/commerce/products/import', {
      asOfDate: '2026-04-01', costIncludesTax: true,
      rows: [{ name, taxRatePercent: '0', unitCode: 'PCS', costPaise: 5000, openingQty: '4.000000', sellingPricePaise: 9000 }],
    });
    const stocked = (await call('get', '/commerce/products').expect(200)).body.data.products.find((p: { name: string }) => p.name === name);
    await change(stocked.id, { lowStockQty: '3' });
    expect(await low()).toBe(0);
    await sell(today, stocked.variants[0].id);
    expect(await low()).toBe(1);
    await change(stocked.id, { status: 'ARCHIVED' });
    expect(await low()).toBe(0);
    await call('patch', `/commerce/products/${watched.id}`).send({ lowStockQty: '-1' }).expect(400);
  });

  it('keeps money from someone who may not see it', async () => {
    const helper = await api.addMember(owner, shop, 'today-cashier', shop.roleIds['CASHIER']!);
    const seen = await home(api.as(helper, shop.id));
    expect(seen.moneyIn).toBeNull();
    expect(seen.dayToClose).toBeNull();
    expect(seen.kpis.receivablesPaise).toBeNull();
  });
});

describe('A lost database connection', () => {
  it('fails that request only', async () => {
    const db = new DatabaseService();
    const pid = async (tx: DbTransaction) => Number((await tx.execute(sql`SELECT pg_backend_pid() AS pid`)).rows[0]!['pid']);
    // Two at once, so two connections wait in the pool afterwards.
    const [a, b] = await db.withSystemTx((one) => db.withSystemTx(async (two) => [await pid(one), await pid(two)] as const));
    expect(a).not.toBe(b);
    const ended = await db.queryRaw(sql`SELECT pg_terminate_backend(pid) AS ok FROM unnest(ARRAY[${a}::int, ${b}::int]) AS pid WHERE pid <> pg_backend_pid()`);
    expect(ended.rows).toEqual([{ ok: true }]);
    await new Promise((done) => setTimeout(done, 200));
    expect(await db.ping()).toBe(true);
    // And one lost in the middle of its work.
    await expect(db.withSystemTx((tx) => tx.execute(sql`SELECT pg_terminate_backend(pg_backend_pid())`))).rejects.toThrow();
    expect(await db.ping()).toBe(true);
    await db.onModuleDestroy();
  });
});
