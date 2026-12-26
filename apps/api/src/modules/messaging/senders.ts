import fs from 'node:fs';
import { Logger } from '@nestjs/common';
import {
  WHATSAPP_CODE_TEMPLATE, codeSubject, codeText, whatsAppLanguage, whatsAppTemplateName, whatsAppValues,
  type MessageKind, type MessageLanguage, type ReminderChannel, type SenderState,
} from '@vyavora/contracts';
import jwt from 'jsonwebtoken';
import { createTransport } from 'nodemailer';

// Everything that leaves this server for a customer's or an owner's phone. Keys come only from the
// server's environment. Without them, messages are only written to the log.

export interface OutMessage {
  id: string;
  kind: MessageKind;
  to: string;
  language: MessageLanguage;
  customer: string;
  shop: string;
  /** Written out, with the ₹ sign. */
  amount: string;
  /** What they owe in all, for the kinds that say it. */
  due: string;
  /** The whole address of the payment page, and its secret part. */
  link: string;
  token: string;
  subject: string;
  text: string;
  pdf: { bytes: Buffer; fileName: string } | null;
}

/** A code for the customer's own page. It is never saved, only sent. */
export interface OutCode { id: string; to: string; language: MessageLanguage; shop: string; code: string }

/** FAILED only when it surely did not go, because then another way is tried. Anything unclear is UNKNOWN. */
export type SendResult = { status: 'SENT'; providerId?: string } | { status: 'FAILED' | 'UNKNOWN'; why: string };

export interface Sender {
  state(): SenderState;
  send(message: OutMessage): Promise<SendResult>;
  sendCode(code: OutCode): Promise<SendResult>;
}
export type Senders = Record<ReminderChannel, Sender>;
export const SENDERS = Symbol('SENDERS');

const env = (name: string): string => process.env[name]?.trim() ?? '';
export const payPageUrl = (): string => (env('PAY_PAGE_URL') || 'http://localhost:5173/pay').replace(/\/+$/, '');
const TIMEOUT_MS = 20_000;

/** Sends nothing. It keeps the last few, for tests and for trying the pages on one's own computer. */
export class LogSender implements Sender {
  readonly sent: OutMessage[] = [];
  readonly codes: OutCode[] = [];
  private readonly logger = new Logger('PracticeMessages');
  constructor(private readonly channel: ReminderChannel) {}

  state(): SenderState {
    return 'LOG';
  }

  async send(message: OutMessage): Promise<SendResult> {
    this.sent.push(message);
    if (this.sent.length > 200) this.sent.shift();
    this.logger.log(`${this.channel}, not really sent${message.pdf ? `, with ${message.pdf.fileName}` : ''}:\n${message.text}`);
    return { status: 'SENT', providerId: `log-${message.id}` };
  }

  async sendCode(code: OutCode): Promise<SendResult> {
    this.codes.push(code);
    if (this.codes.length > 200) this.codes.shift();
    this.logger.log(`${this.channel}, not really sent:\n${codeText(code.language, code.shop, code.code)}`);
    return { status: 'SENT' };
  }
}

const notSetUp = async (): Promise<SendResult> => ({ status: 'FAILED', why: 'Not set up on the server' });
const NOT_SET_UP: Sender = { state: () => 'OFF', send: notSetUp, sendCode: notSetUp };

export class EmailSender implements Sender {
  private readonly mail = createTransport({
    url: env('SMTP_URL'), connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS,
  });

  state(): SenderState {
    return 'READY';
  }

  sendCode({ to, language, shop, code }: OutCode): Promise<SendResult> {
    return this.mailTo({ to, shop, subject: codeSubject(language, shop), text: codeText(language, shop, code), pdf: null });
  }

  send(message: OutMessage): Promise<SendResult> {
    return this.mailTo(message);
  }

  private async mailTo({ to, shop, subject, text, pdf }: Pick<OutMessage, 'to' | 'shop' | 'subject' | 'text' | 'pdf'>): Promise<SendResult> {
    try {
      const sent = await this.mail.sendMail({
        from: { name: shop, address: env('MAIL_FROM') }, to, subject, text,
        ...(pdf ? { attachments: [{ filename: pdf.fileName, content: pdf.bytes, contentType: 'application/pdf' }] } : {}),
      });
      return { status: 'SENT', providerId: sent.messageId };
    } catch (error) {
      return mailFailure(error as MailError);
    }
  }
}

interface MailError { code?: string; responseCode?: number; syscall?: string; message?: string }
/** The mail server refused it, or was never reached. A connection lost halfway is unclear. */
export function mailFailure({ code, responseCode, syscall, message }: MailError): SendResult {
  const refused = (responseCode ?? 0) >= 400 || ['EAUTH', 'EENVELOPE', 'EDNS'].includes(code ?? '') || ['connect', 'getaddrinfo'].includes(syscall ?? '');
  // The address and the server's own words can hold private details, so only the kind is kept.
  const why = responseCode ? `The mail server answered ${responseCode}` : `The mail server gave no clear answer (${code ?? 'no code'})`;
  return { status: refused || message === 'Connection timeout' ? 'FAILED' : 'UNKNOWN', why };
}

/** WhatsApp's own Cloud API. Meta approves each template once per language; the names are fixed here. */
export class WhatsAppSender implements Sender {
  state(): SenderState {
    return 'READY';
  }

  private call(path: string, body: string | FormData): Promise<Response> {
    return fetch(`https://graph.facebook.com/${env('WHATSAPP_API_VERSION') || 'v27.0'}/${env('WHATSAPP_PHONE_ID')}/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  async send(m: OutMessage): Promise<SendResult> {
    let mediaId: string | null = null;
    if (m.pdf) {
      // Nothing has gone to the customer yet, so any trouble here is a plain failure.
      try {
        const form = new FormData();
        form.set('messaging_product', 'whatsapp');
        form.set('file', new Blob([new Uint8Array(m.pdf.bytes)], { type: 'application/pdf' }), m.pdf.fileName);
        const res = await this.call('media', form);
        if (!res.ok) return { status: 'FAILED', why: `WhatsApp refused the PDF (${res.status})` };
        mediaId = ((await res.json()) as { id: string }).id;
      } catch {
        return { status: 'FAILED', why: 'WhatsApp could not be reached' };
      }
    }
    // WhatsApp refuses line breaks inside a value.
    const value = (text: string) => ({ type: 'text', text: text.replace(/\s+/g, ' ').trim() });
    const template = {
      name: whatsAppTemplateName(m.kind, mediaId !== null),
      language: { code: whatsAppLanguage(m.language) },
      components: [
        ...(mediaId ? [{ type: 'header', parameters: [{ type: 'document', document: { id: mediaId, filename: m.pdf!.fileName } }] }] : []),
        { type: 'body', parameters: whatsAppValues(m.kind, m).map(value) },
      ],
    };
    return this.sendTemplate(m.to, template);
  }

  /** Meta writes the words of a code message itself. The code goes in twice: to read, and for the copy button. */
  sendCode({ to, language, code }: OutCode): Promise<SendResult> {
    const parameters = [{ type: 'text', text: code }];
    return this.sendTemplate(to, {
      name: WHATSAPP_CODE_TEMPLATE,
      language: { code: whatsAppLanguage(language) },
      components: [{ type: 'body', parameters }, { type: 'button', sub_type: 'url', index: '0', parameters }],
    });
  }

  private async sendTemplate(to: string, template: object): Promise<SendResult> {
    try {
      const res = await this.call('messages', JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/^\+/, ''), type: 'template', template }));
      if (res.status >= 400 && res.status < 500) return { status: 'FAILED', why: `WhatsApp refused it (${res.status})` };
      if (!res.ok) return { status: 'UNKNOWN', why: `WhatsApp gave no clear answer (${res.status})` };
      const id = ((await res.json()) as { messages?: Array<{ id: string }> }).messages?.[0]?.id;
      return id ? { status: 'SENT', providerId: id } : { status: 'UNKNOWN', why: 'WhatsApp gave no clear answer' };
    } catch {
      return { status: 'UNKNOWN', why: 'WhatsApp did not answer in time' };
    }
  }
}

/** Nothing really goes out unless the server says MESSAGES_MODE=real, or runs in production. */
export function makeSenders(): Senders {
  const real = (env('MESSAGES_MODE') || (process.env['NODE_ENV'] === 'production' ? 'real' : 'log')) === 'real';
  if (!real) return { WHATSAPP: new LogSender('WHATSAPP'), SMS: new LogSender('SMS'), EMAIL: new LogSender('EMAIL') };
  // A link that is not private on the way, or opens only on this computer, must never go out.
  const linkWorks = payPageUrl().startsWith('https://');
  const has = (...names: string[]) => linkWorks && names.every((n) => env(n));
  return {
    WHATSAPP: has('WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_APP_SECRET') ? new WhatsAppSender() : NOT_SET_UP,
    // Waits for the shop's DLT registration and a provider.
    SMS: NOT_SET_UP,
    EMAIL: has('SMTP_URL', 'MAIL_FROM') ? new EmailSender() : NOT_SET_UP,
  };
}

// --- To the owner's phone ---

export interface Push {
  title: string;
  body: string;
  /** A later one with the same tag takes its place on the phone. */
  tag: string;
  quiet: boolean;
  /** Its own kind in the phone's settings. Without it, it is about a customer's answer. */
  channel?: 'morning';
  data: Record<string, string>;
}
export type PushResult = 'SENT' | 'GONE' | 'FAILED';
export interface PushSender { send(deviceToken: string, push: Push): Promise<PushResult> }
export const PUSH_SENDER = Symbol('PUSH_SENDER');

export class LogPushSender implements PushSender {
  readonly sent: Array<Push & { deviceToken: string }> = [];
  private readonly logger = new Logger('PracticePushes');

  async send(deviceToken: string, push: Push): Promise<PushResult> {
    this.sent.push({ ...push, deviceToken });
    if (this.sent.length > 200) this.sent.shift();
    this.logger.log(`Not really pushed: ${push.title}. ${push.body}`);
    return 'SENT';
  }
}

interface ServiceAccount { project_id: string; client_email: string; private_key: string }

/** Firebase Cloud Messaging, straight from this server. */
export class FirebasePushSender implements PushSender {
  private readonly account: ServiceAccount;
  private access: { token: string; until: number } | null = null;

  constructor(file: string) {
    this.account = JSON.parse(fs.readFileSync(file, 'utf8')) as ServiceAccount;
  }

  private async accessToken(): Promise<string> {
    if (this.access && this.access.until > Date.now()) return this.access.token;
    const url = 'https://oauth2.googleapis.com/token';
    const assertion = jwt.sign({ scope: 'https://www.googleapis.com/auth/firebase.messaging' }, this.account.private_key, {
      algorithm: 'RS256', issuer: this.account.client_email, audience: url, expiresIn: 3600,
    });
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    if (!res.ok) throw new Error(`Google refused the key (${res.status})`);
    const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
    this.access = { token: access_token, until: Date.now() + (expires_in - 120) * 1000 };
    return access_token;
  }

  async send(deviceToken: string, { title, body, tag, quiet, channel, data }: Push): Promise<PushResult> {
    try {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            // The tag again in the data, for when the app is open and shows it itself.
            token: deviceToken, data: { ...data, tag },
            android: { priority: 'HIGH', notification: { title, body, tag, channel_id: channel ?? (quiet ? 'answers_quiet' : 'answers') } },
          },
        }),
      });
      if (res.ok) return 'SENT';
      // The app was removed from that phone.
      return res.status === 404 ? 'GONE' : 'FAILED';
    } catch {
      return 'FAILED';
    }
  }
}

export function makePushSender(): PushSender {
  const file = env('FIREBASE_SERVICE_ACCOUNT_FILE');
  if (file) return new FirebasePushSender(file);
  return process.env['NODE_ENV'] === 'production' ? { send: async () => 'FAILED' } : new LogPushSender();
}
