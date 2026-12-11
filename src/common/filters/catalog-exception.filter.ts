import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

interface CatalogErrorBody {
  code?: string;
  message?: string | string[];
  details?: unknown;
}

@Catch()
export class CatalogExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(CatalogExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const body =
      exception instanceof HttpException
        ? exception.getResponse()
        : undefined;
    const errorBody =
      body && typeof body === 'object'
        ? (body as CatalogErrorBody)
        : undefined;
    const requestId = this.getRequestId(request);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        'Unhandled catalog request failure',
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.setHeader('x-request-id', requestId);
    response.status(status).json({
      error: {
        code: errorBody?.code ?? this.codeForStatus(status),
        message: this.messageFor(status, errorBody?.message),
        ...(errorBody?.details !== undefined
          ? { details: errorBody.details }
          : this.validationDetails(errorBody?.message)),
        requestId,
      },
    });
  }

  private getRequestId(request: Request): string {
    const supplied = request.header('x-request-id');
    return supplied && /^[A-Za-z0-9_-]{1,64}$/.test(supplied)
      ? supplied
      : `req_${randomUUID().replaceAll('-', '')}`;
  }

  private codeForStatus(status: number): string {
    if (status === HttpStatus.BAD_REQUEST) return 'VALIDATION_ERROR';
    if (status === HttpStatus.UNAUTHORIZED) return 'UNAUTHENTICATED';
    if (status === HttpStatus.FORBIDDEN) return 'FORBIDDEN';
    if (status === HttpStatus.NOT_FOUND) return 'NOT_FOUND';
    if (status === HttpStatus.CONFLICT) return 'CONFLICT';
    if (status === HttpStatus.UNPROCESSABLE_ENTITY) return 'BUSINESS_RULE_VIOLATION';
    if (status === HttpStatus.PAYLOAD_TOO_LARGE) return 'FILE_TOO_LARGE';
    if (status === HttpStatus.UNSUPPORTED_MEDIA_TYPE) return 'UNSUPPORTED_MEDIA_TYPE';
    if (status === HttpStatus.TOO_MANY_REQUESTS) return 'RATE_LIMIT_EXCEEDED';
    return 'INTERNAL_ERROR';
  }

  private messageFor(
    status: number,
    message: string | string[] | undefined,
  ): string {
    if (status === HttpStatus.BAD_REQUEST && Array.isArray(message)) {
      return 'Request validation failed.';
    }
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message[0] ?? 'Request failed.';
    return status >= HttpStatus.INTERNAL_SERVER_ERROR
      ? 'An unexpected error occurred.'
      : 'Request failed.';
  }

  private validationDetails(
    message: string | string[] | undefined,
  ): { details: { field: string; issue: string }[] } | Record<string, never> {
    if (!Array.isArray(message)) return {};
    return {
      details: message.map((issue) => ({
        field: issue.split(' ')[0] ?? 'request',
        issue,
      })),
    };
  }
}
