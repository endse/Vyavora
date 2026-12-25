import { HttpStatus } from '@nestjs/common';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { getCurrentIstDateString } from '../accounting/sequence.service';

export function conflict(message: string, details?: Record<string, unknown>) {
  return new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, message, { details });
}
export function invalid(message: string, details?: Record<string, unknown>) {
  return new ApiException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR, message, { details });
}
export function notFound(message: string) {
  return new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, message);
}
export function notInFuture(date: string) {
  if (date > getCurrentIstDateString()) throw invalid('The date cannot be in the future');
}
