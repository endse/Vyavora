import { describe, expect, it } from 'vitest';
import { readQrs } from './qr-reader';
import { canWrite, cardPicture, cardSvg, wrap } from './shop-card';

const upi = { upiId: 'shop@okbank', name: 'Test Kirana', merchantCode: '5411' };
const card = { name: 'शर्मा किराना & <Sons>', phone: '+919822012345', address: 'Shop 4, Main Road\nPune 411001' };
const heightOf = (png: Buffer) => png.readUInt32BE(20);

describe('the business card', () => {
  it('is a picture whose QR a phone reads as the shop, with no amount', async () => {
    const png = await cardPicture(card, upi);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(await readQrs(png)).toEqual(['upi://pay?pa=shop@okbank&pn=Test%20Kirana&mc=5411&cu=INR']);
  });

  it('is shorter without a QR, and has none', async () => {
    const [plain, withQr] = await Promise.all([cardPicture({ name: 'A', phone: null, address: null }, null), cardPicture({ name: 'A', phone: null, address: null }, upi)]);
    expect(await readQrs(plain)).toEqual([]);
    expect(heightOf(plain)).toBeLessThan(heightOf(withQr));
  });

  it('draws what people typed as shapes only', () => {
    const svg = cardSvg({ ...card, name: 'A & <image href="file:///x"/>\u0007' }, null);
    expect(svg).not.toMatch(/<(image|text)/);
    // Two lines of name, the phone number and two of address.
    expect(svg.match(/<path /g)).toHaveLength(5);
  });

  it('writes English and Hindi, leaves small pictures out, and knows what it cannot write', () => {
    for (const text of ['Sharma & Sons', 'शर्मा किराना', '🛒 Kirana ❤️', '98220 12345']) expect(canWrite(text), text).toBe(true);
    for (const text of ['ਸ਼ਰਮਾ', 'Kirana தமிழ்', '🛒']) expect(canWrite(text), text).toBe(false);
  });

  it('breaks long text into lines and leaves nothing out', () => {
    const long = `${'Shree Ganesh Traders '.repeat(8)}${'x'.repeat(200)}`;
    const lines = wrap(long, 'bold', 54, 900);
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.join('').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''));
    expect(wrap('One\nTwo', 'regular', 38, 900)).toEqual(['One', 'Two']);
  });
});
