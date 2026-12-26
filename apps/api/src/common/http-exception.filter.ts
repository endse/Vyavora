import crypto from 'node:crypto';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiException } from './api.exception';
import type { CorrelatedRequest } from './correlation.middleware';
import { ErrorCodes, type ErrorCode } from './error-codes';

/** Values PostgreSQL could not read as the column's type: bad dates, ids or out-of-range numbers. */
const PG_BAD_VALUE = new Set(['22007', '22008', '22P02', '22003']);
/** Deadlock or serialization failure: nothing was written, so the same request can be sent again. */
const PG_RETRY = new Set(['40P01', '40001']);

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<CorrelatedRequest>();

    const correlationId = req.correlationId ?? crypto.randomUUID();
    res.setHeader('X-Correlation-Id', correlationId);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = ErrorCodes.INTERNAL_ERROR;
    let message = 'An unexpected error occurred';
    let retryable = false;
    let details: Record<string, unknown> | undefined;

    if (exception instanceof ApiException) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
      retryable = exception.retryable;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      message =
        typeof body === 'string'
          ? body
          : typeof (body as { message?: unknown }).message === 'string'
            ? (body as { message: string }).message
            : exception.message;
      code = statusToErrorCode(status);
      retryable = status >= 500 || status === HttpStatus.TOO_MANY_REQUESTS;
    } else {
      const e = exception as { code?: unknown; cause?: { code?: unknown } } | null;
      const pgCode = String(e?.cause?.code ?? e?.code ?? '');
      if (PG_BAD_VALUE.has(pgCode)) {
        status = HttpStatus.BAD_REQUEST;
        code = ErrorCodes.VALIDATION_ERROR;
        message = 'A date, id or number in the request is not valid';
      } else if (PG_RETRY.has(pgCode)) {
        status = HttpStatus.CONFLICT;
        code = ErrorCodes.CONFLICT;
        message = 'Another change was being saved at the same time; try again';
        retryable = true;
      }
      // The query text and its values stay out of the log: they can hold personal data.
      const root = e?.cause instanceof Error ? e.cause : exception;
      const text = `${correlationId} ${pgCode} ${root instanceof Error ? root.stack : typeof root}`;
      if (status === HttpStatus.INTERNAL_SERVER_ERROR) this.logger.error(text);
      else this.logger.warn(text);
    }

    res.status(status).json({
      success: false,
      error: {
        code,
        message,
        correlationId,
        retryable,
        ...(details ? { details } : {}),
      },
    });
  }
}

function statusToErrorCode(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return ErrorCodes.VALIDATION_ERROR;
    case HttpStatus.UNAUTHORIZED:
      return ErrorCodes.UNAUTHORIZED;
    case HttpStatus.FORBIDDEN:
      return ErrorCodes.FORBIDDEN;
    case HttpStatus.NOT_FOUND:
      return ErrorCodes.NOT_FOUND;
    case HttpStatus.CONFLICT:
      return ErrorCodes.CONFLICT;
    case HttpStatus.TOO_MANY_REQUESTS:
      return ErrorCodes.TOO_MANY_REQUESTS;
    default:
      return ErrorCodes.INTERNAL_ERROR;
  }
}
