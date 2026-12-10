import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { INestApplication } from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../src/app.module.js';
import { requestIdMiddleware } from '../../src/common/middleware/request-id.middleware.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

const adminId = '20fd57dd-bc7e-44a5-babc-5af85139d321';
const staffId = 'c0f13b9a-700c-4864-80d3-23318b74ae60';
const ownerId = 'bb5772cd-fca5-4fde-9431-e60a6e31fa3b';
const adminPassword = 'valid-admin-password';

interface TestAdmin {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  role: AdminRole;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface TestSession {
  id: string;
  adminId: string;
  refreshTokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: Date;
  lastActivityAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

function createPrismaMock(passwordHash: string) {
  const users = new Map<string, TestAdmin>();
  const sessions = new Map<string, TestSession>();
  const now = new Date();
  users.set(adminId, {
    id: adminId,
    username: 'admin',
    email: 'admin@example.com',
    passwordHash,
    role: AdminRole.ADMIN,
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });
  users.set(staffId, {
    id: staffId,
    username: 'staff',
    email: 'staff@example.com',
    passwordHash,
    role: AdminRole.STAFF,
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });
  users.set(ownerId, {
    id: ownerId,
    username: 'owner',
    email: 'owner@example.com',
    passwordHash,
    role: AdminRole.OWNER,
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });

  const prismaMock = {
    adminUser: {
      findFirst: async (args: {
        where: { OR: Array<{ email?: string; username?: string }> };
      }) =>
        [...users.values()].find((user) =>
          args.where.OR.some(
            (condition) =>
              (condition.email && user.email === condition.email) ||
              (condition.username && user.username === condition.username),
          ),
        ) ?? null,
      findUnique: async (args: { where: { id?: string } }) =>
        (args.where.id ? users.get(args.where.id) : undefined) ?? null,
      update: async (args: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const user = users.get(args.where.id);
        if (!user) {
          throw new Error('test user not found');
        }
        for (const [key, value] of Object.entries(args.data)) {
          if (
            key === 'failedLoginAttempts' &&
            typeof value === 'object' &&
            value !== null &&
            'increment' in value
          ) {
            user.failedLoginAttempts += Number(
              (value as { increment: number }).increment,
            );
          } else {
            Object.assign(user, { [key]: value });
          }
        }
        return user;
      },
    },
    adminSession: {
      create: async (args: {
        data: Omit<
          TestSession,
          'id' | 'revokedAt' | 'createdAt' | 'lastActivityAt'
        > &
          Partial<Pick<TestSession, 'lastActivityAt'>>;
      }) => {
        const session: TestSession = {
          ...args.data,
          lastActivityAt: args.data.lastActivityAt ?? new Date(),
          id: randomUUID(),
          revokedAt: null,
          createdAt: new Date(),
        };
        sessions.set(session.id, session);
        return { id: session.id };
      },
      findUnique: async (args: { where: { refreshTokenHash: string } }) => {
        const session = [...sessions.values()].find(
          (item) => item.refreshTokenHash === args.where.refreshTokenHash,
        );
        if (!session) {
          return null;
        }
        return {
          ...session,
          admin: users.get(session.adminId),
        };
      },
      findFirst: async (args: {
        where: {
          id: string;
          adminId: string;
          revokedAt: null;
          expiresAt: { gt: Date };
        };
      }) => {
        const session = sessions.get(args.where.id);
        return session &&
          session.adminId === args.where.adminId &&
          session.revokedAt === null &&
          session.expiresAt > args.where.expiresAt.gt
          ? { id: session.id, lastActivityAt: session.lastActivityAt }
          : null;
      },
      updateMany: async (args: {
        where: {
          id?: string;
          adminId?: string;
          revokedAt?: null;
          expiresAt?: { gt: Date };
          lastActivityAt?: { gt: Date };
        };
        data: { revokedAt?: Date; lastActivityAt?: Date };
      }) => {
        let count = 0;
        for (const session of sessions.values()) {
          if (
            (!args.where.id || session.id === args.where.id) &&
            (!args.where.adminId || session.adminId === args.where.adminId) &&
            (args.where.revokedAt !== null || session.revokedAt === null) &&
            (!args.where.expiresAt ||
              session.expiresAt > args.where.expiresAt.gt) &&
            (!args.where.lastActivityAt ||
              session.lastActivityAt > args.where.lastActivityAt.gt)
          ) {
            if (args.data.revokedAt) session.revokedAt = args.data.revokedAt;
            if (args.data.lastActivityAt) {
              session.lastActivityAt = args.data.lastActivityAt;
            }
            count += 1;
          }
        }
        return { count };
      },
    },
    adminAuditLog: {
      create: async () => ({}),
    },
    $transaction: async (transaction: unknown) => {
      if (typeof transaction === 'function') {
        return transaction(prismaMock);
      }
      return Promise.all(transaction as Promise<unknown>[]);
    },
  };

  return {
    prisma: prismaMock,
    users,
    sessions,
    addSession(admin: TestAdmin) {
      const session: TestSession = {
        id: randomUUID(),
        adminId: admin.id,
        refreshTokenHash: randomUUID(),
        userAgent: null,
        ipAddress: null,
        expiresAt: new Date(Date.now() + 60_000),
        lastActivityAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
      };
      sessions.set(session.id, session);
      return session;
    },
  };
}

describe('Admin authentication (e2e)', () => {
  let app: INestApplication;
  let moduleFixture: TestingModule;
  let store: ReturnType<typeof createPrismaMock>;

  beforeEach(async () => {
    const passwordHash = await argon2.hash(adminPassword, {
      type: argon2.argon2id,
    });
    store = createPrismaMock(passwordHash);

    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(requestIdMiddleware);
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns 401 for an unauthenticated protected request', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('X-Request-Id', 'auth-check')
      .expect(401);
    expect(response.headers['x-request-id']).toBe('auth-check');
  });

  it('generates a request ID when the client does not supply one', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .expect(401);
    expect(response.headers['x-request-id']).toMatch(/^req_[a-f0-9]{32}$/);
  });

  it('returns 403 when STAFF accesses an ADMIN-only route', async () => {
    const staff = store.users.get(staffId)!;
    const session = store.addSession(staff);
    const token = await app.get(JwtService).signAsync({
      sub: staff.id,
      role: staff.role,
      sid: session.id,
    });

    await request(app.getHttpServer())
      .get('/api/v1/admin-users')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('invalidates the refresh token on logout', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Request-Id', 'login-check')
      .send({ identifier: 'admin@example.com', password: adminPassword })
      .expect(201);
    expect(login.headers['x-request-id']).toBe('login-check');
    const cookies = login.headers['set-cookie'] as string[];
    const accessCookie = cookies.find((cookie) =>
      cookie.startsWith('accessToken='),
    );
    const refreshCookie = cookies.find((cookie) =>
      cookie.startsWith('refreshToken='),
    );
    const accessToken = accessCookie
      ? /accessToken=([^;]+)/.exec(accessCookie)?.[1]
      : undefined;
    const refreshToken = refreshCookie
      ? /refreshToken=([^;]+)/.exec(refreshCookie)?.[1]
      : undefined;
    expect(accessToken).toBeDefined();
    expect(refreshToken).toBeDefined();
    expect(accessCookie).toContain('Path=/;');
    expect(accessCookie).toContain('HttpOnly');
    expect(accessCookie).toContain('Secure');
    expect(accessCookie).toContain('SameSite=Strict');
    expect(refreshCookie).toContain('Path=/;');

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refreshToken=${refreshToken}`)
      .expect(401);
  });

  it('rejects a deactivated admin immediately', async () => {
    const admin = store.users.get(adminId)!;
    const session = store.addSession(admin);
    const token = await app.get(JwtService).signAsync({
      sub: admin.id,
      role: admin.role,
      sid: session.id,
    });
    admin.isActive = false;

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('authenticates an OWNER and reports the server role', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'owner@example.com', password: adminPassword })
      .expect(201);
    const accessCookie = (login.headers['set-cookie'] as string[]).find(
      (cookie) => cookie.startsWith('accessToken='),
    );

    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', accessCookie?.split(';')[0] ?? '')
      .expect(200);
    expect(response.body).toMatchObject({
      id: ownerId,
      role: AdminRole.OWNER,
    });
  });

  it('rejects a cookie-authenticated state change from an untrusted origin', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'refreshToken=present')
      .set('Origin', 'https://untrusted.example')
      .expect(403);
  });

  it('revokes an idle session when its access token is used', async () => {
    const admin = store.users.get(adminId)!;
    const session = store.addSession(admin);
    session.lastActivityAt = new Date(Date.now() - 31 * 60_000);
    const token = await app.get(JwtService).signAsync({
      sub: admin.id,
      role: admin.role,
      sid: session.id,
    });

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(session.revokedAt).toBeInstanceOf(Date);
  });

  it('extends the inactivity window after an authenticated request', async () => {
    const admin = store.users.get(adminId)!;
    const session = store.addSession(admin);
    const previousActivity = new Date(Date.now() - 60_000);
    session.lastActivityAt = previousActivity;
    const token = await app.get(JwtService).signAsync({
      sub: admin.id,
      role: admin.role,
      sid: session.id,
    });

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(session.lastActivityAt.getTime()).toBeGreaterThan(
      previousActivity.getTime(),
    );
  });
});
