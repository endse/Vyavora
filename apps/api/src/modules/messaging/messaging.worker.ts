import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { NotificationsService } from './notifications.service';
import { RemindersService } from './reminders.service';
import { UpdatesService } from './updates.service';

const QUEUE = 'messaging';
const SWEEP_MS = 10 * 60_000;
const PUSH_MS = 20_000;
const UPDATES_MS = 60_000;

/** Runs the reminders, the messages after bills and payments, and the pushes by the clock. Every server may run it: the work itself never happens twice. */
@Injectable()
export class MessagingWorker implements OnModuleDestroy {
  private readonly logger = new Logger(MessagingWorker.name);
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    @Inject(RemindersService) private readonly reminders: RemindersService,
    @Inject(UpdatesService) private readonly updates: UpdatesService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async start(): Promise<void> {
    const connection: ConnectionOptions = {
      host: process.env['REDIS_HOST'] ?? 'localhost', port: Number(process.env['REDIS_PORT'] ?? 6379),
      password: process.env['REDIS_PASSWORD'] ?? 'vyavora_redis_dev', db: Number(process.env['REDIS_DB'] ?? 0), maxRetriesPerRequest: null,
    };
    this.queue = new Queue(QUEUE, { connection });
    this.queue.on('error', (error) => this.logger.warn(error.message));
    const work: Record<string, () => Promise<unknown>> = {
      sweep: () => this.reminders.sweep(), updates: () => this.updates.sendNew(), push: () => this.notifications.pushWaiting(),
    };
    // Three at a time, so a long round of one does not hold up the others.
    this.worker = new Worker(QUEUE, async (job) => work[job.name]?.(), { connection, concurrency: 3 });
    this.worker.on('error', (error) => this.logger.warn(error.message));
    this.worker.on('failed', (job, error) => this.logger.error(`${job?.name} failed: ${error.name}`));
    const kept = { removeOnComplete: 20, removeOnFail: 50 };
    await this.queue.upsertJobScheduler('sweep', { every: SWEEP_MS }, { name: 'sweep', opts: kept });
    await this.queue.upsertJobScheduler('updates', { every: UPDATES_MS }, { name: 'updates', opts: kept });
    await this.queue.upsertJobScheduler('push', { every: PUSH_MS }, { name: 'push', opts: kept });
    this.logger.log('Reminders, messages and pushes are running');
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
