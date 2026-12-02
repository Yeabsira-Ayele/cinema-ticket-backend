import { HttpException, HttpStatus } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export interface SuccessEnvelope<T> {
  data: T;
  meta: Record<string, unknown>;
}

export function success<T>(
  data: T,
  meta: Record<string, unknown> = {},
): SuccessEnvelope<T> {
  return { data, meta };
}

export function paginated<T>(
  data: T[],
  page: number,
  pageSize: number,
  total: number,
): SuccessEnvelope<T[]> {
  return success(data, {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  });
}

export class CatalogHttpException extends HttpException {
  constructor(
    status: HttpStatus,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}

export function requestId(): string {
  return `req_${randomUUID().replaceAll('-', '')}`;
}

export function money(value: { toFixed: (digits: number) => string }): string {
  return value.toFixed(2);
}

export function prismaErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return undefined;
  }
  return typeof error.code === 'string' ? error.code : undefined;
}
