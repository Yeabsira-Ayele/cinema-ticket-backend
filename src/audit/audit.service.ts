import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuditQueryDto } from './dto/audit-query.dto.js';

const SAFE_METADATA_KEYS = new Set([
  'reason',
  'durationMinutes',
  'changedFields',
  'targetRole',
  'isActive',
  'sessionId',
]);

export interface AuditLogInput {
  adminId?: string | null;
  cinemaId?: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: unknown;
  req?: Request;
}

export function sanitizeAuditMetadata(
  metadata: unknown,
): Prisma.InputJsonObject | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return undefined;
  }

  const sanitized: { [key: string]: Prisma.InputJsonValue | null } = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!SAFE_METADATA_KEYS.has(key)) {
      continue;
    }

    if (typeof value === 'string') {
      sanitized[key] = value.slice(0, 256);
    } else if (
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    ) {
      sanitized[key] = value;
    }
  }

  return Object.keys(sanitized).length ? sanitized : undefined;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditLogInput): Promise<void> {
    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: input.adminId ?? null,
          ...(input.cinemaId ? { cinemaId: input.cinemaId } : {}),
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId ?? null,
          metadata: sanitizeAuditMetadata(input.metadata),
          ipAddress: input.req?.ip?.slice(0, 45),
          userAgent: input.req?.get('user-agent')?.slice(0, 512),
        },
      });
    } catch (error) {
      this.logger.error(
        'Failed to write admin audit log',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  async findMany(query: AuditQueryDto) {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException(
        'Audit date range start must not be after end',
      );
    }

    const where: Prisma.AdminAuditLogWhereInput = {
      adminId: query.adminId,
      action: query.action,
      entityType: query.entityType,
      createdAt:
        from || to
          ? {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: to } : {}),
            }
          : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return {
      items,
      page: query.page,
      limit: query.limit,
      total,
    };
  }
}
