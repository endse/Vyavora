import type { AnswerStatus } from '@vyavora/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { AuditService } from '../../common/audit.service';
import type { DbTransaction } from '../../database/database.service';
import { customerAnswers, customerPromises } from '../../database/schema';
import { customerEntries } from './customer-history.service';

// What customers said on the payment page, for the services that record money. The page itself, and the
// screen that settles these, are in modules/messaging.

export type AnswerRow = typeof customerAnswers.$inferSelect;
export interface ShopActor {
  businessId: string;
  actorId: string;
  correlationId: string;
}

/** What they say they paid and nobody has checked yet. The page does not ask for it a second time. */
export async function claimedPaiseInTx(tx: DbTransaction, businessId: string, customerId: string): Promise<number> {
  const res = await tx.execute(sql`
    SELECT COALESCE(SUM(amount_paise), 0) AS claimed FROM customer_answers
    WHERE business_id = ${businessId} AND customer_id = ${customerId} AND status = 'WAITING' AND kind IN ('PAID', 'PAID_EARLIER')
  `);
  return Number((res.rows[0] as { claimed: string }).claimed);
}

/**
 * Since when they have owed something without a break. The number of reminders, the PDF already sent and
 * the customer's one date all start again after a day they owed nothing. Text, to keep the microseconds.
 */
export async function owingSinceInTx(tx: DbTransaction, businessId: string, customerId: string): Promise<string> {
  const res = await tx.execute(sql`
    SELECT COALESCE(MAX(created_at)::text, '-infinity') AS since FROM (
      SELECT created_at, SUM(due) OVER (ORDER BY created_at, id ROWS UNBOUNDED PRECEDING) AS balance
      FROM (${customerEntries(businessId, customerId)}) entries
    ) khata WHERE balance <= 0
  `);
  return (res.rows[0] as { since: string }).since;
}

/**
 * Closes one answer. When the money never came, the date they gave for the rest goes too. The customer
 * must be locked by the caller.
 */
export async function settleAnswerInTx(
  tx: DbTransaction,
  audit: AuditService,
  actor: ShopActor,
  answer: AnswerRow,
  status: Exclude<AnswerStatus, 'WAITING'>,
  receiptDocumentId: string | null = null,
): Promise<void> {
  const { businessId, customerId, id } = answer;
  await tx
    .update(customerAnswers)
    .set({ status, receiptDocumentId, settledByActorId: actor.actorId, settledAt: new Date() })
    .where(and(eq(customerAnswers.businessId, businessId), eq(customerAnswers.id, id)));
  let droppedPromise = false;
  if (status === 'NOT_RECEIVED' && answer.promiseId) {
    const [latest] = await tx
      .select({ id: customerPromises.id, promisedOn: customerPromises.promisedOn })
      .from(customerPromises)
      .where(and(eq(customerPromises.businessId, businessId), eq(customerPromises.customerId, customerId)))
      .orderBy(desc(customerPromises.seq))
      .limit(1);
    // A newer date, set by the shop, stays.
    if (latest?.id === answer.promiseId && latest.promisedOn) {
      await tx.insert(customerPromises).values({ businessId, customerId, promisedOn: null, amountPaise: null, createdByActorId: actor.actorId });
      droppedPromise = true;
    }
  }
  await audit.record(tx, {
    businessId, actorType: 'USER', actorId: actor.actorId, action: `CUSTOMER_ANSWER_${status}`, entityType: 'customer_answer',
    entityId: id, correlationId: actor.correlationId, metadata: { customerId, kind: answer.kind, from: answer.status, receiptDocumentId, droppedPromise },
  });
}
