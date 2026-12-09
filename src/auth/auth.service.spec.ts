import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AdminRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  const adminId = '20fd57dd-bc7e-44a5-babc-5af85139d321';
  const sessionId = '9d81df60-6b0f-4b6f-926e-c4d18c6f11ee';
  const request = {
    ip: '127.0.0.1',
    get: vi.fn(() => undefined),
  } as unknown as Request;
  const configValues: Record<string, string> = {
    LOGIN_MAX_ATTEMPTS: '5',
    LOCKOUT_MINUTES: '15',
    REFRESH_TTL_DAYS: '7',
    SESSION_IDLE_TTL_MINUTES: '30',
    JWT_ACCESS_TTL: '15m',
  };

  let prisma: {
    adminUser: {
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    adminSession: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let jwt: { signAsync: ReturnType<typeof vi.fn> };
  let audit: { log: ReturnType<typeof vi.fn> };
  let service: AuthService;
  let passwordHash: string;

  beforeEach(async () => {
    passwordHash = await argon2.hash('correct-password', {
      type: argon2.argon2id,
    });
    prisma = {
      adminUser: {
        findFirst: vi.fn(),
        update: vi.fn(),
      },
      adminSession: {
        create: vi.fn(),
        findUnique: vi.fn(),
        updateMany: vi.fn(),
      },
      $transaction: vi.fn(async (queries: Promise<unknown>[]) =>
        Promise.all(queries),
      ),
    };
    jwt = { signAsync: vi.fn().mockResolvedValue('access-token') };
    audit = { log: vi.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
        {
          provide: ConfigService,
          useValue: { getOrThrow: (key: string) => configValues[key] },
        },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
  });

  it('authenticates and stores only a hash of the refresh token', async () => {
    prisma.adminUser.findFirst.mockResolvedValue({
      id: adminId,
      passwordHash,
      role: AdminRole.ADMIN,
      isActive: true,
      lockedUntil: null,
    });
    prisma.adminUser.update.mockResolvedValue({
      id: adminId,
      role: AdminRole.ADMIN,
    });
    prisma.adminSession.create.mockResolvedValue({ id: sessionId });

    const result = await service.login(
      { identifier: 'ADMIN@example.com', password: 'correct-password' },
      request,
    );

    expect(result.accessToken).toBe('access-token');
    expect(result.refreshToken).toHaveLength(86);
    expect(prisma.adminSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          refreshTokenHash: createHash('sha256')
            .update(result.refreshToken)
            .digest('hex'),
        }),
      }),
    );
    expect(prisma.adminSession.create.mock.calls[0][0].data).not.toHaveProperty(
      'refreshToken',
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.login.success' }),
    );
  });

  it('rejects a wrong password and increments the failure counter', async () => {
    prisma.adminUser.findFirst.mockResolvedValue({
      id: adminId,
      passwordHash,
      role: AdminRole.ADMIN,
      isActive: true,
      lockedUntil: null,
    });
    prisma.adminUser.update.mockResolvedValue({ failedLoginAttempts: 1 });

    await expect(
      service.login(
        { identifier: 'admin@example.com', password: 'wrong-password' },
        request,
      ),
    ).rejects.toThrow('Invalid credentials');

    expect(prisma.adminUser.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { failedLoginAttempts: { increment: 1 } },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.login.failure' }),
    );
  });

  it('locks the account after the configured consecutive failures', async () => {
    let attempts = 0;
    prisma.adminUser.findFirst.mockResolvedValue({
      id: adminId,
      passwordHash,
      role: AdminRole.ADMIN,
      isActive: true,
      lockedUntil: null,
    });
    prisma.adminUser.update.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => {
        const counter = data.failedLoginAttempts;
        if (
          counter &&
          typeof counter === 'object' &&
          'increment' in counter &&
          typeof counter.increment === 'number'
        ) {
          attempts += counter.increment;
        }
        return { failedLoginAttempts: attempts };
      },
    );

    for (let failure = 0; failure < 5; failure += 1) {
      await expect(
        service.login(
          { identifier: 'admin', password: 'wrong-password' },
          request,
        ),
      ).rejects.toThrow('Invalid credentials');
    }

    expect(prisma.adminUser.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lockedUntil: expect.any(Date) }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.lockout' }),
    );
  });

  it('rotates a valid refresh token into a new session', async () => {
    const refreshToken = 'previous-refresh-token';
    const transaction = {
      adminSession: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({ id: sessionId }),
      },
    };
    prisma.adminSession.findUnique.mockResolvedValue({
      id: 'old-session-id',
      adminId,
      refreshTokenHash: createHash('sha256').update(refreshToken).digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      revokedAt: null,
      admin: { id: adminId, role: AdminRole.ADMIN, isActive: true },
    });
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );

    const result = await service.refresh(refreshToken, request);

    expect(transaction.adminSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'old-session-id', revokedAt: null },
      }),
    );
    expect(result.refreshToken).not.toBe(refreshToken);
    expect(transaction.adminSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          refreshTokenHash: createHash('sha256')
            .update(result.refreshToken)
            .digest('hex'),
        }),
      }),
    );
  });

  it('revokes every session and audits reuse of a revoked refresh token', async () => {
    const refreshToken = 'reused-refresh-token';
    prisma.adminSession.findUnique.mockResolvedValue({
      id: 'revoked-session-id',
      adminId,
      revokedAt: new Date(),
    });

    await expect(service.refresh(refreshToken, request)).rejects.toThrow(
      'Invalid refresh token',
    );

    expect(prisma.adminSession.updateMany).toHaveBeenCalledWith({
      where: { adminId, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.refresh.reuse',
        adminId,
      }),
    );
  });

  it('rejects and revokes an idle refresh session', async () => {
    const refreshToken = 'idle-refresh-token';
    const expiredActivity = new Date(Date.now() - 31 * 60_000);
    prisma.adminSession.findUnique.mockResolvedValue({
      id: 'idle-session-id',
      adminId,
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: expiredActivity,
      revokedAt: null,
      admin: { id: adminId, role: AdminRole.ADMIN, isActive: true },
    });

    await expect(service.refresh(refreshToken, request)).rejects.toThrow(
      'Invalid refresh token',
    );
    expect(prisma.adminSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'idle-session-id', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });
});
