import { Inject, Injectable } from '@nestjs/common';
import { needsYou, type TodayFigures } from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { morningSummaries } from '../../database/schema';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import { CollectionsService } from '../commerce/collections.service';
import { DayEndService } from '../commerce/day-end.service';
import { runningLow } from '../commerce/running-low';

/** What waits for the owner. `keys` names each thing, so that something new can be told from what was told before. */
export interface Morning { shop: string; day: string; figures: TodayFigures; keys: string[] }

/** The morning summary: the same figures as on Today, for the owner's phone and the assistant. */
@Injectable()
export class MorningService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(DayEndService) private readonly dayEnds: DayEndService,
  ) {}

  async read(businessId: string, day = getCurrentIstDateString()): Promise<Morning> {
    const collect = await this.collections.collect(businessId, day);
    return this.db.withTenant(businessId, async (tx) => {
      const { dayToClose } = await this.dayEnds.todayInTx(tx, businessId, day);
      const low = (await tx.execute(runningLow(businessId))).rows as Array<{ id: string }>;
      const { rows } = await tx.execute(sql`
        SELECT display_name AS shop, (SELECT COUNT(*)::int FROM customer_answers WHERE business_id = ${businessId} AND status = 'WAITING') AS answers
        FROM businesses WHERE id = ${businessId}
      `);
      const { shop, answers } = rows[0] as { shop: string; answers: number };
      const { toCollectCount, missedPromisesCount, failedRemindersCount } = collect;
      return {
        shop,
        day,
        figures: {
          kpis: { toCollectCount, missedPromisesCount, failedRemindersCount, answersToSettleCount: answers, runningLowCount: low.length },
          // Only its date is used, to say "Yesterday".
          today: { date: day, billCount: 0, totalPaise: 0, creditPaise: 0 },
          dayToClose,
        },
        // Answers are not here: they were told the moment they came.
        keys: [
          ...collect.rows.flatMap((r) => [
            ...(r.group === 'LATE' || r.group === 'TODAY' ? [`collect:${r.customerId}`] : []),
            ...(r.promise?.state === 'MISSED' ? [`missed:${r.promise.id}`] : []),
            ...(r.reminderFailed ? [`failed:${r.customerId}`] : []),
          ]),
          ...(dayToClose ? [`day:${dayToClose.date}:${dayToClose.status}`] : []),
          ...low.map((v) => `low:${v.id}`),
        ],
      };
    });
  }

  /** In plain words, counts only. */
  async lines(businessId: string): Promise<string[]> {
    return needsYou((await this.read(businessId)).figures, 0).map((n) => n.text);
  }

  /**
   * Whether this owner is told this morning. Notes the day either way, so it is asked once a day.
   * The caller holds the shop's push lock.
   */
  async takeInTx(tx: DbTransaction, businessId: string, userId: string, { day, keys }: Morning): Promise<boolean> {
    const mine = and(eq(morningSummaries.businessId, businessId), eq(morningSummaries.userId, userId));
    const [last] = await tx.select({ day: morningSummaries.day, told: morningSummaries.told }).from(morningSummaries).where(mine);
    if (last && last.day >= day) return false;
    const told = new Set(last?.told);
    const news = keys.some((k) => !told.has(k));
    // With nothing new, what was cleared is forgotten, so it is news when it comes back.
    const set = { day, ...(news ? {} : { told: keys }) };
    await tx
      .insert(morningSummaries)
      .values({ businessId, userId, ...set })
      .onConflictDoUpdate({ target: [morningSummaries.businessId, morningSummaries.userId], set });
    return news;
  }

  /** The push went. */
  async toldInTx(tx: DbTransaction, businessId: string, userId: string, { day, keys }: Morning): Promise<void> {
    await tx
      .update(morningSummaries)
      .set({ told: keys })
      .where(and(eq(morningSummaries.businessId, businessId), eq(morningSummaries.userId, userId), eq(morningSummaries.day, day)));
  }
}
