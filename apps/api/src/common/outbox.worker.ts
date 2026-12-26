import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import Redis from 'ioredis';
import { DatabaseService } from '../database/database.service';
import { DOMAIN_EVENTS_QUEUE } from './outbox.constants';

interface ClaimedOutboxRow extends Record<string, unknown> {
  id: string;
  business_id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_version: number;
  actor_type: string;
  actor_id: string;
  correlation_id: string;
  causation_id: string | null;
  payload_json: Record<string, unknown>;
  occurred_at: string | Date;
  attempts: number;
}

@Injectable()
export class OutboxWorker implements OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private readonly redis: Redis;
  private readonly queue: Queue;
  private timer?: NodeJS.Timeout;
  private inFlight: Promise<unknown> = Promise.resolve();
  private stopped = false;

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {
    this.redis = new Redis({
      host: process.env['REDIS_HOST'] ?? 'localhost',
      port: Number(process.env['REDIS_PORT'] ?? 6379),
      password: process.env['REDIS_PASSWORD'] ?? 'vyavora_redis_dev',
      // Lets a second copy on the same computer keep its own queue.
      db: Number(process.env['REDIS_DB'] ?? 0),
      maxRetriesPerRequest: null,
    });

    this.queue = new Queue(DOMAIN_EVENTS_QUEUE, {
      connection: this.redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: false,
      },
    });
  }

  /** Relays pending events until shutdown. Each run is scheduled only after the previous ends. */
  start(intervalMs = 2_000): void {
    if (this.timer || this.stopped) return;
    const schedule = () => {
      this.timer = setTimeout(() => {
        this.inFlight = this.processPendingBatch()
          .catch((err: unknown) => this.logger.error(`Outbox relay failed: ${String(err)}`))
          .finally(() => {
            if (!this.stopped) schedule();
          });
      }, intervalMs);
      this.timer.unref();
    };
    schedule();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.inFlight;
    await this.queue.close();
    await this.redis.quit();
  }

  /**
   * Claims unpublished outbox rows via scoped SECURITY DEFINER function,
   * publishes each to BullMQ `domain-events` with `jobId = eventId`, and marks published.
   */
  async processPendingBatch(batchSize = 50): Promise<number> {
    const claimed = await this.db.withSystemTx(async (tx) => {
      const result = await tx.execute<ClaimedOutboxRow>(
        sql`SELECT * FROM claim_pending_outbox_events(${batchSize})`,
      );
      return result.rows;
    });

    let delivered = 0;
    for (const row of claimed) {
      try {
        await this.queue.add(row.event_type, row.payload_json, {
          jobId: row.id,
        });

        await this.db.withSystemTx(async (tx) => {
          await tx.execute(sql`SELECT mark_outbox_event_published(${row.id}::uuid)`);
        });
        delivered += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.db.withSystemTx(async (tx) => {
          await tx.execute(sql`SELECT mark_outbox_event_failed(${row.id}::uuid, ${message})`);
        });
      }
    }

    return delivered;
  }

  async pingRedis(): Promise<boolean> {
    try {
      const pong = await this.redis.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }
}
