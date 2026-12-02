import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { AuditService } from './audit.service.js';
import { AUDIT_METADATA_KEY, type AuditMetadata } from './audit.decorator.js';

interface RequestWithAdmin extends Request {
  user?: AuthenticatedAdmin;
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const audit = this.reflector.getAllAndOverride<AuditMetadata>(
      AUDIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!audit) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<RequestWithAdmin>();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      return next.handle();
    }

    return next.handle().pipe(
      tap((response: unknown) => {
        const responseId =
          response &&
          typeof response === 'object' &&
          'id' in response &&
          typeof response.id === 'string'
            ? response.id
            : response &&
                typeof response === 'object' &&
                'data' in response &&
                response.data &&
                typeof response.data === 'object' &&
                'id' in response.data &&
                typeof response.data.id === 'string'
              ? response.data.id
            : undefined;
        const routeId = request.params.id ?? request.params.auditoriumId;

        void this.auditService.log({
          adminId: request.user?.id,
          cinemaId: request.user?.cinemaId,
          action: audit.action,
          entityType: audit.entityType,
          entityId:
            responseId ?? (typeof routeId === 'string' ? routeId : undefined),
          req: request,
        });
      }),
    );
  }
}
