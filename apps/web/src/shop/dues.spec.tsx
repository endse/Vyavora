import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REMINDER_RULES,
  type AnswerToCheck, type AppNotification, type CollectRow, type CustomerMessages, type PayPage, type ReminderReview,
} from '@vyavora/contracts';
import { App } from '../App';
import { Refusal, button, fakeServer, open, press, type } from './testing';

const PIC = 'data:image/png;base64,AAAA';
const page: PayPage = {
  shopName: 'Test Hardware', language: 'EN', today: '2026-12-26', duePaise: 500000, checkingPaise: 0, payablePaise: 500000, minPartPaise: 10000,
  canPay: true, canSetDate: true, promisedOn: null, latestDate: '2027-01-25', waiting: [], signIn: [],
};
const claim = { id: 'a1', kind: 'PAID' as const, amountPaise: 200000, proofCount: 0, hasNumber: false };
const afterPart: PayPage = { ...page, checkingPaise: 200000, payablePaise: 300000, waiting: [claim] };
const answer: AnswerToCheck = {
  id: 'a1', customerId: 'c1', customerNumber: 1, customerName: 'Ramesh Kumar', kind: 'PAID', status: 'WAITING', amountPaise: 200000, paymentRequestId: 'q1',
  paidOn: null, paidHow: null, upiReference: '123456789012', note: null, proofCount: 1, numberUsedBefore: true, fileUsedBefore: false,
  createdAt: '2026-12-26T10:35:00.000Z', settledAt: null, receiptNumber: null, duePaise: 500000, promisedOn: '2027-01-05', told: false,
  proofs: [{ id: 'f1', fileName: 'paid.png', mimeType: 'image/png', downloadUrl: '' }],
  unpaidBills: [{ saleId: 's1', title: 'Bill INV-1', date: '2026-12-01', duePaise: 500000 }],
};
const note = (extra: Partial<AppNotification>): AppNotification => ({
  id: 'n1', kind: 'ANSWER', answerId: 'a1', customerId: 'c1', title: 'Ramesh Kumar says they paid ₹2,000.00', body: 'Check your bank.', createdAt: '2026-12-26T10:35:00.000Z', read: false, ...extra,
});
const ramesh = { id: 'c1', customerNumber: 1, displayName: 'Ramesh Kumar', phone: null, gstin: null, address: null, email: null, creditTermsDays: null, outstandingPaise: 500000 };
const messages: CustomerMessages = {
  status: { duePaise: 500000, auto: { send: false, reason: 'GAP', on: '2027-01-02' }, byHand: { send: true }, channel: 'EMAIL', sentCount: 1, maxCount: 5, pause: null, openLinks: 1, lastSignIn: { at: '2026-12-26T06:30:00.000Z', channel: 'WHATSAPP', now: false } },
  messages: [{ id: 'm1', kind: 'REMINDER', startedBy: 'RULE', channel: 'EMAIL', contact: 'r@x.test', amountPaise: 500000, text: 'Namaste Ramesh', withPdf: true, status: 'DELIVERED', why: null, createdAt: '2026-12-26T06:00:00.000Z' }],
};
const review = (extra: Partial<ReminderReview>): ReminderReview => ({
  customerId: 'c1', customerNumber: 1, name: 'Ramesh Kumar', duePaise: 500000, check: { send: true }, channel: 'EMAIL', contact: 'r@x.test', text: 'Namaste Ramesh, ₹5,000.00 is due.', ...extra,
});
const row = (extra: Partial<CollectRow>): CollectRow => ({
  customerId: 'c1', customerNumber: 1, name: 'Ramesh Kumar', phone: null, duePaise: 500000, latePaise: 500000, daysLate: 12, nextDate: null, group: 'LATE', promise: null, reminderFailed: false, ...extra,
});

const server = fakeServer(() => ({
  'GET /pay/tok': () => page,
  'POST /pay/tok/qr': ({ amountPaise = 500000 }) => ({ paymentRequestId: 'q1', amountPaise, qr: PIC, payText: `upi://pay?am=${amountPaise / 100}` }),
  'GET /commerce/notifications': () => ({ unread: 1, notifications: [note({}), note({ id: 'n2', kind: 'WILL_PAY', answerId: null, title: 'Asha will pay by 02/01/2027', read: true })] }),
  'POST /commerce/notifications/read': () => ({}),
  'GET /commerce/answers': () => ({ answers: [answer, { ...answer, id: 'a0', status: 'KEPT', kind: 'AMOUNT_WRONG' }] }),
  'GET /commerce/answers/a1': () => answer,
  'GET /commerce/customers': () => ({ customers: [ramesh] }),
  'GET /commerce/customers/c1': () => ({ customer: ramesh }),
  'GET /commerce/customers/c1/promise': () => ({ promise: null }),
  'GET /commerce/customers/c1/messages': () => messages,
  'GET /commerce/customers/c1/history?limit=30': () => [],
  'POST /commerce/reminders/review': () => ({ reminders: [review({})] }),
  'POST /commerce/payments/received': () => ({ id: 'd1', number: 'RCP-1', outstandingPaise: 0 }),
}));
const path = () => window.location.pathname;
/** As a customer has it: no sign-in. */
const openPay = () => {
  window.history.replaceState(null, '', '/pay/tok');
  return render(<App />);
};
const reply = (next: PayPage, answerId: string | null = null) => () => ({ page: next, answerId });

describe('the payment page', () => {
  it('opens without a sign-in, asks the server only for itself, and shows the amount', async () => {
    openPay();
    expect((await screen.findByTestId('due')).textContent).toBe('₹5,000.00');
    expect(screen.getByRole('heading', { name: 'Test Hardware' })).toBeTruthy();
    expect(server.calls.map((c) => c.path)).toEqual(['/pay/tok']);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('takes a part payment, then proof, then a date for the rest', async () => {
    server.replies['POST /pay/tok/paid'] = reply(afterPart, 'a1');
    server.replies['POST /pay/tok/answers/a1/photo'] = reply({ ...afterPart, waiting: [{ ...claim, proofCount: 1 }] }, 'a1');
    server.replies['POST /pay/tok/answers/a1/number'] = reply({ ...afterPart, waiting: [{ ...claim, proofCount: 1, hasNumber: true }] }, 'a1');
    server.replies['POST /pay/tok/later'] = reply({ ...afterPart, canSetDate: false, promisedOn: '2027-01-05' });
    openPay();
    fireEvent.click(await screen.findByRole('button', { name: 'Pay another amount' }));
    type('Amount (₹)', '50');
    press('Show QR');
    expect(screen.getByText('The least you can pay here is ₹100.00.')).toBeTruthy();
    type('Amount (₹)', '6000');
    press('Show QR');
    expect(screen.getByText('You owe only ₹5,000.00.')).toBeTruthy();
    expect(server.sent('/pay/tok/qr')).toEqual([]);
    type('Amount (₹)', '2000');
    press('Show QR');
    expect((await screen.findByRole('link', { name: 'Open UPI app' })).getAttribute('href')).toBe('upi://pay?am=2000');
    press('I have paid');
    await screen.findByText('Add proof, if you have it. It helps the shop check faster.');
    expect(server.sent('/pay/tok/paid')[0]!.body).toEqual({ paymentRequestId: 'q1' });

    fireEvent.change(screen.getByLabelText('Add a screenshot'), { target: { files: [new File(['%PDF'], 'x.pdf', { type: 'application/pdf' })] } });
    expect((await screen.findByRole('alert')).textContent).toContain('Choose a photo');
    fireEvent.change(screen.getByLabelText('Add a screenshot'), { target: { files: [new File(['x'], 'p.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Screenshot added (1)')).toBeTruthy();
    expect(server.sent('/pay/tok/answers/a1/photo')).toHaveLength(1);
    type('UPI number (12 digits)', '123');
    press('Send');
    expect(screen.getByText('The UPI number has 12 digits.')).toBeTruthy();
    type('UPI number (12 digits)', '1234 5678 9012');
    press('Send');
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(server.sent('/pay/tok/answers/a1/number')[0]!.body).toEqual({ upiReference: '123456789012' });

    expect(screen.getByText('When will you pay the remaining ₹3,000.00?')).toBeTruthy();
    expect(button('Save date').disabled).toBe(true);
    type('Date', '2027-02-25');
    expect(button('Save date').disabled).toBe(true);
    type('Date', '2027-01-05');
    press('Save date');
    expect(await screen.findByText('You said you will pay by 05/01/2027.')).toBeTruthy();
    expect(screen.getByText('The shop is checking your payment of ₹2,000.00.')).toBeTruthy();
    expect(button('Pay ₹3,000.00')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I will pay later' })).toBeNull();
  });

  it('tells the shop when the amount is wrong, or was paid before', async () => {
    const wrong = { id: 'w', kind: 'AMOUNT_WRONG' as const, amountPaise: 500000, proofCount: 0, hasNumber: false };
    server.replies['POST /pay/tok/wrong'] = reply({ ...page, waiting: [wrong] }, 'w');
    server.replies['POST /pay/tok/paid-earlier'] = reply({ ...page, waiting: [wrong, { ...claim, kind: 'PAID_EARLIER', amountPaise: null }] }, 'a1');
    openPay();
    fireEvent.click(await screen.findByRole('button', { name: 'The amount is wrong' }));
    type(/^What is wrong/, 'I returned one');
    press('Send');
    expect(await screen.findByText(/You will get no reminders/)).toBeTruthy();
    expect(server.sent('/pay/tok/wrong')[0]!.body).toEqual({ note: 'I returned one' });
    expect(screen.queryByRole('button', { name: 'The amount is wrong' })).toBeNull();

    press('I already paid');
    type(/^When did you pay/, '2026-12-20');
    press('Cash');
    press('Send');
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect(server.sent('/pay/tok/paid-earlier')[0]!.body).toEqual({ paidOn: '2026-12-20', paidHow: 'CASH' });
    // They named no amount, so nothing is known to remain.
    expect(await screen.findByText('The shop is checking what you told them.')).toBeTruthy();
    expect(screen.queryByText(/remaining/)).toBeNull();
  });

  it('speaks Hindi, says when nothing is due, and when the link is over', async () => {
    server.replies['GET /pay/tok'] = () => ({ ...page, language: 'HI', duePaise: 0, payablePaise: 0, minPartPaise: null, canSetDate: false });
    openPay();
    expect(await screen.findByText('कुछ बाकी नहीं है। धन्यवाद।')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
    cleanup();
    server.replies['GET /pay/tok'] = () => new Refusal(404, 'NOT_FOUND', 'gone');
    openPay();
    expect((await screen.findByRole('alert')).textContent).toMatch(/does not work any more.*यह लिंक/);
  });

  it('shows the page as it is now when something changed first', async () => {
    server.replies['POST /pay/tok/qr'] = () => new Refusal(409, 'CONFLICT', 'Nothing to pay now');
    openPay();
    await screen.findByTestId('due');
    server.replies['GET /pay/tok'] = () => ({ ...page, duePaise: 0, payablePaise: 0, canSetDate: false });
    press('Pay ₹5,000.00');
    expect(await screen.findByText('Nothing to pay. Thank you.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Something has changed. Please look again.');
  });
});

describe('customer answers', () => {
  it('opens the check screen from a notification, with the proof and a warning', async () => {
    open('/notifications');
    expect((await screen.findAllByRole('link', { name: 'Notifications, 1 new' })).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole('link', { name: /^Ramesh Kumar says they paid/ }));
    expect(path()).toBe('/answers/a1');
    expect(server.sent('/commerce/notifications/read')[0]!.body).toEqual({ answerId: 'a1' });
    expect(await screen.findByText('This UPI number was used for another payment before.')).toBeTruthy();
    expect(screen.getByText('123456789012')).toBeTruthy();
    expect(button('Open screenshot 1')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Unpaid bills' })).getByRole('link').getAttribute('href')).toBe('/bills/s1');
    expect(screen.getByRole('link', { name: 'Money arrived' }).getAttribute('href')).toBe('/answers/a1/arrived');
  });

  it('records the money that came against the answer', async () => {
    open('/answers/a1/arrived');
    expect(((await screen.findByLabelText('Amount (₹)')) as HTMLInputElement).value).toBe('2000');
    press('Save payment');
    await waitFor(() => expect(path()).toBe('/customers/c1'));
    expect(server.sent('/commerce/payments/received')[0]!.body).toMatchObject({ customerId: 'c1', mode: 'UPI', amountPaise: 200000, reference: '123456789012', answerId: 'a1' });
  });

  it('marks it not received, and tells the customer only when asked to', async () => {
    let now = answer;
    server.replies['GET /commerce/answers/a1'] = () => now;
    server.replies['POST /commerce/answers/a1/settle'] = ({ as }) => (now = { ...now, status: as });
    server.replies['POST /commerce/answers/a1/tell'] = () => ((now = { ...now, told: true }), { customerId: 'c1', name: 'Ramesh Kumar', status: 'SENT', channel: 'EMAIL', why: null });
    open('/answers/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Not received' }));
    const tell = await screen.findByRole('button', { name: 'Tell the customer' });
    expect(server.sent('/commerce/answers/a1/settle')[0]!.body).toEqual({ as: 'NOT_RECEIVED' });
    expect(server.sent('/commerce/answers/a1/tell')).toEqual([]);
    expect(screen.getByRole('link', { name: 'Money arrived' })).toBeTruthy();
    await waitFor(() => expect((tell as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(tell);
    expect(await screen.findByText('You told them that the money has not come.')).toBeTruthy();
  });

  it('lists those to settle first, and Today points straight to the only one', async () => {
    open('/answers');
    expect(within(await screen.findByRole('region', { name: 'To settle' })).getAllByRole('link')).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByText(/Amount kept/)).toBeTruthy();
    cleanup();
    server.replies['GET /commerce/dashboard'] = () => ({ kpis: { answersToSettleCount: 1 }, firstAnswer: answer });
    open('/');
    expect((await screen.findByRole('link', { name: 'Check ₹2,000.00 from Ramesh Kumar' })).getAttribute('href')).toBe('/answers/a1');
  });

  it('puts it on Today by itself when the bell has something new', async () => {
    server.replies['GET /commerce/dashboard'] = () => ({ kpis: { answersToSettleCount: 0 }, firstAnswer: null });
    server.replies['GET /commerce/notifications'] = () => ({ unread: 0, notifications: [] });
    open('/');
    await waitFor(() => expect(server.calls.filter((c) => c.path === '/commerce/dashboard').length).toBeGreaterThan(0));
    await screen.findAllByRole('link', { name: 'Notifications' });
    expect(screen.queryByRole('link', { name: /^Check / })).toBeNull();
    server.replies['GET /commerce/dashboard'] = () => ({ kpis: { answersToSettleCount: 1 }, firstAnswer: answer });
    server.replies['GET /commerce/notifications'] = () => ({ unread: 1, notifications: [note({})] });
    // Coming back to the page looks at the bell at once.
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByRole('link', { name: 'Check ₹2,000.00 from Ramesh Kumar' })).toBeTruthy();
  });
});

describe('reminders', () => {
  it('shows a customer’s messages and sends one after showing it', async () => {
    server.replies['POST /commerce/reminders/send'] = () => ({ sent: [{ customerId: 'c1', name: 'Ramesh Kumar', status: 'SENT', channel: 'EMAIL', why: null }] });
    open('/customers/c1');
    expect(await screen.findByText('Their last reminder was too recent. From 02/01/2027.')).toBeTruthy();
    expect(screen.getByText('Delivered · Email · Automatic · With PDF')).toBeTruthy();
    press('Send now');
    const box = await screen.findByRole('dialog', { name: 'Remind Ramesh Kumar' });
    expect(within(box).getByText('Namaste Ramesh, ₹5,000.00 is due.')).toBeTruthy();
    expect(server.sent('/commerce/reminders/send')).toEqual([]);
    fireEvent.click(within(box).getByLabelText(/^Add the PDF/));
    fireEvent.click(within(box).getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('dialog', { name: '1 reminder sent' })).toBeTruthy();
    expect(server.sent('/commerce/reminders/send')[0]!.body).toEqual({ customerIds: ['c1'], withPdf: true });
  });

  it('pauses them, and switches the links off', async () => {
    server.replies['PUT /commerce/customers/c1/reminder-pause'] = () => messages;
    server.replies['POST /commerce/customers/c1/links/switch-off'] = () => messages;
    open('/customers/c1');
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    type('Start again on', '2099-01-05');
    type('Reason', 'Wedding');
    press('Pause reminders');
    await waitFor(() => expect(server.calls.find((c) => c.method === 'PUT')?.body).toEqual({ paused: true, until: '2099-01-05', reason: 'Wedding' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off 1 payment link' }));
    await waitFor(() => expect(server.sent('/commerce/customers/c1/links/switch-off')).toHaveLength(1));
  });

  it('goes to several only after a list where some can be left out', async () => {
    server.replies['GET /commerce/books/collect'] = () => ({ asOf: '2026-12-26', totalPaise: 1, toCollectCount: 3, rows: [row({}), row({ customerId: 'c2', name: 'Asha', reminderFailed: true }), row({ customerId: 'c3', name: 'Bina' }), row({ customerId: 'c4', name: 'Later', group: 'LATER' })] });
    server.replies['POST /commerce/reminders/review'] = () => ({ reminders: [review({}), review({ customerId: 'c2', name: 'Asha' }), review({ customerId: 'c3', name: 'Bina', check: { send: false, reason: 'ANSWER_WAITING', on: null }, channel: null, contact: null })] });
    server.replies['POST /commerce/reminders/send'] = () => ({ sent: [{ customerId: 'c2', name: 'Asha', status: 'SKIPPED', channel: null, why: 'They owe nothing now.' }] });
    open('/collect');
    fireEvent.click(await screen.findByRole('button', { name: 'Send reminders' }));
    expect(within(screen.getByRole('listitem', { name: 'Asha' })).getByText('The last reminder did not reach them')).toBeTruthy();
    expect(screen.getAllByText('The last reminder did not reach them')).toHaveLength(1);
    const box = await screen.findByRole('dialog', { name: 'Send reminders' });
    const bina = (await within(box).findByLabelText(/^Bina/)) as HTMLInputElement;
    expect([bina.disabled, bina.checked]).toEqual([true, false]);
    expect(within(box).getByText('They answered, and you have not settled it yet.')).toBeTruthy();
    expect(server.sent('/commerce/reminders/review')[0]!.body).toEqual({ customerIds: ['c1', 'c2', 'c3'] });
    fireEvent.click(within(box).getByLabelText(/^Ramesh/));
    fireEvent.click(within(box).getByRole('button', { name: 'Send 1' }));
    expect(await screen.findByRole('dialog', { name: '0 of 1 reminders sent' })).toBeTruthy();
    expect(server.sent('/commerce/reminders/send')[0]!.body).toEqual({ customerIds: ['c2'] });
    expect(screen.getByText('They owe nothing now.')).toBeTruthy();
  });

  it('follows rules and quiet hours set in Settings', async () => {
    server.replies['GET /businesses'] = () => ({ businesses: [] });
    server.replies['GET /commerce/upi'] = () => ({ upi: null });
    server.replies['GET /commerce/reminders/rules'] = () => ({ rules: DEFAULT_REMINDER_RULES, senders: { WHATSAPP: 'OFF', SMS: 'OFF', EMAIL: 'LOG' } });
    server.replies['PUT /commerce/reminders/rules'] = () => ({});
    server.replies['GET /commerce/notifications/settings'] = () => ({ pushOn: true, summaryOn: true, quietFrom: 22, quietTo: 8 });
    server.replies['PUT /commerce/notifications/settings'] = () => ({});
    open('/settings');
    fireEvent.click(await screen.findByLabelText(/^Send reminders by themselves/));
    expect(screen.getByText('Practice only: nothing really goes out')).toBeTruthy();
    type('Days between two reminders', '0');
    press('Save reminder rules');
    expect(await screen.findByText('Days between: enter a number from 1 to 60.')).toBeTruthy();
    type('Days between two reminders', '5');
    type('Test list', '98765 43210');
    press('Save reminder rules');
    const put = (p: string) => server.calls.filter((c) => c.method === 'PUT' && c.path === p).map((c) => c.body);
    await waitFor(() => expect(put('/commerce/reminders/rules')).toEqual([{ ...DEFAULT_REMINDER_RULES, on: true, gapDays: 5, testContacts: ['+919876543210'] }]));
    expect(screen.getByLabelText(/^Morning summary at 8 am/)).toBeTruthy();
    type('Quiet until', '7');
    fireEvent.click(screen.getByLabelText(/^Morning summary at 7 am/));
    press('Save notification settings');
    await waitFor(() => expect(put('/commerce/notifications/settings')).toEqual([{ pushOn: true, summaryOn: false, quietFrom: 22, quietTo: 7 }]));
  });
});
