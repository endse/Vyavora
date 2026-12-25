import 'reflect-metadata';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { short, startApi, type Api, type Shop, type TestUser } from './support';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
/** A file of the given size that starts like a photo and is different every time. */
const photo = (size = 2000) => Buffer.concat([JPEG, crypto.randomBytes(size - JPEG.length)]);

describe('Bill files, photo bills and customer history', () => {
  let api: Api;
  let owner: TestUser;
  let shop: Shop;
  let call: ReturnType<Api['as']>;
  let variantId: string;

  const key = () => ({ 'idempotency-key': crypto.randomUUID() });
  const sell = (body: object = {}, headers = key()) =>
    call('post', '/commerce/sales', headers).send({ saleDate: '2026-05-10', lines: [{ variantId, quantity: '1.000000' }], ...body });
  const newSale = async (body: object = {}) => {
    const res = await sell(body);
    expect(res.status).toBe(201);
    return res.body.data;
  };
  const newCustomer = async (name = 'Ravi') =>
    (await call('post', '/commerce/customers').send({ displayName: `${name} ${short()}` }).expect(201)).body.data;
  const newPhotoBill = async (body: object = {}) =>
    (await call('post', '/commerce/photo-bills', key()).send(body).expect(201)).body.data;
  const upload = (entityType: string, entityId: string, bytes = photo(), fileName = 'bill.jpg', as = call) =>
    as('post', '/attachments').field('entityType', entityType).field('entityId', entityId).attach('file', bytes, fileName);
  const filesOf = async (entityType: string, entityId: string) =>
    (await call('get', `/attachments?entityType=${entityType}&entityId=${entityId}`).expect(200)).body.data.attachments;
  const saleDetail = async (id: string) => (await call('get', `/commerce/sales/${id}`).expect(200)).body.data;
  /** Lists come as `data`, with `pagination` under `meta`. */
  const page = async (path: string) => {
    const { data, meta } = (await call('get', path).expect(200)).body;
    return { items: data, pagination: meta.pagination };
  };
  const history = (customerId: string, query = '') => page(`/commerce/customers/${customerId}/history${query}`);
  const onHand = async () =>
    Number((await call('post', '/commerce/sales/quote').send({ saleDate: '2026-05-10', lines: [{ variantId, quantity: '1.000000' }] })
      .expect(200)).body.data.lines[0].onHandQty);

  beforeAll(async () => {
    api = await startApi();
    owner = await api.register('files-owner');
    shop = await api.createShop(owner, `Files ${short()}`);
    call = api.as(owner, shop.id);
    const name = `Elbow ${short()}`;
    await call('post', '/commerce/products/import', key()).send({
      asOfDate: '2026-04-01', costIncludesTax: true,
      rows: [{ name, hsnSac: '3917', taxRatePercent: '18.0000', unitCode: 'PCS', costPaise: 5000, sellingPricePaise: 10000, openingQty: '500.000000' }],
    }).expect(201);
    const list = (await call('get', '/commerce/products').expect(200)).body.data.products;
    variantId = list.find((p: { name: string }) => p.name === name).variants[0].id;
  });
  afterAll(async () => {
    await api.app.close();
  });

  describe('files on a bill', () => {
    it('takes a photo over 1 MB with a Hindi name and gives the same bytes back', async () => {
      const sale = await newSale();
      const bytes = photo(4 * 1024 * 1024);
      const added = (await upload('SALE', sale.id, bytes, 'बिल 12.jpg').expect(201)).body.data;
      expect(added).toMatchObject({ fileName: 'बिल 12.jpg', mimeType: 'image/jpeg', kind: 'image', sizeBytes: bytes.length });

      const got = await call('get', `/attachments/${added.id}/content`).buffer(true).parse((res, done) => {
        const parts: Buffer[] = [];
        res.on('data', (c: Buffer) => parts.push(c));
        res.on('end', () => done(null, Buffer.concat(parts)));
      }).expect(200);
      expect(bytes.equals(got.body as Buffer)).toBe(true);
      expect(got.headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' });
      expect(got.headers['content-disposition']).toContain(encodeURIComponent('बिल'));
      expect((await saleDetail(sale.id)).attachments).toMatchObject([{ id: added.id, fileName: 'बिल 12.jpg' }]);
    });

    it('refuses a file that is not a photo or PDF, whatever it is called, and one that is too big or empty', async () => {
      const sale = await newSale();
      for (const bytes of [Buffer.from('<svg onload="alert(1)"/>'), Buffer.from('<html></html>'), Buffer.alloc(0)]) {
        const res = await upload('SALE', sale.id, bytes, 'bill.jpg');
        expect(res.status).toBe(400);
      }
      const big = await upload('SALE', sale.id, photo(10 * 1024 * 1024 + 1));
      expect(big.status).toBe(413);
      expect(big.body.error.code).toBe('VALIDATION_ERROR');
      await upload('SALE', sale.id, photo(10 * 1024 * 1024)).expect(201);
      await call('post', '/attachments').send({}).expect(400);
      await upload('SALE', crypto.randomUUID()).expect(404);
      await upload('WRONG', sale.id).expect(400);
      expect(await filesOf('SALE', sale.id)).toHaveLength(1);
    });

    it('keeps one copy when the same file is sent twice, and stops at ten even when sent together', async () => {
      const sale = await newSale();
      const same = photo();
      const twice = await Promise.all([upload('SALE', sale.id, same), upload('SALE', sale.id, same)]);
      expect(twice.map((r) => r.status)).toEqual([201, 201]);
      expect(twice[0]!.body.data.id).toBe(twice[1]!.body.data.id);

      const statuses = (await Promise.all(Array.from({ length: 12 }, () => upload('SALE', sale.id)))).map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(9);
      expect(statuses.filter((s) => s === 409)).toHaveLength(3);
      expect(await filesOf('SALE', sale.id)).toHaveLength(10);
    });

    it('hides a removed file but keeps it, with who and when, and can bring it back', async () => {
      const sale = await newSale();
      const { id } = (await upload('SALE', sale.id).expect(201)).body.data;
      await call('delete', `/attachments/${id}`).expect(200);
      await call('delete', `/attachments/${id}`).expect(404);
      await call('get', `/attachments/${id}/content`).expect(404);
      expect(await filesOf('SALE', sale.id)).toEqual([]);
      expect((await saleDetail(sale.id)).attachments).toEqual([]);

      const kept = await api.db.withTenant(shop.id, (tx) =>
        tx.execute(sql`SELECT removed_at, removed_by_actor_id FROM document_attachments WHERE id = ${id}`));
      expect(kept.rows[0]).toMatchObject({ removed_by_actor_id: owner.id });
      expect(kept.rows[0]!.removed_at).toBeTruthy();
      await expect(
        api.db.withTenant(shop.id, (tx) => tx.execute(sql`DELETE FROM document_attachments WHERE id = ${id}`)),
      ).rejects.toThrow();

      await call('post', `/attachments/${id}/restore`).expect(200);
      await call('post', `/attachments/${id}/restore`).expect(404);
      await call('get', `/attachments/${id}/content`).expect(200);
      expect(await filesOf('SALE', sale.id)).toHaveLength(1);
    });

    it('follows the role: a cashier handles sales files only, a viewer only looks, another shop sees nothing', async () => {
      const sale = await newSale();
      const { id } = (await upload('SALE', sale.id).expect(201)).body.data;
      const photoBill = await newPhotoBill();
      const cashier = api.as(await api.addMember(owner, shop, 'files-cashier', shop.roleIds['CASHIER']!), shop.id);
      const viewer = api.as(await api.addMember(owner, shop, 'files-viewer', shop.roleIds['VIEWER']!), shop.id);

      await upload('SALE', sale.id, photo(), 'a.jpg', cashier).expect(201);
      await upload('SUPPLIER_BILL', crypto.randomUUID(), photo(), 'a.jpg', cashier).expect(403);
      await cashier('get', '/attachments?entityType=SUPPLIER_BILL').expect(403);
      await viewer('get', `/attachments/${id}/content`).expect(200);
      await upload('SALE', sale.id, photo(), 'a.jpg', viewer).expect(403);
      await viewer('delete', `/attachments/${id}`).expect(403);
      await viewer('post', '/commerce/photo-bills').send({}).expect(403);
      await viewer('post', `/commerce/sales/${sale.id}/customer`).send({ customerId: crypto.randomUUID() }).expect(403);

      const stranger = await api.register('files-stranger');
      const theirs = await api.createShop(stranger, `Other ${short()}`);
      const other = api.as(stranger, theirs.id);
      const customer = await newCustomer();
      await other('get', `/attachments/${id}/content`).expect(404);
      await other('delete', `/attachments/${id}`).expect(404);
      await upload('SALE', sale.id, photo(), 'a.jpg', other).expect(404);
      await upload('PHOTO_BILL', photoBill.id, photo(), 'a.jpg', other).expect(404);
      expect((await other('get', '/attachments').expect(200)).body.data.attachments).toEqual([]);
      await other('get', `/commerce/photo-bills/${photoBill.id}`).expect(404);
      await other('post', `/commerce/photo-bills/${photoBill.id}/discard`).expect(404);
      await other('post', '/commerce/photo-bills').send({ customerId: customer.id }).expect(404);
      await other('get', `/commerce/customers/${customer.id}/history`).expect(404);
      await other('post', `/commerce/sales/${sale.id}/customer`).send({ customerId: customer.id }).expect(404);
      await api.as(stranger, shop.id)('get', `/attachments/${id}/content`).expect(403);
    });
  });

  describe('customer of a bill', () => {
    it('is added to a walk-in bill, and corrected, leaving what was printed as it was', async () => {
      const sale = await newSale({ buyerName: 'Counter sale' });
      const customer = await newCustomer('Meena');
      const link = (customerId: string) => call('post', `/commerce/sales/${sale.id}/customer`).send({ customerId });
      await link(crypto.randomUUID()).expect(404);
      await link(customer.id).expect(200);
      await link(customer.id).expect(200);
      const wrong = await newCustomer('Wrong');
      await link(wrong.id).expect(200);
      expect((await history(customer.id)).items).toEqual([]);
      expect((await history(wrong.id)).items).toHaveLength(1);
      expect((await saleDetail(sale.id)).canChangeCustomer).toBe(true);
      await link(customer.id).expect(200);
      expect(await saleDetail(sale.id)).toMatchObject({
        customerId: customer.id, customerName: customer.displayName, buyerName: 'Counter sale',
      });
      const listed = (await call('get', '/commerce/sales').expect(200)).body.data.sales.find((s: { id: string }) => s.id === sale.id);
      expect(listed.customerName).toBe(customer.displayName);
      expect((await history(customer.id)).items).toMatchObject([{ type: 'BILL', saleId: sale.id }]);
    });
  });

  describe('customer that cannot be changed', () => {
    it('is one chosen while billing, or one whose store credit came from the bill', async () => {
      const [a, b] = [await newCustomer(), await newCustomer()];
      const link = (saleId: string, customerId: string) => call('post', `/commerce/sales/${saleId}/customer`).send({ customerId });
      const chosen = await newSale({ customerId: a.id });
      expect((await saleDetail(chosen.id)).canChangeCustomer).toBe(false);
      await link(chosen.id, b.id).expect(409);
      await link(chosen.id, a.id).expect(200);

      const walkIn = await newSale();
      await link(walkIn.id, a.id).expect(200);
      await call('post', `/commerce/sales/${walkIn.id}/returns`, key()).send({
        returnDate: '2026-05-14', reason: 'Wrong size', refundMode: 'STORE_CREDIT',
        lines: [{ saleLineId: walkIn.lines[0].id, quantity: '1.000000' }],
      }).expect(201);
      expect((await saleDetail(walkIn.id)).canChangeCustomer).toBe(false);
      await link(walkIn.id, b.id).expect(409);
      expect((await history(a.id)).items[0]).toMatchObject({ type: 'RETURN', dueChangePaise: -10000, balancePaise: -10000 });
    });
  });

  describe('customer history', () => {
    const owes = async (customerId: string) =>
      (await call('get', `/commerce/customers/${customerId}`).expect(200)).body.data.customer.outstandingPaise;

    it('shows bills, payments, returns, refunds and book entries once each, newest first', async () => {
      const customer = await newCustomer();
      const till = (await call('post', '/accounting/cash-bank-accounts')
        .send({ type: 'CASH', name: `Till ${short()}`, ledgerAccountId: shop.accounts['1010'] }).expect(201)).body.data;
      const book = async (path: string, body: object) =>
        (await call('post', `/accounting/subledger/${path}`, key()).send(body).expect(201)).body.data;

      const opening = await book('invoices', {
        subledgerType: 'AR', counterpartyId: customer.id, invoiceNumber: `OLD-${short()}`,
        invoiceDate: '2026-04-05', dueDate: '2026-04-05', totalPaise: 7000,
      });
      // Entered later than the next bill but dated before it.
      const later = await newSale({ saleDate: '2026-05-12', customerId: customer.id });
      const credit = await newSale({
        saleDate: '2026-05-10', customerId: customer.id, lines: [{ variantId, quantity: '3.000000' }],
        tenders: [{ tenderType: 'CASH', amountPaise: 5000 }, { tenderType: 'CREDIT', amountPaise: 25000 }],
      });
      await upload('SALE', credit.id).expect(201);
      const removed = (await upload('SALE', credit.id).expect(201)).body.data;
      await call('delete', `/attachments/${removed.id}`).expect(200);
      // Pays Rs 320 (the bill and the opening balance) and Rs 10 too much.
      await book('receipts', {
        customerId: customer.id, cashBankAccountId: till.id, receiptDate: '2026-05-13', amountPaise: 33000, allocationStrategy: 'OLDEST_FIRST',
      });
      await call('post', `/commerce/sales/${later.id}/returns`, key()).send({
        returnDate: '2026-05-14', reason: 'Wrong size', refundMode: 'STORE_CREDIT',
        lines: [{ saleLineId: later.lines[0].id, quantity: '1.000000' }],
      }).expect(201);
      await book('advances/refund', {
        customerId: customer.id, cashBankAccountId: till.id, amountPaise: 11000, refundDate: '2026-05-15', reason: 'Paid too much',
      });

      const all = await history(customer.id);
      type Entry = { type: string; date: string; amountPaise: number; dueChangePaise: number; balancePaise: number };
      expect(all.items.map((i: Entry) => [i.type, i.date, i.amountPaise, i.dueChangePaise, i.balancePaise])).toEqual([
        ['REFUND', '2026-05-15', 11000, 11000, 0],
        ['RETURN', '2026-05-14', 10000, -10000, -11000],
        ['PAYMENT', '2026-05-13', 33000, -33000, -1000],
        ['BILL', '2026-05-12', 10000, 0, 32000],
        ['BILL', '2026-05-10', 30000, 25000, 32000],
        ['INVOICE', '2026-04-05', 7000, 7000, 7000],
      ]);
      expect(await owes(customer.id)).toBe(0);
      const second = await history(customer.id, `?limit=2`);
      const rest = await history(customer.id, `?limit=2&cursor=${second.pagination.nextCursor}`);
      expect(rest.items[0]).toEqual(all.items[2]);
      expect(all.items[0].account).toBeTruthy();
      expect(all.items[1]).toMatchObject({ saleId: later.id });
      expect(all.items[2]).toMatchObject({ account: expect.any(String), saleId: null });
      expect(all.items[4]).toMatchObject({ saleId: credit.id, number: credit.invoiceNumber, paidPaise: 5000, fileCount: 1 });
      expect(all.items[5]).toMatchObject({ number: opening.document.docNumber, saleId: null });
      expect(all.pagination).toEqual({ limit: 25, nextCursor: null, hasMore: false });
    });

    it('says how a return was settled, and always ends at the amount owed', async () => {
      const customer = await newCustomer();
      const giveBack = (sale: { id: string; lines: Array<{ id: string }> }, quantity: string, extra: object = {}) =>
        call('post', `/commerce/sales/${sale.id}/returns`, key()).send({
          returnDate: '2026-05-14', reason: 'Not needed', lines: [{ saleLineId: sale.lines[0]!.id, quantity }], ...extra,
        }).expect(201);
      const latest = async () => {
        const entry = (await history(customer.id, '?limit=1')).items[0];
        expect(entry.balancePaise).toBe(await owes(customer.id));
        return entry;
      };
      const cash = await newSale({ customerId: customer.id });
      const credit = await newSale({
        customerId: customer.id, lines: [{ variantId, quantity: '3.000000' }],
        tenders: [{ tenderType: 'CASH', amountPaise: 10000 }, { tenderType: 'CREDIT', amountPaise: 20000 }],
      });
      await giveBack(cash, '1.000000', { refundMode: 'CASH' });
      expect(await latest()).toMatchObject({ type: 'RETURN', dueChangePaise: 0, balancePaise: 20000 });
      await giveBack(credit, '1.000000');
      expect(await latest()).toMatchObject({ dueChangePaise: -10000, balancePaise: 10000 });
      // Rs 100 comes off what they owe and Rs 100 is handed back.
      await giveBack(credit, '2.000000', { refundMode: 'CASH' });
      expect(await latest()).toMatchObject({ amountPaise: 20000, dueChangePaise: -10000, balancePaise: 0 });

      // An entry made by mistake and cancelled leaves nothing owed.
      const mistake = (await call('post', '/accounting/subledger/invoices', key()).send({
        subledgerType: 'AR', counterpartyId: customer.id, invoiceNumber: `BAD-${short()}`,
        invoiceDate: '2026-05-15', dueDate: '2026-05-15', totalPaise: 5000,
      }).expect(201)).body.data.document;
      expect(await latest()).toMatchObject({ type: 'INVOICE', balancePaise: 5000 });
      await call('post', `/accounting/subledger/documents/${mistake.id}/reverse`, key()).send({ reason: 'Entered by mistake', reversalDate: '2026-05-16' }).expect(201);
      expect(await latest()).toMatchObject({ type: 'INVOICE_CANCELLED', dueChangePaise: -5000, balancePaise: 0 });
    });

    it('goes past 50 bills page by page without a gap or a repeat', async () => {
      const customer = await newCustomer();
      const ids: string[] = [];
      for (let batch = 0; batch < 7; batch += 1) {
        const made = await Promise.all(Array.from({ length: 8 }, () => newSale({ customerId: customer.id })));
        ids.push(...made.map((s) => s.id));
      }
      const seen: string[] = [];
      let cursor = '';
      do {
        const part = await history(customer.id, `?limit=9${cursor && `&cursor=${cursor}`}`);
        seen.push(...part.items.map((i: { id: string }) => i.id));
        cursor = part.pagination.nextCursor ?? '';
      } while (cursor);
      expect(seen).toHaveLength(56);
      expect([...seen].sort()).toEqual([...ids].sort());
      await call('get', `/commerce/customers/${customer.id}/history?cursor=abc`).expect(400);
      await call('get', `/commerce/customers/${customer.id}/history?limit=101`).expect(400);
    }, 60_000);
  });

  describe('photo bills', () => {
    const waiting = async () => (await call('get', '/commerce/dashboard').expect(200)).body.data.kpis.photoBillsToCompleteCount;

    it('waits without touching stock or money, and can be corrected, set aside and put back', async () => {
      const [stock, count] = [await onHand(), await waiting()];
      const customer = await newCustomer();
      const bill = await newPhotoBill({ note: 'Morning', paperBillNumber: '41' });
      await upload('PHOTO_BILL', bill.id).expect(201);
      expect(await onHand()).toBe(stock);
      expect(await waiting()).toBe(count + 1);

      const path = `/commerce/photo-bills/${bill.id}`;
      const saved = await call('patch', path).send({ customerId: customer.id, billDate: '2026-05-03', note: null }).expect(200);
      expect(saved.body.data).toMatchObject({
        status: 'PENDING', customerName: customer.displayName, billDate: '2026-05-03', paperBillNumber: '41', note: null, fileCount: 1,
      });
      await call('patch', path).send({}).expect(400);
      await call('post', `${path}/discard`).expect(200);
      expect(await waiting()).toBe(count);
      await call('patch', path).send({ note: 'x' }).expect(409);
      await upload('PHOTO_BILL', bill.id).expect(409);
      expect((await sell({ photoBillId: bill.id })).status).toBe(409);
      await call('post', `${path}/restore`).expect(200);
      await call('post', `${path}/restore`).expect(409);
      expect((await call('get', path).expect(200)).body.data).toMatchObject({ status: 'PENDING', fileCount: 1 });
    });

    it('is added once when the phone sends it twice, and lists page by page', async () => {
      const headers = key();
      const send = () => call('post', '/commerce/photo-bills', headers).send({ note: 'Retry' }).expect(201);
      expect((await send()).body.data.id).toBe((await send()).body.data.id);

      await Promise.all(Array.from({ length: 5 }, () => newPhotoBill()));
      const all = (await page('/commerce/photo-bills?limit=100')).items.map((b: { id: string }) => b.id);
      const seen: string[] = [];
      let cursor = '';
      do {
        const part = await page(`/commerce/photo-bills?limit=2${cursor && `&cursor=${cursor}`}`);
        seen.push(...part.items.map((b: { id: string }) => b.id));
        cursor = part.pagination.nextCursor ?? '';
      } while (cursor);
      expect(seen).toEqual(all);
      await call('get', '/commerce/photo-bills?status=NOPE').expect(400);
    });

    it('becomes one normal sale, with its files, even when saved twice at the same moment', async () => {
      const bill = await newPhotoBill({ paperBillNumber: 'A-77', billDate: '2026-05-02' });
      const file = (await upload('PHOTO_BILL', bill.id).expect(201)).body.data;
      const stock = await onHand();
      const body = { saleDate: '2026-05-02', photoBillId: bill.id, lines: [{ variantId, quantity: '2.000000' }] };
      const results = await Promise.all([sell(body), sell(body), sell(body)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      const sale = results.find((r) => r.status === 201)!.body.data;
      expect(sale).toMatchObject({ saleDate: '2026-05-02', paperBillNumber: 'A-77', warnings: [] });
      expect(await onHand()).toBe(stock - 2);
      expect((await call('get', `/commerce/photo-bills/${bill.id}`).expect(200)).body.data)
        .toMatchObject({ status: 'COMPLETED', saleId: sale.id, fileCount: 1 });
      expect(await saleDetail(sale.id)).toMatchObject({ paperBillNumber: 'A-77', attachments: [{ id: file.id }] });
      await upload('PHOTO_BILL', bill.id).expect(409);

      const quote = await call('post', '/commerce/sales/quote')
        .send({ saleDate: '2026-05-10', paperBillNumber: 'a-77', lines: [{ variantId, quantity: '1.000000' }] }).expect(200);
      expect(quote.body.data.warnings.join()).toContain(sale.invoiceNumber);
    });

    it('stays on the list when the sale is refused', async () => {
      const bill = await newPhotoBill();
      await upload('PHOTO_BILL', bill.id).expect(201);
      const refused = await sell({ photoBillId: bill.id, tenders: [{ tenderType: 'CASH', amountPaise: 1 }] });
      expect(refused.status).toBe(400);
      expect((await call('get', `/commerce/photo-bills/${bill.id}`).expect(200)).body.data).toMatchObject({ status: 'PENDING', fileCount: 1 });
    });
  });
});
