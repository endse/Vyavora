import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { OpenFiscalYearSchema } from '@vyavora/contracts';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { OutboxService } from '../../common/outbox.service';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  accountingPeriods,
  businesses,
  periodCloseRuns,
  periodReopenRequests,
} from '../../database/schema';
import { AccountingBootstrapService } from './accounting-bootstrap.service';
import { isUuid, parseWithZod } from './accounting.types';
import { type CloseCheck, CloseChecklistService } from './close-checklist.service';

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
    @Inject(CloseChecklistService) private readonly checklist: CloseChecklistService,
    @Inject(AccountingBootstrapService) private readonly bootstrap: AccountingBootstrapService,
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

  /** Previews the checks that closing this period would run, without closing it. */
  async getCloseChecklist(
    businessId: string,
    periodId: string,
  ): Promise<{ period: PeriodRecord; canClose: boolean; checks: CloseCheck[] }> {
    if (!isUuid(periodId)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, 'Invalid periodId');
    }
    return this.db.withTenant(businessId, async (tx) => {
      const [period] = await tx
        .select()
        .from(accountingPeriods)
        .where(and(eq(accountingPeriods.businessId, businessId), eq(accountingPeriods.id, periodId)))
        .limit(1);
      if (!period) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Accounting period not found');
      }
      const checks = await this.checklist.evaluateInTx(tx, businessId, period);
      return {
        period,
        canClose: period.status === 'OPEN' && checks.every((c) => c.status !== 'BLOCK'),
        checks,
      };
    });
  }

  /** Creates any missing monthly periods for the fiscal year containing referenceDate. */
  async openFiscalYear(
    businessId: string,
    actorId: string,
    correlationId: string,
    rawBody: unknown,
  ): Promise<{ createdPeriods: string[] }> {
    const dto = parseWithZod(OpenFiscalYearSchema, rawBody ?? {});
    return this.db.withTenant(businessId, async (tx) => {
      const [business] = await tx
        .select({ startMonth: businesses.fiscalYearStartMonth })
        .from(businesses)
        .where(eq(businesses.id, businessId))
        .limit(1);
      const created = await this.bootstrap.seedFiscalYearPeriodsInTx(
        tx,
        businessId,
        business?.startMonth ?? 4,
        dto.referenceDate,
      );
      if (created.length > 0) {
        await this.audit.record(tx, {
          businessId,
          actorType: 'USER',
          actorId,
          action: 'period.fiscal_year_opened',
          entityType: 'accounting_period',
          entityId: created[0]!.id,
          correlationId,
          metadata: { referenceDate: dto.referenceDate, periodCodes: created.map((p) => p.code) },
        });
      }
      return { createdPeriods: created.map((p) => p.code) };
    });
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
      .limit(1)
      // Shared lock: posters do not block each other, but closing waits for them and they for it.
      .for('share');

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
        .limit(1)
        .for('update');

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

      const checks = await this.checklist.evaluateInTx(tx, businessId, period);
      const blocking = checks.filter((c) => c.status === 'BLOCK');
      if (blocking.length > 0) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Cannot close ${period.code}: ${blocking.map((c) => c.message).join('; ')}`,
          { details: { checks } },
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
            // Last, so a caller-supplied checklist can never overwrite the computed evidence.
            systemChecks: checks,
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
        metadata: {
          periodCode: period.code,
          notes: dto.notes ?? null,
          closeRunId: closeRun!.id,
          warnings: checks.filter((c) => c.status === 'WARN').map((c) => c.code),
        },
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
        .limit(1)
        .for('update');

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
