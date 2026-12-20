import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode } from './error-codes';

export class ApiException extends HttpException {
  public readonly code: ErrorCode;
  public readonly retryable: boolean;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: HttpStatus,
    code: ErrorCode,
    message: string,
    options?: { retryable?: boolean; details?: Record<string, unknown> },
  ) {
    super({ code, message, retryable: options?.retryable ?? false, details: options?.details }, status);
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.details = options?.details;
  }
}
