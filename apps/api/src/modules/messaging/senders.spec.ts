import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { whatsAppTemplates } from '@vyavora/contracts';
import { templatePayloads } from '../../whatsapp-templates';
import { WhatsAppSender, makeSenders, type OutMessage } from './senders';

const message: OutMessage = {
  id: 'm1', kind: 'PAYMENT', to: '+919876500001', language: 'HI', customer: 'Ramesh\nKumar', shop: 'Test Kirana', amount: '₹500.00', due: '₹1,200.00',
  link: 'https://x.test/pay/abc', token: 'abc', subject: 's', text: 't', pdf: null,
};
const asked = () => vi.mocked(fetch).mock.calls.map(([url, init]) => ({ url: String(url), body: typeof init!.body === 'string' ? JSON.parse(init!.body) : init!.body }));
const answer = (body: object, status = 200) => vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

describe('WhatsApp', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.stubEnv('WHATSAPP_PHONE_ID', '77');
    vi.stubEnv('WHATSAPP_TOKEN', 'secret');
    vi.stubEnv('WHATSAPP_API_VERSION', '');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('fills every place of the template it names, in order', async () => {
    answer({ messages: [{ id: 'wamid' }] });
    expect(await new WhatsAppSender().send(message)).toEqual({ status: 'SENT', providerId: 'wamid' });
    const [{ url, body }] = asked() as [{ url: string; body: any }];
    expect(url).toBe('https://graph.facebook.com/v27.0/77/messages');
    expect(body).toMatchObject({ to: '919876500001', type: 'template', template: { name: 'payment_recorded', language: { code: 'hi' } } });
    const values = body.template.components[0].parameters.map((p: { text: string }) => p.text);
    expect(values).toEqual(['Ramesh Kumar', '₹500.00', 'Test Kirana', 'https://x.test/pay/abc', '₹1,200.00']);
    const made = whatsAppTemplates().find((t) => t.name === 'payment_recorded' && t.language === 'hi')!;
    expect(new Set(made.body.match(/\{\{\d\}\}/g))).toEqual(new Set(values.map((_: string, i: number) => `{{${i + 1}}}`)));
  });

  it('puts the bill in front, and sends nothing when the PDF was refused', async () => {
    const bill = { ...message, kind: 'BILL' as const, pdf: { bytes: Buffer.from('%PDF'), fileName: 'INV-1.pdf' } };
    answer({ id: 'media1' });
    answer({ messages: [{ id: 'wamid' }] });
    await new WhatsAppSender().send(bill);
    expect(asked()[1]!.body.template).toMatchObject({ name: 'new_bill', components: [{ type: 'header', parameters: [{ type: 'document', document: { id: 'media1', filename: 'INV-1.pdf' } }] }, { type: 'body' }] });
    answer({}, 400);
    expect((await new WhatsAppSender().send(bill)).status).toBe('FAILED');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('gives the code to read and to copy, and knows a clear no from no answer', async () => {
    const code = { id: 'o1', to: '+919876500001', language: 'EN' as const, shop: 'Test Kirana', code: '012345' };
    answer({ messages: [{ id: 'wamid' }] });
    await new WhatsAppSender().sendCode(code);
    const parameters = [{ type: 'text', text: '012345' }];
    expect(asked()[0]!.body.template).toEqual({
      name: 'page_code', language: { code: 'en' }, components: [{ type: 'body', parameters }, { type: 'button', sub_type: 'url', index: '0', parameters }],
    });
    answer({}, 400);
    expect((await new WhatsAppSender().sendCode(code)).status).toBe('FAILED');
    answer({}, 500);
    expect((await new WhatsAppSender().sendCode(code)).status).toBe('UNKNOWN');
    vi.mocked(fetch).mockRejectedValueOnce(new Error('timeout'));
    expect((await new WhatsAppSender().sendCode(code)).status).toBe('UNKNOWN');
  });

  it('is off on a real server without its keys or a private address', () => {
    vi.stubEnv('MESSAGES_MODE', 'real');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'x');
    vi.stubEnv('PAY_PAGE_URL', 'http://shop.test/pay');
    expect(makeSenders().WHATSAPP.state()).toBe('OFF');
    vi.stubEnv('PAY_PAGE_URL', 'https://shop.test/pay');
    expect(makeSenders().WHATSAPP.state()).toBe('READY');
    expect(makeSenders().SMS.state()).toBe('OFF');
  });

  it('submits templates that Meta can take', () => {
    const all = templatePayloads('handle');
    expect(new Set(all.map((t) => `${t.name} ${t.language}`)).size).toBe(all.length);
    expect(all.filter((t) => t.category === 'AUTHENTICATION')).toHaveLength(2);
    for (const t of whatsAppTemplates()) {
      // Meta refuses a body that starts or ends with a value, and an example that does not fill every place.
      expect(t.body).not.toMatch(/^\{\{|\}\}$/);
      expect(Math.max(...t.body.match(/\{\{(\d)\}\}/g)!.map((p) => Number(p[2])))).toBe(t.example.length);
    }
  });
});
