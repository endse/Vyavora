/** Pure rules for the read-only assistant: who may ask what, and which dates a question means. */

export type AssistantIntent =
  | 'sales'
  | 'stock'
  | 'approvals'
  | 'customers'
  | 'expenses'
  | 'invoices'
  | 'accounting';

/** The same permission a user needs to see the figure outside the assistant. */
const TOPIC_PERMISSION: Record<AssistantIntent, string> = {
  sales: 'commerce.sales.read',
  stock: 'commerce.inventory.read',
  approvals: 'commerce.inventory.read',
  customers: 'accounting.reports.read',
  expenses: 'commerce.expenses.read',
  invoices: 'accounting.reports.read',
  accounting: 'accounting.reports.read',
};

export function hasTopicAccess(intent: AssistantIntent, permissions: readonly string[]): boolean {
  return permissions.includes(TOPIC_PERMISSION[intent]);
}

export interface Period {
  from: string;
  to: string;
  label: string;
}

/** `today` is the current IST business date (YYYY-MM-DD). Returns null when no period is named. */
export function parsePeriod(question: string, today: string): Period | null {
  const q = question.toLowerCase();
  if (/\byesterday\b/.test(q)) {
    const day = new Date(`${today}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - 1);
    const date = day.toISOString().slice(0, 10);
    return { from: date, to: date, label: 'yesterday' };
  }
  if (/\btoday\b|\btoday's\b|\baaj\b|आज/.test(q)) return { from: today, to: today, label: 'today' };
  if (/this month|month to date|\bis mahine\b|इस महीने/.test(q)) {
    return { from: `${today.slice(0, 7)}-01`, to: today, label: 'this month' };
  }
  return null;
}
