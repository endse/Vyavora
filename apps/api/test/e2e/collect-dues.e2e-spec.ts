import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CollectList, ContactSettings, Statement } from '@vyavora/contracts';
import { AgentToolsService } from '../../src/modules/agent/tools.service';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
const TODAY = day(0);

describe('Collecting dues', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let variantId: string;

  const send = async (method: 'post' | 'put' | 'patch', url: string, body: object, as = call) => {
    const res = await as(method, url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const read = async (url: string, as = call) => (await as('get', url).expect(200)).body.data;
  const customer = (displayName: string, more: object = {}, as = call) =>
    send('post', '/commerce/customers', { displayName, creditLimitPaise: 100_000_000, ...more }, as);
  const credit = (customerId: string, paise: number, more: object = {}) =>
    send('post', '/commerce/sales', {
      saleDate: TODAY, customerId, lines: [{ variantId, quantity: `${paise / 100}.000000` }],
      tenders: [{ tenderType: 'CREDIT', amountPaise: paise }], ...more,
    });
  const collect = (): Promise<CollectList> => read('/commerce/books/collect');
  const rowOf = async (customerId: string) => (await collect()).rows.find((r) => r.customerId === customerId);
  const settings = (more: object = {}) => ({
    remindersOn: false, channelOrder: ['WHATSAPP', 'SMS', 'EMAIL'], language: 'EN', allowed: { WHATSAPP: false, SMS: false, EMAIL: false }, ...more,
  });

  beforeAll(async () => {
    process.env['AGENT_POSTING_ENABLED'] = 'true';
    api = await startApi();
    owner = await api.register('dues-owner');
    shop = await api.createShop(owner, `Dues ${short()}`);
    call = api.as(owner, shop.id);
    // One rupee each, so a quantity is an amount.
    variantId = (await send('post', '/commerce/products', {
      name: 'Rupee item', taxRatePercent: '0', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 100 }],
    })).variants[0].id;
    const supplierId = (await send('post', '/commerce/suppliers', { displayName: 'Stock' })).id;
    await send('post', '/commerce/purchases', {
      supplierId, supplierInvoiceNumber: 'S-1', billDate: '2026-04-02', lines: [{ variantId, quantity: '900000.000000', pricePaise: 10 }],
    });
  });
  afterAll(async () => {
    await api.app.close();
  });

  describe('who is who', () => {
    it('keeps two people with one name apart, by number and in what they owe', async () => {
      const [one, two] = [await customer('Ramesh Kumar', { phone: '98765 00001' }), await customer('Ramesh Kumar')];
      expect(two.customerNumber).toBe(one.customerNumber + 1);
      expect(two.id).not.toBe(one.id);
      expect(one.phone).toBe('+919876500001');
      await credit(one.id, 50000);
      expect((await rowOf(one.id))?.duePaise).toBe(50000);
      expect(await rowOf(two.id)).toBeUndefined();

      const alike = await read('/commerce/customers/similar?name=kumar%20ramesh');
      expect(alike.customers.map((c: { id: string }) => c.id)).toEqual([one.id, two.id]);
      expect((await read('/commerce/customers/similar?name=Zubeda')).customers).toEqual([]);

      const found = await api.app.get(AgentToolsService).run(ctx(), 'search_customers', { query: 'Ramesh Kumar' });
      expect(found.summary).toContain('Which one do you mean?');
      expect(new Set(found.refs.map((r) => r.label)).size).toBe(2);
      const number = `c-${String(two.customerNumber).padStart(4, '0')}`;
      expect((await api.app.get(AgentToolsService).run(ctx(), 'search_customers', { query: number })).refs.map((r) => r.id)).toEqual([two.id]);
    });

    it('gives the same typed phone in two shops two identities, and calls neither verified', async () => {
      const other = await api.createShop(owner, `Other ${short()}`);
      const phone = `9${String(crypto.randomInt(1e9)).padStart(9, '0')}`;
      const here = await customer('Sita', { phone });
      const there = await customer('Sita', { phone }, api.as(owner, other.id));
      expect(here.customerAccountId).not.toBe(there.customerAccountId);
      const { rows } = await api.db.withSystemTx((tx) =>
        tx.execute(sql`SELECT verified_phone FROM customer_accounts WHERE id IN (${here.customerAccountId}, ${there.customerAccountId})`),
      );
      expect(rows).toEqual([{ verified_phone: null }, { verified_phone: null }]);

      // The same number typed another way is still the same number.
      await call('post', '/commerce/customers').send({ displayName: 'Again', phone: `0${phone}` }).expect(409);
      expect((await read(`/commerce/customers/lookup?phone=${encodeURIComponent(`+91 ${phone}`)}`)).id ?? here.id).toBe(here.id);
      const second = await customer('Second');
      await call('patch', `/commerce/customers/${second.id}`).send({ phone }).expect(409);
    });

    it('never gives one number twice, even when several are added at once', async () => {
      const added = await Promise.all(Array.from({ length: 8 }, (_, i) => customer(`Together ${i}`)));
      expect(new Set(added.map((c) => c.customerNumber)).size).toBe(8);
    });
  });

  describe('when money is due', () => {
    it('fills the date from the customer’s usual days, unless the bill says another', async () => {
      const { id } = await customer('Terms', { creditTermsDays: 10 });
      const usual = await credit(id, 10000);
      const own = await credit(id, 10000, { dueDate: day(3) });
      expect((await read(`/commerce/sales/${usual.id}`)).dueDate).toBe(day(10));
      expect((await read(`/commerce/sales/${own.id}`)).dueDate).toBe(day(3));
      const paid = await send('post', '/commerce/sales', { saleDate: TODAY, customerId: id, lines: [{ variantId, quantity: '1.000000' }] });
      expect((await read(`/commerce/sales/${paid.id}`)).dueDate).toBeNull();
      expect(await rowOf(id)).toMatchObject({ group: 'LATER', nextDate: day(3), latePaise: 0, duePaise: 20000 });
    });

    it('sorts customers into late, today, promised and later, and Today counts the first two', async () => {
      const before = (await collect()).toCollectCount;
      const [late, today, promised, later] = [await customer('L'), await customer('T'), await customer('P'), await customer('Z')];
      await credit(late.id, 30000, { saleDate: day(-20), dueDate: day(-5) });
      await credit(late.id, 10000, { dueDate: day(5) });
      await credit(today.id, 10000, { dueDate: TODAY });
      await credit(promised.id, 10000, { saleDate: day(-20), dueDate: day(-9) });
      await send('put', `/commerce/customers/${promised.id}/promise`, { promisedOn: day(4), note: 'After salary' });
      await credit(later.id, 10000, { dueDate: day(7) });

      expect(await rowOf(late.id)).toMatchObject({ group: 'LATE', latePaise: 30000, duePaise: 40000, daysLate: 5, nextDate: day(5) });
      expect(await rowOf(today.id)).toMatchObject({ group: 'TODAY' });
      expect(await rowOf(promised.id)).toMatchObject({ group: 'PROMISED', promise: { promisedOn: day(4), amountPaise: 10000, note: 'After salary', state: 'WAITING' } });
      expect(await rowOf(later.id)).toMatchObject({ group: 'LATER' });
      const list = await collect();
      expect(list.toCollectCount).toBe(before + 2);
      expect((await read('/commerce/dashboard')).kpis.toCollectCount).toBe(list.toCollectCount);
      expect(list.totalPaise).toBe((await read('/commerce/books/dues?who=CUSTOMERS')).totalPaise);
    });

    it('says a promise was missed, kept or taken away, and refuses one that makes no sense', async () => {
      const { id } = await customer('Promise');
      const promise = `/commerce/customers/${id}/promise`;
      await call('put', promise).send({ promisedOn: day(2) }).expect(400);
      await credit(id, 50000, { dueDate: day(20) });
      await call('put', promise).send({ promisedOn: day(-1) }).expect(400);
      await call('put', promise).send({ promisedOn: day(2), amountPaise: 50001 }).expect(400);

      await api.db.withTenant(shop.id, (tx) => tx.execute(sql`
        INSERT INTO customer_promises (business_id, customer_id, promised_on, amount_paise, created_by_actor_id)
        VALUES (${shop.id}, ${id}, ${day(-1)}, 20000, ${owner.id})`));
      expect(await rowOf(id)).toMatchObject({ group: 'LATE', promise: { state: 'MISSED' } });

      await send('put', promise, { promisedOn: day(2), amountPaise: 20000 });
      const paid = await send('post', '/commerce/payments/received', { customerId: id, mode: 'CASH', amountPaise: 15000, date: TODAY });
      expect((await read(promise)).promise.state).toBe('WAITING');
      await send('post', '/commerce/payments/received', { customerId: id, mode: 'CASH', amountPaise: 5000, date: TODAY });
      expect((await read(promise)).promise.state).toBe('KEPT');
      expect(await rowOf(id)).toMatchObject({ group: 'LATER', duePaise: 30000 });

      // A payment that turns out to be a mistake no longer keeps the promise.
      const history = await read(`/commerce/customers/${id}/history`);
      const mistake = history.find((e: { type: string; amountPaise: number }) => e.type === 'PAYMENT' && e.amountPaise === 15000);
      const [entry] = await read(`/accounting/documents/payment/${mistake.id}/entries`);
      await send('post', `/commerce/books/entries/${entry.id}/cancel`, { reason: 'Typed twice' });
      expect(paid).toBeTruthy();
      expect((await read(promise)).promise.state).toBe('WAITING');

      await send('put', promise, { promisedOn: null });
      expect((await read(promise)).promise).toBeNull();
    });
  });

  describe('statement', () => {
    const statement = (who: string, id: string, from = '2026-04-01', to = TODAY): Promise<Statement> =>
      read(`/commerce/${who}/${id}/statement?from=${from}&to=${to}`);
    const checkSums = (s: Statement) => {
      let balance = s.openingPaise;
      for (const l of s.lines) {
        balance += l.addedPaise - l.takenPaise;
        expect(l.balancePaise).toBe(balance);
        expect(Math.min(l.addedPaise, l.takenPaise)).toBeGreaterThanOrEqual(0);
      }
      expect(s.closingPaise).toBe(balance);
    };

    it('ends a customer’s statement on what their page and the dues report say', async () => {
      const { id, customerNumber } = await customer('Statement', { phone: '9876500077' });
      await send('post', '/commerce/books/opening', { kind: 'CUSTOMER', partyId: id, amountPaise: 7000, asOf: '2026-04-01' });
      await credit(id, 40000, { saleDate: day(-10) });
      const part = await send('post', '/commerce/sales', {
        saleDate: day(-5), customerId: id, lines: [{ variantId, quantity: '300.000000' }],
        tenders: [{ tenderType: 'CASH', amountPaise: 10000 }, { tenderType: 'CREDIT', amountPaise: 20000 }],
      });
      const line = (await read(`/commerce/sales/${part.id}`)).lines[0].id;
      await send('post', `/commerce/sales/${part.id}/returns`, {
        returnDate: day(-4), reason: 'Too many', refundMode: 'CASH', lines: [{ saleLineId: line, quantity: '250.000000', disposition: 'RESTOCK' }],
      });
      await send('post', '/commerce/payments/received', { customerId: id, mode: 'UPI', amountPaise: 12345, date: day(-3) });

      const whole = await statement('customers', id);
      checkSums(whole);
      expect(whole).toMatchObject({ who: 'CUSTOMER', customerNumber, openingPaise: 0 });
      const due = (await read(`/commerce/customers/${id}`)).customer.outstandingPaise;
      expect(due).toBeGreaterThan(0);
      expect(whole.closingPaise).toBe(due);
      expect((await read('/commerce/books/dues?who=CUSTOMERS')).parties.find((p: { partyId: string }) => p.partyId === id).duePaise).toBe(due);

      // Two halves meet in the middle.
      const [first, second] = [await statement('customers', id, '2026-04-01', day(-5)), await statement('customers', id, day(-4), TODAY)];
      checkSums(second);
      expect(second.openingPaise).toBe(first.closingPaise);
      expect(second.closingPaise).toBe(due);
      expect(first.lines.length + second.lines.length).toBe(whole.lines.length);
      await call('get', `/commerce/customers/${id}/statement?from=${TODAY}&to=${day(-1)}`).expect(400);
    });

    it('does the same for a supplier, through payments, returns and a cancelled payment', async () => {
      const { id } = await send('post', '/commerce/suppliers', { displayName: 'Mills' });
      await send('post', '/commerce/books/opening', { kind: 'SUPPLIER', partyId: id, amountPaise: 9000, asOf: '2026-04-01' });
      const bill = await send('post', '/commerce/purchases', {
        supplierId: id, supplierInvoiceNumber: 'M-1', billDate: day(-10), lines: [{ variantId, quantity: '1000.000000', pricePaise: 50 }],
      });
      await send('post', `/commerce/purchases/${bill.id}/returns`, { returnDate: day(-8), reason: 'Broken', lines: [{ lineId: bill.lines[0].id, quantity: '100.000000' }] });
      for (const amountPaise of [11000, 6000]) await send('post', '/commerce/payments/made', { supplierId: id, mode: 'CASH', amountPaise, date: day(-6) });
      const payment = (await read(`/commerce/suppliers/${id}`)).payments.find((p: { totalPaise?: number; amountPaise?: number }) => (p.totalPaise ?? p.amountPaise) === 6000);
      const [entry] = await read(`/accounting/documents/payment/${payment.id}/entries`);
      await send('post', `/commerce/books/entries/${entry.id}/cancel`, { reason: 'Wrong supplier' });

      const s = await statement('suppliers', id);
      checkSums(s);
      expect(s.customerNumber).toBeNull();
      expect(s.closingPaise).toBe((await read(`/commerce/suppliers/${id}`)).supplier.outstandingPaise);
      expect(s.closingPaise).toBe(9000 + 50000 - 5000 - 11000);
    });

    it('makes a PDF, on either paper size', async () => {
      const { id } = await customer('राम प्रसाद');
      await credit(id, 10000);
      for (const paper of ['A4', 'A5']) {
        const res = await call('get', `/commerce/customers/${id}/statement.pdf?from=2026-04-01&to=${TODAY}&paper=${paper}`).buffer().expect(200);
        expect(res.headers['content-type']).toContain('application/pdf');
        expect(res.headers['content-disposition']).toMatch(/Statement-C-\d+-\d{4}-\d\d-\d\d\.pdf/);
        expect(Buffer.from(res.body).subarray(0, 4).toString()).toBe('%PDF');
      }
    });
  });

  describe('how to reach them', () => {
    it('keeps reminders off until the customer agrees, and asks again when the number changes', async () => {
      const { id } = await customer('Contact', { phone: '9876500088' });
      const url = `/commerce/customers/${id}/contact-settings`;
      const first: ContactSettings = await read(url);
      expect(first).toMatchObject({ remindersOn: false, language: 'EN' });
      expect(first.channels.every((c) => !c.allowed && c.changedAt === null)).toBe(true);

      await call('put', url).send(settings({ remindersOn: true })).expect(400);
      const whatsapp = { WHATSAPP: true, SMS: false, EMAIL: false };
      await call('put', url).send(settings({ allowed: whatsapp })).expect(400);
      await call('put', url).send(settings({ allowed: { WHATSAPP: false, SMS: false, EMAIL: true }, how: 'IN_PERSON' })).expect(400);

      const on: ContactSettings = await send('put', url, settings({ remindersOn: true, allowed: whatsapp, how: 'ON_PHONE', language: 'HI', channelOrder: ['SMS', 'WHATSAPP', 'EMAIL'] }));
      expect(on).toMatchObject({ remindersOn: true, language: 'HI' });
      expect(on.channels.map((c) => c.channel)).toEqual(['SMS', 'WHATSAPP', 'EMAIL']);
      expect(on.channels[1]).toMatchObject({ allowed: true, how: 'ON_PHONE', contact: '+919876500088' });

      await send('patch', `/commerce/customers/${id}`, { phone: '9876500089' });
      const moved: ContactSettings = await read(url);
      expect(moved.remindersOn).toBe(false);
      expect(moved.channels[1]).toMatchObject({ allowed: false, askAgain: true });

      await send('put', url, settings({ remindersOn: true, allowed: whatsapp, how: 'IN_WRITING' }));
      await call('put', url).send(settings({ remindersOn: true })).expect(400);
      expect(await send('put', url, settings())).toMatchObject({ remindersOn: false });
      const { rows } = await api.db.withTenant(shop.id, (tx) =>
        tx.execute(sql`SELECT given FROM customer_consents WHERE customer_id = ${id} ORDER BY seq`),
      );
      expect(rows.map((r) => r['given'])).toEqual([true, true, false]);
    });
  });

  describe('who may see it', () => {
    it('keeps a cashier and another shop out', async () => {
      const { id } = await customer('Private');
      const cashier = api.as(await api.addMember(owner, shop, 'dues-cashier', shop.roleIds['CASHIER']!), shop.id);
      await cashier('get', '/commerce/books/collect').expect(403);
      await cashier('get', `/commerce/customers/${id}/statement?from=${TODAY}&to=${TODAY}`).expect(403);
      await cashier('put', `/commerce/customers/${id}/promise`).send({ promisedOn: null }).expect(403);
      expect((await cashier('get', '/commerce/dashboard').expect(200)).body.data.kpis.toCollectCount).toBeNull();

      const stranger = await api.register('dues-stranger');
      const theirs = api.as(stranger, (await api.createShop(stranger, `Else ${short()}`)).id);
      for (const path of ['contact-settings', 'promise', `statement?from=${TODAY}&to=${TODAY}`]) {
        await theirs('get', `/commerce/customers/${id}/${path}`).expect(404);
      }
      await theirs('put', `/commerce/customers/${id}/contact-settings`).send(settings()).expect(404);
    });
  });

  const PERMISSIONS = ['commerce.catalog.read', 'accounting.reports.read', 'accounting.subledger.write'];
  let runId: string;
  const ctx = () => ({ businessId: shop.id, userId: owner.id, email: owner.email, sessionId: crypto.randomUUID(), permissions: PERMISSIONS, runId });
  beforeAll(async () => {
    // A real run, which every prepared action belongs to.
    await call('post', '/assistant/messages').send({ text: "Today's sales" }).expect(201);
    const { rows } = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT id FROM agent_runs WHERE business_id = ${shop.id} LIMIT 1`));
    runId = rows[0]!['id'] as string;
  });

  describe('the assistant', () => {
    it('answers from the same records as the screens', async () => {
      const tools = api.app.get(AgentToolsService);
      const { id } = await customer('Agent Late', { phone: '9876500099' });
      await credit(id, 123400, { saleDate: day(-9), dueDate: day(-2) });
      const list = await tools.run(ctx(), 'list_dues_to_collect', {});
      expect(list.payload['totalPaise']).toBe((await collect()).rows.filter((r) => ['LATE', 'TODAY'].includes(r.group)).reduce((t, r) => t + r.duePaise, 0));
      expect(list.refs.some((r) => r.id === id)).toBe(true);
      const history = await tools.run(ctx(), 'get_customer_history', { customerId: id, from: day(-30), to: TODAY });
      expect(history.summary).toContain('₹1,234');
      expect((await tools.run(ctx(), 'get_customer_contact_settings', { customerId: id })).summary).toContain('Reminders are off');
      await expect(tools.run({ ...ctx(), permissions: ['commerce.catalog.read'] }, 'list_dues_to_collect', {})).rejects.toThrow('access');
    });

    it('prepares a promise that only a person’s approval records, once', async () => {
      const tools = api.app.get(AgentToolsService);
      const { id } = await customer('Agent Promise');
      await credit(id, 50000);
      const prepare = async () => {
        const { payload } = await tools.run(ctx(), 'record_promise_to_pay', { customerId: id, promisedOn: day(3), amountRupees: '200' });
        return payload['action'] as { id: string; payloadHash: string };
      };
      await expect(tools.run(ctx(), 'record_promise_to_pay', { customerId: id, promisedOn: day(-3) })).rejects.toThrow('past');
      const approve = (a: { id: string; payloadHash: string }) => call('post', `/assistant/actions/${a.id}/approve`).send({ payloadHash: a.payloadHash });
      const promise = async () => (await read(`/commerce/customers/${id}/promise`)).promise;

      const stale = await prepare();
      expect(await promise()).toBeNull();
      await send('post', '/commerce/payments/received', { customerId: id, mode: 'CASH', amountPaise: 1000, date: TODAY });
      await approve(stale).expect(409);
      expect(await promise()).toBeNull();

      const action = await prepare();
      await approve(action).expect((r) => expect(r.status, JSON.stringify(r.body)).toBeLessThan(300));
      await approve(action);
      expect(await promise()).toMatchObject({ id: action.id, promisedOn: day(3), amountPaise: 20000, state: 'WAITING' });
      const { rows } = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT COUNT(*)::int AS n FROM customer_promises WHERE customer_id = ${id}`));
      expect(rows[0]!['n']).toBe(1);
    });
  });
});
