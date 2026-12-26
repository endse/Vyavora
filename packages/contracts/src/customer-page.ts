import { z } from 'zod';
import { MESSAGE_LANGUAGES, OFFERED_CHANNELS, type MessageLanguage, type OfferedChannel } from './collections.js';
import type { CustomerHistoryEntry } from './commerce.js';

/** A customer's own page, behind a code sent to them. It shows one customer of one shop, and never changes the books. */

export const CODE_MINUTES = 5;
export const CODE_TRIES = 5;
/** Before another code can be asked for. */
export const CODE_WAIT_SECONDS = 60;
export const CODES_PER_HOUR = 5;
/** The page closes after this long without use, and after the hours in any case. */
export const PAGE_IDLE_MINUTES = 30;
export const PAGE_MAX_HOURS = 12;
export const PAGE_SESSION_HEADER = 'x-page-session';

export const AskCodeSchema = z.object({ channel: z.enum(OFFERED_CHANNELS) }).strict();
export const EnterCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'The code has 6 digits') }).strict();
export const PageSettingsSchema = z
  .object({
    remindersOn: z.boolean(),
    language: z.enum(MESSAGE_LANGUAGES),
    allowed: z.object({ WHATSAPP: z.boolean(), EMAIL: z.boolean() }).strict(),
    /** The one to try first. */
    first: z.enum(OFFERED_CHANNELS),
  })
  .strict();
export type PageSettings = z.infer<typeof PageSettingsSchema>;

export interface CodeSent { sent: boolean; shown: string; waitSeconds: number }
export interface MyPage {
  name: string;
  customerNumber: number;
  today: string;
  /** Below zero when they paid ahead. */
  duePaise: number;
  settings: PageSettings;
  /** Null where the shop has no number or address. */
  contacts: Record<OfferedChannel, string | null>;
}
/** The shop's own notes, files and accounts are left out. */
export type MyEntry = Pick<CustomerHistoryEntry, 'id' | 'type' | 'date' | 'number' | 'amountPaise' | 'dueChangePaise' | 'balancePaise' | 'saleId'>;
export interface MyHistory { items: MyEntry[]; next: string | null }

/** Enough for its owner to know it, and not enough for anyone else to use it. */
export function hideContact(contact: string): string {
  const at = contact.indexOf('@');
  return at < 0 ? `•••••••${contact.slice(-3)}` : `${contact.slice(0, 1)}•••${contact.slice(at)}`;
}

export const codeSubject = (language: MessageLanguage, shop: string): string => (language === 'HI' ? `${shop}: आपका कोड` : `${shop}: your code`);
export const codeText = (language: MessageLanguage, shop: string, code: string): string =>
  language === 'HI'
    ? `${shop} में अपने बिल देखने का कोड: ${code}\nयह ${CODE_MINUTES} मिनट चलेगा। इसे किसी को न बताएँ, दुकान को भी नहीं।`
    : `${code} is your code to see your bills at ${shop}.\nIt works for ${CODE_MINUTES} minutes. Do not share it with anyone, not even the shop.`;

export const PAGE_EN = {
  mine: 'See my bills and history', whereCode: 'Where should we send your code?', contactOld: 'If this is not yours any more, tell the shop.',
  WHATSAPP: 'WhatsApp', EMAIL: 'Email', codeSent: 'We sent a 6-digit code to {to}. It works for 5 minutes.', code: 'Code', codeBad: 'That code is not right. Check it and try again.',
  codeOver: 'This code does not work any more. Ask for a new one.', codeFailed: 'The code could not be sent. Try the other way, or ask the shop.',
  codeSlow: 'Too many codes. Wait an hour, or ask the shop.', enter: 'Open my page', resend: 'Send a new code', resendIn: 'New code in {n} seconds', closed: 'Your page has closed. Ask for a new code to open it again.',
  hello: 'Your account, {name}', ahead: 'Paid ahead', history: 'Bills and payments', noHistory: 'Nothing here yet.', older: 'Show older', bill: 'Bill PDF', unpaidPdf: 'Unpaid bills PDF', statement: 'Statement PDF',
  fromDate: 'From', toDate: 'To', download: 'Download', making: 'Making the PDF…', pdfBad: 'The PDF could not be made. Try again.', balance: 'Due after this: {amount}',
  settings: 'My reminders', remind: 'Remind me about dues', by: 'Send me messages by', first: 'Try first', language: 'Language', saveSettings: 'Save', saved: 'Saved.', noContact: 'The shop does not have it. Ask them to add it.',
  needOne: 'Choose WhatsApp or email to get reminders.', leave: 'Close my page',
  BILL: 'Bill', RETURN: 'Return', PAYMENT: 'Payment', REFUND: 'Money given back', INVOICE: 'Amount added', INVOICE_CANCELLED: 'Amount cancelled',
  PAYMENT_CANCELLED: 'Payment cancelled', OPENING: 'Starting balance', OPENING_CANCELLED: 'Starting balance removed',
};
export const PAGE_HI: Record<keyof typeof PAGE_EN, string> = {
  mine: 'मेरे बिल और हिसाब देखें', whereCode: 'कोड कहाँ भेजें?', contactOld: 'यह अब आपका नहीं है तो दुकान को बताएँ।',
  WHATSAPP: 'WhatsApp', EMAIL: 'ईमेल', codeSent: '{to} पर 6 अंकों का कोड भेजा है। यह 5 मिनट चलेगा।', code: 'कोड', codeBad: 'कोड सही नहीं है। देखकर फिर कोशिश करें।',
  codeOver: 'यह कोड अब काम नहीं करता। नया कोड माँगें।', codeFailed: 'कोड नहीं भेजा जा सका। दूसरा तरीका चुनें या दुकान से पूछें।',
  codeSlow: 'बहुत सारे कोड माँगे गए। एक घंटा रुकें या दुकान से पूछें।', enter: 'मेरा पेज खोलें', resend: 'नया कोड भेजें', resendIn: '{n} सेकंड में नया कोड', closed: 'आपका पेज बंद हो गया। फिर खोलने के लिए नया कोड माँगें।',
  hello: '{name}, आपका हिसाब', ahead: 'पहले से जमा', history: 'बिल और भुगतान', noHistory: 'अभी यहाँ कुछ नहीं है।', older: 'पुराने दिखाएँ', bill: 'बिल PDF', unpaidPdf: 'बाकी बिलों का PDF', statement: 'हिसाब का PDF',
  fromDate: 'कब से', toDate: 'कब तक', download: 'डाउनलोड करें', making: 'PDF बन रहा है…', pdfBad: 'PDF नहीं बना। फिर कोशिश करें।', balance: 'इसके बाद बाकी: {amount}',
  settings: 'मेरे रिमाइंडर', remind: 'बाकी रकम की याद दिलाएँ', by: 'संदेश यहाँ भेजें', first: 'पहले यहाँ भेजें', language: 'भाषा', saveSettings: 'सेव करें', saved: 'सेव हो गया।', noContact: 'दुकान के पास यह नहीं है। उनसे जोड़ने को कहें।',
  needOne: 'याद दिलाने के लिए WhatsApp या ईमेल चुनें।', leave: 'मेरा पेज बंद करें',
  BILL: 'बिल', RETURN: 'वापसी', PAYMENT: 'भुगतान', REFUND: 'पैसे वापस दिए', INVOICE: 'रकम जोड़ी गई', INVOICE_CANCELLED: 'रकम रद्द हुई',
  PAYMENT_CANCELLED: 'भुगतान रद्द हुआ', OPENING: 'शुरुआती बाकी', OPENING_CANCELLED: 'शुरुआती बाकी हटाई गई',
};
