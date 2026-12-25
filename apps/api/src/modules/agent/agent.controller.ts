import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AGENT_POLICY_KEY } from '@vyavora/contracts';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { AgentActionsService } from './actions.service';
import { AgentRunsService } from './runs.service';

const POLL_MS = 250;
/** A little over the run deadline, so a stream always ends. */
const STREAM_LIMIT_MS = 75_000;

function actorOf(req: AuthenticatedRequest) {
  const { userId, email, sessionId, businessId, permissions } = req.auth!;
  return { userId, email, sessionId, businessId: businessId!, permissions: permissions ?? [] };
}

@Controller('assistant')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class AgentController {
  constructor(
    @Inject(AgentRunsService) private readonly runs: AgentRunsService,
    @Inject(AgentActionsService) private readonly actions: AgentActionsService,
  ) {}

  /** The non-streaming form: waits for the whole answer. */
  @Post('messages')
  @RequirePermissions('agent.use')
  @HttpCode(HttpStatus.CREATED)
  async sendMessage(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { done } = await this.runs.start(actorOf(req), body);
    return done;
  }

  @Post('runs')
  @RequirePermissions('agent.use')
  @HttpCode(HttpStatus.ACCEPTED)
  async startRun(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { runId, threadId, done } = await this.runs.start(actorOf(req), body);
    // The failure is already stored on the run and in its events.
    done.catch(() => undefined);
    return { runId, threadId };
  }

  @Get('runs/:runId')
  @RequirePermissions('agent.use')
  getRun(@Req() req: AuthenticatedRequest, @Param('runId') runId: string) {
    return this.runs.get(actorOf(req), runId);
  }

  /** Server-sent events, replayed from `after`. Closing the stream does not stop the run. */
  @Get('runs/:runId/events')
  @RequirePermissions('agent.use')
  async events(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Param('runId') runId: string,
    @Query('after') after?: string,
  ) {
    const actor = actorOf(req);
    let seq = Number(after) > 0 ? Math.floor(Number(after)) : 0;
    let batch = await this.runs.events(actor, runId, seq);
    res.writeHead(HttpStatus.OK, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });
    let closed = false;
    res.on('close', () => (closed = true));
    const stopAt = Date.now() + STREAM_LIMIT_MS;
    try {
      while (!closed) {
        for (const item of batch.events) {
          seq = item.seq;
          res.write(`id: ${item.seq}\ndata: ${JSON.stringify(item.event)}\n\n`);
        }
        const last = batch.events.at(-1)?.event.type;
        // A succeeded run may still be writing its last events, so wait for the closing one.
        if (last === 'RUN_FINISHED' || last === 'RUN_ERROR') break;
        if (batch.status === 'CANCELLED' || (batch.status !== 'RUNNING' && batch.events.length === 0)) break;
        if (Date.now() > stopAt) break;
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        batch = await this.runs.events(actor, runId, seq);
      }
    } finally {
      res.end();
    }
  }

  @Post('runs/:runId/cancel')
  @RequirePermissions('agent.use')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req: AuthenticatedRequest, @Param('runId') runId: string) {
    return this.runs.cancel(actorOf(req), runId);
  }

  @Get('actions')
  @RequirePermissions('agent.use')
  listActions(@Req() req: AuthenticatedRequest, @Query('status') status?: string) {
    return this.actions.list(actorOf(req), status);
  }

  @Get('actions/:actionId')
  @RequirePermissions('agent.use')
  getAction(@Req() req: AuthenticatedRequest, @Param('actionId') actionId: string) {
    return this.actions.get(actorOf(req), actionId);
  }

  @Post('actions/:actionId/approve')
  @RequirePermissions('agent.use')
  @HttpCode(HttpStatus.OK)
  approve(@Req() req: AuthenticatedRequest, @Param('actionId') actionId: string, @Body() body: unknown) {
    return this.actions.approve(actorOf(req), actionId, body);
  }

  @Post('actions/:actionId/reject')
  @RequirePermissions('agent.use')
  @HttpCode(HttpStatus.OK)
  reject(@Req() req: AuthenticatedRequest, @Param('actionId') actionId: string, @Body() body: unknown) {
    return this.actions.reject(actorOf(req), actionId, body);
  }

  /** Changed through PUT /businesses/:id/policies, which versions and audits it. */
  @Get('policy')
  @RequirePermissions('agent.use')
  async policy(@Req() req: AuthenticatedRequest) {
    return { policyKey: AGENT_POLICY_KEY, ...(await this.actions.getPolicy(actorOf(req).businessId)) };
  }
}
