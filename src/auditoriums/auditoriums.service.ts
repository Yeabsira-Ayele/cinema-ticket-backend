import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { conflict, notFound, validationError } from '../common/catalog/catalog-errors.js';
import { parseSort, type SortTerm } from '../common/catalog/catalog-query.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AuditoriumListQueryDto,
  CreateAuditoriumDto,
  UpdateAuditoriumDto,
} from './dto/auditorium.dto.js';

@Injectable()
export class AuditoriumsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(cinemaId: string, query: AuditoriumListQueryDto) {
    const sort = parseSort(query.sort, ['name', 'capacity', 'createdAt'], [
      { field: 'name', direction: 'asc' },
    ]);
    const where: Prisma.AuditoriumWhereInput = {
      cinemaId,
      isActive:
        query.isActive === undefined ? undefined : query.isActive === 'true',
      name: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditorium.findMany({
        where,
        orderBy: this.orderBy(sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.auditorium.count({ where }),
    ]);
    return {
      items: items.map(({ cinemaId: _cinemaId, ...item }) => item),
      total,
    };
  }

  async create(cinemaId: string, dto: CreateAuditoriumDto) {
    const name = dto.name.trim();
    if (!name) validationError('Name cannot be empty.');
    try {
      const auditorium = await this.prisma.auditorium.create({
        data: {
          cinemaId,
          name,
          capacity: dto.capacity,
          layout: dto.layout ?? {},
          defaultSetupMinutes: dto.defaultSetupMinutes ?? 0,
          defaultCleanupMinutes: dto.defaultCleanupMinutes ?? 0,
        },
      });
      const { cinemaId: _cinemaId, ...data } = auditorium;
      return data;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('An auditorium with this name already exists in this cinema.');
      }
      throw error;
    }
  }

  async get(cinemaId: string, id: string) {
    const auditorium = await this.prisma.auditorium.findFirst({
      where: { id, cinemaId },
      include: {
        seats: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });
    if (!auditorium) notFound('Auditorium');
    const { cinemaId: _cinemaId, seats, ...data } = auditorium;
    return { ...data, activeSeatCount: seats.length };
  }

  async update(cinemaId: string, id: string, dto: UpdateAuditoriumDto) {
    if (Object.keys(dto).length === 0) validationError('No changes were provided.');
    const existing = await this.prisma.auditorium.findFirst({
      where: { id, cinemaId },
      include: { seats: { where: { isActive: true }, select: { id: true } } },
    });
    if (!existing) notFound('Auditorium');
    if (dto.name !== undefined && !dto.name.trim()) {
      validationError('Name cannot be empty.');
    }
    if (
      dto.capacity !== undefined &&
      dto.capacity !== existing.seats.length
    ) {
      validationError(
        'Capacity can only match the active seat list; replace seats to change both.',
        [{ field: 'capacity', issue: 'must_match_active_seat_count' }],
      );
    }
    try {
      await this.prisma.auditorium.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
          ...(dto.layout !== undefined ? { layout: dto.layout } : {}),
          ...(dto.defaultSetupMinutes !== undefined
            ? { defaultSetupMinutes: dto.defaultSetupMinutes }
            : {}),
          ...(dto.defaultCleanupMinutes !== undefined
            ? { defaultCleanupMinutes: dto.defaultCleanupMinutes }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('An auditorium with this name already exists in this cinema.');
      }
      throw error;
    }
    return this.get(cinemaId, id);
  }

  private orderBy(terms: SortTerm[]): Prisma.AuditoriumOrderByWithRelationInput[] {
    return terms.map(({ field, direction }) => {
      if (field === 'capacity') return { capacity: direction };
      if (field === 'createdAt') return { createdAt: direction };
      return { name: direction };
    });
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error !== null &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
}
