/** The owner's reports: what the server sends, and how both apps and the Excel file word them. */

// --- The days a report covers ---

export const PERIODS = ['TODAY', 'MONTH', 'LAST_MONTH', 'YEAR', 'OTHER'] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABELS: Record<Period, string> = {
  TODAY: 'Today', MONTH: 'This month', LAST_MONTH: 'Last month', YEAR: 'Since April', OTHER: 'Other dates',
};
export interface DateRange {
  from: string;
  to: string;
}

/** The accounting year starts on 1 April. */
export function periodDates(period: Exclude<Period, 'OTHER'>, today: string): DateRange {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  if (period === 'TODAY') return { from: today, to: today };
  if (period === 'MONTH') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === 'YEAR') return { from: `${month < 4 ? year - 1 : year}-04-01`, to: today };
  // Day 0 of a month is the last day of the one before.
  const to = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10);
  return { from: `${to.slice(0, 7)}-01`, to };
}

// --- Dues ---

export const DUE_AGES = ['0-30', '31-60', '61-90', '90+'] as const;
export type DueAge = (typeof DUE_AGES)[number];
export const DUE_AGE_LABELS: Record<DueAge, string> = {
  '0-30': 'Up to 30 days', '31-60': '31 to 60 days', '61-90': '61 to 90 days', '90+': 'Over 90 days',
};

export interface DueParty {
  partyId: string;
  name: string;
  phone: string | null;
  duePaise: number;
  /** Money paid ahead is taken off the oldest due first. */
  ages: Record<DueAge, number>;
  oldestDays: number;
}

export interface DueReport {
  who: 'CUSTOMERS' | 'SUPPLIERS';
  asOf: string;
  totalPaise: number;
  ages: Record<DueAge, number>;
  /** Largest due first. */
  parties: DueParty[];
  /** People whose money is held for later, which is not a due. */
  ahead: Array<{ partyId: string; name: string; aheadPaise: number }>;
  aheadPaise: number;
}

// --- Stock ---

export interface StockReport {
  asOf: string;
  totalPaise: number;
  /** Items in stock, most valuable first. Value is at cost, before GST. */
  items: Array<{ variantId: string; name: string; unitCode: string; quantity: string; valuePaise: number }>;
}

// --- Profit and balance sheet, from the accounts ---

export interface ReportLine {
  label: string;
  /** What it adds to the result; costs are below zero. */
  paise: number;
  isTotal?: boolean;
}

interface AccountAmount { code: string; name: string; amountPaise: number }
export interface ProfitReport {
  income: AccountAmount[];
  expenses: AccountAmount[];
  netProfitPaise: number;
}

const SALES = '4100';
const RETURNS = '4200';
const COST_OF_GOODS = '5100';

/** Sales, less what the goods cost, less what the shop spent. */
export function profitLines(report: ProfitReport): ReportLine[] {
  const all = [...report.income, ...report.expenses.map((e) => ({ ...e, amountPaise: -e.amountPaise }))];
  const of = (code: string) => all.filter((a) => a.code === code).reduce((sum, a) => sum + a.amountPaise, 0);
  const goods: ReportLine[] = [
    { label: 'Sales before GST', paise: of(SALES) },
    { label: 'Goods returned', paise: of(RETURNS) },
    { label: 'Cost of goods sold', paise: of(COST_OF_GOODS) },
  ];
  return [
    ...goods,
    { label: 'Profit on goods', paise: goods.reduce((sum, l) => sum + l.paise, 0), isTotal: true },
    ...all.filter((a) => ![SALES, RETURNS, COST_OF_GOODS].includes(a.code)).map((a) => ({ label: a.name, paise: a.amountPaise })),
    { label: report.netProfitPaise < 0 ? 'Loss' : 'Profit', paise: report.netProfitPaise, isTotal: true },
  ];
}

interface AccountBalance { code: string; name: string; balancePaise: number }
export interface BalanceReport {
  assets: AccountBalance[];
  liabilities: AccountBalance[];
  equity: AccountBalance[];
  currentPeriodNetProfitPaise: number;
  totalAssetsPaise: number;
  isBalanced: boolean;
}

const PLAIN_NAMES: Record<string, string> = {
  '1010': 'Cash',
  '1020': 'Bank',
  '1100': 'Customers owe',
  '1200': 'Stock at cost',
  '2100': 'Owed to suppliers',
  '2200': 'Paid ahead by customers',
  '3100': "Owner's money put in",
  '3150': 'Taken by the owner',
};
/** The three GST accounts of each side read as one line. */
const plainName = (a: AccountBalance) =>
  a.code.startsWith('13') ? 'GST paid on purchases' : a.code.startsWith('23') ? 'GST on sales' : (PLAIN_NAMES[a.code] ?? a.name);

/** What the shop has, and where that came from. Both sides add up to the same total. */
export function balanceLines(report: BalanceReport): { has: ReportLine[]; from: ReportLine[] } {
  const lines = (accounts: AccountBalance[]) => {
    const byName = new Map<string, number>();
    for (const a of accounts) byName.set(plainName(a), (byName.get(plainName(a)) ?? 0) + a.balancePaise);
    return [...byName].map(([label, paise]) => ({ label, paise })).filter((l) => l.paise !== 0);
  };
  const withTotal = (side: ReportLine[]) => [...side, { label: 'Total', paise: side.reduce((sum, l) => sum + l.paise, 0), isTotal: true }];
  const profit = report.currentPeriodNetProfitPaise;
  return {
    has: withTotal(lines(report.assets)),
    from: withTotal([
      ...lines([...report.liabilities, ...report.equity]),
      ...(profit ? [{ label: profit < 0 ? 'Loss so far' : 'Profit so far', paise: profit }] : []),
    ]),
  };
}

// --- GST ---

export interface GstAmounts {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}
export const gstOf = (a: GstAmounts) => a.cgstPaise + a.sgstPaise + a.igstPaise;

export interface GstRateRow extends GstAmounts {
  /** Null for round-off and tax entered without a bill. */
  ratePercent: number | null;
  /** The other side has a GST number. */
  registered: boolean;
}

export interface GstHsnRow extends GstAmounts {
  /** Null for expenses, items without an HSN, and round-off. */
  hsn: string | null;
  name: string;
  unitCode: string | null;
  quantity: string | null;
  ratePercent: number | null;
}

/** Returns are already taken off. */
export interface GstSide {
  byRate: GstRateRow[];
  byHsn: GstHsnRow[];
  total: GstAmounts;
}

export interface GstSummary {
  from: string;
  to: string;
  sales: GstSide;
  purchases: GstSide;
  /** GST on sales less GST paid on purchases. The CA decides what is really payable. */
  differencePaise: number;
}

export const gstRateLabel = (rate: number | null) =>
  rate === null ? 'Round-off and other' : rate === 0 ? 'No GST' : `${rate}%`;

/** One row for each rate, for the screen, where who has a GST number does not matter. */
export function gstRates(rows: GstRateRow[]): Array<GstAmounts & { ratePercent: number | null }> {
  const byRate = new Map<number | null, GstAmounts & { ratePercent: number | null }>();
  for (const { registered: _registered, ...row } of rows) {
    const sum = byRate.get(row.ratePercent);
    if (!sum) byRate.set(row.ratePercent, { ...row });
    else for (const key of ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise'] as const) sum[key] += row[key];
  }
  return [...byRate.values()];
}
