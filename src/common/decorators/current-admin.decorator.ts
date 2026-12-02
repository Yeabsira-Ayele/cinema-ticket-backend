import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '../constants/role.enum.js';

export interface AuthenticatedAdmin {
  id: string;
  cinemaId: string;
  username: string;
  email: string;
  role: Role;
  sessionId: string;
}

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedAdmin =>
    context.switchToHttp().getRequest<Request & { user: AuthenticatedAdmin }>()
      .user,
);
