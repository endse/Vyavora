import { Inject, Injectable, Logger } from '@nestjs/common';
import { REMINDERS_POLICY_KEY, payByDate, type MessageKind, type ReminderChannel, type ReminderRules } from '@vyavora/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { bigintToPaise } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { customerMessages, sales, subledgerDocuments } from '../../database/schema';
import { BillService } from '../commerce/bill.service';
import { CollectionsService, type Customer } from '../commerce/collections.service';
import { unpaidBillsInTx } from '../commerce/unpaid-bills.service';
import { MessagesService, india, type Written } from './messages.service';
import { reminderRulesInTx } from './reminders.service';
import { SENDERS, type Senders } from './senders';

interface Waiting { kind: Extract<MessageKind, 'BILL' | 'PAYMENT'>; id: string; customerId: string; /** Made after live sending was switched on. */ live: boolean }
/** Nobody wants a bill at night. What was made then goes in the morning. */
const FROM_HOUR = 8;
const TO_HOUR = 22;

/**
 * Sends each new bill, and says when a payment was recorded. It looks for what is new in the books, so
 * nothing that makes a bill has to know about it, and a stopped server only makes a message late.
 */
@Injectable()
export class UpdatesService {
  private readonly logger = new Logger(UpdatesService.name);

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(BillService) private readonly bills: BillService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(MessagesService) private readonly messages: MessagesService,
    @Inject(SENDERS) private readonly senders: Senders,
  ) {}

  async sendNew(now = new Date()): Promise<{ sent: number }> {
    const { hour } = india(now);
    if (hour < FROM_HOUR || hour >= TO_HOUR) return { sent: 0 };
    const shops = await this.db.withSystemTx((tx) => tx.execute(sql`SELECT business_id FROM shops_with_updates()`));
    let sent = 0;
    for (const { business_id: businessId } of shops.rows as Array<{ business_id: string }>) {
      try {
        for (const item of await this.waiting(businessId, now)) {
          try {
            if (await this.sendOne(businessId, item, now)) sent += 1;
          } catch (error) {
            this.logger.error(`Message about ${item.kind} ${item.id} stopped: ${error instanceof Error ? error.name : 'error'}`);
          }
        }
      } catch (error) {
        this.logger.error(`Messages for shop ${businessId} stopped: ${error instanceof Error ? error.name : 'error'}`);
      }
    }
    return { sent };
  }

  /**
   * Bills and payments of the last day that nothing was sent about. Those from before the switch went on,
   * and old ones only being entered now, are left alone. One that failed is not tried again.
   */
  private waiting(businessId: string, now: Date): Promise<Waiting[]> {
    const dayBefore = payByDate(india(now).today, -1);
    const since = new Date(now.getTime() - 86_400_000).toISOString();
    return this.db.withTenant(businessId, async (tx) => {
      /** When this setting was last switched on. Null while it is off. */
      const onSince = (setting: string) => sql`(
        SELECT MIN(p.created_at) FROM business_policies p
        WHERE p.business_id = ${businessId} AND p.policy_key = ${REMINDERS_POLICY_KEY} AND p.version > COALESCE((
          SELECT MAX(q.version) FROM business_policies q
          WHERE q.business_id = p.business_id AND q.policy_key = p.policy_key AND q.config_json ->> ${setting} IS DISTINCT FROM 'true'), 0))`;
      const res = await tx.execute(sql`
        SELECT kind, id, customer_id AS "customerId", COALESCE(made_at > ${onSince('live')}, FALSE) AS live FROM (
          SELECT 'BILL' AS kind, s.id, s.customer_id, GREATEST(s.created_at, s.customer_set_at) AS made_at FROM sales s
          WHERE s.business_id = ${businessId} AND s.customer_id IS NOT NULL AND s.status = 'POSTED' AND s.sale_date >= ${dayBefore}::date
            AND GREATEST(s.created_at, s.customer_set_at) > ${onSince('sendBills')}
            AND NOT EXISTS (SELECT 1 FROM customer_messages m WHERE m.business_id = s.business_id AND m.sale_id = s.id)
          UNION ALL
          SELECT 'PAYMENT', d.id, d.party_id, d.created_at FROM subledger_documents d
          WHERE d.business_id = ${businessId} AND d.ledger_type = 'AR' AND d.doc_type = 'RECEIPT' AND d.doc_date >= ${dayBefore}::date
            AND d.created_at > ${onSince('sendPayments')}
            AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.business_id = d.business_id AND r.reversal_of_entry_id = d.journal_entry_id)
            AND NOT EXISTS (SELECT 1 FROM customer_messages m WHERE m.business_id = d.business_id AND m.receipt_document_id = d.id)
        ) new WHERE made_at > ${since}::timestamptz
          AND EXISTS (SELECT 1 FROM customer_consents c WHERE c.business_id = ${businessId} AND c.customer_id = new.customer_id AND c.given)
        ORDER BY made_at, id
      `);
      return res.rows as unknown as Waiting[];
    });
  }

  private async sendOne(businessId: string, item: Waiting, now: Date): Promise<boolean> {
    const tried = new Set<ReminderChannel>();
    for (;;) {
      const written = await this.db.withTenant(businessId, async (tx) => {
        const customer = await this.collections.customerInTx(tx, businessId, item.customerId, true);
        // Another server may have been first. After our own failure, only the failed one is there.
        const before = await tx
          .select({ status: customerMessages.status })
          .from(customerMessages)
          .where(and(eq(customerMessages.businessId, businessId), eq(item.kind === 'BILL' ? customerMessages.saleId : customerMessages.receiptDocumentId, item.id)));
        if (before.length > tried.size) return null;
        const rules = await reminderRulesInTx(tx, businessId);
        if (!(item.kind === 'BILL' ? rules.sendBills : rules.sendPayments)) return null;
        return this.writeInTx(tx, customer, item, rules, tried, now);
      });
      if (!written) return false;
      const { status } = await this.messages.deliver(businessId, written);
      if (status !== 'FAILED') return status === 'SENT';
      tried.add(written.channel);
    }
  }

  private async writeInTx(tx: DbTransaction, customer: Customer, item: Waiting, rules: ReminderRules, tried: ReadonlySet<ReminderChannel>, now: Date): Promise<Written | null> {
    const { businessId, id: customerId } = customer;
    const { channels, language } = await this.collections.contactInTx(tx, customer);
    const way = channels.find(
      ({ channel, contact, allowed }) =>
        allowed && !tried.has(channel) && this.senders[channel].state() !== 'OFF' && ((rules.live && item.live) || rules.testContacts.includes(contact!)),
    );
    if (!way) return null;
    const { duePaise } = await unpaidBillsInTx(tx, businessId, customerId);
    const letter = { customer, kind: item.kind, starter: { by: 'RULE' as const }, way: { channel: way.channel, contact: way.contact! }, language, duePaise, now };
    if (item.kind === 'BILL') {
      const [sale] = await tx.select().from(sales).where(and(eq(sales.businessId, businessId), eq(sales.id, item.id)));
      // Moved to someone else, or returned, since it was found.
      if (sale?.customerId !== customerId || sale.status !== 'POSTED') return null;
      return this.messages.writeInTx(tx, { ...letter, amountPaise: bigintToPaise(sale.totalPaise), pdf: await this.bills.renderInTx(tx, businessId, sale.id), saleId: sale.id });
    }
    const [receipt] = await tx.select().from(subledgerDocuments).where(and(eq(subledgerDocuments.businessId, businessId), eq(subledgerDocuments.id, item.id)));
    return this.messages.writeInTx(tx, { ...letter, amountPaise: bigintToPaise(receipt!.totalPaise), pdf: null, receiptDocumentId: item.id });
  }
}
