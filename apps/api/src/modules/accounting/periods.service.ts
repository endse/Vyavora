import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { accountingPeriods, periodCloseRuns, periodReopenRequests } from '../../database/schema';
import { isUuid, parseWithZod } from './accounting.types';

const CloseBodySchema = z.object({
  notes: z.string().trim().max(500).optional(),
  checklist: z.record(z.unknown()).optional(),
});

const ReopenBodySchema = z.object({
  reason: z.string().trim().min(1, 'Reason is required to reopen a closed period').max(500),
  stepUpToken: z.string().min(1).optional(),
  approvalId: z.string().uuid().optional(),
});

export interface PeriodRecord {
  id: string;
  businessId: string;
  code: string;
  startDate: string;
  endDate: string;
  status: string;
  closedAt: Date | null;
  closedByActorId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class PeriodsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async list(businessId: string): Promise<PeriodRecord[]> {
    return this.db.withTenant(businessId, async (tx) =>
      tx
        .select()
        .from(accountingPeriods)
        .where(eq(accountingPeriods.businessId, businessId))
        .orderBy(asc(accountingPeriods.startDate)),
    );
  }

  async resolveOpenPeriodForDateInTx(
    tx: DbTransaction,
    businessId: string,
    entryDate: string,
  ): Promise<PeriodRecord> {
    const rows = await tx
      .select()
      .from(accountingPeriods)
      .where(
        and(
          eq(accountingPeriods.businessId, businessId),
          lte(accountingPeriods.startDate, entryDate),
          gte(accountingPeriods.endDate, entryDate),
        ),
      )
      .limit(1);

    const period = rows[0];
    if (!period) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        `No accounting period configured for date ${entryDate}`,
      );
    }
    if (period.status !== 'OPEN') {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CLOSED_PERIOD,
        `Accounting period ${period.code} (${period.startDate} to ${period.endDate}) is closed`,
      );
    }
    return period;
  }

  async closePeriod(
    businessId: string,
    periodId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ): Promise<{ period: PeriodRecord; closeRun: typeof periodCloseRuns.$inferSelect }> {
    if (!isUuid(periodId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid periodId');
    }
    const dto = parseWithZod(CloseBodySchema, rawBody ?? {});

    return this.db.withTenant(businessId, async (tx) => {
      const existingRows = await tx
        .select()
        .from(accountingPeriods)
        .where(and(eq(accountingPeriods.businessId, businessId), eq(accountingPeriods.id, periodId)))
        .limit(1);

      const period = existingRows[0];
      if (!period) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Accounting period not found');
      }
      if (period.status === 'CLOSED') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Accounting period ${period.code} is already closed`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(accountingPeriods)
        .set({
          status: 'CLOSED',
          closedAt: now,
          closedByActorId: actorId,
          updatedAt: now,
        })
        .where(and(eq(accountingPeriods.businessId, businessId), eq(accountingPeriods.id, periodId)))
        .returning();

      const [closeRun] = await tx
        .insert(periodCloseRuns)
        .values({
          businessId,
          periodId,
          closedByActorId: actorId,
          checklistJson: {
            ...(dto.checklist ?? {}),
            ...(dto.notes ? { notes: dto.notes } : {}),
          },
          closedAt: now,
        })
        .returning();

      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'period.closed',
        entityType: 'accounting_period',
        entityId: periodId,
        correlationId,
        metadata: { periodCode: period.code, notes: dto.notes ?? null, closeRunId: closeRun!.id },
      });

      await this.outbox.enqueue(tx, {
        eventId: crypto.randomUUID(),
        eventType: 'accounting.period.closed.v1',
        occurredAt: now.toISOString(),
        businessId,
        actor: { type: 'USER', id: actorId },
        aggregate: { type: 'accounting_period', id: periodId, version: 1 },
        correlationId,
        data: {
          periodId,
          periodCode: period.code,
          closeRunId: closeRun!.id,
          closedAt: now.toISOString(),
        },
      });

      return { period: updated!, closeRun: closeRun! };
    });
  }

  async reopenPeriod(
    businessId: string,
    periodId: string,
    actorId: string,
    stepUpVerifiedScopes: string[],
    correlationId: string,
    rawBody: unknown,
  ): Promise<{ period: PeriodRecord; reopenRequest: typeof periodReopenRequests.$inferSelect }> {
    if (!stepUpVerifiedScopes.includes('accounting.periods.reopen')) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.STEP_UP_REQUIRED,
        'Step-up verification with scope accounting.periods.reopen is required to reopen a closed period',
      );
    }

    if (!isUuid(periodId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid periodId');
    }
    const dto = parseWithZod(ReopenBodySchema, rawBody ?? {});

    return this.db.withTenant(businessId, async (tx) => {
      const existingRows = await tx
        .select()
        .from(accountingPeriods)
        .where(and(eq(accountingPeriods.businessId, businessId), eq(accountingPeriods.id, periodId)))
        .limit(1);

      const period = existingRows[0];
      if (!period) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Accounting period not found');
      }
      if (period.status !== 'CLOSED') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Accounting period ${period.code} is not closed`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(accountingPeriods)
        .set({
          status: 'OPEN',
          closedAt: null,
          closedByActorId: null,
          updatedAt: now,
        })
        .where(and(eq(accountingPeriods.businessId, businessId), eq(accountingPeriods.id, periodId)))
        .returning();

      const [reopenRequest] = await tx
        .insert(periodReopenRequests)
        .values({
          businessId,
          periodId,
          requestedByActorId: actorId,
          reason: dto.reason,
          stepUpVerified: true,
          reopenedAt: now,
        })
        .returning();

      await this.audit.record(tx, {
        businessId,
        actorType: 'USER',
        actorId,
        action: 'period.reopened',
        entityType: 'accounting_period',
        entityId: periodId,
        correlationId,
        metadata: {
          periodCode: period.code,
          reason: dto.reason,
          stepUpVerified: true,
          reopenRequestId: reopenRequest!.id,
        },
      });

      await this.outbox.enqueue(tx, {
        eventId: crypto.randomUUID(),
        eventType: 'accounting.period.reopened.v1',
        occurredAt: now.toISOString(),
        businessId,
        actor: { type: 'USER', id: actorId },
        aggregate: { type: 'accounting_period', id: periodId, version: 1 },
        correlationId,
        data: {
          periodId,
          periodCode: period.code,
          reason: dto.reason,
          reopenRequestId: reopenRequest!.id,
          reopenedAt: now.toISOString(),
        },
      });

      return { period: updated!, reopenRequest: reopenRequest! };
    });
  }
}
