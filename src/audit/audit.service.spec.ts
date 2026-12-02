import { Test } from '@nestjs/testing';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from './audit.service.js';

describe('AuditService', () => {
  it('stores allowlisted metadata without sensitive fields', async () => {
    const prisma = {
      adminAuditLog: {
        create: vi.fn().mockResolvedValue({}),
      },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [AuditService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    await moduleRef.get(AuditService).log({
      adminId: null,
      action: 'auth.login.failure',
      entityType: 'AdminUser',
      metadata: {
        reason: 'invalid_credentials',
        password: 'must-not-be-saved',
        token: 'must-not-be-saved',
        passwordHash: 'must-not-be-saved',
      },
    });

    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: { reason: 'invalid_credentials' },
        }),
      }),
    );
  });

  it('does not throw when audit persistence fails', async () => {
    const loggerError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const prisma = {
      adminAuditLog: {
        create: vi.fn().mockRejectedValue(new Error('database unavailable')),
      },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [AuditService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    await expect(
      moduleRef.get(AuditService).log({
        action: 'content.create',
        entityType: 'Content',
      }),
    ).resolves.toBeUndefined();
    expect(loggerError).toHaveBeenCalledWith(
      'Failed to write admin audit log',
      expect.any(String),
    );
    loggerError.mockRestore();
  });
});
