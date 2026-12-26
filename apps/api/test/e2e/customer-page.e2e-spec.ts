import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CODES_PER_HOUR, CODE_TRIES, type ContactSettings, type CustomerMessages, type MyHistory, type MyPage, type PayPage } from '@vyavora/contracts';
import { AgentToolsService } from '../../src/modules/agent/tools.service';
import { SENDERS, type LogSender, type OutMessage, type Senders } from '../../src/modules/messaging/senders';
import { RemindersService } from '../../src/modules/messaging/reminders.service';
import { UpdatesService } from '../../src/modules/messaging/updates.service';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
const RULES = { on: true, live: true, fromHour: 0, toHour: 24, daysAfter: 1, gapDays: 7, maxCount: 5 };
const tokenOf = (m: OutMessage) => m.link.split('/').at(-1)!;
/** Noon in India on the day it is there now, whatever the clock says here. */
const NOON = new Date(`${day(0)}T12:00:00+05:30`);

describe('The customer’s own page, and messages after a bill or a payment', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let variantId: string;
  let reminders: RemindersService;
  let updates: UpdatesService;
  let mail: LogSender;
  let whatsapp: LogSender;

  const send = async (method: 'post' | 'put' | 'patch', url: string, body: object, as = call) => {
    const res = await as(method, url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const read = async (url: string, as = call) => (await as('get', url).expect(200)).body.data;
  const query = (q: ReturnType<typeof sql>) => api.db.withTenant(shop.id, (tx) => tx.execute(q));
  const credit = (customerId: string, paise: number, daysAgo = 5) =>
    send('post', '/commerce/sales', {
      saleDate: day(-daysAgo), customerId, lines: [{ variantId, quantity: `${paise / 100}.000000` }], tenders: [{ tenderType: 'CREDIT', amountPaise: paise }],
    });
  const pay = (customerId: string, amountPaise: number) => send('post', '/commerce/payments/received', { customerId, mode: 'UPI', amountPaise, date: day(0) });
  const allow = (id: string, more: object = {}) =>
    send('put', `/commerce/customers/${id}/contact-settings`, {
      remindersOn: true, channelOrder: ['EMAIL', 'WHATSAPP', 'SMS'], language: 'EN', allowed: { EMAIL: true, SMS: false, WHATSAPP: false }, how: 'IN_PERSON', ...more,
    });
  interface Person { id: string; email: string; phone: string }
  const person = async (displayName: string, paise = 500_000, more: object | null = {}): Promise<Person> => {
    const email = `${short()}@customer.test`;
    const phone = `+919${String(crypto.randomInt(1e9)).padStart(9, '0')}`;
    const { id } = await send('post', '/commerce/customers', { displayName, email, phone, creditLimitPaise: 100_000_000 });
    if (paise) await credit(id, paise);
    if (more) await allow(id, more);
    return { id, email, phone };
  };
  const status = async (id: string) => ((await read(`/commerce/customers/${id}/messages`)) as CustomerMessages).status;
  const settings = (id: string): Promise<ContactSettings> => read(`/commerce/customers/${id}/contact-settings`);
  const sentTo = ({ email, phone }: Person) => [...mail.sent, ...whatsapp.sent].filter((m) => m.to === email || m.to === phone);
  const codesTo = ({ email, phone }: Person) => [...mail.codes, ...whatsapp.codes].filter((c) => c.to === email || c.to === phone);
  const linkFor = async (who: Person, now = NOON) => {
    expect((await reminders.sendOne(shop.id, who.id, { by: 'RULE' }, {}, now)).status).toBe('SENT');
    return tokenOf(sentTo(who).at(-1)!);
  };
  const ask = (token: string, channel = 'EMAIL') => api.http().post(`/api/v1/pay/${token}/my/code`).send({ channel });
  const enter = (token: string, code: string) => api.http().post(`/api/v1/pay/${token}/my/open`).send({ code });
  /** The wait between two codes is a minute, which a test cannot sit out. */
  const laterOn = (who: Person, minutes = 2) =>
    query(sql`UPDATE customer_otps SET created_at = created_at - make_interval(mins => ${minutes}) WHERE customer_id = ${who.id}`);
  const newCode = async (who: Person, token: string) => {
    await laterOn(who);
    await ask(token).expect(200);
    return codesTo(who).at(-1)!.code;
  };
  const signIn = async (who: Person, token: string): Promise<string> => (await enter(token, await newCode(who, token)).expect(200)).body.data.session;
  const my = (token: string, session: string | undefined, path: string, method: 'get' | 'put' | 'post' = 'get') => {
    const req = api.http()[method](`/api/v1/pay/${token}/my/${path}`);
    return session === undefined ? req : req.set('x-page-session', session);
  };
  const PATHS = (saleId: string) => ['page', 'history', `bills/${saleId}.pdf`, 'unpaid-bills.pdf', `statement.pdf?from=${day(-30)}&to=${day(0)}`];
  const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

  beforeAll(async () => {
    process.env['AGENT_POSTING_ENABLED'] = 'true';
    process.env['PAY_PAGE_PER_MINUTE'] = '100000';
    process.env['PAGE_CODES_PER_HOUR'] = '100000';
    api = await startApi();
    const senders = api.app.get<Senders>(SENDERS, { strict: false });
    [mail, whatsapp] = [senders.EMAIL as LogSender, senders.WHATSAPP as LogSender];
    reminders = api.app.get(RemindersService, { strict: false });
    updates = api.app.get(UpdatesService, { strict: false });
    owner = await api.register('page-owner');
    shop = await api.createShop(owner, `Page ${short()}`);
    call = api.as(owner, shop.id);
    variantId = (await send('post', '/commerce/products', {
      name: 'Secret item', taxRatePercent: '0', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 100 }],
    })).variants[0].id;
    const supplierId = (await send('post', '/commerce/suppliers', { displayName: 'Stock' })).id;
    await send('post', '/commerce/purchases', {
      supplierId, supplierInvoiceNumber: 'S-1', billDate: '2026-04-02', lines: [{ variantId, quantity: '900000.000000', pricePaise: 10 }],
    });
  });
  beforeEach(() => send('put', '/commerce/reminders/rules', RULES));
  afterAll(async () => {
    await send('put', '/commerce/reminders/rules', { ...RULES, on: false });
    await api.app.close();
  });

  describe('the code', () => {
    it('goes only to what the shop holds, shown partly, and is never kept or given back', async () => {
      const who = await person('Code Chitra');
      const token = await linkFor(who);
      const page = (await api.http().get(`/api/v1/pay/${token}`).expect(200)).body.data as PayPage;
      expect(page.signIn).toEqual([{ channel: 'WHATSAPP', shown: `•••••••${who.phone.slice(-3)}` }, { channel: 'EMAIL', shown: `${who.email[0]}•••@customer.test` }]);
      await ask(token, 'SMS').expect(400);
      await api.http().post(`/api/v1/pay/${token}/my/code`).send({ channel: 'EMAIL', contact: 'thief@evil.test' }).expect(400);
      expect(codesTo(who)).toEqual([]);

      const res = await ask(token).expect(200);
      const [sent] = codesTo(who);
      expect(sent).toMatchObject({ to: who.email, language: 'EN' });
      expect(sent!.code).toMatch(/^\d{6}$/);
      expect(res.body.data).toEqual({ sent: true, shown: page.signIn[1]!.shown, waitSeconds: 60 });
      expect(JSON.stringify(res.body)).not.toContain(who.email);
      const { rows } = await query(sql`SELECT * FROM customer_otps WHERE customer_id = ${who.id}`);
      expect(JSON.stringify(rows)).not.toContain(sent!.code);
      expect(rows[0]!['code_hash']).not.toBe(crypto.createHash('sha256').update(sent!.code).digest('hex'));
    });

    it('works once, and not when wrong, old, replaced, or from another link', async () => {
      const who = await person('Code Dev');
      const token = await linkFor(who);
      await enter(token, '123456').expect(409);
      const first = await newCode(who, token);
      const second = await newCode(who, token);
      if (first !== second) await enter(token, first).expect(400);
      const other = await linkFor(who, new Date(NOON.getTime() + 7 * 86_400_000));
      await enter(other, second).expect(409);
      for (const bad of ['12345', '1234567', 'abcdef', '']) await enter(token, bad).expect(400);
      await enter(token, second).expect(200);
      await enter(token, second).expect(409);

      const old = await newCode(who, token);
      await query(sql`UPDATE customer_otps SET expires_at = NOW() WHERE customer_id = ${who.id}`);
      await enter(token, old).expect(409);

      const tried = await newCode(who, token);
      for (let i = 1; i < CODE_TRIES; i++) await enter(token, wrong(tried)).expect(400);
      await enter(token, wrong(tried)).expect(409);
      await enter(token, tried).expect(409);
    });

    it('cannot be guessed by many at once, and opens one page only', async () => {
      const who = await person('Code Esha');
      const token = await linkFor(who);
      const code = await newCode(who, token);
      const all = await Promise.all(Array.from({ length: 8 }, () => enter(token, wrong(code))));
      expect(all.filter((r) => r.status === 400)).toHaveLength(CODE_TRIES - 1);
      await enter(token, code).expect(409);
      const next = await newCode(who, token);
      const both = await Promise.all([enter(token, next), enter(token, next)]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it('holds its limits', async () => {
      const who = await person('Code Farid');
      const token = await linkFor(who);
      const both = await Promise.all([ask(token), ask(token)]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
      const slow = await ask(token, 'WHATSAPP').expect(429);
      expect(slow.body.error.details.waitSeconds).toBeGreaterThan(0);
      for (let i = 1; i < CODES_PER_HOUR; i++) await newCode(who, token);
      await laterOn(who);
      expect((await ask(token).expect(429)).body.error.details.waitSeconds).toBe(3_600);
      await laterOn(who, 60);

      // One phone gets a limited number over all shops.
      process.env['PAGE_CODES_PER_HOUR'] = '2';
      try {
        await ask(token).expect(429);
      } finally {
        process.env['PAGE_CODES_PER_HOUR'] = '100000';
      }
      await ask(token).expect(200);
    });

    it('goes to nobody outside the test list while sending is not live', async () => {
      const who = await person('Code Gita');
      const token = await linkFor(who);
      await send('put', '/commerce/reminders/rules', { ...RULES, live: false });
      const ways = async () => ((await api.http().get(`/api/v1/pay/${token}`).expect(200)).body.data as PayPage).signIn.map((s) => s.channel);
      expect(await ways()).toEqual([]);
      await ask(token).expect(409);
      await send('put', '/commerce/reminders/rules', { ...RULES, live: false, testContacts: [who.email] });
      expect(await ways()).toEqual(['EMAIL']);
      await ask(token, 'WHATSAPP').expect(409);
      await ask(token).expect(200);
      expect(codesTo(who)).toHaveLength(1);
    });

    it('can be asked for again at once when it surely failed', async () => {
      const who = await person('Code Hari');
      const token = await linkFor(who);
      const real = mail.sendCode;
      try {
        mail.sendCode = async () => ({ status: 'FAILED', why: 'Refused' });
        expect((await ask(token).expect(200)).body.data).toMatchObject({ sent: false, waitSeconds: 0 });
      } finally {
        mail.sendCode = real;
      }
      expect((await ask(token, 'WHATSAPP').expect(200)).body.data.sent).toBe(true);
      await enter(token, codesTo(who).at(-1)!.code).expect(200);
    });
  });

  describe('behind the code', () => {
    it('shows nothing without it, whoever asks and however', async () => {
      const who = await person('Shut Indra');
      const [{ id: saleId }] = (await query(sql`SELECT id FROM sales WHERE customer_id = ${who.id}`)).rows as [{ id: string }];
      const token = await linkFor(who);
      const other = await person('Shut Jaya');
      const otherToken = await linkFor(other);
      const theirs = await signIn(other, otherToken);
      for (const path of PATHS(saleId)) {
        for (const session of [undefined, '', token, owner.token, 'x'.repeat(43), theirs]) await my(token, session, path).expect(403);
      }
      await my(token, undefined, 'settings', 'put').send({ remindersOn: false, language: 'EN', allowed: { WHATSAPP: false, EMAIL: false }, first: 'EMAIL' }).expect(403);
      // And it opens nothing of the shop itself.
      const mine = await signIn(who, token);
      for (const url of [`/commerce/customers/${who.id}`, `/commerce/customers/${who.id}/history`, '/commerce/customers']) {
        await api.http().get(`/api/v1${url}`).set({ authorization: `Bearer ${mine}`, 'x-business-id': shop.id, 'x-page-session': mine }).expect(401);
      }
    });

    it('shows this customer their own bills, payments and papers, and nobody else’s', async () => {
      const who = await person('Open Kavya', 500_000);
      await credit(who.id, 100_000, 2);
      await pay(who.id, 150_000);
      const token = await linkFor(who);
      const session = await signIn(who, token);
      const page = (await my(token, session, 'page').expect(200)).body.data as MyPage;
      expect(page).toMatchObject({ name: 'Open Kavya', duePaise: 450_000, settings: { remindersOn: true, first: 'EMAIL', allowed: { WHATSAPP: false, EMAIL: true } } });
      expect(JSON.stringify(page)).not.toContain(who.phone);
      const res = await my(token, session, 'history').expect(200);
      expect(res.headers['cache-control']).toContain('no-store');
      const { items, next } = res.body.data as MyHistory;
      expect(items.map((i) => [i.type, i.amountPaise])).toEqual([['PAYMENT', 150_000], ['BILL', 100_000], ['BILL', 500_000]]);
      expect([items[0]!.balancePaise, next]).toEqual([450_000, null]);
      expect(Object.keys(items[0]!).sort()).toEqual(['amountPaise', 'balancePaise', 'date', 'dueChangePaise', 'id', 'number', 'saleId', 'type']);
      for (const path of PATHS(items[1]!.saleId!).slice(2)) {
        const pdf = await my(token, session, path).expect(200);
        expect(pdf.headers['content-type']).toBe('application/pdf');
        expect(pdf.headers['cache-control']).toContain('no-store');
        expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
      }

      const other = await person('Open Lata');
      const [{ id: theirs }] = (await query(sql`SELECT id FROM sales WHERE customer_id = ${other.id}`)).rows as [{ id: string }];
      const [{ id: walkIn }] = [await send('post', '/commerce/sales', { saleDate: day(0), lines: [{ variantId, quantity: '1.000000' }], tenders: [{ tenderType: 'CASH', amountPaise: 100 }] })];
      const stranger = await api.register('page-stranger');
      const elsewhere = await api.createShop(stranger, `Else ${short()}`);
      for (const id of [theirs, walkIn, crypto.randomUUID()]) await my(token, session, `bills/${id}.pdf`).expect(404);
      await my(token, session, 'bills/1.pdf').expect(400);
      expect(elsewhere.id).not.toBe(shop.id);
      // Another customer's sign-in on this link, and this one on theirs.
      const otherToken = await linkFor(other);
      await my(otherToken, session, 'page').expect(403);
    });

    it('takes their own choice as permission, on record, and lets them stop', async () => {
      const who = await person('Choose Mohan');
      const token = await linkFor(who);
      const session = await signIn(who, token);
      const set = (body: object) => my(token, session, 'settings', 'put').send(body);
      const page = (await set({ remindersOn: true, language: 'HI', allowed: { WHATSAPP: true, EMAIL: true }, first: 'WHATSAPP' }).expect(200)).body.data as MyPage;
      expect(page.settings).toEqual({ remindersOn: true, language: 'HI', allowed: { WHATSAPP: true, EMAIL: true }, first: 'WHATSAPP' });
      const now = await settings(who.id);
      expect(now.channels.map((c) => c.channel)).toEqual(['WHATSAPP', 'EMAIL', 'SMS']);
      expect(now.channels[0]).toMatchObject({ allowed: true, how: 'ON_PAGE' });
      // What the shop had recorded itself stays as it was.
      expect(now.channels[1]).toMatchObject({ allowed: true, how: 'IN_PERSON' });
      await set({ remindersOn: true, language: 'EN', allowed: { WHATSAPP: false, EMAIL: false }, first: 'EMAIL' }).expect((r) => expect([400, 409]).toContain(r.status));
      await set({ remindersOn: false, language: 'EN', allowed: { WHATSAPP: false, EMAIL: false, SMS: true }, first: 'EMAIL' }).expect(400);
      await set({ remindersOn: false, language: 'EN', allowed: { WHATSAPP: false, EMAIL: false }, first: 'EMAIL' }).expect(200);
      expect((await status(who.id)).byHand).toMatchObject({ send: false });
      expect((await settings(who.id)).channels.every((c) => !c.allowed)).toBe(true);
      // The shop cannot claim it was chosen on the page.
      await call('put', `/commerce/customers/${who.id}/contact-settings`).send({ remindersOn: false, channelOrder: ['EMAIL', 'WHATSAPP', 'SMS'], language: 'EN', allowed: { EMAIL: true, SMS: false, WHATSAPP: false }, how: 'ON_PAGE' }).expect(400);
      const { rows } = await query(sql`SELECT actor_type, source FROM audit_events WHERE action = 'CUSTOMER_CONTACT_SETTINGS_CHANGED' AND entity_id = ${who.id} ORDER BY created_at DESC LIMIT 1`);
      expect(rows[0]).toMatchObject({ actor_type: 'SYSTEM', source: 'customer_page' });
    });

    it('closes when left, unused, too old, switched off, or when the contact changed', async () => {
      const who = await person('Close Nila');
      let token = await linkFor(who);
      const open = async () => {
        const session = await signIn(who, token);
        await my(token, session, 'page').expect(200);
        return session;
      };
      const left = await open();
      expect((await status(who.id)).lastSignIn).toMatchObject({ channel: 'EMAIL', now: true });
      await my(token, left, 'leave', 'post').expect(200);
      await my(token, left, 'page').expect(403);
      expect((await status(who.id)).lastSignIn).toMatchObject({ now: false });

      const unused = await open();
      await query(sql`UPDATE customer_sessions SET last_used_at = NOW() - INTERVAL '31 minutes' WHERE customer_id = ${who.id}`);
      await my(token, unused, 'page').expect(403);
      const old = await open();
      await query(sql`UPDATE customer_sessions SET created_at = NOW() - INTERVAL '13 hours' WHERE customer_id = ${who.id}`);
      await my(token, old, 'page').expect(403);

      const switched = await open();
      const session = await query(sql`SELECT 1 FROM customer_sessions WHERE customer_id = ${who.id} AND ended_at IS NULL`);
      expect(session.rows.length).toBeGreaterThan(0);
      expect((await send('post', `/commerce/customers/${who.id}/links/switch-off`, {})).status).toMatchObject({ openLinks: 0, lastSignIn: { now: false } });
      await my(token, switched, 'page').expect(404);
      await ask(token).expect(404);

      await query(sql`UPDATE customer_otps SET created_at = created_at - INTERVAL '2 hours' WHERE customer_id = ${who.id}`);
      token = await linkFor(who, new Date(NOON.getTime() + 7 * 86_400_000));
      const moved = await open();
      const code = await newCode(who, token);
      await query(sql`UPDATE business_customers SET email = ${`new-${who.email}`} WHERE id = ${who.id}`);
      await my(token, moved, 'page').expect(403);
      await enter(token, code).expect(409);
    });
  });

  describe('messages after a bill or a payment', () => {
    const on = (more: object = {}) => send('put', '/commerce/reminders/rules', { ...RULES, on: false, sendBills: true, sendPayments: true, ...more });
    const kinds = (who: Person) => sentTo(who).map((m) => m.kind);

    it('go once each, with the bill and what is due now, however many servers look', async () => {
      const before = await person('News Omar', 0);
      await credit(before.id, 70_000, 0);
      await on();
      const who = await person('News Pari', 0);
      await credit(who.id, 200_000, 0);
      const old = await credit(who.id, 90_000, 9);
      await Promise.all([updates.sendNew(NOON), updates.sendNew(NOON)]);
      await updates.sendNew(NOON);
      expect(sentTo(who)).toMatchObject([{ kind: 'BILL', amount: '₹2,000.00', due: '₹2,900.00' }]);
      expect(sentTo(who)[0]!.pdf!.bytes.subarray(0, 4).toString()).toBe('%PDF');
      expect(old.id).toBeTruthy();
      expect(sentTo(before)).toEqual([]);
      await pay(who.id, 50_000);
      await updates.sendNew(NOON);
      await updates.sendNew(NOON);
      expect(sentTo(who).slice(1)).toMatchObject([{ kind: 'PAYMENT', amount: '₹500.00', due: '₹2,400.00', pdf: null }]);
      const { messages } = (await read(`/commerce/customers/${who.id}/messages`)) as CustomerMessages;
      expect(messages.map((m) => [m.kind, m.withPdf, m.status])).toEqual([['PAYMENT', false, 'SENT'], ['BILL', true, 'SENT']]);
      // Its link opens the page, and it is no reminder.
      await api.http().get(`/api/v1/pay/${tokenOf(sentTo(who)[0]!)}`).expect(200);
      expect((await status(who.id)).sentCount).toBe(0);
    });

    it('go only to who agreed, and only for what is switched on', async () => {
      await on({ sendPayments: false });
      const [yes, no] = [await person('Agreed Qamar', 0), await person('Silent Ravi', 0, null)];
      for (const p of [yes, no]) await credit(p.id, 40_000, 0);
      await pay(yes.id, 10_000);
      await updates.sendNew(NOON);
      expect([kinds(yes), kinds(no)]).toEqual([['BILL'], []]);
      // Switched on later, it does not catch up on what came before.
      await on();
      await updates.sendNew(NOON);
      expect(kinds(yes)).toEqual(['BILL']);
    });

    it('wait for the morning, and leave out what was undone by then', async () => {
      await on();
      const who = await person('Night Sana', 0);
      await credit(who.id, 60_000, 0);
      const { id } = await pay(who.id, 20_000);
      for (const hour of ['07:59', '22:00', '02:00']) await updates.sendNew(new Date(`${day(0)}T${hour}:00+05:30`));
      expect(kinds(who)).toEqual([]);
      const { rows } = await query(sql`SELECT journal_entry_id AS id FROM subledger_documents WHERE id = ${id}`);
      await send('post', `/commerce/books/entries/${rows[0]!['id']}/cancel`, { reason: 'Typed twice' });
      await updates.sendNew(NOON);
      expect(kinds(who)).toEqual(['BILL']);
    });

    it('stay with the test list until live, and do not flood when it is switched on', async () => {
      await on({ live: false });
      const [listed, real] = [await person('Listed Tara', 0), await person('Real Uma', 0)];
      await on({ live: false, testContacts: [listed.email] });
      for (const p of [listed, real]) await credit(p.id, 30_000, 0);
      await updates.sendNew(NOON);
      expect([kinds(listed), kinds(real)]).toEqual([['BILL'], []]);
      await on({ live: true });
      await updates.sendNew(NOON);
      expect(kinds(real)).toEqual([]);
      await credit(real.id, 10_000, 0);
      await updates.sendNew(NOON);
      expect(kinds(real)).toEqual(['BILL']);
    });

    it('try the next way after a sure failure only, and never again later', async () => {
      await on();
      const both = { allowed: { EMAIL: true, WHATSAPP: true, SMS: false } };
      const [next, alone, unclear] = [await person('Next Vani', 0, both), await person('Alone Wasim', 0), await person('Unclear Yash', 0, both)];
      const real = mail.send;
      try {
        mail.send = async (m) => { if (m.to === unclear.email) throw new Error('lost'); return { status: 'FAILED', why: 'Refused' }; };
        for (const p of [next, alone, unclear]) await credit(p.id, 30_000, 0);
        await updates.sendNew(NOON);
      } finally {
        mail.send = real;
      }
      await updates.sendNew(NOON);
      expect([next, alone, unclear].map((p) => sentTo(p).map((m) => m.to))).toEqual([[next.phone], [], []]);
      const states = async (p: Person) => ((await read(`/commerce/customers/${p.id}/messages`)) as CustomerMessages).messages.map((m) => m.status);
      expect([await states(next), await states(alone), await states(unclear)]).toEqual([['SENT', 'FAILED'], ['FAILED'], ['UNKNOWN']]);
    });

    it('do not hold a reminder back', async () => {
      await on({ on: true });
      const who = await person('Both Zoya', 500_000);
      await credit(who.id, 20_000, 0);
      await updates.sendNew(NOON);
      expect((await reminders.sendOne(shop.id, who.id, { by: 'RULE' }, {}, NOON)).status).toBe('SENT');
      expect(kinds(who)).toEqual(['BILL', 'REMINDER']);
    });
  });

  it('lets the assistant see the visits and switch links off only when approved', async () => {
    await call('post', '/assistant/messages').send({ text: "Today's sales" }).expect(201);
    const [{ id: runId }] = (await query(sql`SELECT id FROM agent_runs WHERE business_id = ${shop.id} LIMIT 1`)).rows as [{ id: string }];
    const run = (tool: string, args: object, permissions = ['commerce.customers.read', 'commerce.messages.read', 'commerce.messages.send']) =>
      api.app.get(AgentToolsService).run({ businessId: shop.id, userId: owner.id, email: owner.email, permissions, runId, sessionId: crypto.randomUUID() }, tool, args);
    const who = await person('Agent Bela');
    await expect(run('switch_off_customer_links', { customerId: who.id })).rejects.toThrow('no payment link');
    const token = await linkFor(who);
    expect((await run('get_customer_page_access', { customerId: who.id })).summary).toContain('not opened their own page yet. 1 payment link still works');
    const session = await signIn(who, token);
    const seen = await run('get_customer_page_access', { customerId: who.id });
    expect(seen.summary).toContain('on their own page now');
    for (const secret of [codesTo(who).at(-1)!.code, session, token]) expect(JSON.stringify(seen)).not.toContain(secret);
    await expect(run('switch_off_customer_links', { customerId: who.id }, ['commerce.messages.read'])).rejects.toThrow('access');
    const action = (await run('switch_off_customer_links', { customerId: who.id })).payload['action'] as { id: string; payloadHash: string };
    await my(token, session, 'page').expect(200);
    await call('post', `/assistant/actions/${action.id}/approve`).send({ payloadHash: action.payloadHash }).expect(200);
    await my(token, session, 'page').expect(404);
  });
});
