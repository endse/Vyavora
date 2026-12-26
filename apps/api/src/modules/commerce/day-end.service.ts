import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  DAY_ROWS,
  SaveDayEndSchema,
  dayBefore,
  dayChanges,
  drawerDifference,
  type DayBills,
  type DayEnd,
  type DayEndSummary,
  type DayFigures,
  type DayMoney,
  type DayRow,
  type MoneyEntry,
  type MoneyEntryType,
} from '@vyavora/contracts';
import { and, asc, between, eq, sql } from 'drizzle-orm';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { dayEnds } from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES as C } from '../accounting/coa-template';
import { JournalService } from '../accounting/journal.service';
import { conflict, notInFuture } from './commerce-errors';
import { MoneyService } from './money.service';
import type { PostingActor } from './procurement.service';

type Saved = typeof dayEnds.$inferSelect;

const ROW_OF: Record<Exclude<MoneyEntryType, 'MONEY_MOVE' | 'DAY_END'>, DayRow> = {
  OPENING: 'start',
  SALE: 'sales',
  SALE_RETURN: 'refunds',
  PAYMENT_IN: 'received',
  PAYMENT_OUT: 'suppliers',
  EXPENSE: 'expenses',
  OTHER: 'other',
};
const MOVE_ROW = { CASH_TO_BANK: 'toBank', BANK_TO_CASH: 'fromBank', OWNER_TOOK: 'ownerTook', OWNER_ADDED: 'ownerAdded' } as const;

const noMoney = (): DayMoney => Object.fromEntries(DAY_ROWS.map((row) => [row, 0])) as DayMoney;
const noBills: DayBills = {
  count: 0, totalPaise: 0, cashPaise: 0, upiPaise: 0, otherPaise: 0, creditPaise: 0, returnsPaise: 0,
};

/** Closing a day: the drawer is counted, a difference is recorded, and later entries still show up. */
@Injectable()
export class DayEndService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(MoneyService) private readonly money: MoneyService,
  ) {}

  async read(businessId: string, date: string): Promise<DayEnd> {
    return this.db.withTenant(businessId, (tx) => this.readInTx(tx, businessId, date));
  }

  /** The days on which something happened, newest first. */
  async list(businessId: string, from: string, to: string): Promise<{ days: DayEndSummary[] }> {
    return this.db.withTenant(businessId, async (tx) => {
      const [figures, saved] = [await this.figuresInTx(tx, businessId, from, to), await this.savedInTx(tx, businessId, from, to)];
      const days = [...figures].map(([date, now]): DayEndSummary => {
        const last = saved.get(date);
        const counted = last ? bigintToPaise(last.countedPaise) : null;
        return {
          date,
          status: this.status(last, now),
          billCount: now.bills.count,
          billsPaise: now.bills.totalPaise,
          expectedPaise: now.cash.end,
          countedPaise: counted,
          differencePaise: last ? counted! - bigintToPaise(last.expectedPaise) : null,
        };
      });
      return { days: days.reverse() };
    });
  }

  /** For the Today screen: money that came in on this day, and the earlier day that still has to be closed. */
  async todayInTx(tx: DbTransaction, businessId: string, today: string) {
    let from = today;
    for (let i = 0; i < 7; i += 1) from = dayBefore(from);
    const figures = await this.figuresInTx(tx, businessId, from, today);
    const saved = await this.savedInTx(tx, businessId, from, today);
    const { cash, bank } = figures.get(today)!;
    const [cashPaise, bankPaise] = [cash.sales + cash.received, bank.sales + bank.received];

    // Entering a starting balance is not a day's work.
    const worked = ({ cash: c, bank: b, bills }: DayFigures) =>
      bills.count > 0 || bills.returnsPaise !== 0 || DAY_ROWS.some((row) => row !== 'start' && row !== 'end' && (c[row] !== 0 || b[row] !== 0));
    const earlier = [...figures].reverse()
      .filter(([date, day]) => date < today && (saved.has(date) || worked(day)))
      .map(([date, day]) => ({ date, status: this.status(saved.get(date), day) }));
    // Someone who never closes a day is asked about the last one only, not about a whole week.
    const toClose = earlier.find((d, i) => d.status === 'CHANGED' || (i === 0 && d.status === 'OPEN'));
    return {
      moneyIn: { totalPaise: cashPaise + bankPaise, cashPaise, bankPaise },
      dayToClose: toClose ? { date: toClose.date, status: toClose.status as 'OPEN' | 'CHANGED' } : null,
    };
  }

  async save(actor: PostingActor, rawBody: unknown, idempotencyKey?: string): Promise<DayEnd> {
    const dto = parseWithZod(SaveDayEndSchema, rawBody);
    notInFuture(dto.date);
    const { businessId } = actor;
    const res = await this.idempotency.execute({
      businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'day.end', body: dto },
      responseStatus: HttpStatus.OK,
      handler: async (tx) => {
        await tx.execute(sql`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`);
        const figures = (await this.figuresInTx(tx, businessId, dto.date, dto.date)).get(dto.date)!;
        const expectedPaise = figures.cash.end;
        if (expectedPaise !== dto.expectedPaise) {
          throw conflict('Something for this day was entered while you were counting. Check the figures again', { expectedPaise });
        }
        const differencePaise = dto.countedPaise - expectedPaise;
        const difference = drawerDifference(dto.countedPaise, expectedPaise);
        if (difference && !dto.confirmDifference) {
          throw conflict(`The drawer is ${difference}. Confirm to record it`, { differencePaise });
        }

        const last = (await this.savedInTx(tx, businessId, dto.date, dto.date)).get(dto.date);
        const lastDifference = last ? bigintToPaise(last.countedPaise) - bigintToPaise(last.expectedPaise) : 0;
        let journalEntryId = last?.journalEntryId ?? null;
        if (differencePaise !== lastDifference) {
          if (journalEntryId) {
            await this.journals.reverseJournalInTx(tx, {
              ...actor, journalId: journalEntryId, reason: 'Day closed again', allowedSourceTypes: ['DAY_END'],
            });
          }
          journalEntryId = difference ? await this.recordInTx(tx, actor, dto.date, differencePaise) : null;
        }
        await tx.insert(dayEnds).values({
          businessId,
          day: dto.date,
          version: (last?.version ?? 0) + 1,
          expectedPaise: paiseToBigint(expectedPaise),
          countedPaise: paiseToBigint(dto.countedPaise),
          figures,
          note: dto.note || null,
          journalEntryId,
          createdByActorId: actor.actorId,
        });
        return this.readInTx(tx, businessId, dto.date);
      },
    });
    return res.response;
  }

  /** Brings the books to the cash that is really there. */
  private async recordInTx(tx: DbTransaction, actor: PostingActor, date: string, differencePaise: number): Promise<string> {
    const [cash, difference] = [
      await this.accounts.getByCodeInTx(tx, actor.businessId, C.CASH),
      await this.accounts.getByCodeInTx(tx, actor.businessId, C.CASH_SHORT_AND_EXTRA),
    ];
    const [short, extra] = [Math.max(0, -differencePaise), Math.max(0, differencePaise)];
    const journal = await this.journals.postJournalInTx(tx, {
      ...actor,
      entryDate: date,
      description: short ? 'Cash short at day end' : 'Extra cash at day end',
      sourceType: 'DAY_END',
      sourceId: crypto.randomUUID(),
      lines: [
        { accountId: cash.id, debitPaise: extra, creditPaise: short },
        { accountId: difference.id, debitPaise: short, creditPaise: extra },
      ],
    });
    return journal.id;
  }

  private async readInTx(tx: DbTransaction, businessId: string, date: string): Promise<DayEnd> {
    const figures = (await this.figuresInTx(tx, businessId, date, date)).get(date)!;
    const last = (await this.savedInTx(tx, businessId, date, date)).get(date);
    const [expectedPaise, countedPaise] = last ? [bigintToPaise(last.expectedPaise), bigintToPaise(last.countedPaise)] : [0, 0];
    return {
      date,
      status: this.status(last, figures),
      figures,
      saved: last
        ? {
            version: last.version,
            expectedPaise,
            countedPaise,
            differencePaise: countedPaise - expectedPaise,
            note: last.note,
            savedAt: last.createdAt.toISOString(),
          }
        : null,
      changes: last ? dayChanges(last.figures, figures) : [],
    };
  }

  private status(last: Saved | undefined, now: DayFigures) {
    if (!last) return 'OPEN' as const;
    return dayChanges(last.figures, now).length ? ('CHANGED' as const) : ('DONE' as const);
  }

  /** The latest version of each closed day. */
  private async savedInTx(tx: DbTransaction, businessId: string, from: string, to: string): Promise<Map<string, Saved>> {
    const rows = await tx
      .select()
      .from(dayEnds)
      .where(and(eq(dayEnds.businessId, businessId), between(dayEnds.day, from, to)))
      .orderBy(asc(dayEnds.version));
    return new Map(rows.map((r) => [r.day, r]));
  }

  /** The figures of each day with something in it, oldest first. The last day asked for is always there. */
  private async figuresInTx(tx: DbTransaction, businessId: string, from: string, to: string): Promise<Map<string, DayFigures>> {
    const { entries, beforeCashPaise, beforeBankPaise } = await this.money.entriesInTx(tx, businessId, from, to);
    const bills = await this.billsInTx(tx, businessId, from, to);
    const closed = await this.savedInTx(tx, businessId, from, to);
    const byDay = new Map<string, MoneyEntry[]>();
    for (const entry of entries) byDay.set(entry.date, [...(byDay.get(entry.date) ?? []), entry]);

    const days = [...new Set([...byDay.keys(), ...bills.keys(), ...closed.keys(), to])].sort();
    const figures = new Map<string, DayFigures>();
    let [cashPaise, bankPaise] = [beforeCashPaise, beforeBankPaise];
    for (const day of days) {
      const [cash, bank] = [noMoney(), noMoney()];
      cash.start = cashPaise;
      bank.start = bankPaise;
      for (const e of byDay.get(day) ?? []) {
        cashPaise += e.cashPaise;
        bankPaise += e.bankPaise;
        // What was missing or extra in the drawer belongs to the count, not to the day before it.
        if (e.type === 'DAY_END') continue;
        const row = e.type === 'MONEY_MOVE' ? MOVE_ROW[e.moveKind!] : ROW_OF[e.type];
        cash[row] += e.cashPaise;
        bank[row] += e.bankPaise;
      }
      for (const place of [cash, bank]) place.end = DAY_ROWS.reduce((sum, row) => sum + place[row], 0);
      figures.set(day, { cash, bank, bills: bills.get(day) ?? { ...noBills } });
    }
    return figures;
  }

  private async billsInTx(tx: DbTransaction, businessId: string, from: string, to: string): Promise<Map<string, DayBills>> {
    const res = await tx.execute(sql`
      WITH bills AS (
        SELECT sale_date AS day, COUNT(*) AS count, SUM(total_paise) AS total FROM sales
        WHERE business_id = ${businessId} AND sale_date BETWEEN ${from} AND ${to} GROUP BY sale_date
      ), paid AS (
        SELECT s.sale_date AS day,
          SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'CASH') AS cash,
          SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'UPI') AS upi,
          SUM(t.amount_paise) FILTER (WHERE t.tender_type IN ('BANK', 'CARD')) AS other,
          SUM(t.amount_paise) FILTER (WHERE t.tender_type = 'CREDIT') AS credit
        FROM sale_tenders t JOIN sales s ON s.business_id = t.business_id AND s.id = t.sale_id
        WHERE s.business_id = ${businessId} AND s.sale_date BETWEEN ${from} AND ${to} GROUP BY s.sale_date
      ), returned AS (
        SELECT return_date AS day, SUM(total_paise) AS total FROM sales_returns
        WHERE business_id = ${businessId} AND return_date BETWEEN ${from} AND ${to} GROUP BY return_date
      )
      SELECT day::text AS day, b.count, b.total, p.cash, p.upi, p.other, p.credit, r.total AS returned
      FROM bills b FULL JOIN returned r USING (day) LEFT JOIN paid p USING (day)
    `);
    return new Map(
      (res.rows as Array<Record<string, string | null>>).map((r) => [
        r['day']!,
        {
          count: Number(r['count'] ?? 0),
          totalPaise: Number(r['total'] ?? 0),
          cashPaise: Number(r['cash'] ?? 0),
          upiPaise: Number(r['upi'] ?? 0),
          otherPaise: Number(r['other'] ?? 0),
          creditPaise: Number(r['credit'] ?? 0),
          returnsPaise: Number(r['returned'] ?? 0),
        },
      ]),
    );
  }
}
