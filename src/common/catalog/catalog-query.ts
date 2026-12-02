import { HttpStatus } from '@nestjs/common';
import { CatalogHttpException } from './catalog-response.js';

export interface SortTerm {
  field: string;
  direction: 'asc' | 'desc';
}

export function parseSort(
  value: string | undefined,
  allowedFields: readonly string[],
  defaultSort: SortTerm[],
): SortTerm[] {
  if (!value) return defaultSort;
  const terms = value.split(',').map((part) => {
    const [field, rawDirection, extra] = part.split(':');
    if (
      extra !== undefined ||
      !field ||
      !allowedFields.includes(field)
    ) {
      throw new CatalogHttpException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'The sort parameter contains an unsupported field or direction.',
        [{ field: 'sort', issue: 'unsupported_field_or_direction' }],
      );
    }
    if (rawDirection !== 'asc' && rawDirection !== 'desc') {
      throw new CatalogHttpException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'The sort parameter must use asc or desc.',
        [{ field: 'sort', issue: 'unsupported_direction' }],
      );
    }
    const direction: SortTerm['direction'] = rawDirection;
    return { field, direction };
  });
  if (new Set(terms.map(({ field }) => field)).size !== terms.length) {
    throw new CatalogHttpException(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      'A sort field can only be specified once.',
      [{ field: 'sort', issue: 'duplicate_field' }],
    );
  }
  return terms;
}

export function parseFilterList(
  value: string | undefined,
  allowedValues: readonly string[],
  field: string,
): string[] | undefined {
  if (value === undefined) return undefined;
  const values = value.split(',');
  if (
    values.length === 0 ||
    values.some((item) => !allowedValues.includes(item)) ||
    new Set(values).size !== values.length
  ) {
    throw new CatalogHttpException(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      `The ${field} filter contains an unsupported value.`,
      [{ field, issue: 'unsupported_value' }],
    );
  }
  return values;
}

export function validateDateRange(
  from: string | undefined,
  to: string | undefined,
): void {
  if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
    throw new CatalogHttpException(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      'The from date must not be after the to date.',
      [{ field: 'from', issue: 'must_not_be_after_to' }],
    );
  }
}
