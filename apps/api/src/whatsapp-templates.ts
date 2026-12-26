import path from 'node:path';
import { CODE_MINUTES, MESSAGE_LANGUAGES, WHATSAPP_CODE_TEMPLATE, whatsAppLanguage, whatsAppTemplates } from '@vyavora/contracts';
import dotenv from 'dotenv';
import PDFDocument from 'pdfkit';

/**
 * Lists the WhatsApp templates this app needs, how Meta sees each one, and with `--create` submits the
 * missing ones. Meta then approves them. Nothing is sent to any customer from here.
 */

/** Everything to submit. `pdfHandle` names the sample PDF, once Meta has it. */
export function templatePayloads(pdfHandle: string): Array<{ name: string; language: string; category: string; components: object[] }> {
  return [
    ...whatsAppTemplates().map(({ name, language, withPdf, body, example }) => ({
      name, language, category: 'UTILITY',
      components: [
        ...(withPdf ? [{ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: [pdfHandle] } }] : []),
        { type: 'BODY', text: body, example: { body_text: [example] } },
      ],
    })),
    // Meta writes the words of a code message itself.
    ...MESSAGE_LANGUAGES.map((l) => ({
      name: WHATSAPP_CODE_TEMPLATE, language: whatsAppLanguage(l), category: 'AUTHENTICATION',
      components: [
        { type: 'BODY', add_security_recommendation: true },
        { type: 'FOOTER', code_expiration_minutes: CODE_MINUTES },
        { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE' }] },
      ],
    })),
  ];
}

const env = (name: string) => process.env[name]?.trim() ?? '';
const graph = async <T>(where: string, init: RequestInit = {}, auth = 'Bearer'): Promise<T> => {
  const res = await fetch(`https://graph.facebook.com/${env('WHATSAPP_API_VERSION') || 'v27.0'}/${where}`, {
    ...init, signal: AbortSignal.timeout(30_000), headers: { authorization: `${auth} ${env('WHATSAPP_TOKEN')}`, ...init.headers },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; error_user_msg?: string } };
  if (!res.ok) throw new Error(`Meta answered ${res.status}: ${body.error?.error_user_msg ?? body.error?.message ?? 'no reason given'}`);
  return body;
};

function samplePdf(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4' });
    const parts: Buffer[] = [];
    doc.on('data', (part: Buffer) => parts.push(part)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    doc.fontSize(20).text('Test Kirana').fontSize(12).text('Sample bill: Rs 500.00');
    doc.end();
  });
}

async function uploadSample(): Promise<string> {
  const pdf = await samplePdf();
  const { id } = await graph<{ id: string }>(`${env('WHATSAPP_APP_ID')}/uploads?file_name=sample-bill.pdf&file_length=${pdf.length}&file_type=application/pdf`, { method: 'POST' });
  return (await graph<{ h: string }>(id, { method: 'POST', headers: { file_offset: '0' }, body: new Uint8Array(pdf) }, 'OAuth')).h;
}

async function main(create: boolean): Promise<void> {
  const account = env('WHATSAPP_ACCOUNT_ID');
  const ready = Boolean(account && env('WHATSAPP_TOKEN'));
  const there = new Map<string, string>();
  let next = `${account}/message_templates?fields=name,language,status,rejected_reason&limit=100`;
  while (ready && next) {
    const page = await graph<{ data: Array<{ name: string; language: string; status: string; rejected_reason?: string }>; paging?: { cursors?: { after?: string }; next?: string } }>(next);
    for (const t of page.data) there.set(`${t.name} ${t.language}`, t.rejected_reason && t.rejected_reason !== 'NONE' ? `${t.status} (${t.rejected_reason})` : t.status);
    const after = page.paging?.next && page.paging.cursors?.after;
    next = after ? `${account}/message_templates?fields=name,language,status,rejected_reason&limit=100&after=${after}` : '';
  }
  const missing = templatePayloads('').filter((t) => !there.has(`${t.name} ${t.language}`));
  for (const t of whatsAppTemplates()) console.log(`\n${t.name} (${t.language}): ${there.get(`${t.name} ${t.language}`) ?? 'not at Meta'}${t.withPdf ? ', with a PDF' : ''}\n${t.body}`);
  for (const l of MESSAGE_LANGUAGES.map(whatsAppLanguage)) console.log(`\n${WHATSAPP_CODE_TEMPLATE} (${l}): ${there.get(`${WHATSAPP_CODE_TEMPLATE} ${l}`) ?? 'not at Meta'}\nMeta writes this one.`);
  if (!ready) return console.log('\nSet WHATSAPP_TOKEN and WHATSAPP_ACCOUNT_ID to see how Meta has them.');
  if (!create) return console.log(`\n${missing.length} to create. Run again with --create to submit them.`);
  if (missing.length === 0) return console.log('\nAll of them are at Meta.');
  if (!env('WHATSAPP_APP_ID')) throw new Error('Set WHATSAPP_APP_ID first: Meta needs a sample PDF, uploaded through the app');
  const wanted = new Set(missing.map((t) => `${t.name} ${t.language}`));
  let refused = 0;
  for (const t of templatePayloads(await uploadSample())) {
    if (!wanted.has(`${t.name} ${t.language}`)) continue;
    try {
      const { status } = await graph<{ status: string }>(`${account}/message_templates`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) });
      console.log(`${t.name} (${t.language}): ${status}`);
    } catch (error) {
      refused += 1;
      console.error(`${t.name} (${t.language}): ${(error as Error).message}`);
    }
  }
  if (refused) process.exitCode = 1;
}

if (require.main === module) {
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
  main(process.argv.includes('--create')).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
