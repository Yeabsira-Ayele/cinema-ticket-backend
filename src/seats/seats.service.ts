import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { conflict, notFound, validationError } from '../common/catalog/catalog-errors.js';
import type { CatalogListQueryDto } from '../common/dto/catalog-list-query.dto.js';
import { parseSort, type SortTerm } from '../common/catalog/catalog-query.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateSeatCategoryDto,
  SeatListQueryDto,
  ReplaceSeatsDto,
  UpdateSeatCategoryDto,
} from './dto/seat.dto.js';

const seatInclude = {
  seatCategory: { select: { id: true, code: true, name: true } },
} satisfies Prisma.SeatInclude;

@Injectable()
export class SeatsService {
  constructor(private readonly prisma: PrismaService) {}

  async listCategories(cinemaId: string, query: CatalogListQueryDto) {
    const sort = parseSort(query.sort, ['code', 'name', 'createdAt'], [
      { field: 'code', direction: 'asc' },
    ]);
    const where: Prisma.SeatCategoryWhereInput = {
      cinemaId,
      OR: query.q
        ? [
            { code: { contains: query.q, mode: 'insensitive' } },
            { name: { contains: query.q, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.seatCategory.findMany({
        where,
        orderBy: this.orderBy(sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.seatCategory.count({ where }),
    ]);
    return {
      items: items.map(({ cinemaId: _cinemaId, ...item }) => item),
      total,
    };
  }

  async createCategory(cinemaId: string, dto: CreateSeatCategoryDto) {
    const code = dto.code.trim().toLowerCase();
    const name = dto.name.trim();
    if (!code || !name) validationError('Code and name cannot be empty.');
    try {
      const category = await this.prisma.seatCategory.create({
        data: { cinemaId, code, name },
      });
      const { cinemaId: _cinemaId, ...data } = category;
      return data;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('A seat category with this code or name already exists in this cinema.');
      }
      throw error;
    }
  }

  async updateCategory(
    cinemaId: string,
    id: string,
    dto: UpdateSeatCategoryDto,
  ) {
    const existing = await this.prisma.seatCategory.findFirst({
      where: { id, cinemaId },
      select: { id: true },
    });
    if (!existing) notFound('Seat category');
    const name = dto.name.trim();
    if (!name) validationError('Name cannot be empty.');
    try {
      const category = await this.prisma.seatCategory.update({
        where: { id },
        data: { name },
      });
      const { cinemaId: _cinemaId, ...data } = category;
      return data;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('A seat category with this name already exists in this cinema.');
      }
      throw error;
    }
  }

  async listSeats(
    cinemaId: string,
    auditoriumId: string,
    query: SeatListQueryDto,
  ) {
    const auditorium = await this.prisma.auditorium.findFirst({
      where: { id: auditoriumId, cinemaId },
      select: { id: true },
    });
    if (!auditorium) notFound('Auditorium');
    const sort = parseSort(query.sort, ['rowLabel', 'seatNumber'], [
      { field: 'rowLabel', direction: 'asc' },
      { field: 'seatNumber', direction: 'asc' },
    ]);
    const where: Prisma.SeatWhereInput = {
      auditoriumId,
      isActive:
        query.isActive === undefined ? undefined : query.isActive === 'true',
      rowLabel: query.q
        ? { contains: query.q, mode: 'insensitive' }
        : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.seat.findMany({
        where,
        include: seatInclude,
        orderBy: this.seatOrderBy(sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.seat.count({ where }),
    ]);
    return { items, total };
  }

  async replaceSeats(
    cinemaId: string,
    auditoriumId: string,
    dto: ReplaceSeatsDto,
  ) {
    const auditorium = await this.prisma.auditorium.findFirst({
      where: { id: auditoriumId, cinemaId },
      select: { id: true },
    });
    if (!auditorium) notFound('Auditorium');

    const seats = dto.seats.map((seat) => ({
      rowLabel: seat.rowLabel.trim(),
      seatNumber: seat.seatNumber,
      seatCategoryId: seat.seatCategoryId,
      layoutX: seat.layoutX,
      layoutY: seat.layoutY,
      isActive: seat.isActive,
    }));
    if (seats.some(({ rowLabel }) => !rowLabel)) {
      validationError('Seat row labels cannot be empty.');
    }
    const keys = seats.map(
      ({ rowLabel, seatNumber }) => `${rowLabel}\u0000${seatNumber}`,
    );
    if (new Set(keys).size !== keys.length) {
      validationError('Seat row and number combinations must be unique.', [
        { field: 'seats', issue: 'duplicate_row_and_number' },
      ]);
    }
    const activeCount = seats.filter(
      (seat) => seat.isActive !== false,
    ).length;
    if (activeCount < 1) {
      validationError('At least one active seat is required.', [
        { field: 'seats', issue: 'at_least_one_active_required' },
      ]);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const categoryIds = [
          ...new Set(seats.map(({ seatCategoryId }) => seatCategoryId)),
        ];
        const categoryCount = await tx.seatCategory.count({
          where: { cinemaId, id: { in: categoryIds } },
        });
        if (categoryCount !== categoryIds.length) notFound('Seat category');

        const seatIds: string[] = [];
        for (const seat of seats) {
          const saved = await tx.seat.upsert({
            where: {
              auditoriumId_rowLabel_seatNumber: {
                auditoriumId,
                rowLabel: seat.rowLabel,
                seatNumber: seat.seatNumber,
              },
            },
            update: {
              seatCategoryId: seat.seatCategoryId,
              ...(seat.layoutX !== undefined ? { layoutX: seat.layoutX } : {}),
              ...(seat.layoutY !== undefined ? { layoutY: seat.layoutY } : {}),
              isActive: seat.isActive ?? true,
            },
            create: {
              auditoriumId,
              rowLabel: seat.rowLabel,
              seatNumber: seat.seatNumber,
              seatCategoryId: seat.seatCategoryId,
              layoutX: seat.layoutX ?? null,
              layoutY: seat.layoutY ?? null,
              isActive: seat.isActive ?? true,
            },
            select: { id: true },
          });
          seatIds.push(saved.id);
        }
        await tx.seat.updateMany({
          where: { auditoriumId, id: { notIn: seatIds } },
          data: { isActive: false },
        });
        await tx.auditorium.update({
          where: { id: auditoriumId },
          data: { capacity: activeCount },
        });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('One or more seats conflict with an existing seat.');
      }
      throw error;
    }
    return this.prisma.seat.findMany({
      where: { auditoriumId },
      include: seatInclude,
      orderBy: [{ rowLabel: 'asc' }, { seatNumber: 'asc' }],
    });
  }

  private orderBy(
    terms: SortTerm[],
  ): Prisma.SeatCategoryOrderByWithRelationInput[] {
    return terms.map(({ field, direction }) => {
      if (field === 'name') return { name: direction };
      if (field === 'createdAt') return { createdAt: direction };
      return { code: direction };
    });
  }

  private seatOrderBy(terms: SortTerm[]): Prisma.SeatOrderByWithRelationInput[] {
    return terms.map(({ field, direction }) =>
      field === 'seatNumber'
        ? { seatNumber: direction }
        : { rowLabel: direction },
    );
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
