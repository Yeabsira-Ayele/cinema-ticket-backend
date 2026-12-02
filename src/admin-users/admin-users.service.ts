import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminRole, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import type { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateAdminUserDto } from './dto/create-admin-user.dto.js';
import type { ResetAdminPasswordDto } from './dto/reset-admin-password.dto.js';
import type { UpdateAdminUserDto } from './dto/update-admin-user.dto.js';

const publicAdminFields = {
  id: true,
  username: true,
  email: true,
  role: true,
  isActive: true,
  failedLoginAttempts: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AdminUserSelect;

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateAdminUserDto) {
    try {
      return await this.prisma.adminUser.create({
        data: {
          username: dto.username,
          email: dto.email.toLowerCase(),
          passwordHash: await argon2.hash(dto.password, {
            type: argon2.argon2id,
          }),
          role: dto.role ?? AdminRole.STAFF,
        },
        select: publicAdminFields,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Username or email already exists');
      }
      throw error;
    }
  }

  async findMany(query: PaginationQueryDto) {
    const where: Prisma.AdminUserWhereInput = {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.adminUser.findMany({
        where,
        select: publicAdminFields,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.adminUser.count({ where }),
    ]);

    return { items, page: query.page, limit: query.limit, total };
  }

  async find(id: string) {
    const admin = await this.prisma.adminUser.findUnique({
      where: { id },
      select: publicAdminFields,
    });
    if (!admin) {
      throw new NotFoundException('Admin user not found');
    }
    return admin;
  }

  async update(
    id: string,
    dto: UpdateAdminUserDto,
    currentAdmin: AuthenticatedAdmin,
    req: Request,
  ) {
    if (dto.role === undefined && dto.isActive === undefined) {
      throw new BadRequestException('At least one field must be provided');
    }

    if (
      id === currentAdmin.id &&
      (dto.isActive === false || dto.role === AdminRole.STAFF)
    ) {
      throw new ForbiddenException('You cannot deactivate or demote yourself');
    }

    const updated = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(735130042)`;

      const currentTarget = await transaction.adminUser.findUnique({
        where: { id },
        select: { id: true, role: true, isActive: true },
      });
      if (!currentTarget) {
        throw new NotFoundException('Admin user not found');
      }

      const losesAdminAccess =
        currentTarget.isActive &&
        currentTarget.role === AdminRole.ADMIN &&
        (dto.isActive === false || dto.role === AdminRole.STAFF);

      if (losesAdminAccess) {
        const remainingAdmins = await transaction.adminUser.count({
          where: {
            role: AdminRole.ADMIN,
            isActive: true,
            id: { not: id },
          },
        });
        if (remainingAdmins === 0) {
          throw new ConflictException(
            'The last active ADMIN cannot be deactivated or demoted',
          );
        }
      }

      return transaction.adminUser.update({
        where: { id },
        data: dto,
        select: publicAdminFields,
      });
    });

    const deactivated = dto.isActive === false;
    await this.audit.log({
      adminId: currentAdmin.id,
      action: deactivated ? 'admin-user.deactivate' : 'admin-user.update',
      entityType: 'AdminUser',
      entityId: updated.id,
      metadata: {
        changedFields: Object.keys(dto).sort().join(','),
        ...(dto.role ? { targetRole: dto.role } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      req,
    });

    return updated;
  }

  async deactivate(id: string, currentAdmin: AuthenticatedAdmin, req: Request) {
    return this.update(id, { isActive: false }, currentAdmin, req);
  }

  async resetPassword(id: string, dto: ResetAdminPasswordDto) {
    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });
    try {
      await this.prisma.$transaction([
        this.prisma.adminUser.update({
          where: { id },
          data: {
            passwordHash,
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        }),
        this.prisma.adminSession.updateMany({
          where: { adminId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Admin user not found');
      }
      throw error;
    }

    return { id, passwordReset: true };
  }
}
