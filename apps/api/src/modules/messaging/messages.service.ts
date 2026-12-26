import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  LINK_DAYS, formatPaiseToInr, messageSubject, messageText,
  type MessageKind, type MessageLanguage, type MessageStatus, type ReminderChannel,
} from '@vyavora/contracts';
import { and, eq, inArray } from 'drizzle-orm';
import { AuditService } from '../../common/audit.service';
import { paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businesses, customerMessages, paymentLinks } from '../../database/schema';
import { getCurrentIstDateString } from '../accounting/sequence.service';
import type { Customer } from '../commerce/collections.service';
import { SENDERS, payPageUrl, type OutMessage, type SendResult, type Senders } from './senders';

export type Starter = { by: 'RULE' } | { by: 'PERSON'; actorId: string; correlationId: string };
export interface Letter {
  id?: string;
  customer: Customer;
  kind: MessageKind;
  starter: Starter;
  way: { channel: ReminderChannel; contact: string };
  language: MessageLanguage;
  amountPaise: number;
  /** What they owe in all, for the kinds that say it. */
  duePaise?: number;
  pdf: { pdf: Buffer; fileName: string } | null;
  billsHash?: string;
  /** What it is about, for the kinds that are about one thing. */
  answerId?: string;
  saleId?: string;
  receiptDocumentId?: string;
  now: Date;
}
export interface Written { id: string; channel: ReminderChannel; message: OutMessage }

export const hiddenLink = (): string => `${payPageUrl()}/…`;
export const hashToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');
export const india = (now: Date) => ({ today: getCurrentIstDateString(now), hour: new Date(now.getTime() + 19_800_000).getUTCHours() });

/** Writes one message down, then hands it to the sender. Whether it may go is decided before this. */
@Injectable()
export class MessagesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SENDERS) private readonly senders: Senders,
  ) {}

  async shopNameInTx(tx: DbTransaction, businessId: string): Promise<string> {
    const [shop] = await tx.select({ name: businesses.displayName }).from(businesses).where(eq(businesses.id, businessId));
    return shop!.name;
  }

  /** Saved as being sent before it goes, with a new private link of its own. */
  async writeInTx(tx: DbTransaction, letter: Letter): Promise<Written> {
    const { customer, kind, starter, way: { channel, contact }, language, amountPaise, duePaise, pdf } = letter;
    const { businessId, id: customerId, displayName: name } = customer;
    const shop = await this.shopNameInTx(tx, businessId);
    const token = crypto.randomBytes(24).toString('base64url');
    const [link] = await tx
      .insert(paymentLinks)
      .values({ businessId, customerId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000) })
      .returning({ id: paymentLinks.id });
    const say = (address: string) =>
      messageText(kind, language, channel, { customer: name, shop, amountPaise, link: address, withPdf: pdf !== null, ...(duePaise === undefined ? {} : { duePaise }) });
    const [row] = await tx
      .insert(customerMessages)
      .values({
        ...(letter.id ? { id: letter.id } : {}),
        businessId, customerId, kind, startedBy: starter.by, startedByActorId: starter.by === 'PERSON' ? starter.actorId : null, day: india(letter.now).today,
        channel, contact, language, amountPaise: paiseToBigint(amountPaise), text: say(hiddenLink()), linkId: link!.id, answerId: letter.answerId ?? null,
        saleId: letter.saleId ?? null, receiptDocumentId: letter.receiptDocumentId ?? null, billsHash: letter.billsHash ?? null, status: 'SENDING',
      })
      .returning({ id: customerMessages.id });
    const id = row!.id;
    await this.audit.record(tx, {
      businessId, ...(starter.by === 'PERSON' ? { actorType: 'USER' as const, actorId: starter.actorId } : { actorType: 'SYSTEM' as const, source: 'reminder_rules' }),
      action: 'CUSTOMER_MESSAGE_STARTED', entityType: 'customer_message', entityId: id,
      correlationId: starter.by === 'PERSON' ? starter.correlationId : id, metadata: { customerId, kind, channel, amountPaise, withPdf: pdf !== null },
    });
    const address = `${payPageUrl()}/${token}`;
    return {
      id, channel,
      message: {
        id, kind, to: contact, language, customer: name, shop, amount: formatPaiseToInr(amountPaise), due: formatPaiseToInr(Math.max(0, duePaise ?? 0)), link: address, token,
        subject: messageSubject(kind, language, shop), text: say(address), pdf: pdf && { bytes: pdf.pdf, fileName: pdf.fileName },
      },
    };
  }

  /** Sends what was written, outside any transaction, and notes what became of it. */
  async deliver(businessId: string, { id, channel, message }: Written): Promise<{ status: MessageStatus; why: string | null }> {
    const result = await this.senders[channel].send(message).catch((): SendResult => ({ status: 'UNKNOWN', why: 'The answer was not clear' }));
    const why = result.status === 'SENT' ? null : result.why;
    await this.db.withTenant(businessId, (tx) =>
      tx
        .update(customerMessages)
        .set({ status: result.status, reason: why, providerId: result.status === 'SENT' ? (result.providerId ?? null) : null, updatedAt: new Date() })
        .where(and(eq(customerMessages.businessId, businessId), eq(customerMessages.id, id), inArray(customerMessages.status, ['SENDING', 'UNKNOWN']))),
    );
    return { status: result.status, why };
  }
}
