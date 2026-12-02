import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminUsersService } from './admin-users.service.js';

describe('AdminUsersService', () => {
  const adminId = '20fd57dd-bc7e-44a5-babc-5af85139d321';
  const otherAdminId = 'c0f13b9a-700c-4864-80d3-23318b74ae60';
  const request = {} as Request;
  const currentAdmin: AuthenticatedAdmin = {
    id: adminId,
    cinemaId: '00000000-0000-4000-8000-000000000001',
    username: 'admin',
    email: 'admin@example.com',
    role: AdminRole.ADMIN,
    sessionId: '9d81df60-6b0f-4b6f-926e-c4d18c6f11ee',
  };
  const audit = { log: vi.fn() } as unknown as AuditService;

  it('prevents an administrator from demoting themselves', async () => {
    const prisma = { $transaction: vi.fn() };
    const service = new AdminUsersService(
      prisma as unknown as PrismaService,
      audit,
    );

    await expect(
      service.update(
        adminId,
        { role: AdminRole.STAFF },
        currentAdmin,
        request,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('prevents removing the last active administrator', async () => {
    const transaction = {
      $queryRaw: vi.fn(),
      adminUser: {
        findUnique: vi.fn().mockResolvedValue({
          id: otherAdminId,
          role: AdminRole.ADMIN,
          isActive: true,
        }),
        count: vi.fn().mockResolvedValue(0),
        update: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi
        .fn()
        .mockImplementation(
          (callback: (tx: typeof transaction) => Promise<unknown>) =>
            callback(transaction),
        ),
    };
    const service = new AdminUsersService(
      prisma as unknown as PrismaService,
      audit,
    );

    await expect(
      service.update(
        otherAdminId,
        { isActive: false },
        currentAdmin,
        request,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.adminUser.update).not.toHaveBeenCalled();
  });
});
