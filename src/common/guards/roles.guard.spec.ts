import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminRole } from '@prisma/client';
import { Roles } from '../decorators/roles.decorator.js';
import { RolesGuard } from './roles.guard.js';

class ProtectedController {
  @Roles(AdminRole.ADMIN)
  adminRoute(this: void) {}
}

class UnannotatedController {
  route(this: void) {}
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (role: AdminRole | undefined) =>
    ({
      getHandler: () => ProtectedController.prototype.adminRoute,
      getClass: () => ProtectedController,
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { role } : undefined }),
      }),
    }) as unknown as ExecutionContext;
  const canActivate = (role: AdminRole | undefined) =>
    guard.canActivate(contextFor(role));
  const unannotatedContext = {
    getHandler: () => UnannotatedController.prototype.route,
    getClass: () => UnannotatedController,
    switchToHttp: () => ({
      getRequest: () => ({ user: { role: AdminRole.STAFF } }),
    }),
  } as unknown as ExecutionContext;

  it('rejects STAFF from ADMIN-only routes', () => {
    expect(canActivate(AdminRole.STAFF)).toBe(false);
  });

  it('allows ADMIN on ADMIN-only routes', () => {
    expect(canActivate(AdminRole.ADMIN)).toBe(true);
  });

  it('allows OWNER on ADMIN routes', () => {
    expect(canActivate(AdminRole.OWNER)).toBe(true);
  });

  it('allows any authenticated role when a route has no role metadata', () => {
    expect(guard.canActivate(unannotatedContext)).toBe(true);
  });
});
