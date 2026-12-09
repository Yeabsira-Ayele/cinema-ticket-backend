import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AdminRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';

const REFRESH_TOKEN_BYTES = 64;

interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
}

interface AccessTokenPayload {
  sub: string;
  role: AdminRole;
  sid: string;
}

export function parseJwtTtlSeconds(value: string): number {
  const match = /^([1-9]\d*)(s|m|h|d)$/.exec(value);
  if (!match) {
    throw new Error(
      'JWT_ACCESS_TTL must be a positive value ending in s, m, h, or d',
    );
  }

  const units: Record<string, number> = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 24 * 60 * 60,
  };
  return Number(match[1]) * units[match[2]];
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  private readonly loginMaxAttempts: number;
  private readonly lockoutMilliseconds: number;
  private readonly refreshTtlDays: number;
  private readonly sessionIdleTtlMilliseconds: number;
  private readonly accessTokenTtlSeconds: number;
  private readonly dummyPasswordHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.loginMaxAttempts = Number(
      this.config.getOrThrow('LOGIN_MAX_ATTEMPTS'),
    );
    this.lockoutMilliseconds =
      Number(this.config.getOrThrow('LOCKOUT_MINUTES')) * 60_000;
    this.refreshTtlDays = Number(this.config.getOrThrow('REFRESH_TTL_DAYS'));
    this.sessionIdleTtlMilliseconds =
      Number(this.config.getOrThrow('SESSION_IDLE_TTL_MINUTES')) * 60_000;
    this.accessTokenTtlSeconds = parseJwtTtlSeconds(
      this.config.getOrThrow<string>('JWT_ACCESS_TTL'),
    );
    this.dummyPasswordHash = argon2.hash(randomBytes(32).toString('hex'), {
      type: argon2.argon2id,
    });
  }

  async login(dto: LoginDto, req: Request): Promise<TokenPair> {
    const identifier = dto.identifier.trim();
    const user = await this.prisma.adminUser.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { username: identifier }],
      },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
        lockedUntil: true,
      },
    });

    const hash = user?.passwordHash ?? (await this.dummyPasswordHash);
    const passwordMatches = await argon2.verify(hash, dto.password);
    const now = new Date();
    const isLocked = Boolean(user?.lockedUntil && user.lockedUntil > now);

    if (!user || !user.isActive || isLocked || !passwordMatches) {
      if (user?.isActive && !isLocked && !passwordMatches) {
        await this.recordLoginFailure(user.id, req);
      } else {
        await this.audit.log({
          adminId: user?.id ?? null,
          action: 'auth.login.failure',
          entityType: 'AdminUser',
          entityId: user?.id ?? null,
          metadata: { reason: 'invalid_credentials' },
          req,
        });
      }

      throw new UnauthorizedException('Invalid credentials');
    }

    const refreshToken = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    const refreshTokenTtlSeconds = this.refreshTtlDays * 24 * 60 * 60;
    const [updatedUser, session] = await this.prisma.$transaction([
      this.prisma.adminUser.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now },
        select: { id: true, role: true },
      }),
      this.prisma.adminSession.create({
        data: {
          adminId: user.id,
          refreshTokenHash: hashRefreshToken(refreshToken),
          userAgent: req.get('user-agent')?.slice(0, 512),
          ipAddress: req.ip?.slice(0, 45),
          expiresAt: new Date(now.getTime() + refreshTokenTtlSeconds * 1000),
        },
        select: { id: true },
      }),
    ]);
    const accessToken = await this.signAccessToken({
      sub: updatedUser.id,
      role: updatedUser.role,
      sid: session.id,
    });

    await this.audit.log({
      adminId: updatedUser.id,
      action: 'auth.login.success',
      entityType: 'AdminUser',
      entityId: updatedUser.id,
      req,
    });

    return {
      accessToken,
      refreshToken,
      accessTokenTtlSeconds: this.accessTokenTtlSeconds,
      refreshTokenTtlSeconds,
    };
  }

  async refresh(
    refreshToken: string | undefined,
    req: Request,
  ): Promise<TokenPair> {
    if (!refreshToken) {
      await this.audit.log({
        action: 'auth.refresh.failure',
        entityType: 'AdminSession',
        metadata: { reason: 'missing_token' },
        req,
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    const oldSession = await this.prisma.adminSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      select: {
        id: true,
        adminId: true,
        expiresAt: true,
        lastActivityAt: true,
        revokedAt: true,
        admin: {
          select: { id: true, role: true, isActive: true },
        },
      },
    });

    if (!oldSession) {
      await this.audit.log({
        action: 'auth.refresh.failure',
        entityType: 'AdminSession',
        metadata: { reason: 'invalid_token' },
        req,
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (oldSession.revokedAt) {
      await this.prisma.adminSession.updateMany({
        where: { adminId: oldSession.adminId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log({
        adminId: oldSession.adminId,
        action: 'auth.refresh.reuse',
        entityType: 'AdminSession',
        entityId: oldSession.id,
        metadata: { reason: 'revoked_refresh_token_reused' },
        req,
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    const now = new Date();
    const idleCutoff = new Date(
      now.getTime() - this.sessionIdleTtlMilliseconds,
    );
    if (
      oldSession.expiresAt <= now ||
      oldSession.lastActivityAt <= idleCutoff ||
      !oldSession.admin.isActive
    ) {
      await this.prisma.adminSession.updateMany({
        where: { id: oldSession.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.log({
        adminId: oldSession.adminId,
        action: 'auth.refresh.failure',
        entityType: 'AdminSession',
        entityId: oldSession.id,
        metadata: { reason: 'expired_or_inactive' },
        req,
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    const nextRefreshToken =
      randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    const refreshTokenTtlSeconds = this.refreshTtlDays * 24 * 60 * 60;
    const rotatedSession = await this.prisma.$transaction(
      async (transaction) => {
        const revokeResult = await transaction.adminSession.updateMany({
          where: { id: oldSession.id, revokedAt: null },
          data: { revokedAt: now },
        });

        if (revokeResult.count !== 1) {
          await transaction.adminSession.updateMany({
            where: { adminId: oldSession.adminId, revokedAt: null },
            data: { revokedAt: now },
          });
          return null;
        }

        return transaction.adminSession.create({
          data: {
            adminId: oldSession.adminId,
            refreshTokenHash: hashRefreshToken(nextRefreshToken),
            userAgent: req.get('user-agent')?.slice(0, 512),
            ipAddress: req.ip?.slice(0, 45),
            expiresAt: new Date(now.getTime() + refreshTokenTtlSeconds * 1000),
            lastActivityAt: now,
          },
          select: { id: true },
        });
      },
    );

    if (!rotatedSession) {
      await this.audit.log({
        adminId: oldSession.adminId,
        action: 'auth.refresh.reuse',
        entityType: 'AdminSession',
        entityId: oldSession.id,
        metadata: { reason: 'concurrent_refresh_reuse' },
        req,
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    const accessToken = await this.signAccessToken({
      sub: oldSession.admin.id,
      role: oldSession.admin.role,
      sid: rotatedSession.id,
    });
    await this.audit.log({
      adminId: oldSession.adminId,
      action: 'auth.refresh.success',
      entityType: 'AdminSession',
      entityId: rotatedSession.id,
      req,
    });

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      accessTokenTtlSeconds: this.accessTokenTtlSeconds,
      refreshTokenTtlSeconds,
    };
  }

  async logout(admin: AuthenticatedAdmin, req: Request): Promise<void> {
    await this.prisma.adminSession.updateMany({
      where: { id: admin.sessionId, adminId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      adminId: admin.id,
      action: 'auth.logout',
      entityType: 'AdminSession',
      entityId: admin.sessionId,
      req,
    });
  }

  async logoutAll(admin: AuthenticatedAdmin, req: Request): Promise<void> {
    await this.prisma.adminSession.updateMany({
      where: { adminId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      adminId: admin.id,
      action: 'auth.logout_all',
      entityType: 'AdminUser',
      entityId: admin.id,
      req,
    });
  }

  async changePassword(
    admin: AuthenticatedAdmin,
    dto: ChangePasswordDto,
    req: Request,
  ): Promise<void> {
    const user = await this.prisma.adminUser.findUnique({
      where: { id: admin.id },
      select: { id: true, passwordHash: true },
    });

    if (
      !user ||
      !(await argon2.verify(user.passwordHash, dto.currentPassword))
    ) {
      await this.audit.log({
        adminId: admin.id,
        action: 'auth.password_change.failure',
        entityType: 'AdminUser',
        entityId: admin.id,
        metadata: { reason: 'invalid_current_password' },
        req,
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new UnauthorizedException(
        'New password must differ from current password',
      );
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });
    await this.prisma.$transaction([
      this.prisma.adminUser.update({
        where: { id: admin.id },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      this.prisma.adminSession.updateMany({
        where: {
          adminId: admin.id,
          revokedAt: null,
          id: { not: admin.sessionId },
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      adminId: admin.id,
      action: 'auth.password_change',
      entityType: 'AdminUser',
      entityId: admin.id,
      req,
    });
  }

  private async recordLoginFailure(
    adminId: string,
    req: Request,
  ): Promise<void> {
    const result = await this.prisma.adminUser.update({
      where: { id: adminId },
      data: { failedLoginAttempts: { increment: 1 } },
      select: { failedLoginAttempts: true },
    });

    await this.audit.log({
      adminId,
      action: 'auth.login.failure',
      entityType: 'AdminUser',
      entityId: adminId,
      metadata: { reason: 'invalid_credentials' },
      req,
    });

    if (result.failedLoginAttempts >= this.loginMaxAttempts) {
      const lockedUntil = new Date(Date.now() + this.lockoutMilliseconds);
      await this.prisma.adminUser.update({
        where: { id: adminId },
        data: { lockedUntil },
      });
      await this.audit.log({
        adminId,
        action: 'auth.lockout',
        entityType: 'AdminUser',
        entityId: adminId,
        metadata: {
          durationMinutes: this.lockoutMilliseconds / 60_000,
        },
        req,
      });
    }
  }

  private signAccessToken(payload: AccessTokenPayload): Promise<string> {
    return this.jwt.signAsync(payload, {
      expiresIn: this.accessTokenTtlSeconds,
    });
  }
}
