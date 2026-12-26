import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import * as QRCode from 'qrcode';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readUpiText, type PaymentRequest, type PaymentRequestWithQr } from '@vyavora/contracts';
import { AgentToolsService } from '../../src/modules/agent/tools.service';
import { PaymentRequestsService } from '../../src/modules/commerce/payment-requests.service';
import { readQrs } from '../../src/modules/commerce/qr-reader';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
const TODAY = day(0);
const SHOP_QR = 'upi://pay?pa=testshop@okbank&pn=Test%20Kirana%20%26%20Sons&mc=5411&tr=OLD&am=5.00&sign=abc';

/** Reads the picture back, as a phone would. */
const scan = async (qr: string) => {
  const [text] = await readQrs(Buffer.from(qr.split(',')[1]!, 'base64'));
  return { text: text!, part: (name: string) => new URLSearchParams(text!.split('?')[1]).get(name) };
};

describe('Paying by the shop’s UPI QR', () => {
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
  const customer = (displayName: string) => send('post', '/commerce/customers', { displayName, creditLimitPaise: 100_000_000 });
  const credit = (customerId: string, paise: number) =>
    send('post', '/commerce/sales', {
      saleDate: TODAY, customerId, lines: [{ variantId, quantity: `${paise / 100}.000000` }], tenders: [{ tenderType: 'CREDIT', amountPaise: paise }],
    });
  const ask = (customerId: string, more: object = {}): Promise<PaymentRequestWithQr> => send('post', '/commerce/payment-requests', { customerId, ...more });
  const requests = async (query = ''): Promise<PaymentRequest[]> => (await read(`/commerce/payment-requests${query}`)).requests;
  const money = (customerId: string, amountPaise: number, more: object = {}) =>
    call('post', '/commerce/payments/received', { 'idempotency-key': crypto.randomUUID() }).send({ customerId, mode: 'UPI', amountPaise, date: TODAY, ...more });
  const owes = async (id: string) => (await read(`/commerce/customers/${id}`)).customer.outstandingPaise;
  const upload = (bytes: Buffer, name = 'qr.png') => call('post', '/commerce/upi/read-qr').attach('file', bytes, name);

  beforeAll(async () => {
    process.env['AGENT_POSTING_ENABLED'] = 'true';
    api = await startApi();
    owner = await api.register('qr-owner');
    shop = await api.createShop(owner, `QR ${short()}`);
    call = api.as(owner, shop.id);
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

  describe('setting it up', () => {
    it('reads the shop’s own QR exactly, and says what is wrong with a photo it cannot use', async () => {
      const res = await upload(await QRCode.toBuffer(SHOP_QR, { width: 400 })).expect(200);
      expect(res.body.data).toEqual({ upiId: 'testshop@okbank', name: 'Test Kirana & Sons', merchantCode: '5411' });
      const why = async (bytes: Buffer) => (await upload(bytes).expect(400)).body.error.message as string;
      expect(await why(await QRCode.toBuffer('https://example.com', { width: 400 }))).toContain('not a UPI one');
      expect(await why(Buffer.from('%PDF-1.4 not a photo'))).toContain('JPG or PNG');
      const huge = await QRCode.toBuffer(SHOP_QR, { width: 400 });
      huge.writeUInt32BE(60_000, 16);
      huge.writeUInt32BE(60_000, 20);
      expect(await why(huge)).toContain('too large');
      // A header with nothing behind it.
      expect(await why(huge.subarray(0, 30))).toContain('too large');
      await call('post', '/commerce/upi/read-qr').expect(400);
      expect((await read('/commerce/upi')).upi).toBeNull();
    });

    it('stays off until the ₹1 payment arrived, and goes off again when the ID changes', async () => {
      const { id } = await customer('Early');
      await credit(id, 10000);
      await call('post', '/commerce/payment-requests').send({ customerId: id }).expect(400);
      await call('get', '/commerce/upi/test-qr').expect(400);

      const upi = { upiId: 'testshop@okbank', name: 'Test Kirana & Sons', merchantCode: '5411' };
      expect((await send('put', '/commerce/upi', { upi })).upi).toEqual({ ...upi, checkedAt: null });
      await call('post', '/commerce/payment-requests').send({ customerId: id }).expect(400);
      await call('post', '/commerce/upi/qr').send({ amountPaise: 500 }).expect(400);

      const test = await scan((await read('/commerce/upi/test-qr')).qr);
      expect([test.part('pa'), test.part('am')]).toEqual(['testshop@okbank', '1.00']);
      await call('post', '/commerce/upi/checked').send({ upiId: 'other@okbank' }).expect(409);
      const { upi: checked } = await send('post', '/commerce/upi/checked', { upiId: 'testshop@okbank' });
      expect(checked.checkedAt).toBeTruthy();
      expect((await send('put', '/commerce/upi', { upi })).upi.checkedAt).toBe(checked.checkedAt);

      const waiting = await ask(id);
      expect(waiting.qr).toBeTruthy();
      expect((await send('put', '/commerce/upi', { upi: { ...upi, upiId: 'new@okbank' } })).upi.checkedAt).toBeNull();
      // Nobody should scan the old ID now, but the money may already be on its way.
      expect(await read(`/commerce/payment-requests/${waiting.id}`)).toMatchObject({ status: 'WAITING', qr: null });
      await send('put', '/commerce/upi', { upi: null });
      expect((await read('/commerce/upi')).upi).toBeNull();

      await send('put', '/commerce/upi', { upi });
      await send('post', '/commerce/upi/checked', { upiId: upi.upiId });
      await send('post', `/commerce/payment-requests/${waiting.id}/close`, { as: 'CANCELLED' });
    });
  });

  describe('asking', () => {
    it('makes a QR that reads back as the shop, the reference and the exact paise', async () => {
      const { id, customerNumber } = await customer('Exact');
      const bill = await credit(id, 123400);
      const number = `C-${String(customerNumber).padStart(4, '0')}`;
      const all = await ask(id, { amountPaise: 123321 });
      expect(all).toMatchObject({ status: 'WAITING', amountPaise: 123321, reference: number, customerNumber });
      const qr = await scan(all.qr!);
      expect(qr.text.startsWith('upi://pay?pa=testshop@okbank&')).toBe(true);
      expect([qr.part('pn'), qr.part('mc'), qr.part('am'), qr.part('cu'), qr.part('tn')]).toEqual(['Test Kirana & Sons', '5411', '1233.21', 'INR', number]);
      expect(qr.part('tr')).toBe(all.id.replaceAll('-', ''));
      // Without a smallest amount, the payer's app keeps the amount fixed.
      expect(qr.part('mam')).toBeNull();

      const forBill = await ask(id, { saleId: bill.id });
      expect(forBill).toMatchObject({ amountPaise: 123400, invoiceNumber: bill.invoiceNumber, reference: `${number} ${bill.invoiceNumber}` });
      expect((await read(`/commerce/sales/${bill.id}`)).duePaise).toBe(123400);

      const counter = await scan((await send('post', '/commerce/upi/qr', { amountPaise: 705 })).qr);
      expect(counter.part('am')).toBe('7.05');
    });

    it('starts at everything owed, shows the same QR again, and replaces it for another amount', async () => {
      const { id } = await customer('Changes');
      await call('post', '/commerce/payment-requests').send({ customerId: id }).expect(400);
      const bill = await credit(id, 50000);
      const first = await ask(id);
      expect(first.amountPaise).toBe(50000);
      expect((await ask(id)).id).toBe(first.id);
      expect((await ask(id, { amountPaise: 50000 })).id).toBe(first.id);
      const second = await ask(id, { amountPaise: 20000 });
      expect(second.id).not.toBe(first.id);
      expect(await read(`/commerce/payment-requests/${first.id}`)).toMatchObject({ status: 'REPLACED', qr: null });
      expect(await owes(id)).toBe(50000);
      await call('post', '/commerce/payment-requests').send({ customerId: id, amountPaise: 50001 }).expect(400);
      await call('post', '/commerce/payment-requests').send({ customerId: id, amountPaise: 10.5 }).expect(400);

      // A part paid bill asks only for the rest, and never for more than the customer owes in all.
      expect((await money(id, 30000)).status).toBe(201);
      expect((await ask(id, { saleId: bill.id })).amountPaise).toBe(20000);
      const { id: other } = await customer('Other');
      await credit(other, 100);
      await call('post', '/commerce/payment-requests').send({ customerId: other, saleId: bill.id }).expect(404);
    });

    it('keeps one waiting for each customer when several are asked for at once', async () => {
      const { id } = await customer('Rush');
      await credit(id, 50000);
      const made = await Promise.all([10000, 20000, 30000, 40000].map((amountPaise) => ask(id, { amountPaise })));
      const mine = (await requests()).filter((r) => r.customerId === id);
      expect(mine).toHaveLength(4);
      expect(new Set(made.map((m) => m.id)).size).toBe(4);
      expect(mine.filter((r) => r.status === 'WAITING')).toHaveLength(1);
    });
  });

  describe('money arriving', () => {
    it('makes one receipt however often Money arrived is pressed', async () => {
      const { id } = await customer('Twice');
      await credit(id, 50000);
      const request = await ask(id);
      expect(await owes(id)).toBe(50000);
      const before = (await read('/commerce/dashboard')).kpis.paymentsToCheckCount;
      const tries = await Promise.all([1, 2, 3].map(() => money(id, 50000, { paymentRequestId: request.id })));
      expect(tries.map((t) => t.status).sort()).toEqual([201, 409, 409]);
      expect(await owes(id)).toBe(0);
      const receipt = tries.find((t) => t.status === 201)!.body.data;
      expect(await read(`/commerce/payment-requests/${request.id}`)).toMatchObject({ status: 'ARRIVED', receiptNumber: receipt.number, qr: null });
      expect((await read('/commerce/dashboard')).kpis.paymentsToCheckCount).toBe(before - 1);
      await call('post', `/commerce/payment-requests/${request.id}/close`).send({ as: 'NOT_RECEIVED' }).expect(409);

      // The same tap sent again by a weak connection answers the same.
      await credit(id, 7000);
      const again = await ask(id);
      const key = { 'idempotency-key': crypto.randomUUID() };
      const body = { customerId: id, mode: 'UPI', amountPaise: 7000, date: TODAY, paymentRequestId: again.id };
      const [a, b] = [await call('post', '/commerce/payments/received', key).send(body), await call('post', '/commerce/payments/received', key).send(body)];
      expect([a.status, b.status, b.body.data.number]).toEqual([201, 201, a.body.data.number]);
      expect(await owes(id)).toBe(0);
    });

    it('takes money once on a QR that was replaced, cancelled or called not received', async () => {
      const { id } = await customer('Late money');
      await credit(id, 90000);
      const replaced = await ask(id, { amountPaise: 30000 });
      const cancelled = await ask(id, { amountPaise: 20000 });
      await send('post', `/commerce/payment-requests/${cancelled.id}/close`, { as: 'CANCELLED' });
      const missed = await ask(id, { amountPaise: 10000 });
      await send('post', `/commerce/payment-requests/${missed.id}/close`, { as: 'NOT_RECEIVED' });
      await send('post', `/commerce/payment-requests/${missed.id}/close`, { as: 'NOT_RECEIVED' });
      await call('post', `/commerce/payment-requests/${missed.id}/close`).send({ as: 'CANCELLED' }).expect(409);
      expect(await owes(id)).toBe(90000);
      for (const r of [replaced, cancelled, missed]) {
        expect((await money(id, r.amountPaise, { paymentRequestId: r.id })).status).toBe(201);
        expect((await money(id, r.amountPaise, { paymentRequestId: r.id })).status).toBe(409);
      }
      expect(await owes(id)).toBe(30000);
    });

    it('records what really came, more or less, and refuses a QR of someone else', async () => {
      const { id } = await customer('Differs');
      const oldest = await credit(id, 10000);
      const newest = await credit(id, 40000);
      const less = await ask(id);
      expect((await money(id, 15000, { paymentRequestId: less.id })).body.data.outstandingPaise).toBe(35000);
      expect((await read(`/commerce/sales/${oldest.id}`)).duePaise).toBe(0);
      expect((await read(`/commerce/sales/${newest.id}`)).duePaise).toBe(35000);
      const more = await ask(id);
      expect((await money(id, 40000, { paymentRequestId: more.id })).body.data.outstandingPaise).toBe(-5000);

      const { id: other } = await customer('Someone');
      await credit(other, 5000);
      await credit(id, 9000);
      const mine = await ask(id);
      expect(mine.amountPaise).toBe(4000);
      expect((await money(other, 4000, { paymentRequestId: mine.id })).status).toBe(400);
      expect((await money(id, 4000, { paymentRequestId: mine.id, mode: 'CASH' })).status).toBe(400);
      expect((await money(id, 4000, { paymentRequestId: crypto.randomUUID() })).status).toBe(404);
      expect(await read(`/commerce/payment-requests/${mine.id}`)).toMatchObject({ status: 'WAITING' });
    });

    it('never lets the database change what a QR asked for, or reopen one', async () => {
      const { id } = await customer('Fixed');
      await credit(id, 10000);
      const request = await ask(id);
      const run = (statement: ReturnType<typeof sql>) => api.db.withTenant(shop.id, (tx) => tx.execute(statement));
      const refused = (statement: ReturnType<typeof sql>) => expect(run(statement)).rejects.toThrow();
      await refused(sql`UPDATE payment_requests SET amount_paise = 1 WHERE id = ${request.id}`);
      await refused(sql`DELETE FROM payment_requests WHERE id = ${request.id}`);
      await refused(sql`UPDATE payment_requests SET status = 'ARRIVED', closed_at = NOW() WHERE id = ${request.id}`);
      await send('post', `/commerce/payment-requests/${request.id}/close`, { as: 'CANCELLED' });
      await refused(sql`UPDATE payment_requests SET status = 'WAITING', closed_at = NULL WHERE id = ${request.id}`);
    });
  });

  describe('on paper', () => {
    const images = (pdf: Buffer) => pdf.toString('latin1').split('/Subtype /Image').length - 1;
    const pdf = async (url: string) => {
      const res = await call('get', url).buffer(true).parse((r, done) => {
        const parts: Buffer[] = [];
        r.on('data', (c: Buffer) => parts.push(c));
        r.on('end', () => done(null, Buffer.concat(parts)));
      }).expect(200);
      return res.body as Buffer;
    };

    it('prints a QR for what is due, but not on a trial copy, a paid bill or an old statement', async () => {
      const { id } = await customer('Paper');
      const bill = await credit(id, 60000);
      const billPdf = `/commerce/sales/${bill.id}/bill.pdf`;
      const statement = (to: string) => `/commerce/customers/${id}/statement.pdf?from=${day(-30)}&to=${to}`;
      expect(images(await pdf(billPdf))).toBe(0);
      expect(images(await pdf(statement(TODAY)))).toBe(0);

      await send('patch', `/businesses/${shop.id}`, { billTrialCopy: false });
      expect(images(await pdf(billPdf))).toBeGreaterThan(0);
      expect(images(await pdf(`${billPdf}?paper=A5`))).toBeGreaterThan(0);
      expect(images(await pdf(statement(TODAY)))).toBeGreaterThan(0);
      expect(images(await pdf(statement(day(-1))))).toBe(0);
      expect((await requests()).filter((r) => r.customerId === id)).toEqual([]);

      const printed = () => api.db.withTenant(shop.id, (tx) =>
        api.app.get(PaymentRequestsService).printedQrInTx(tx, shop.id, { of: bill.id, reference: 'C-0001 INV-1', amountPaise: 60005 }));
      const [text] = await readQrs((await printed())!.image);
      expect(readUpiText(text!)).toMatchObject({ upiId: 'testshop@okbank' });
      expect(text).toContain('am=600.05');
      expect(await readQrs((await printed())!.image)).toEqual([text]);

      expect((await money(id, 60000)).status).toBe(201);
      expect(images(await pdf(billPdf))).toBe(0);
      expect(images(await pdf(statement(TODAY)))).toBe(0);
    });
  });

  it('keeps a cashier and another shop out', async () => {
    const { id } = await customer('Private');
    await credit(id, 10000);
    const request = await ask(id);
    const other = await api.createShop(owner, `Other ${short()}`);
    const there = api.as(owner, other.id);
    await there('get', `/commerce/payment-requests/${request.id}`).expect(404);
    await there('post', `/commerce/payment-requests/${request.id}/close`).send({ as: 'CANCELLED' }).expect(404);
    expect((await read('/commerce/payment-requests', there)).requests).toEqual([]);
    expect((await read('/commerce/upi', there)).upi).toBeNull();

    const cashier = await api.addMember(owner, shop, 'qr-cashier', shop.roleIds['CASHIER']!);
    const till = api.as(cashier, shop.id);
    await till('get', '/commerce/payment-requests').expect(403);
    await till('post', '/commerce/payment-requests').send({ customerId: id }).expect(403);
    await till('put', '/commerce/upi').send({ upi: null }).expect(403);
    await till('post', '/commerce/upi/checked').send({ upiId: 'testshop@okbank' }).expect(403);
    await till('post', '/commerce/upi/qr').send({ amountPaise: 500 }).expect(200);
    expect((await read('/commerce/dashboard', till)).kpis.paymentsToCheckCount ?? null).toBeNull();
  });

  it('draws a business card, with the QR only after its ₹1 test', async () => {
    const mine = await api.createShop(owner, `Card ${short()}`);
    const here = api.as(owner, mine.id);
    const card = async (as = here) => (await read('/commerce/business-card', as)).card;
    const codes = async (as = here) => {
      const res = await as('get', '/commerce/business-card.png').buffer(true).parse((r, done) => {
        const parts: Buffer[] = [];
        r.on('data', (part: Buffer) => parts.push(part));
        r.on('end', () => done(null, Buffer.concat(parts)));
      }).expect(200);
      expect(res.headers['content-type']).toBe('image/png');
      return readQrs(res.body as Buffer);
    };
    expect(await card()).toMatchObject({ qr: 'NOT_ADDED' });
    expect(await codes()).toEqual([]);

    await here('patch', `/businesses/${mine.id}`).send({ displayName: 'शर्मा किराना', phone: '98220 12345', address: 'Main Road, Pune' }).expect(200);
    const upi = { upiId: 'card@okbank', name: 'Sharma', merchantCode: null };
    await send('put', '/commerce/upi', { upi }, here);
    expect(await card()).toMatchObject({ name: 'शर्मा किराना', address: 'Main Road, Pune', qr: 'NOT_TESTED' });
    expect(await codes()).toEqual([]);
    await send('post', '/commerce/upi/checked', { upiId: upi.upiId }, here);
    expect(await card()).toMatchObject({ qr: 'ON' });
    expect(await codes()).toEqual(['upi://pay?pa=card@okbank&pn=Sharma&cu=INR']);
    // Another ID is off the card until it too was tested.
    await send('put', '/commerce/upi', { upi: { ...upi, upiId: 'new@okbank' } }, here);
    expect(await codes()).toEqual([]);

    // Better no card than one with boxes for letters.
    await here('patch', `/businesses/${mine.id}`).send({ displayName: 'ਸ਼ਰਮਾ ਕਰਿਆਨਾ' }).expect(200);
    const refused = await here('get', '/commerce/business-card').expect(400);
    expect(refused.body.error.message).toContain('The shop name has other letters');

    const stranger = await api.register('card-stranger');
    await api.as(stranger, mine.id)('get', '/commerce/business-card.png').expect(403);
  });

  describe('the assistant', () => {
    let runId: string;
    beforeAll(async () => {
      await call('post', '/assistant/messages').send({ text: "Today's sales" }).expect(201);
      const { rows } = await api.db.withTenant(shop.id, (tx) => tx.execute(sql`SELECT id FROM agent_runs WHERE business_id = ${shop.id} LIMIT 1`));
      runId = rows[0]!['id'] as string;
    });
    const RIGHTS = ['accounting.reports.read', 'accounting.subledger.write', 'commerce.customers.read'];
    const run = (tool: string, args: object, permissions = RIGHTS) =>
      api.app.get(AgentToolsService).run({ businessId: shop.id, userId: owner.id, email: owner.email, permissions, runId, sessionId: crypto.randomUUID() }, tool, args);
    const approve = (a: { id: string; payloadHash: string }) => call('post', `/assistant/actions/${a.id}/approve`).send({ payloadHash: a.payloadHash });
    type Prepared = { id: string; payloadHash: string; preview: { warnings: string[] } };

    it('tells what the business card shows, and sends nothing', async () => {
      const { summary, payload } = await run('get_business_card', {}, ['business.read']);
      expect(summary).toContain('Nothing has been sent');
      expect(summary).toContain('Open Settings');
      expect(payload['card']).toEqual((await read('/commerce/business-card')).card);
      await expect(run('get_business_card', {}, ['commerce.catalog.read'])).rejects.toThrow('access');
    });

    it('asks and records only after a person approves, and each once', async () => {
      const { id } = await customer('Agent QR');
      await credit(id, 80000);
      const mine = async () => (await requests()).filter((r) => r.customerId === id);
      const asked = (await run('prepare_payment_request', { customerId: id, amountRupees: '500' })).payload['action'] as Prepared;
      expect(await mine()).toEqual([]);
      const done = await approve(asked).expect(200);
      expect(done.body.data.result.entityType).toBe('payment_request');
      await approve(asked).expect(200);
      const [request] = await mine();
      expect(await mine()).toHaveLength(1);
      expect(request).toMatchObject({ amountPaise: 50000, status: 'WAITING' });

      const list = await run('list_payment_requests', {});
      expect(list.summary).toContain('Agent QR');
      expect(list.summary).toContain('has to check');
      expect(list.refs.some((r) => r.id === id)).toBe(true);
      await expect(run('list_payment_requests', {}, ['commerce.catalog.read'])).rejects.toThrow('access');

      // Without the QR it warns; with it, approving closes the QR.
      const loose = (await run('stage_customer_receipt', { customerId: id, amountRupees: '500', paymentMode: 'UPI' })).payload['action'] as Prepared;
      expect(loose.preview.warnings.join()).toContain('still waiting');
      await expect(run('stage_customer_receipt', { customerId: id, amountRupees: '500', paymentMode: 'CASH', paymentRequestId: request!.id })).rejects.toThrow('UPI');
      const receipt = (await run('stage_customer_receipt', { customerId: id, amountRupees: '500', paymentMode: 'UPI', paymentRequestId: request!.id })).payload['action'] as Prepared;
      expect(receipt.preview.warnings.join()).toContain('Approve only after');
      expect(await owes(id)).toBe(80000);
      await approve(receipt).expect(200);
      expect(await owes(id)).toBe(30000);
      expect((await mine())[0]).toMatchObject({ status: 'ARRIVED' });
      await approve(loose).expect(409);
      await expect(run('stage_customer_receipt', { customerId: id, amountRupees: '500', paymentMode: 'UPI', paymentRequestId: request!.id })).rejects.toThrow('already recorded');
      expect(await owes(id)).toBe(30000);
    });
  });
});
