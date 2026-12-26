import { describe, expect, it } from 'vitest';
import {
  CODE_MINUTES, DEFAULT_REMINDER_RULES, NotificationSettingsSchema, PAGE_EN, PAGE_HI, ReminderRulesSchema, SayPaidSchema, answerFacts, answerNeed, answerNotice, checkReminder, morningNotice, summaryHour, codeSubject, codeText, hideContact, isStopReply, hourText, messageText,
  partProblem, paymentFrom, payWord, pushTime, readRules, rulesForm, sentSummary, settleWaysFor, skipText, type CustomerAnswer, type ReminderFacts, type ReminderRules,
} from '../src/index.js';

const rules: ReminderRules = { ...DEFAULT_REMINDER_RULES, on: true, live: true };
const facts: ReminderFacts = {
  duePaise: 500_000, daysLate: 3, nextDate: null, promise: null, remindersOn: true, anyAllowed: true, anyLive: true, pause: null, answerWaiting: false,
  sentCount: 0, lastSentOn: null, notReceivedOn: null,
};
const now = { today: '2026-12-26', hour: 12 };
const why = (f: Partial<ReminderFacts>, r: Partial<ReminderRules> = {}, at = now, by: 'RULE' | 'PERSON' = 'RULE') => {
  const check = checkReminder({ ...facts, ...f }, { ...rules, ...r }, at, by);
  return check.send ? 'SEND' : check.reason;
};

describe('when a reminder may go', () => {
  it('is off, and only for the test list, until the shop decides', () => {
    expect(DEFAULT_REMINDER_RULES).toMatchObject({ on: false, live: false, fromHour: 10, toHour: 19, minPartPaise: 10_000 });
  });

  it('goes only when nothing speaks against it', () => {
    expect(why({})).toBe('SEND');
    expect(why({ duePaise: 0 })).toBe('NOTHING_DUE');
    expect(why({}, { on: false })).toBe('RULES_OFF');
    expect(why({ anyAllowed: false })).toBe('NO_PERMISSION');
    expect(why({ remindersOn: false })).toBe('REMINDERS_OFF');
    expect(why({ pause: { until: null } })).toBe('PAUSED');
    expect(why({ pause: { until: '2026-12-27' } })).toBe('PAUSED');
    expect(why({ pause: { until: '2026-12-26' } })).toBe('SEND');
    expect(why({ answerWaiting: true })).toBe('ANSWER_WAITING');
    expect(why({ promise: { promisedOn: '2026-12-26', state: 'WAITING' } })).toBe('PROMISED');
    expect(why({ anyLive: false })).toBe('NOT_LIVE');
    expect(why({ duePaise: 9_999 })).toBe('TOO_SMALL');
    expect(why({ sentCount: 5 })).toBe('ENOUGH');
    expect(why({}, {}, { ...now, hour: 9 })).toBe('OUTSIDE_HOURS');
    expect(why({}, {}, { ...now, hour: 19 })).toBe('OUTSIDE_HOURS');
    expect(why({}, {}, { ...now, hour: 18 })).toBe('SEND');
  });

  it('waits for the date, the gap, and a missed promise', () => {
    expect(why({ daysLate: 0, nextDate: '2026-12-30' })).toBe('NOT_YET');
    expect(why({ daysLate: 0, nextDate: '2026-12-30' }, { daysBefore: 4 })).toBe('SEND');
    expect(why({ daysLate: 0, nextDate: '2026-12-30', lastSentOn: '2026-12-20' }, { daysBefore: 4 })).toBe('GAP');
    expect(why({ daysLate: 0, nextDate: '2026-12-30', lastSentOn: '2026-12-26' }, { daysBefore: 5 })).toBe('NOT_YET');
    expect(why({ daysLate: 2 }, { daysAfter: 3 })).toBe('NOT_YET');
    expect(why({ lastSentOn: '2026-12-20' })).toBe('GAP');
    expect(why({ lastSentOn: '2026-12-19' })).toBe('SEND');
    expect(why({ notReceivedOn: '2026-12-25' })).toBe('GAP');
    expect(why({ daysLate: 0, promise: { promisedOn: '2026-12-25', state: 'MISSED' } })).toBe('SEND');
  });

  it('lets a person send early, but not past what the customer wants', () => {
    const hand = (f: Partial<ReminderFacts>, at = now) => why(f, { on: false }, at, 'PERSON');
    expect(hand({ daysLate: 0, nextDate: '2027-01-30', sentCount: 9, duePaise: 100, lastSentOn: '2026-12-25' })).toBe('SEND');
    expect(hand({ lastSentOn: '2026-12-26' })).toBe('ALREADY_TODAY');
    expect(hand({ anyAllowed: false })).toBe('NO_PERMISSION');
    expect(hand({ answerWaiting: true })).toBe('ANSWER_WAITING');
    expect(hand({ anyLive: false })).toBe('NOT_LIVE');
    expect(hand({}, { ...now, hour: 22 })).toBe('OUTSIDE_HOURS');
  });

  it('says the day it could change', () => {
    expect(skipText({ reason: 'PROMISED', on: '2027-01-03' })).toBe('They said they will pay by 02/01/2027.');
    expect(skipText({ reason: 'GAP', on: '2027-01-02' })).toContain('From 02/01/2027');
    expect(skipText({ reason: 'NOTHING_DUE', on: null })).toBe('They owe nothing now.');
  });

  it('keeps test contacts in one form', () => {
    expect(ReminderRulesSchema.parse({ testContacts: ['98765 43210', 'Me@Example.com'] }).testContacts).toEqual(['+919876543210', 'me@example.com']);
    expect(ReminderRulesSchema.safeParse({ testContacts: ['hello'] }).success).toBe(false);
    expect(ReminderRulesSchema.safeParse({ fromHour: 19, toHour: 10 }).success).toBe(false);
  });
});

describe('the rules as typed', () => {
  const form = rulesForm({ ...rules, daysBefore: 2, testContacts: ['+919876543210'] });
  it('come back the same', () => {
    expect(readRules(form)).toEqual({ ok: true, rules: { ...rules, daysBefore: 2, testContacts: ['+919876543210'] } });
    expect(readRules({ ...form, daysBefore: ' ' })).toMatchObject({ ok: true, rules: { daysBefore: null } });
  });
  it('say what is wrong', () => {
    const text = (part: object) => (readRules({ ...form, ...part }) as { text: string }).text;
    expect(text({ gapDays: '0' })).toBe('Days between: enter a number from 1 to 60.');
    expect(text({ minPart: 'x' })).toContain('Smallest part payment');
    expect(text({ toHour: 10 })).toBe('The first hour must be before the last.');
    expect(text({ testContacts: '98765 43210\nhello' })).toContain('Test list: enter a phone number');
  });
  it('name hours and count what went', () => {
    expect([0, 9, 12, 19, 24].map(hourText)).toEqual(['12 midnight', '9 am', '12 noon', '7 pm', '12 midnight']);
    expect(sentSummary([{ status: 'SENT' }])).toBe('1 reminder sent');
    expect(sentSummary([{ status: 'SENT' }, { status: 'SKIPPED' }])).toBe('1 of 2 reminders sent');
  });
});

describe('what goes out', () => {
  const say = { customer: 'Ramesh', shop: 'Test Kirana', amountPaise: 500_000, link: 'https://x.test/abc', withPdf: false };
  it('uses fixed words in the customer’s language', () => {
    const text = messageText('REMINDER', 'EN', 'WHATSAPP', say);
    expect(text).toContain('₹5,000');
    expect(text).toContain(say.link);
    expect(text).toContain('STOP');
    expect(text).not.toContain('attached');
    expect(messageText('REMINDER', 'EN', 'EMAIL', { ...say, withPdf: true })).toContain('attached');
    expect(messageText('REMINDER', 'HI', 'SMS', say)).toContain('बाकी');
    expect(messageText('NOT_RECEIVED', 'EN', 'SMS', say)).toContain('has not received ₹5,000');
  });

  it('knows a STOP reply from a sentence with the word in it', () => {
    expect(['STOP', ' stop. ', 'बंद करो', 'Unsubscribe'].every(isStopReply)).toBe(true);
    expect(['I will stop by tomorrow', 'ok', ''].some(isStopReply)).toBe(false);
  });
});

describe('the payment page', () => {
  it('takes the minimum up to everything', () => {
    const page = { payablePaise: 500_000, minPartPaise: 10_000 };
    expect([null, 9_999, 10_000, 500_000, 500_001].map((a) => partProblem(page, a))).toEqual(['TYPE', 'SMALL', null, null, 'BIG']);
    const small = { payablePaise: 8_000, minPartPaise: null };
    expect([7_999, 8_000].map((a) => partProblem(small, a))).toEqual(['SMALL', null]);
  });

  it('has every word in both languages, and only 12-digit numbers', () => {
    expect(payWord('EN', 'pay', { amount: '₹5' })).toBe('Pay ₹5');
    expect(payWord('HI', 'pay', { amount: '₹5' })).toBe('₹5 दें');
    const id = '0b6f3f0e-3f3b-4c9b-8a53-0d4e6d0e8f11';
    expect(SayPaidSchema.safeParse({ paymentRequestId: id, upiReference: '123456789012' }).success).toBe(true);
    expect(SayPaidSchema.safeParse({ paymentRequestId: id, upiReference: '12345' }).success).toBe(false);
  });
});

describe('telling the owner', () => {
  const paid = { customerName: 'Ramesh', kind: 'PAID', amountPaise: 200_000 } as const;
  it('never says that money was received', () => {
    expect(answerNotice(paid, false)).toEqual({ title: 'Ramesh says they paid ₹2,000.00', body: 'Check your bank.' });
    expect(answerNotice(paid, true).body).toContain('Proof added');
    expect(answerNeed(1, paid)).toBe('Check ₹2,000.00 from Ramesh');
    expect(answerNeed(3, paid)).toBe('3 customer answers to settle');
  });

  it('fills the receipt from what they said', () => {
    const said = { kind: 'PAID_EARLIER', amountPaise: null, paidHow: 'CASH', paidOn: '2026-12-20', upiReference: null, note: 'To your son' } as CustomerAnswer;
    expect(paymentFrom(said)).toEqual({ amount: '', mode: 'CASH', date: '2026-12-20', reference: '' });
    expect(paymentFrom({ ...said, kind: 'PAID', amountPaise: 200_000, paidHow: null, paidOn: null, upiReference: '123456789012' })).toEqual({ amount: '2000', mode: 'UPI', date: '', reference: '123456789012' });
    expect(answerFacts(said).map((f) => f.value)).toEqual(['They did not say', '20/12/2026', 'Cash', 'To your son']);
  });

  it('settles each kind only in the ways that fit', () => {
    expect(settleWaysFor('PAID')).toEqual(['NOT_RECEIVED', 'ALREADY_RECORDED']);
    expect(settleWaysFor('AMOUNT_WRONG')).toEqual(['CORRECTED', 'KEPT']);
  });

  it('holds pushes through the quiet hours', () => {
    const at = (iso: string, quietFrom = 22, quietTo = 8) => pushTime(new Date(iso), { quietFrom, quietTo }).toISOString();
    // 9:59 pm, 10 pm, 2 am, 8 am in India.
    expect(at('2026-12-26T16:29:00Z')).toBe('2026-12-26T16:29:00.000Z');
    expect(at('2026-12-26T16:30:00Z')).toBe('2026-12-27T02:30:00.000Z');
    expect(at('2026-12-26T20:30:00Z')).toBe('2026-12-27T02:30:00.000Z');
    expect(at('2026-12-27T02:30:00Z')).toBe('2026-12-27T02:30:00.000Z');
    expect(at('2026-12-26T20:30:00Z', 5, 5)).toBe('2026-12-26T20:30:00.000Z');
    expect(at('2026-12-26T08:30:00Z', 13, 15)).toBe('2026-12-26T09:30:00.000Z');
    expect(NotificationSettingsSchema.safeParse({ pushOn: true, summaryOn: true, quietFrom: 24, quietTo: 8 }).success).toBe(false);
  });

  it('gives counts in the morning, and never a name or an amount', () => {
    expect([summaryHour({ quietFrom: 22, quietTo: 6 }), summaryHour({ quietFrom: 0, quietTo: 0 })]).toEqual([6, 8]);
    const kpis = { toCollectCount: 2, answersToSettleCount: 1, runningLowCount: 0 };
    expect(morningNotice('Asha Stores', { kpis, firstAnswer: { id: 'a', customerName: 'Ramesh', kind: 'PAID', amountPaise: 200000 } })).toEqual({
      title: 'This morning at Asha Stores', body: '1 customer answer to settle\n2 customers to collect from',
    });
  });
});

describe('a customer’s own page', () => {
  it('shows a contact so that only its owner knows it', () => {
    expect(hideContact('+919876543210')).toBe('•••••••210');
    expect(hideContact('ramesh@shop.test')).toBe('r•••@shop.test');
  });

  it('has the same words in both languages, with the same places to fill', () => {
    const places = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(PAGE_EN) as Array<keyof typeof PAGE_EN>) expect(places(PAGE_HI[key]), key).toEqual(places(PAGE_EN[key]));
  });

  it('writes the code and the limits into the message, and nothing else private', () => {
    for (const language of ['EN', 'HI'] as const) {
      const text = codeText(language, 'Test Kirana', '012345');
      expect(text).toContain('012345');
      expect(text).toContain(String(CODE_MINUTES));
      expect(codeSubject(language, 'Test Kirana')).not.toContain('012345');
    }
  });
});
