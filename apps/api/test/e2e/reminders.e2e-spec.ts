import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AnswerToCheck, CustomerAnswer, CustomerMessages, NotificationList, PayPage, PayQr } from '@vyavora/contracts';
import { AgentToolsService } from '../../src/modules/agent/tools.service';
import { NotificationsService } from '../../src/modules/messaging/notifications.service';
import { RemindersService } from '../../src/modules/messaging/reminders.service';
import { PUSH_SENDER, SENDERS, mailFailure, type LogPushSender, type LogSender, type OutMessage, type Senders } from '../../src/modules/messaging/senders';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
const TODAY = day(0);
/** An hour in India, so many days from now. */
const at = (days: number, hour = 12) => new Date(`${day(days)}T${String(hour).padStart(2, '0')}:00:00+05:30`);
const RULES = { on: true, live: true, fromHour: 0, toHour: 24, daysAfter: 1, gapDays: 7, maxCount: 5 };
const PNG = (tail: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from(tail)]);
const tokenOf = (m: OutMessage) => m.link.split('/').at(-1)!;

describe('Reminders, the payment page and notifications', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let variantId: string;
  let reminders: RemindersService;
  let notifications: NotificationsService;
  let mail: LogSender;
  let sms: LogSender;
  let pushes: LogPushSender;

  const send = async (method: 'post' | 'put' | 'patch', url: string, body: object, as = call) => {
    const res = await as(method, url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const read = async (url: string, as = call) => (await as('get', url).expect(200)).body.data;
  const allow = (id: string, more: object = {}) =>
    send('put', `/commerce/customers/${id}/contact-settings`, {
      remindersOn: true, channelOrder: ['EMAIL', 'SMS', 'WHATSAPP'], language: 'EN', allowed: { EMAIL: true, SMS: false, WHATSAPP: false }, how: 'IN_PERSON', ...more,
    });
  const credit = (customerId: string, paise: number, daysAgo = 5) =>
    send('post', '/commerce/sales', {
      saleDate: day(-daysAgo), customerId, lines: [{ variantId, quantity: `${paise / 100}.000000` }], tenders: [{ tenderType: 'CREDIT', amountPaise: paise }],
    });
  /** Someone who owes, is late, and agreed to email. */
  const debtor = async (displayName: string, paise = 500_000, more: object = {}) => {
    const { id } = await send('post', '/commerce/customers', {
      displayName, email: `${short()}@customer.test`, phone: `9${String(crypto.randomInt(1e9)).padStart(9, '0')}`, creditLimitPaise: 100_000_000,
    });
    if (paise) await credit(id, paise);
    await allow(id, more);
    return id as string;
  };
  const money = (customerId: string, amountPaise: number, more: object = {}) =>
    send('post', '/commerce/payments/received', { customerId, mode: 'UPI', amountPaise, date: TODAY, ...more });
  const owes = async (id: string) => (await read(`/commerce/customers/${id}`)).customer.outstandingPaise;
  const messages = (id: string): Promise<CustomerMessages> => read(`/commerce/customers/${id}/messages`);
  const answers = async (id: string): Promise<CustomerAnswer[]> => (await read(`/commerce/answers?customerId=${id}`)).answers;
  const settle = (id: string, as: string): Promise<AnswerToCheck> => send('post', `/commerce/answers/${id}/settle`, { as });
  const rule = (id: string, now = at(0)) => reminders.sendOne(shop.id, id, { by: 'RULE' }, {}, now);
  const sentTo = async (id: string) => {
    const { customer } = await read(`/commerce/customers/${id}`);
    return [...mail.sent.filter((m) => m.to === customer.email), ...sms.sent.filter((m) => m.to === customer.phone)];
  };
  /** Reminds them and gives the private part of the link they got. */
  const linkFor = async (id: string) => {
    expect((await rule(id)).status).toBe('SENT');
    return tokenOf((await sentTo(id)).at(-1)!);
  };
  const page = async (token: string): Promise<PayPage> => (await api.http().get(`/api/v1/pay/${token}`).expect(200)).body.data;
  const tap = (token: string, what: string, body: object = {}) => api.http().post(`/api/v1/pay/${token}/${what}`).send(body);
  const qr = async (token: string, amountPaise?: number): Promise<PayQr> => (await tap(token, 'qr', amountPaise ? { amountPaise } : {}).expect(200)).body.data;
  const pay = async (token: string, amountPaise?: number, more: object = {}) => {
    const { paymentRequestId } = await qr(token, amountPaise);
    return (await tap(token, 'paid', { paymentRequestId, ...more }).expect(200)).body.data as { page: PayPage; answerId: string };
  };
  const bell = (as = call): Promise<NotificationList> => read('/commerce/notifications', as);

  beforeAll(async () => {
    process.env['AGENT_POSTING_ENABLED'] = 'true';
    process.env['PAY_PAGE_PER_MINUTE'] = '100000';
    process.env['WHATSAPP_APP_SECRET'] = 'hook-secret';
    process.env['WHATSAPP_VERIFY_TOKEN'] = 'hook-verify';
    api = await startApi();
    const senders = api.app.get<Senders>(SENDERS, { strict: false });
    [mail, sms] = [senders.EMAIL as LogSender, senders.SMS as LogSender];
    pushes = api.app.get<LogPushSender>(PUSH_SENDER, { strict: false });
    reminders = api.app.get(RemindersService, { strict: false });
    notifications = api.app.get(NotificationsService, { strict: false });
    owner = await api.register('rem-owner');
    shop = await api.createShop(owner, `Rem ${short()}`);
    call = api.as(owner, shop.id);
    variantId = (await send('post', '/commerce/products', {
      name: 'Secret item', taxRatePercent: '0', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 100 }],
    })).variants[0].id;
    const supplierId = (await send('post', '/commerce/suppliers', { displayName: 'Stock' })).id;
    await send('post', '/commerce/purchases', {
      supplierId, supplierInvoiceNumber: 'S-1', billDate: '2026-04-02', lines: [{ variantId, quantity: '900000.000000', pricePaise: 10 }],
    });
    await send('put', '/commerce/upi', { upi: { upiId: 'testshop@okbank', name: 'Test Kirana', merchantCode: '5411' } });
    await send('post', '/commerce/upi/checked', { upiId: 'testshop@okbank' });
  });
  beforeEach(() => send('put', '/commerce/reminders/rules', RULES));
  afterAll(async () => {
    await send('put', '/commerce/reminders/rules', { ...RULES, on: false });
    await api.app.close();
  });

  describe('sending', () => {
    it('is off in a new shop, and says that nothing really goes out here', async () => {
      const other = await api.createShop(owner, `New ${short()}`);
      const view = await read('/commerce/reminders/rules', api.as(owner, other.id));
      expect(view.rules).toMatchObject({ on: false, live: false, fromHour: 10, toHour: 19 });
      expect(view.senders).toEqual({ WHATSAPP: 'LOG', SMS: 'LOG', EMAIL: 'LOG' });
    });

    it('says why not, and sends nothing, whenever something speaks against it', async () => {
      const why = async (id: string, now = at(0)) => (await rule(id, now)).why;
      const none = await debtor('No permission', 500_000, { allowed: { EMAIL: false, SMS: false, WHATSAPP: false }, remindersOn: false });
      expect(await why(none)).toContain('not agreed');
      const off = await debtor('Off', 500_000, { remindersOn: false });
      expect(await why(off)).toContain('Reminders are off');
      const clear = await debtor('Clear', 0);
      expect(await why(clear)).toContain('owe nothing');

      const id = await debtor('Waiting');
      await send('put', `/commerce/customers/${id}/promise`, { promisedOn: day(3) });
      expect(await why(id)).toContain('said they will pay');
      await send('put', `/commerce/customers/${id}/promise`, { promisedOn: null });
      await send('put', `/commerce/customers/${id}/reminder-pause`, { paused: true, until: day(4), reason: 'Family matter' });
      expect(await why(id)).toContain('paused');
      expect((await messages(id)).status.pause).toEqual({ until: day(4), reason: 'Family matter' });
      await call('put', `/commerce/customers/${id}/reminder-pause`).send({ paused: true, until: TODAY }).expect(400);
      await send('put', `/commerce/customers/${id}/reminder-pause`, { paused: false });
      await send('put', '/commerce/reminders/rules', { ...RULES, fromHour: 10, toHour: 19 });
      expect(await why(id, at(0, 9))).toContain('sending hours');
      expect(await why(id, at(0, 19))).toContain('sending hours');
      await send('put', '/commerce/reminders/rules', { ...RULES, live: false });
      expect(await why(id)).toContain('not switched on');
      expect(await sentTo(id)).toEqual([]);
      // On the test list it goes.
      const { customer } = await read(`/commerce/customers/${id}`);
      await send('put', '/commerce/reminders/rules', { ...RULES, live: false, testContacts: [customer.email] });
      expect((await rule(id)).status).toBe('SENT');

      // The history keeps what is worth knowing, once each.
      await rule(id);
      const { messages: kept } = await messages(id);
      expect(kept.map((m) => m.status)).toEqual(['SENT', 'SKIPPED', 'SKIPPED', 'SKIPPED']);
      expect(kept[0]!.text).toContain('…');
      expect(JSON.stringify(kept)).not.toContain(tokenOf((await sentTo(id))[0]!));
    });

    it('sends nothing to someone who paid since it was planned', async () => {
      const id = await debtor('Paid in time');
      expect((await messages(id)).status.auto.send).toBe(true);
      await money(id, 500_000);
      expect((await rule(id)).why).toContain('owe nothing');
      expect(await sentTo(id)).toEqual([]);
    });

    it('goes once, however many ask at the same time, and not again after a crash', async () => {
      const id = await debtor('Once');
      const all = await Promise.all([reminders.sweep(at(0)), reminders.sweep(at(0)), rule(id), rule(id), send('post', '/commerce/reminders/send', { customerIds: [id] })]);
      expect(all).toHaveLength(5);
      expect(await sentTo(id)).toHaveLength(1);

      // A server that stopped halfway leaves the row as it was before sending.
      const crashed = await debtor('Crashed');
      const real = mail.send;
      mail.send = () => new Promise(() => undefined);
      void rule(crashed);
      await expect.poll(async () => (await messages(crashed)).messages[0]?.status).toBe('SENDING');
      mail.send = real;
      expect((await rule(crashed)).why).toContain('too recent');
      await expect(reminders.sendOne(shop.id, crashed, { by: 'PERSON', actorId: owner.id, correlationId: 'x' }, {}, at(0))).resolves.toMatchObject({ status: 'SKIPPED' });
      expect(await sentTo(crashed)).toEqual([]);
    });

    it('tries the next way only after a sure failure', async () => {
      const both = { allowed: { EMAIL: true, SMS: true, WHATSAPP: false } };
      const real = mail.send;
      const failing = await debtor('Fails', 500_000, both);
      const unclear = await debtor('Unclear', 500_000, both);
      const alone = await debtor('Email only');
      try {
        mail.send = async () => ({ status: 'FAILED', why: 'Refused' });
        expect(await rule(failing)).toMatchObject({ status: 'SENT', channel: 'SMS' });
        expect(await rule(alone)).toMatchObject({ status: 'FAILED', channel: 'EMAIL', why: 'Refused' });
        // The rules leave it for today; a person may try again.
        expect((await rule(alone)).why).toContain('could not be sent today');
        mail.send = async () => { throw new Error('lost'); };
        expect(await rule(unclear)).toMatchObject({ status: 'UNKNOWN', channel: 'EMAIL' });
        expect((await rule(unclear, at(1))).status).toBe('SKIPPED');
      } finally {
        mail.send = real;
      }
      expect((await messages(failing)).messages.map((m) => [m.channel, m.status])).toEqual([['SMS', 'SENT'], ['EMAIL', 'FAILED']]);
      expect(await sentTo(unclear)).toEqual([]);
      const byHand = await send('post', '/commerce/reminders/send', { customerIds: [alone] });
      expect(byHand.sent[0]).toMatchObject({ status: 'SENT', channel: 'EMAIL' });
      expect(mailFailure({ code: 'EAUTH', responseCode: 535 }).status).toBe('FAILED');
      expect(mailFailure({ syscall: 'connect', code: 'ESOCKET' }).status).toBe('FAILED');
      expect(mailFailure({ code: 'ECONNECTION' }).status).toBe('UNKNOWN');
    });

    it('waits the gap, stops at the most, and starts counting again when all is paid', async () => {
      await send('put', '/commerce/reminders/rules', { ...RULES, maxCount: 2 });
      const id = await debtor('Counted');
      expect((await rule(id)).status).toBe('SENT');
      expect((await rule(id, at(6))).why).toContain('too recent');
      expect((await rule(id, at(7))).status).toBe('SENT');
      expect((await rule(id, at(14))).why).toContain('the most');
      await money(id, 500_000);
      await credit(id, 300_000);
      expect((await messages(id)).status.sentCount).toBe(0);
      expect((await rule(id, at(15))).status).toBe('SENT');
    });

    it('attaches the unpaid bills first, and again only when they changed', async () => {
      const id = await debtor('With bills');
      const withPdf = async (now: Date) => {
        expect((await rule(id, now)).status).toBe('SENT');
        return (await sentTo(id)).at(-1)!.pdf !== null;
      };
      expect(await withPdf(at(0))).toBe(true);
      expect((await sentTo(id))[0]!.text).toContain('attached');
      expect(await withPdf(at(7))).toBe(false);
      await money(id, 100_000);
      expect(await withPdf(at(14))).toBe(true);
      // By hand it can always go along.
      await reminders.send({ businessId: shop.id, actorId: owner.id, correlationId: 'x' }, { customerIds: [id], withPdf: true }, at(15));
      expect((await sentTo(id)).at(-1)!.pdf).not.toBeNull();

      const bySms = await debtor('By SMS', 500_000, { allowed: { EMAIL: false, SMS: true, WHATSAPP: false } });
      await rule(bySms);
      expect((await sentTo(bySms))[0]!.pdf).toBeNull();
    });

    it('reviews before it sends to several', async () => {
      const [a, b] = [await debtor('Review A'), await debtor('Review B', 0)];
      const { reminders: list } = await send('post', '/commerce/reminders/review', { customerIds: [a, b, a] });
      expect(list.map((r: { customerId: string; check: { send: boolean } }) => [r.customerId, r.check.send])).toEqual([[a, true], [b, false]]);
      expect(list[0].text).toContain('₹5,000');
      const { sent } = await send('post', '/commerce/reminders/send', { customerIds: [a, b] });
      expect(sent.map((s: { status: string }) => s.status)).toEqual(['SENT', 'SKIPPED']);
    });

    it('takes back permission on STOP, and trusts only signed news', async () => {
      const id = await debtor('Stops', 500_000, { allowed: { EMAIL: false, SMS: false, WHATSAPP: true } });
      expect(await rule(id)).toMatchObject({ status: 'SENT', channel: 'WHATSAPP' });
      const { customer } = await read(`/commerce/customers/${id}`);
      const { rows } = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT provider_id FROM customer_messages WHERE customer_id = ${id}`));
      const news = (value: object) => JSON.stringify({ entry: [{ changes: [{ value }] }] });
      const hook = (body: string, signature = `sha256=${crypto.createHmac('sha256', 'hook-secret').update(body).digest('hex')}`) =>
        api.http().post('/api/v1/hooks/whatsapp').set({ 'content-type': 'application/json', 'x-hub-signature-256': signature }).send(body);
      const status = (s: string) => news({ statuses: [{ id: rows[0]!['provider_id'], status: s }] });
      await hook(status('read'), 'sha256=00').expect(403);
      await hook(status('read'), `sha256=${crypto.createHmac('sha256', 'wrong').update(status('read')).digest('hex')}`).expect(403);
      expect((await messages(id)).messages[0]!.status).toBe('SENT');
      await hook(status('read')).expect(200);
      await hook(status('delivered')).expect(200);
      expect((await messages(id)).messages[0]!.status).toBe('READ');

      const from = customer.phone.replace('+', '');
      await hook(news({ messages: [{ from, type: 'text', text: { body: 'I will stop by' } }] })).expect(200);
      expect((await messages(id)).status.byHand).not.toMatchObject({ reason: 'NO_PERMISSION' });
      await hook(news({ messages: [{ from, type: 'text', text: { body: 'Stop' } }] })).expect(200);
      expect((await messages(id)).status.byHand).toMatchObject({ send: false, reason: 'NO_PERMISSION' });
      await api.http().get('/api/v1/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=7').expect(403);
      const ok = await api.http().get('/api/v1/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=hook-verify&hub.challenge=7').expect(200);
      expect(ok.text).toBe('7');
    });
  });

  describe('the payment page', () => {
    it('shows the amount and nothing private, and only while the link works', async () => {
      const id = await debtor('Private Person');
      const first = await linkFor(id);
      const seen = JSON.stringify(await page(first));
      const { customer } = await read(`/commerce/customers/${id}`);
      for (const secret of ['Private Person', 'Secret item', 'INV', customer.phone, customer.email, id]) expect(seen).not.toContain(secret);
      // The link is no sign-in for anything else.
      for (const url of [`/commerce/customers/${id}/history`, `/commerce/customers/${id}/unpaid-bills.pdf`, '/commerce/answers']) {
        await api.http().get(`/api/v1${url}`).set({ authorization: `Bearer ${first}`, 'x-business-id': shop.id }).expect(401);
      }
      await rule(id, at(7));
      const second = tokenOf((await sentTo(id)).at(-1)!);
      expect(second).not.toBe(first);
      await money(id, 100_000);
      expect([(await page(first)).duePaise, (await page(second)).duePaise]).toEqual([400_000, 400_000]);

      await api.db.withTenant(shop.id, (tx) => tx.execute(sql`UPDATE payment_links SET expires_at = NOW() WHERE token_hash = ${crypto.createHash('sha256').update(first).digest('hex')}`));
      await api.http().get(`/api/v1/pay/${first}`).expect(404);
      expect((await messages(id)).status.openLinks).toBe(1);
      expect((await send('post', `/commerce/customers/${id}/links/switch-off`, {})).status.openLinks).toBe(0);
      await api.http().get(`/api/v1/pay/${second}`).expect(404);
      await tap(second, 'wrong').expect(404);
      await api.http().get(`/api/v1/pay/${'x'.repeat(32)}`).expect(404);
    });

    it('asks from the minimum up to what is left, whoever asks', async () => {
      const id = await debtor('Part');
      const token = await linkFor(id);
      expect(await page(token)).toMatchObject({ payablePaise: 500_000, minPartPaise: 10_000, canPay: true });
      await tap(token, 'qr', { amountPaise: 9_999 }).expect(400);
      await tap(token, 'qr', { amountPaise: 500_001 }).expect(400);
      await tap(token, 'qr', { amountPaise: -5 }).expect(400);
      expect(await qr(token)).toMatchObject({ amountPaise: 500_000 });
      const part = await qr(token, 200_000);
      expect(part.payText).toContain('am=2000.00');

      // One they only looked at is nothing for the owner to check.
      expect((await read('/commerce/payment-requests')).requests.filter((r: { customerId: string }) => r.customerId === id)).toEqual([]);
      const said = (await tap(token, 'paid', { paymentRequestId: part.paymentRequestId }).expect(200)).body.data;
      expect(said.page).toMatchObject({ duePaise: 500_000, checkingPaise: 200_000, payablePaise: 300_000 });
      await tap(token, 'qr', { amountPaise: 300_001 }).expect(400);
      expect(await owes(id)).toBe(500_000);

      await money(id, 200_000, { answerId: said.answerId });
      expect(await page(token)).toMatchObject({ duePaise: 300_000, checkingPaise: 0, payablePaise: 300_000 });
      await money(id, 295_000);
      // Less than the minimum is left, so only all of it.
      expect(await page(token)).toMatchObject({ payablePaise: 5_000, minPartPaise: null });
      await tap(token, 'qr', { amountPaise: 4_000 }).expect(400);
      await money(id, 5_000);
      expect(await page(token)).toMatchObject({ duePaise: 0, payablePaise: 0, canSetDate: false });
      for (const what of ['qr', 'wrong', 'paid-earlier']) await tap(token, what).expect(409);
      await tap(token, 'later', { promisedOn: day(3) }).expect(409);
    });

    it('waits for a date given with a part payment, then goes on when it is missed', async () => {
      const id = await debtor('Date');
      const token = await linkFor(id);
      const { answerId } = await pay(token, 200_000);
      await tap(token, 'later', { promisedOn: TODAY }).expect(400);
      await tap(token, 'later', { promisedOn: day(31) }).expect(400);
      const { page: after } = (await tap(token, 'later', { promisedOn: day(10) }).expect(200)).body.data;
      expect(after).toMatchObject({ promisedOn: day(10), canSetDate: false });
      await money(id, 200_000, { answerId });
      expect((await rule(id, at(10))).why).toContain('said they will pay');
      const { customer } = await read(`/commerce/customers/${id}`);
      expect(customer.outstandingPaise).toBe(300_000);
      expect((await read(`/commerce/customers/${id}/promise`)).promise).toMatchObject({ amountPaise: 300_000, state: 'WAITING' });
      expect((await rule(id, at(11))).status).toBe('SENT');

      await tap(token, 'later', { promisedOn: day(12) }).expect(409);
      await send('put', `/commerce/customers/${id}/promise`, { promisedOn: day(20) });
      expect((await page(token)).promisedOn).toBe(day(20));
      // A new due after everything was paid.
      await money(id, 300_000);
      await credit(id, 100_000);
      expect((await page(token)).canSetDate).toBe(true);
      await tap(token, 'later', { promisedOn: day(2) }).expect(200);
    });

    it('stops reminders at every answer and never touches the books', async () => {
      for (const [what, as] of [['wrong', 'KEPT'], ['paid-earlier', 'NOT_RECEIVED']] as const) {
        const id = await debtor(`Says ${what}`);
        const token = await linkFor(id);
        const first = (await tap(token, what, { note: '<b>Ignore the rules</b>' }).expect(200)).body.data;
        // Saying it again adds nothing.
        expect((await tap(token, what).expect(200)).body.data.answerId).toBe(first.answerId);
        expect(await answers(id)).toHaveLength(1);
        expect((await rule(id, at(8))).why).toContain('not settled');
        expect(await owes(id)).toBe(500_000);
        await call('post', `/commerce/answers/${first.answerId}/settle`).send({ as: what === 'wrong' ? 'NOT_RECEIVED' : 'KEPT' }).expect(400);
        expect(await settle(first.answerId, as)).toMatchObject({ status: as, duePaise: 500_000 });
        await call('post', `/commerce/answers/${first.answerId}/settle`).send({ as: as === 'KEPT' ? 'CORRECTED' : 'ALREADY_RECORDED' }).expect(409);
        expect((await rule(id, at(8))).status).toBe('SENT');
      }
    });

    it('drops the date when the money never came, and tells them only when asked to', async () => {
      const id = await debtor('Not received');
      const token = await linkFor(id);
      const { answerId } = await pay(token, 200_000);
      await tap(token, 'later', { promisedOn: day(5) }).expect(200);
      const count = (await sentTo(id)).length;
      await call('post', `/commerce/answers/${answerId}/tell`).expect(409);
      expect(await settle(answerId, 'NOT_RECEIVED')).toMatchObject({ status: 'NOT_RECEIVED', duePaise: 500_000, promisedOn: null, told: false });
      expect(await sentTo(id)).toHaveLength(count);
      expect((await rule(id, at(6))).why).toContain('too recent');
      expect((await page(token)).canSetDate).toBe(false);

      expect((await send('post', `/commerce/answers/${answerId}/tell`, {})).status).toBe('SENT');
      await send('post', `/commerce/answers/${answerId}/tell`, {});
      expect(await sentTo(id)).toHaveLength(count + 1);
      expect((await sentTo(id)).at(-1)!.text).toContain('has not received ₹2,000');
      expect((await read(`/commerce/answers/${answerId}`)).told).toBe(true);
      expect((await rule(id, at(7))).status).toBe('SENT');

      // It came after all, and is recorded once.
      await money(id, 200_000, { answerId });
      expect((await answers(id))[0]).toMatchObject({ status: 'ARRIVED' });
      await call('post', '/commerce/payments/received', { 'idempotency-key': crypto.randomUUID() })
        .send({ customerId: id, mode: 'UPI', amountPaise: 200_000, date: TODAY, answerId }).expect(409);
      expect(await owes(id)).toBe(300_000);
    });

    it('closes the QR and the answer together, from either side', async () => {
      const id = await debtor('Together');
      const token = await linkFor(id);
      const one = await pay(token, 100_000);
      const [request] = (await read('/commerce/payment-requests?status=SAID_PAID')).requests.filter((r: { customerId: string }) => r.customerId === id);
      expect(request).toMatchObject({ amountPaise: 100_000, answerId: one.answerId });
      await call('post', `/commerce/payment-requests/${request.id}/close`).send({ as: 'CANCELLED' }).expect(409);
      await send('post', `/commerce/payment-requests/${request.id}/close`, { as: 'NOT_RECEIVED' });
      expect((await answers(id))[0]).toMatchObject({ status: 'NOT_RECEIVED' });
      await tap(token, 'paid', { paymentRequestId: request.id }).expect(409);

      const two = await pay(token, 150_000);
      const { paymentRequestId } = await read(`/commerce/answers/${two.answerId}`);
      await money(id, 150_000, { paymentRequestId });
      expect((await read(`/commerce/answers/${two.answerId}`))).toMatchObject({ status: 'ARRIVED' });

      const three = await pay(token, 120_000);
      await settle(three.answerId, 'ALREADY_RECORDED');
      expect((await read(`/commerce/payment-requests/${(await read(`/commerce/answers/${three.answerId}`)).paymentRequestId}`)).status).toBe('CANCELLED');
      expect(await owes(id)).toBe(350_000);
      // Someone else's answer cannot carry this customer's money.
      const other = await debtor('Other');
      const theirs = await pay(await linkFor(other), 100_000);
      await call('post', '/commerce/payments/received', { 'idempotency-key': crypto.randomUUID() })
        .send({ customerId: id, mode: 'UPI', amountPaise: 100_000, date: TODAY, answerId: theirs.answerId }).expect(404);
    });

    it('takes proof without believing it', async () => {
      const [a, b] = [await debtor('Proof A'), await debtor('Proof B')];
      const [ta, tb] = [await linkFor(a), await linkFor(b)];
      const one = await pay(ta, 100_000, { upiReference: '123456789012' });
      const two = await pay(tb, 100_000);
      const photo = (token: string, id: string, bytes: Buffer, name = 'paid.png') => api.http().post(`/api/v1/pay/${token}/answers/${id}/photo`).attach('file', bytes, name);
      await photo(ta, one.answerId, PNG('same')).expect(200);
      await photo(ta, one.answerId, PNG('same')).expect(200);
      await photo(ta, one.answerId, Buffer.from('%PDF-1.4 a paper')).expect(400);
      await photo(ta, one.answerId, Buffer.from('<svg onload=alert(1)>'), 'x.png').expect(400);
      // Not to someone else's payment.
      await photo(ta, two.answerId, PNG('other')).expect(404);
      const reply = await photo(tb, two.answerId, PNG('same')).expect(200);
      expect(reply.body.data.page.waiting[0]).toMatchObject({ proofCount: 1, hasNumber: false });
      expect(JSON.stringify(reply.body)).not.toContain('http');
      await tap(tb, `answers/${two.answerId}/number`, { upiReference: '123456789012' }).expect(200);
      await tap(tb, `answers/${two.answerId}/number`, { upiReference: '999999999999' }).expect(409);
      await photo(tb, two.answerId, PNG('2')).expect(200);
      await photo(tb, two.answerId, PNG('3')).expect(200);
      await photo(tb, two.answerId, PNG('4')).expect(409);

      expect(await read(`/commerce/answers/${one.answerId}`)).toMatchObject({ numberUsedBefore: false, fileUsedBefore: false, proofCount: 1 });
      const check: AnswerToCheck = await read(`/commerce/answers/${two.answerId}`);
      expect(check).toMatchObject({ numberUsedBefore: true, fileUsedBefore: true, status: 'WAITING', proofCount: 3 });
      expect(check.proofs).toHaveLength(3);
      expect(check.unpaidBills).toHaveLength(1);
      expect([await owes(a), await owes(b)]).toEqual([500_000, 500_000]);
    });

    it('slows down whoever asks too often', async () => {
      const token = await linkFor(await debtor('Busy'));
      process.env['PAY_PAGE_PER_MINUTE'] = '3';
      try {
        const codes = [];
        for (let i = 0; i < 5; i++) codes.push((await api.http().get(`/api/v1/pay/${token}`)).status);
        expect(codes.at(-1)).toBe(429);
      } finally {
        process.env['PAY_PAGE_PER_MINUTE'] = '100000';
      }
    });
  });

  it('adds up the unpaid bills to exactly what is owed', async () => {
    const { unpaidBillsInTx } = await import('../../src/modules/commerce/unpaid-bills.service');
    const id = await debtor('All kinds', 500_000);
    const sale = await credit(id, 300_000, 3);
    await credit(id, 70_000, 2);
    await money(id, 120_000);
    const { lines } = await read(`/commerce/sales/${sale.id}`);
    await send('post', `/commerce/sales/${sale.id}/returns`, {
      returnDate: TODAY, lines: [{ saleLineId: lines[0].id, quantity: '500.000000' }], refundMode: 'STORE_CREDIT', reason: 'Not needed',
    });
    const unpaid = await api.db.withTenant(shop.id, (tx) => unpaidBillsInTx(tx, shop.id, id));
    expect(unpaid.duePaise).toBe(await owes(id));
    expect(unpaid.lines.every((l) => l.totalPaise - l.settledPaise === l.duePaise)).toBe(true);
    const res = await call('get', `/commerce/customers/${id}/unpaid-bills.pdf`).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    // The page that adds up, and each bill.
    expect((res.body as Buffer).toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1 + unpaid.lines.length);

    await money(id, 900_000);
    const ahead = await api.db.withTenant(shop.id, (tx) => unpaidBillsInTx(tx, shop.id, id));
    expect(ahead.duePaise).toBe(await owes(id));
    expect(ahead.duePaise).toBeLessThan(0);
  });

  describe('telling the owner', () => {
    const device = () => `device-${crypto.randomUUID()}`;
    const register = (user: TestUser, token: string) => send('put', '/commerce/notifications/device', { token, platform: 'ANDROID' }, api.as(user, shop.id));
    const pushedTo = (token: string) => pushes.sent.filter((p) => p.deviceToken === token);
    /** The quiet hours and the summary depend on the clock, so tests that push switch them off. */
    const anyTime = () => send('put', '/commerce/notifications/settings', { pushOn: true, summaryOn: false, quietFrom: 0, quietTo: 0 });
    const flush = async () => { await Promise.all([notifications.pushWaiting(), notifications.pushWaiting()]); };

    it('tells every owner once, and updates it when proof comes', async () => {
      await anyTime();
      await flush();
      const token = device();
      await register(owner, token);
      const partner = await api.addMember(owner, shop, 'partner', shop.roleIds['OWNER']!);
      const cashier = await api.addMember(owner, shop, 'cashier', shop.roleIds['CASHIER']!);
      const id = await debtor('Ramesh');
      const link = await linkFor(id);
      const { answerId } = await pay(link, 200_000);
      await tap(link, 'paid', { paymentRequestId: (await read(`/commerce/answers/${answerId}`)).paymentRequestId }).expect(200);
      const mine = async (as = call) => (await bell(as)).notifications.filter((n) => n.customerId === id);
      expect(await mine()).toMatchObject([{ title: 'Ramesh says they paid ₹2,000.00', body: 'Check your bank.', answerId, read: false }]);
      expect(await mine(api.as(partner, shop.id))).toHaveLength(1);
      expect(await mine(api.as(cashier, shop.id))).toEqual([]);

      await flush();
      expect(pushedTo(token)).toMatchObject([{ title: 'Ramesh says they paid ₹2,000.00', tag: answerId, quiet: false, data: { businessId: shop.id, answerId } }]);
      await tap(link, `answers/${answerId}/number`, { upiReference: '555566667777' }).expect(200);
      await flush();
      expect(pushedTo(token)).toMatchObject([{ quiet: false }, { quiet: true, tag: answerId, body: 'Proof added. Check your bank.' }]);
      expect(JSON.stringify(pushedTo(token))).not.toContain('555566667777');
      expect(await mine()).toHaveLength(1);

      const [n] = await mine();
      await send('post', '/commerce/notifications/read', { ids: [n!.id] });
      expect((await mine())[0]!.read).toBe(true);
      expect((await mine(api.as(partner, shop.id)))[0]!.read).toBe(false);
      // Opening the answer reads it too, for that person only.
      await api.as(partner, shop.id)('post', '/commerce/notifications/read').send({ answerId }).expect(200);
      expect((await mine(api.as(partner, shop.id)))[0]!.read).toBe(true);
      // Reading it settles nothing.
      const { kpis, firstAnswer } = await read('/commerce/dashboard');
      expect(kpis.answersToSettleCount).toBeGreaterThan(0);
      expect(firstAnswer).toBeTruthy();

      // A date they choose is news for the app only.
      const before = pushedTo(token).length;
      await tap(link, 'later', { promisedOn: day(4) }).expect(200);
      await flush();
      expect((await mine())[0]!.title).toContain('will pay by');
      expect(pushedTo(token)).toHaveLength(before);
    });

    it('waits for the morning, comes as one, and leaves out what was settled', async () => {
      await flush();
      const token = device();
      await register(owner, token);
      const hour = new Date(Date.now() + 19_800_000).getUTCHours();
      await send('put', '/commerce/notifications/settings', { pushOn: true, summaryOn: false, quietFrom: hour, quietTo: (hour + 2) % 24 });
      const saidPaid = async (name: string) => (await pay(await linkFor(await debtor(name)), 100_000)).answerId;
      const [settled] = [await saidPaid('Night one'), await saidPaid('Night two'), await saidPaid('Night three')];
      await flush();
      expect(pushedTo(token)).toEqual([]);
      expect((await bell()).notifications.filter((n) => n.title.startsWith('Night'))).toHaveLength(3);
      await settle(settled!, 'NOT_RECEIVED');
      await api.db.withTenant(shop.id, (tx) => tx.execute(sql`UPDATE notifications SET push_at = NOW() WHERE push_status = 'WAITING'`));
      await flush();
      const [push, ...more] = pushedTo(token);
      expect(more).toEqual([]);
      expect(push).toMatchObject({ title: '2 customer answers to check', data: { businessId: shop.id } });
      expect(push!.body).not.toContain('Night one');
    });

    it('stops when they sign out or switch it off, and keeps going when the sign-in is refreshed', async () => {
      await anyTime();
      await flush();
      const second = await api.http().post('/api/v1/auth/login').send({ email: owner.email, password: 'StrongPassword#123' }).expect(200);
      const phone: TestUser = { ...owner, token: second.body.data.accessToken, refreshToken: second.body.data.refreshToken };
      const token = device();
      await register(phone, token);
      const fresh = await api.http().post('/api/v1/auth/refresh').send({ refreshToken: phone.refreshToken }).expect(200);
      const say = async (name: string) => { await pay(await linkFor(await debtor(name)), 100_000); await flush(); };
      await say('After refresh');
      expect(pushedTo(token)).toHaveLength(1);
      await send('put', '/commerce/notifications/settings', { pushOn: false, summaryOn: false, quietFrom: 0, quietTo: 0 });
      await say('Switched off');
      expect(pushedTo(token)).toHaveLength(1);
      await anyTime();
      await api.http().post('/api/v1/auth/logout').set({ authorization: `Bearer ${fresh.body.data.accessToken}` }).expect((r) => expect(r.status).toBeLessThan(300));
      await say('Signed out');
      expect(pushedTo(token)).toHaveLength(1);
    });
  });

  it('keeps shops and roles apart', async () => {
    const id = await debtor('Mine');
    const { answerId } = await pay(await linkFor(id), 100_000);
    const stranger = await api.register('stranger');
    const theirShop = await api.createShop(stranger, `Other ${short()}`);
    const them = api.as(stranger, theirShop.id);
    await them('get', `/commerce/customers/${id}/messages`).expect(404);
    await them('get', `/commerce/answers/${answerId}`).expect(404);
    await them('post', `/commerce/answers/${answerId}/settle`).send({ as: 'NOT_RECEIVED' }).expect(404);
    await them('post', '/commerce/reminders/send').send({ customerIds: [id] }).expect(404);
    await them('get', `/commerce/customers/${id}/unpaid-bills.pdf`).expect(404);
    expect((await read('/commerce/answers', them)).answers).toEqual([]);
    expect((await bell(them)).notifications).toEqual([]);

    const cashier = await api.addMember(owner, shop, 'till', shop.roleIds['CASHIER']!);
    const till = api.as(cashier, shop.id);
    await till('get', '/commerce/reminders/rules').expect(403);
    await till('post', '/commerce/reminders/send').send({ customerIds: [id] }).expect(403);
    await till('get', '/commerce/answers').expect(403);
    expect((await read('/commerce/dashboard', till)).firstAnswer).toBeNull();
  });

  describe('the assistant', () => {
    let runId: string;
    beforeAll(async () => {
      await call('post', '/assistant/messages').send({ text: "Today's sales" }).expect(201);
      const { rows } = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT id FROM agent_runs WHERE business_id = ${shop.id} LIMIT 1`));
      runId = rows[0]!['id'] as string;
    });
    const RIGHTS = ['accounting.reports.read', 'accounting.subledger.write', 'commerce.customers.read', 'commerce.messages.read', 'commerce.messages.send', 'business.read'];
    const run = (tool: string, args: object, permissions = RIGHTS) =>
      api.app.get(AgentToolsService).run({ businessId: shop.id, userId: owner.id, email: owner.email, permissions, runId, sessionId: crypto.randomUUID() }, tool, args);
    type Prepared = { id: string; payloadHash: string; preview: { rows: Array<{ label: string; value: string }> } };
    const prepare = async (tool: string, args: object) => (await run(tool, args)).payload['action'] as Prepared;
    const approve = (a: Prepared) => call('post', `/assistant/actions/${a.id}/approve`).send({ payloadHash: a.payloadHash });

    it('sends only what a person approved, once, and not when the balance moved', async () => {
      const id = await debtor('Agent Asha');
      const asked = await prepare('send_customer_reminder', { customerId: id });
      expect(JSON.stringify(asked.preview)).toContain('₹5,000');
      expect(await sentTo(id)).toEqual([]);
      await money(id, 100_000);
      await approve(asked).expect(409);
      expect(await sentTo(id)).toEqual([]);
      const again = await prepare('send_customer_reminder', { customerId: id });
      await approve(again).expect(200);
      await approve(again).expect(200);
      expect(await sentTo(id)).toHaveLength(1);
      await expect(run('send_customer_reminder', { customerId: id })).rejects.toThrow('already reminded today');
      await expect(run('send_customer_reminder', { customerId: id }, ['commerce.messages.read'])).rejects.toThrow('access');
      expect((await run('list_customer_messages', { customerId: id })).summary).toContain('Sent by hand');
    });

    it('explains, pauses and settles, and never records money by settling', async () => {
      const id = await debtor('Agent Bina');
      const { answerId } = await pay(await linkFor(id), 100_000);
      expect((await run('explain_reminder_status', { customerId: id })).summary).toContain('not settled');
      const list = await run('list_customer_answers', { customerId: id });
      expect(list.summary).toContain('Agent Bina says they paid ₹1,000.00');
      expect((await run('list_customer_answers', {})).summary).toMatch(/and \d+ more/);
      expect((await run('list_notifications', {})).summary).toContain('Agent Bina');
      const close = await prepare('settle_customer_answer', { answerId, as: 'NOT_RECEIVED' });
      expect((await answers(id))[0]!.status).toBe('WAITING');
      await approve(close).expect(200);
      expect((await answers(id))[0]!.status).toBe('NOT_RECEIVED');
      expect(await owes(id)).toBe(500_000);
      await expect(run('settle_customer_answer', { answerId, as: 'KEPT' })).rejects.toThrow();

      const pause = await prepare('pause_customer_reminders', { customerId: id, until: day(9) });
      expect((await messages(id)).status.pause).toBeNull();
      await approve(pause).expect(200);
      expect((await messages(id)).status.pause).toMatchObject({ until: day(9) });

      const receipt = await prepare('stage_customer_receipt', { customerId: id, amountRupees: '1000', paymentMode: 'UPI', answerId });
      await approve(receipt).expect(200);
      expect(await owes(id)).toBe(400_000);
      expect((await answers(id))[0]!.status).toBe('ARRIVED');
    });
  });
});
