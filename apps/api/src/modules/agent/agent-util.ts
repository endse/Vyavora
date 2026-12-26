import { hashRequestPayload } from '../../common/idempotency.service';

export interface AgentContext {
  businessId: string;
  userId: string;
  sessionId: string;
  permissions: string[];
  runId: string;
}

export interface RecordRef {
  type: 'customer' | 'supplier' | 'product' | 'bill' | 'bill_item' | 'report' | 'action';
  id: string;
  label: string;
}

export const rupees = (paise: number): string =>
  `${paise < 0 ? '-' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
  })}`;

export function rupeesToPaise(value: string): number {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}

/** Same canonical form the idempotency layer uses, so equal content always hashes equally. */
export const hashOf = hashRequestPayload;

const AMOUNT = /(?:₹|rs\.?|inr)\s*(-?\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:rupees?|rupaye|रुपये|₹)/gi;

function amountsIn(text: string): number[] {
  return [...text.matchAll(AMOUNT)].map((m) => Number((m[1] ?? m[2])!.replace(/,/g, '')));
}

/**
 * The model may phrase an answer but may not introduce money. Its sentence is used only when every
 * amount in it already appears in a server-written tool summary; otherwise the summaries are shown.
 */
export function guardAnswer(modelText: string, summaries: readonly string[]): string {
  const allowed = new Set(summaries.flatMap(amountsIn).map(Math.abs));
  const clean = modelText.trim().slice(0, 1500);
  const grounded = clean.length > 0 && amountsIn(clean).every((a) => allowed.has(Math.abs(a)));
  // Words that claim a posting are never the model's to say.
  const claimsDone = /\b(posted|recorded|created|saved|approved|sent|paid)\b|ho gaya|कर दिया/i.test(clean);
  if (grounded && !(claimsDone && summaries.some((s) => s.includes('waiting for approval')))) return clean;
  return summaries.join(' ') || 'I could not answer that from your records.';
}
