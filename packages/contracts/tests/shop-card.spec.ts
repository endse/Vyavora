import { describe, expect, it } from 'vitest';
import { shopCardFile, shopCardMissing, shopCardShows } from '../src/index';

describe('the business card in words', () => {
  it('says what is on it and what is missing', () => {
    const full = { name: 'Test Kirana', phone: '9822012345', address: 'Pune', qr: 'ON' } as const;
    expect(shopCardMissing(full)).toEqual([]);
    expect(shopCardShows(full)).toEqual(['shop name', 'phone number', 'address', 'UPI QR']);
    expect(shopCardShows({ name: 'A', phone: null, address: null, qr: 'NOT_ADDED' })).toEqual(['shop name']);
    expect(shopCardMissing({ ...full, address: null, qr: 'NOT_TESTED' })).toEqual(['The address is not in the shop details.', 'The shop’s UPI QR is not tested with ₹1 yet.']);
  });

  it('gives the file a safe name in any language', () => {
    expect(shopCardFile('शर्मा किराना')).toBe('Business card शर्मा किराना.png');
    expect(shopCardFile('A/B: "C"')).toBe('Business card A B C.png');
    expect(shopCardFile('???')).toBe('Business card.png');
  });
});
