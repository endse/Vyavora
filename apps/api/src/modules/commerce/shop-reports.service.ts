import { Inject, Injectable } from '@nestjs/common';
import {
  DUE_AGES,
  gstOf,
  type DueAge,
  type DueParty,
  type DueReport,
  type GstAmounts,
  type GstHsnRow,
  type GstRateRow,
  type GstSide,
  type GstSummary,
  type StockReport,
} from '@vyavora/contracts';
import { sql } from 'drizzle-orm';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { ReportsService } from '../accounting/reports.service';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { addDecimals } from './pricing-tax';
import { LAYER_VALUE_SQL } from './stock.service';

const AMOUNTS = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise'] as const;
const noTax = (): GstAmounts => ({ taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 });
const add = (to: GstAmounts, more: GstAmounts, sign = 1) => {
  for (const key of AMOUNTS) to[key] += sign * more[key];
};
const isZero = (a: GstAmounts) => AMOUNTS.every((key) => a[key] === 0);

const ageOf = (days: number): DueAge => (days <= 30 ? '0-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+');
const noDues = () => Object.fromEntries(DUE_AGES.map((age) => [age, 0])) as Record<DueAge, number>;

export interface OpenParty {
  partyId: string;
  name: string;
  phone: string | null;
  aheadPaise: number;
  /** `days` is how long ago the date was; below zero while it is still ahead. */
  dues: Array<{ dueDate: string; days: number; paise: number }>;
}

interface GstLine {
  journal_id: string;
  rate: string;
  taxable: string;
  tax: string;
  hsn: string | null;
  name: string;
  unit: string | null;
  quantity: string | null;
  registered: boolean;
}

/** Reports in the owner's words. Every total comes from, or is checked against, the ledger. */
@Injectable()
export class ShopReportsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  /**
   * What each person still has to pay, oldest date first. Money paid ahead is taken off the oldest
   * due first, and what is left of it is held for later.
   */
  openDues(businessId: string, who: DueReport['who'], asOf: string): Promise<OpenParty[]> {
    return this.db.withTenant(businessId, (tx) => this.openDuesInTx(tx, businessId, who, asOf));
  }

  async openDuesInTx(tx: DbTransaction, businessId: string, who: DueReport['who'], asOf: string, partyId?: string): Promise<OpenParty[]> {
    const isCustomers = who === 'CUSTOMERS';
    const res = await tx.execute(sql`
        SELECT d.party_id, p.display_name AS name, p.phone,
          d.doc_type IN ('INVOICE', 'BILL') AS is_due,
          COALESCE(d.due_date, d.doc_date)::text AS due_date,
          ${asOf}::date - COALESCE(d.due_date, d.doc_date) AS days,
          d.total_paise - COALESCE((
            SELECT SUM(a.amount_paise) FROM subledger_allocations a
            JOIN journal_entries j ON j.business_id = a.business_id AND j.id = a.journal_entry_id
            WHERE a.business_id = d.business_id AND j.entry_date <= ${asOf}
              AND d.id = CASE WHEN d.doc_type IN ('INVOICE', 'BILL') THEN a.target_doc_id ELSE a.source_doc_id END
          ), 0) AS open
        FROM subledger_documents d
        JOIN ${isCustomers ? sql`business_customers` : sql`business_suppliers`} p
          ON p.business_id = d.business_id AND p.id = d.party_id
        WHERE d.business_id = ${businessId} AND d.ledger_type = ${isCustomers ? 'AR' : 'AP'} AND d.doc_date <= ${asOf}
          -- A receipt's part that settled nothing has its own ADVANCE document, which a refund uses up.
          AND d.doc_type NOT IN ('RECEIPT', 'REFUND', 'CANCELLATION')
          ${partyId ? sql`AND d.party_id = ${partyId}` : sql``}
        ORDER BY COALESCE(d.due_date, d.doc_date), d.created_at
      `);
    const parties = new Map<string, OpenParty>();
    for (const r of res.rows as Array<{ party_id: string; name: string; phone: string | null; is_due: boolean; due_date: string; days: number; open: string }>) {
      const party = parties.get(r.party_id) ?? {
        partyId: r.party_id, name: r.name, phone: r.phone, aheadPaise: 0, dues: [],
      };
      parties.set(r.party_id, party);
      if (r.is_due) party.dues.push({ dueDate: r.due_date, days: Number(r.days), paise: Number(r.open) });
      else party.aheadPaise += Number(r.open);
    }

    for (const party of parties.values()) {
      for (const due of party.dues) {
        const used = Math.min(party.aheadPaise, due.paise);
        party.aheadPaise -= used;
        due.paise -= used;
      }
      party.dues = party.dues.filter((d) => d.paise !== 0);
    }
    return [...parties.values()];
  }

  /** Who owes the shop, or whom it owes, at the end of a day. */
  async dues(businessId: string, who: DueReport['who'], asOf = getCurrentIstDateString()): Promise<DueReport> {
    const report: DueReport = { who, asOf, totalPaise: 0, ages: noDues(), parties: [], ahead: [], aheadPaise: 0 };
    for (const { aheadPaise: left, dues, ...person } of await this.openDues(businessId, report.who, asOf)) {
      const party: DueParty = { ...person, duePaise: 0, ages: noDues(), oldestDays: 0 };
      for (const { days, paise } of dues) {
        party.duePaise += paise;
        party.ages[ageOf(days)] += paise;
        party.oldestDays = Math.max(party.oldestDays, days);
      }
      if (party.duePaise > 0) report.parties.push(party);
      if (left > 0) report.ahead.push({ partyId: party.partyId, name: party.name, aheadPaise: left });
      report.totalPaise += party.duePaise;
      report.aheadPaise += left;
      for (const age of DUE_AGES) report.ages[age] += party.ages[age];
    }
    report.parties.sort((a, b) => b.duePaise - a.duePaise || a.name.localeCompare(b.name));
    report.ahead.sort((a, b) => b.aheadPaise - a.aheadPaise || a.name.localeCompare(b.name));
    return report;
  }

  /** What is on the shelf now, at what it cost. */
  async stock(businessId: string): Promise<StockReport> {
    const res = await this.db.withTenant(businessId, (tx) =>
      tx.execute(sql`
        SELECT l.variant_id, p.name, v.name AS variant, u.code AS unit,
          SUM(l.remaining_qty)::numeric(20,6)::text AS quantity, SUM(${LAYER_VALUE_SQL})::bigint AS value
        FROM inventory_cost_layers l
        JOIN inventory_movements m ON m.business_id = l.business_id AND m.id = l.source_movement_id
        JOIN product_variants v ON v.business_id = l.business_id AND v.id = l.variant_id
        JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id
        JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.base_uom_id
        WHERE l.business_id = ${businessId} AND l.remaining_qty > 0
        GROUP BY l.variant_id, p.name, v.name, u.code
        ORDER BY value DESC, p.name
      `),
    );
    const items = (res.rows as Array<{ variant_id: string; name: string; variant: string; unit: string; quantity: string; value: string }>).map((r) => ({
      variantId: r.variant_id,
      name: r.variant === 'Standard' ? r.name : `${r.name} ${r.variant}`,
      unitCode: r.unit,
      quantity: r.quantity,
      valuePaise: Number(r.value),
    }));
    return { asOf: getCurrentIstDateString(), totalPaise: items.reduce((sum, i) => sum + i.valuePaise, 0), items };
  }

  async gst(businessId: string, from: string, to: string): Promise<GstSummary> {
    const [sales, purchases] = [await this.gstSide(businessId, 'SALES', from, to), await this.gstSide(businessId, 'PURCHASE', from, to)];
    return { from, to, sales, purchases, differencePaise: gstOf(sales.total) - gstOf(purchases.total) };
  }

  /**
   * Splits the GST register by rate and by HSN. Each document's tax in the books is shared over its own
   * items, and whatever they do not explain gets a row of its own, so the rows always add up to the books.
   */
  private async gstSide(businessId: string, type: 'SALES' | 'PURCHASE', from: string, to: string): Promise<GstSide> {
    const register = await this.reports.getGstRegister(businessId, type, from, to);
    const linesOf = await this.gstLines(businessId, type, from, to);
    const rates = new Map<string, GstRateRow>();
    const hsns = new Map<string, GstHsnRow>();
    const total: GstAmounts = { taxablePaise: register.totals.taxablePaise, ...register.ledger };
    const left = { ...total };

    for (const entry of register.entries) {
      const lines = linesOf.get(entry.journalEntryId) ?? [];
      for (const [line, amounts] of this.share(entry, lines)) {
        add(left, amounts, -1);
        const ratePercent = Number(line.rate);
        const rate = rates.get(`${ratePercent}|${line.registered}`) ?? { ratePercent, registered: line.registered, ...noTax() };
        rates.set(`${ratePercent}|${line.registered}`, rate);
        add(rate, amounts);

        const key = [line.hsn, ratePercent, line.unit].join('|');
        const hsn = hsns.get(key) ?? { hsn: line.hsn, name: line.name, unitCode: line.unit, quantity: null, ratePercent, ...noTax() };
        hsns.set(key, hsn);
        add(hsn, amounts);
        if (line.quantity !== null) hsn.quantity = addDecimals(hsn.quantity ?? '0.000000', line.quantity);
        if (hsn.name !== line.name) hsn.name = 'Several items';
      }
    }
    // Rates high to low, then what no item explains.
    const byRate = [...rates.values()]
      .filter((r) => !isZero(r))
      .sort((a, b) => b.ratePercent! - a.ratePercent! || Number(b.registered) - Number(a.registered));
    const byHsn = [...hsns.values()]
      .filter((h) => !isZero(h))
      .sort((a, b) => Number(a.hsn === null) - Number(b.hsn === null) || (a.hsn ?? '').localeCompare(b.hsn ?? '') || b.ratePercent! - a.ratePercent!);
    if (!isZero(left)) {
      byRate.push({ ratePercent: null, registered: false, ...left });
      byHsn.push({ hsn: null, name: 'Round-off and other', unitCode: null, quantity: null, ratePercent: null, ...left });
    }
    return { byRate, byHsn, total };
  }

  /** Gives each item its part of the document's CGST, SGST and IGST, to the paisa. */
  private share(entry: GstAmounts, lines: GstLine[]): Array<[GstLine, GstAmounts]> {
    const shared = lines.map((line): [GstLine, GstAmounts] => {
      const tax = Number(line.tax);
      const half = Math.trunc(tax / 2);
      const split = entry.igstPaise !== 0
        ? { cgstPaise: 0, sgstPaise: 0, igstPaise: tax }
        : { cgstPaise: tax - half, sgstPaise: half, igstPaise: 0 };
      return [line, { taxablePaise: Number(line.taxable), ...split }];
    });
    // An odd paisa falls on one half for the bill but on several for its items; the last taxed item evens it out.
    const last = shared.filter(([, a]) => gstOf(a) !== 0).at(-1)?.[1];
    const sum = (key: keyof GstAmounts) => shared.reduce((n, [, a]) => n + a[key], 0);
    const [cgst, sgst] = [entry.cgstPaise - sum('cgstPaise'), entry.sgstPaise - sum('sgstPaise')];
    if (last && cgst === -sgst) {
      last.cgstPaise += cgst;
      last.sgstPaise += sgst;
    }
    return shared;
  }

  /** The items behind each GST document, by its journal. Returns and cancellations are below zero. */
  private async gstLines(businessId: string, type: 'SALES' | 'PURCHASE', from: string, to: string): Promise<Map<string, GstLine[]>> {
    const unit = (variant: ReturnType<typeof sql>) => sql`
      JOIN product_variants v ON v.business_id = ${businessId} AND v.id = ${variant}
      JOIN products p ON p.business_id = v.business_id AND p.id = v.product_id
      JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.base_uom_id`;
    const items = type === 'SALES'
      ? sql`
        SELECT s.journal_entry_id AS journal_id, l.tax_rate_percent AS rate, l.taxable_paise AS taxable, l.tax_paise AS tax,
          l.hsn_sac AS hsn, p.name, u.code AS unit, l.base_qty AS quantity, s.buyer_gstin IS NOT NULL AS registered
        FROM sales s JOIN sale_lines l ON l.business_id = s.business_id AND l.sale_id = s.id
        ${unit(sql`l.variant_id`)}
        WHERE s.business_id = ${businessId}
        UNION ALL
        SELECT r.journal_entry_id, l.tax_rate_percent, -rl.refund_subtotal_paise, -rl.refund_tax_paise,
          l.hsn_sac, p.name, u.code, -rl.base_qty, s.buyer_gstin IS NOT NULL
        FROM sales_returns r
        JOIN sales s ON s.business_id = r.business_id AND s.id = r.sale_id
        JOIN sales_return_lines rl ON rl.business_id = r.business_id AND rl.sales_return_id = r.id
        JOIN sale_lines l ON l.business_id = rl.business_id AND l.id = rl.sale_line_id
        ${unit(sql`l.variant_id`)}
        WHERE r.business_id = ${businessId} AND r.gst_adjusted`
      : sql`
        SELECT b.journal_entry_id AS journal_id, l.tax_rate_percent AS rate, l.taxable_paise AS taxable, l.tax_paise AS tax,
          l.hsn_sac AS hsn, p.name, u.code AS unit, l.quantity, party.gstin IS NOT NULL AS registered
        FROM supplier_bills b
        JOIN supplier_bill_lines l ON l.business_id = b.business_id AND l.bill_id = b.id
        JOIN business_suppliers party ON party.business_id = b.business_id AND party.id = b.supplier_id
        ${unit(sql`l.variant_id`)}
        WHERE b.business_id = ${businessId}
        UNION ALL
        SELECT r.journal_entry_id, l.tax_rate_percent, -l.taxable_paise, -l.tax_paise,
          l.hsn_sac, p.name, u.code, -l.quantity, party.gstin IS NOT NULL
        FROM purchase_returns r
        JOIN purchase_return_lines l ON l.business_id = r.business_id AND l.purchase_return_id = r.id
        JOIN business_suppliers party ON party.business_id = r.business_id AND party.id = r.supplier_id
        ${unit(sql`l.variant_id`)}
        WHERE r.business_id = ${businessId} AND l.tax_rate_percent IS NOT NULL
        UNION ALL
        SELECT e.journal_entry_id, COALESCE(e.tax_rate_percent, 0), e.subtotal_paise, e.cgst_paise + e.sgst_paise + e.igst_paise,
          NULL, 'Expenses', NULL, NULL, party.gstin IS NOT NULL
        FROM expenses e
        LEFT JOIN business_suppliers party ON party.business_id = e.business_id AND party.id = e.supplier_id
        WHERE e.business_id = ${businessId}
          AND (e.tax_rate_percent IS NOT NULL OR e.cgst_paise + e.sgst_paise + e.igst_paise = 0)`;
    const res = await this.db.withTenant(businessId, (tx) =>
      tx.execute(sql`
        WITH docs AS (
          SELECT id, COALESCE(reversal_of_entry_id, id) AS first_id,
            CASE WHEN reversal_of_entry_id IS NULL THEN 1 ELSE -1 END AS sign
          FROM journal_entries
          WHERE business_id = ${businessId} AND status IN ('POSTED', 'REVERSED') AND entry_date BETWEEN ${from} AND ${to}
        ), items AS (${items})
        SELECT d.id AS journal_id, i.rate, i.taxable * d.sign AS taxable, i.tax * d.sign AS tax,
          i.hsn, i.name, i.unit, (i.quantity * d.sign)::numeric(20,6)::text AS quantity, i.registered
        FROM docs d JOIN items i ON i.journal_id = d.first_id
      `),
    );
    const byJournal = new Map<string, GstLine[]>();
    for (const line of res.rows as unknown as GstLine[]) {
      byJournal.set(line.journal_id, [...(byJournal.get(line.journal_id) ?? []), line]);
    }
    return byJournal;
  }
}
