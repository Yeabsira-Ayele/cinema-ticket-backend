import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminRole } from '@prisma/client';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthenticatedAdmin } from '../../common/decorators/current-admin.decorator.js';

interface AccessTokenPayload {
  sub: string;
  role: AdminRole;
  sid: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (request: Request): string | null =>
          request.cookies?.accessToken ?? null,
      ]),
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      ignoreExpiration: false,
    });
  }

  async validate(payload: AccessTokenPayload): Promise<AuthenticatedAdmin> {
    if (
      !payload.sub ||
      !payload.sid ||
      !Object.values(AdminRole).includes(payload.role)
    ) {
      throw new UnauthorizedException();
    }

    const admin = await this.prisma.adminUser.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        cinemaId: true,
        username: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    if (!admin?.isActive) {
      throw new UnauthorizedException();
    }

    const now = new Date();
    const idleCutoff = new Date(
      now.getTime() -
        Number(this.config.getOrThrow('SESSION_IDLE_TTL_MINUTES')) * 60_000,
    );
    const session = await this.prisma.adminSession.findFirst({
      where: {
        id: payload.sid,
        adminId: admin.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: { id: true, lastActivityAt: true },
    });

    if (!session || session.lastActivityAt <= idleCutoff) {
      if (session) {
        await this.prisma.adminSession.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      throw new UnauthorizedException();
    }

    const touched = await this.prisma.adminSession.updateMany({
      where: {
        id: session.id,
        adminId: admin.id,
        revokedAt: null,
        expiresAt: { gt: now },
        lastActivityAt: { gt: idleCutoff },
      },
      data: { lastActivityAt: now },
    });
    if (touched.count !== 1) throw new UnauthorizedException();

    return {
      id: admin.id,
      cinemaId: admin.cinemaId,
      username: admin.username,
      email: admin.email,
      role: admin.role,
      sessionId: session.id,
    };
  }
}
