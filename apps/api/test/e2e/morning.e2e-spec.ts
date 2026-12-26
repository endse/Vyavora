import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CollectList, TodayFigures } from '@vyavora/contracts';
import { AgentToolsService } from '../../src/modules/agent/tools.service';
import { NotificationsService } from '../../src/modules/messaging/notifications.service';
import { RemindersService } from '../../src/modules/messaging/reminders.service';
import { PUSH_SENDER, SENDERS, type LogPushSender, type LogSender, type Senders } from '../../src/modules/messaging/senders';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
/** An hour in India, so many days from now. */
const at = (days: number, hour: number, minute = 0) => new Date(`${day(days)}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`);

/** One push each morning with what waits. Each test is a later morning of the same shop. */
describe('The morning summary', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let variantId: string;
  let notifications: NotificationsService;
  let reminders: RemindersService;
  let mail: LogSender;
  let pushes: LogPushSender;
  const phone = `device-${crypto.randomUUID()}`;

  const send = async (method: 'post' | 'put' | 'patch', url: string, body: object, as = call) => {
    const res = await as(method, url, { 'idempotency-key': crypto.randomUUID() }).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body.data;
  };
  const settings = (quietFrom: number, quietTo: number, more: object = {}) =>
    send('put', '/commerce/notifications/settings', { pushOn: true, summaryOn: true, quietFrom, quietTo, ...more });
  const debtor = async (displayName: string) => {
    const { id } = await send('post', '/commerce/customers', { displayName, email: `${short()}@customer.test`, creditLimitPaise: 100_000_000 });
    await send('post', '/commerce/sales', {
      saleDate: day(-20), customerId: id, lines: [{ variantId, quantity: '1000.000000' }], tenders: [{ tenderType: 'CREDIT', amountPaise: 100_000 }],
    });
    await send('put', `/commerce/customers/${id}/contact-settings`, {
      remindersOn: true, channelOrder: ['EMAIL', 'SMS', 'WHATSAPP'], language: 'EN', allowed: { EMAIL: true, SMS: false, WHATSAPP: false }, how: 'IN_PERSON',
    });
    return id as string;
  };
  const got = (token = phone) => pushes.sent.filter((p) => p.deviceToken === token);
  /** What arrives when two servers look at that moment together. */
  const look = async (now: Date, token = phone) => {
    const before = got(token).length;
    await Promise.all([notifications.pushWaiting(now), notifications.pushWaiting(now)]);
    return got(token).slice(before);
  };
  /** They say on the payment page that the amount is wrong. */
  const sayWrong = async (id: string) => {
    expect((await reminders.sendOne(shop.id, id, { by: 'RULE' }, {}, at(0, 12))).status).toBe('SENT');
    await api.http().post(`/api/v1/pay/${mail.sent.at(-1)!.link.split('/').at(-1)}/wrong`).send({}).expect(200);
  };

  beforeAll(async () => {
    process.env['PAY_PAGE_PER_MINUTE'] = '100000';
    api = await startApi();
    mail = api.app.get<Senders>(SENDERS, { strict: false }).EMAIL as LogSender;
    pushes = api.app.get<LogPushSender>(PUSH_SENDER, { strict: false });
    notifications = api.app.get(NotificationsService, { strict: false });
    reminders = api.app.get(RemindersService, { strict: false });
    owner = await api.register('morning-owner');
    shop = await api.createShop(owner, 'Asha Stores');
    call = api.as(owner, shop.id);
    variantId = (await send('post', '/commerce/products', { name: 'Secret item', taxRatePercent: '0', unitCode: 'PCS', variants: [{ name: 'Standard', sellingPricePaise: 100 }] })).variants[0].id;
    await send('put', '/commerce/reminders/rules', { on: true, live: true, fromHour: 0, toHour: 24, daysAfter: 1, gapDays: 7, maxCount: 5 });
    await settings(22, 8);
  });
  afterAll(async () => {
    await send('put', '/commerce/reminders/rules', { on: false, live: false, fromHour: 0, toHour: 24, daysAfter: 1, gapDays: 7, maxCount: 5 });
    await api.app.close();
  });

  it('waits for a phone, and says nothing when nothing waits', async () => {
    await debtor('Ramesh Secret');
    expect(await look(at(1, 9))).toEqual([]);
    await send('put', '/commerce/notifications/device', { token: phone, platform: 'ANDROID' });
    const other = await api.createShop(owner, 'Empty Stores');
    // Only the shop with something waiting. The day before, so the first real summary is still to come.
    expect((await look(at(1, 7, 59)))).toEqual([]);
    const sent = await look(at(1, 8));
    expect(sent).toMatchObject([{
      title: 'This morning at Asha Stores', body: '1 customer to collect from', tag: `morning-${shop.id}`, channel: 'morning', quiet: false,
      data: { businessId: shop.id, open: 'today' },
    }]);
    expect(sent[0]!.data['businessId']).not.toBe(other.id);
    expect(await look(at(1, 9))).toEqual([]);
  });

  it('comes again only when something is new, and then lists everything, without names or amounts', async () => {
    expect(await look(at(2, 8))).toEqual([]);
    const real = mail.send;
    const id = await debtor('Bina Secret');
    try {
      mail.send = async () => ({ status: 'FAILED', why: 'Refused' });
      expect((await reminders.sendOne(shop.id, id, { by: 'RULE' }, {}, at(0, 12))).status).toBe('FAILED');
    } finally {
      mail.send = real;
    }
    const [push, ...more] = await look(at(3, 8));
    expect(more).toEqual([]);
    expect(push!.body).toBe('2 customers to collect from\n1 reminder did not arrive');
    expect(JSON.stringify(push)).not.toMatch(/Secret|₹/);
    const list = (await call('get', '/commerce/books/collect').expect(200)).body.data as CollectList;
    expect(list.rows.filter((r) => r.reminderFailed).map((r) => r.customerId)).toEqual([id]);
    const { kpis } = (await call('get', '/commerce/dashboard').expect(200)).body.data as TodayFigures;
    expect(kpis).toMatchObject({ toCollectCount: 2, failedRemindersCount: 1, missedPromisesCount: 0 });

    // One who promised is left alone until that day has passed.
    await send('put', `/commerce/customers/${id}/promise`, { promisedOn: day(4) });
    expect(await look(at(4, 8))).toEqual([]);
    expect((await look(at(5, 8)))[0]!.body).toContain('1 customer missed the promised date');
  });

  it('takes the answers of the night with it, and leaves them alone when nothing else is new', async () => {
    const night = async (name: string) => {
      const id = await debtor(name);
      await sayWrong(id);
      // It came while the phone was quiet.
      await api.db.withTenant(shop.id, (tx) => tx.execute(sql`UPDATE notifications SET push_status = 'WAITING', push_at = ${at(6, 8).toISOString()}::timestamptz WHERE customer_id = ${id}`));
      return id;
    };
    await night('Chetan Secret');
    const joined = await look(at(6, 8));
    expect(joined).toHaveLength(1);
    expect(joined[0]!.body).toContain('1 customer answer to settle');
    expect(joined[0]!.body).not.toContain('Secret');

    const id = await night('Divya Secret');
    // The shop knows this customer already, so only the answer is news.
    await api.db.withTenant(shop.id, (tx) => tx.execute(sql`UPDATE morning_summaries SET told = told || ${`collect:${id}`}::text`));
    const alone = await look(at(7, 8));
    expect(alone).toMatchObject([{ title: expect.stringContaining('Divya Secret') }]);
    expect(alone).toHaveLength(1);
  });

  it('follows the hours and the switches', async () => {
    await debtor('Esha');
    await settings(22, 8, { summaryOn: false });
    expect(await look(at(8, 8))).toEqual([]);
    await settings(22, 8, { pushOn: false });
    expect(await look(at(8, 8))).toEqual([]);
    // Without quiet hours it comes at 8, and not hours late.
    await settings(0, 0);
    expect(await look(at(8, 7, 59))).toEqual([]);
    expect(await look(at(8, 12))).toEqual([]);
    expect(await look(at(8, 11, 59))).toHaveLength(1);
    await debtor('Farah');
    await settings(23, 6);
    expect(await look(at(9, 5, 59))).toEqual([]);
    expect(await look(at(9, 6))).toHaveLength(1);
    await call('put', '/commerce/notifications/settings').send({ pushOn: true, quietFrom: 1, quietTo: 2 }).expect(400);
  });

  it('tells it the next day when the push failed', async () => {
    await settings(22, 8);
    await debtor('Gita');
    const real = pushes.send;
    try {
      pushes.send = async () => 'FAILED';
      expect(await look(at(10, 8))).toEqual([]);
    } finally {
      pushes.send = real;
    }
    // Not again and again on the same day.
    expect(await look(at(10, 9))).toEqual([]);
    expect(await look(at(11, 8))).toHaveLength(1);
  });

  it('is for owners only, each on their own', async () => {
    const partner = await api.addMember(owner, shop, 'morning-partner', shop.roleIds['OWNER']!);
    const manager = await api.addMember(owner, shop, 'morning-manager', shop.roleIds['MANAGER']!);
    const [theirs, managers] = [`device-${crypto.randomUUID()}`, `device-${crypto.randomUUID()}`];
    await send('put', '/commerce/notifications/device', { token: theirs, platform: 'ANDROID' }, api.as(partner, shop.id));
    await send('put', '/commerce/notifications/device', { token: managers, platform: 'ANDROID' }, api.as(manager, shop.id));
    const mine = got().length;
    expect(await look(at(12, 8), theirs)).toHaveLength(1);
    // Nothing is new to the first owner.
    expect(got()).toHaveLength(mine);
    expect(got(managers)).toEqual([]);
  });

  it('can be read by the assistant, which sends nothing', async () => {
    await call('post', '/assistant/messages').send({ text: "Today's sales" }).expect(201);
    const { rows } = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT id FROM agent_runs WHERE business_id = ${shop.id} LIMIT 1`));
    const run = (permissions: string[]) => api.app.get(AgentToolsService).run(
      { businessId: shop.id, userId: owner.id, email: owner.email, permissions, runId: rows[0]!['id'] as string, sessionId: crypto.randomUUID() }, 'get_morning_summary', {},
    );
    const before = pushes.sent.length;
    const { summary } = await run(['accounting.reports.read', 'commerce.inventory.read']);
    expect(summary).toMatch(/customers to collect from/);
    expect(summary).not.toContain('Secret');
    await expect(run(['business.read'])).rejects.toThrow('access');
    expect(pushes.sent).toHaveLength(before);
  });
});
