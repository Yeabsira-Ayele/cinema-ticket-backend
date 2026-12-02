import { HttpStatus } from '@nestjs/common';
import { CatalogHttpException } from './catalog-response.js';

export function validationError(message: string, details?: unknown): never {
  throw new CatalogHttpException(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_ERROR',
    message,
    details,
  );
}

export function notFound(resource: string): never {
  throw new CatalogHttpException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    `${resource} was not found.`,
  );
}

export function conflict(message: string, details?: unknown): never {
  throw new CatalogHttpException(
    HttpStatus.CONFLICT,
    'CONFLICT',
    message,
    details,
  );
}

export function businessRuleError(message: string, details?: unknown): never {
  throw new CatalogHttpException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'BUSINESS_RULE_VIOLATION',
    message,
    details,
  );
}
