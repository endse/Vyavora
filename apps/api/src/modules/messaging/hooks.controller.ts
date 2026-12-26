import crypto from 'node:crypto';
import { Controller, Get, HttpCode, HttpStatus, Inject, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiException } from '../../common/api.exception';
import type { CorrelatedRequest } from '../../common/correlation.middleware';
import { ErrorCodes } from '../../common/error-codes';
import { RemindersService } from './reminders.service';

interface WhatsAppNews {
  entry?: Array<{
    changes?: Array<{
      value?: {
        statuses?: Array<{ id?: string; status?: string; errors?: Array<{ code?: number }> }>;
        messages?: Array<{ from?: string; type?: string; text?: { body?: string }; button?: { text?: string } }>;
      };
    }>;
  }>;
}
const STATUS = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' } as const;
const refuse = () => new ApiException(HttpStatus.FORBIDDEN, ErrorCodes.FORBIDDEN, 'Not accepted');
const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** What the sending services tell us later: a message arrived, was read or failed, or the customer replied. */
@Controller('hooks')
export class HooksController {
  constructor(@Inject(RemindersService) private readonly reminders: RemindersService) {}

  /** Meta asks this once, when the address is entered there. */
  @Get('whatsapp')
  confirm(@Query() query: Record<string, unknown>, @Res() res: Response) {
    const token = process.env['WHATSAPP_VERIFY_TOKEN'];
    if (!token || query['hub.mode'] !== 'subscribe' || !same(String(query['hub.verify_token']), token)) throw refuse();
    res.type('text/plain').send(String(query['hub.challenge']));
  }

  @Post('whatsapp')
  @HttpCode(HttpStatus.OK)
  async whatsapp(@Req() req: CorrelatedRequest & { rawBody?: Buffer }) {
    const secret = process.env['WHATSAPP_APP_SECRET'];
    // Only Meta knows the secret, and the signature covers every byte.
    const right = secret && req.rawBody && `sha256=${crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex')}`;
    if (!right || !same(req.header('x-hub-signature-256') ?? '', right)) throw refuse();
    for (const { value } of ((req.body ?? {}) as WhatsAppNews).entry?.flatMap((e) => e.changes ?? []) ?? []) {
      for (const { id, status, errors } of value?.statuses ?? []) {
        const now = STATUS[status as keyof typeof STATUS];
        if (id && now) await this.reminders.delivered('WHATSAPP', id, now, now === 'FAILED' ? `WhatsApp could not deliver it (${Number(errors?.[0]?.code) || 'no code'})` : null);
      }
      for (const { from, text, button } of value?.messages ?? []) {
        const said = text?.body ?? button?.text;
        if (from && said) await this.reminders.replied('WHATSAPP', `+${from}`, said, req.correlationId!);
      }
    }
    return { received: true };
  }
}
