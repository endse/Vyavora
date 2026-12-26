import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  MarkReadSchema,
  NotificationSettingsSchema,
  RegisterDeviceSchema,
  pushTime,
  type NotificationKind,
  type NotificationList,
  type NotificationSettings,
} from '@vyavora/contracts';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { notificationSettings, notifications, pushDevices, sessions } from '../../database/schema';
import { parseWithZod } from '../accounting/accounting.types';
import { PUSH_SENDER, type Push, type PushSender } from './senders';

export interface Me { businessId: string; userId: string }
interface Notice {
  kind: NotificationKind;
  customerId: string;
  answerId?: string;
  promiseId?: string;
  title: string;
  body: string;
  /** Also on their phone, not only in the app. */
  push: boolean;
}

/** Telling a shop's owners what customers said. It settles nothing by itself. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PUSH_SENDER) private readonly pusher: PushSender,
  ) {}

  private async settingsInTx(tx: DbTransaction, { businessId, userId }: Me): Promise<NotificationSettings> {
    const [row] = await tx
      .select({ pushOn: notificationSettings.pushOn, quietFrom: notificationSettings.quietFrom, quietTo: notificationSettings.quietTo })
      .from(notificationSettings)
      .where(and(eq(notificationSettings.businessId, businessId), eq(notificationSettings.userId, userId)));
    return row ?? DEFAULT_NOTIFICATION_SETTINGS;
  }

  /** One for each owner, saved together with the event itself, so neither exists without the other. */
  async tellOwnersInTx(tx: DbTransaction, businessId: string, { push, answerId = null!, promiseId = null!, ...notice }: Notice, now = new Date()): Promise<void> {
    const owners = await tx.execute(sql`
      SELECT DISTINCT m.user_id FROM business_memberships m
      JOIN membership_roles mr ON mr.business_id = m.business_id AND mr.membership_id = m.id
      JOIN roles r ON r.business_id = mr.business_id AND r.id = mr.role_id
      WHERE m.business_id = ${businessId} AND m.status = 'ACTIVE' AND r.is_system AND r.name = 'OWNER'
    `);
    for (const { user_id: userId } of owners.rows as Array<{ user_id: string }>) {
      const settings = await this.settingsInTx(tx, { businessId, userId });
      const goes = push && settings.pushOn;
      await tx
        .insert(notifications)
        .values({ businessId, userId, ...notice, answerId, promiseId, pushStatus: goes ? 'WAITING' : 'NONE', pushAt: goes ? pushTime(now, settings) : null })
        .onConflictDoNothing();
    }
  }

  /** Proof came later: the same notification says so. One already on the phone is replaced without a sound. */
  async updateAnswerInTx(tx: DbTransaction, businessId: string, answerId: string, notice: { title: string; body: string }, now = new Date()): Promise<void> {
    const rows = await tx
      .select()
      .from(notifications)
      .where(and(eq(notifications.businessId, businessId), eq(notifications.answerId, answerId)))
      .for('update');
    for (const row of rows) {
      if (row.title === notice.title && row.body === notice.body) continue;
      const again = row.pushStatus === 'SENT' || row.pushStatus === 'SENDING';
      await tx
        .update(notifications)
        .set({
          ...notice,
          ...(again ? { pushStatus: 'WAITING', pushQuiet: true, pushAt: pushTime(now, await this.settingsInTx(tx, { businessId, userId: row.userId })) } : {}),
        })
        .where(and(eq(notifications.businessId, businessId), eq(notifications.id, row.id)));
    }
  }

  // --- What one person sees ---

  async list({ businessId, userId }: Me): Promise<NotificationList> {
    return this.db.withTenant(businessId, async (tx) => {
      const mine = and(eq(notifications.businessId, businessId), eq(notifications.userId, userId));
      const rows = await tx.select().from(notifications).where(mine).orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(50);
      const [count] = await tx.select({ unread: sql<number>`COUNT(*)::int` }).from(notifications).where(and(mine, isNull(notifications.readAt)));
      return {
        unread: count!.unread,
        notifications: rows.map((r) => ({
          id: r.id, kind: r.kind as NotificationKind, answerId: r.answerId, customerId: r.customerId, title: r.title, body: r.body,
          createdAt: r.createdAt.toISOString(), read: r.readAt !== null,
        })),
      };
    });
  }

  async markRead(me: Me, rawBody: unknown): Promise<NotificationList> {
    const { ids, answerId } = parseWithZod(MarkReadSchema, rawBody);
    await this.db.withTenant(me.businessId, (tx) =>
      tx
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.businessId, me.businessId), eq(notifications.userId, me.userId), isNull(notifications.readAt),
            ids ? inArray(notifications.id, ids) : undefined,
            answerId ? eq(notifications.answerId, answerId) : undefined,
          ),
        ),
    );
    return this.list(me);
  }

  async getSettings(me: Me): Promise<NotificationSettings> {
    return this.db.withTenant(me.businessId, (tx) => this.settingsInTx(tx, me));
  }

  async setSettings(me: Me, rawBody: unknown): Promise<NotificationSettings> {
    const settings = parseWithZod(NotificationSettingsSchema, rawBody);
    await this.db.withTenant(me.businessId, (tx) =>
      tx
        .insert(notificationSettings)
        .values({ ...me, ...settings })
        .onConflictDoUpdate({ target: [notificationSettings.businessId, notificationSettings.userId], set: settings }),
    );
    return settings;
  }

  /** This phone, for as long as this sign-in lasts. */
  async registerDevice(userId: string, sessionId: string, rawBody: unknown): Promise<{ registered: true }> {
    const { token, platform } = parseWithZod(RegisterDeviceSchema, rawBody);
    await this.db.withSystemTx(async (tx) => {
      const [session] = await tx
        .select({ signInId: sessions.refreshTokenFamilyId })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)));
      if (!session) throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCodes.UNAUTHORIZED, 'Sign in again');
      const { signInId } = session;
      // Two requests from one phone take turns, whichever of the two keys they share.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(k)) FROM unnest(ARRAY[${token}, ${signInId}]::text[]) k ORDER BY k`);
      // A phone that was signed in to another account stops getting that account's.
      await tx.delete(pushDevices).where(or(eq(pushDevices.token, token), eq(pushDevices.signInId, signInId)));
      await tx.insert(pushDevices).values({ signInId, userId, token, platform });
    });
    return { registered: true };
  }

  // --- To the phone ---

  /** Sends what is due. Each is marked before it goes, so two servers, or a crash, never send one twice. */
  async pushWaiting(): Promise<number> {
    const shops = await this.db.withSystemTx((tx) => tx.execute(sql`SELECT business_id FROM shops_with_waiting_pushes()`));
    let sent = 0;
    for (const { business_id } of shops.rows as Array<{ business_id: string }>) {
      try {
        sent += await this.pushShop(business_id);
      } catch (error) {
        this.logger.error(`Pushes for shop ${business_id} stopped: ${error instanceof Error ? error.name : 'error'}`);
      }
    }
    return sent;
  }

  private async pushShop(businessId: string): Promise<number> {
    const claimed = await this.db.withTenant(businessId, async (tx) => {
      const res = await tx.execute(sql`
        UPDATE notifications n SET push_status = CASE
            WHEN (SELECT a.status FROM customer_answers a WHERE a.business_id = n.business_id AND a.id = n.answer_id) <> 'WAITING' THEN 'DROPPED'
            WHEN NOT COALESCE((SELECT s.push_on FROM notification_settings s WHERE s.business_id = n.business_id AND s.user_id = n.user_id), TRUE) THEN 'DROPPED'
            -- No longer an owner here.
            WHEN NOT EXISTS (SELECT 1 FROM business_memberships m
              JOIN membership_roles mr ON mr.business_id = m.business_id AND mr.membership_id = m.id
              JOIN roles r ON r.business_id = mr.business_id AND r.id = mr.role_id
              WHERE m.business_id = n.business_id AND m.user_id = n.user_id AND m.status = 'ACTIVE' AND r.is_system AND r.name = 'OWNER') THEN 'DROPPED'
            ELSE 'SENDING' END
        WHERE n.id IN (
          SELECT id FROM notifications WHERE business_id = ${businessId} AND push_status = 'WAITING' AND push_at <= NOW()
          ORDER BY created_at LIMIT 200 FOR UPDATE SKIP LOCKED)
        RETURNING n.id, n.user_id, n.answer_id, n.title, n.body, n.push_quiet, n.push_status, n.created_at
      `);
      const rows = (res.rows as unknown as Claimed[]).filter((r) => r.push_status === 'SENDING');
      const users = [...new Set(rows.map((r) => r.user_id))];
      const devices = users.length
        ? await tx
            .select({ userId: pushDevices.userId, token: pushDevices.token })
            .from(pushDevices)
            .where(
              and(
                inArray(pushDevices.userId, users),
                sql`EXISTS (SELECT 1 FROM sessions s WHERE s.refresh_token_family_id = ${pushDevices.signInId} AND s.user_id = ${pushDevices.userId}
                  AND s.revoked_at IS NULL AND s.rotated_at IS NULL AND s.expires_at > NOW())`,
              ),
            )
        : [];
      return users.map((userId) => ({ rows: rows.filter((r) => r.user_id === userId), tokens: devices.filter((d) => d.userId === userId).map((d) => d.token) }));
    });

    let sent = 0;
    for (const { rows, tokens } of claimed) {
      const push = onePush(businessId, rows);
      const results = await Promise.all(tokens.map((token) => this.pusher.send(token, push)));
      const status = results.includes('SENT') ? 'SENT' : tokens.length ? 'FAILED' : 'DROPPED';
      const gone = tokens.filter((_, i) => results[i] === 'GONE');
      await this.db.withTenant(businessId, async (tx) => {
        if (gone.length) await tx.delete(pushDevices).where(inArray(pushDevices.token, gone));
        // One that was changed meanwhile is waiting again, and stays so.
        await tx
          .update(notifications)
          .set({ pushStatus: status })
          .where(and(eq(notifications.businessId, businessId), inArray(notifications.id, rows.map((r) => r.id)), eq(notifications.pushStatus, 'SENDING')));
      });
      if (status === 'SENT') sent += 1;
    }
    return sent;
  }
}

interface Claimed {
  id: string;
  user_id: string;
  answer_id: string;
  title: string;
  body: string;
  push_quiet: boolean;
  push_status: string;
}

/** Several that waited through the night come as one. */
function onePush(businessId: string, rows: Claimed[]): Push {
  const quiet = rows.every((r) => r.push_quiet);
  const [first] = rows;
  if (rows.length === 1) {
    return { title: first!.title, body: first!.body, tag: first!.answer_id, quiet, data: { businessId, answerId: first!.answer_id } };
  }
  return { title: `${rows.length} customer answers to check`, body: rows.map((r) => r.title).join('\n'), tag: `answers-${businessId}`, quiet, data: { businessId } };
}
