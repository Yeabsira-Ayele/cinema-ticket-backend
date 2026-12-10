import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function requestIdMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const supplied = request.header('x-request-id');
  const requestId =
    supplied && /^[A-Za-z0-9_-]{1,64}$/.test(supplied)
      ? supplied
      : `req_${randomUUID().replaceAll('-', '')}`;

  request.headers['x-request-id'] = requestId;
  response.setHeader('x-request-id', requestId);
  next();
}
