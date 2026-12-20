import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { IdempotencyService } from './idempotency.service';
import { OutboxService } from './outbox.service';
import { OutboxWorker } from './outbox.worker';

@Global()
@Module({
  providers: [AuditService, IdempotencyService, OutboxService, OutboxWorker],
  exports: [AuditService, IdempotencyService, OutboxService, OutboxWorker],
})
export class CommonModule {}
