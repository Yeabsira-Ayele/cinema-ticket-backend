import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  businessRuleError,
  notFound,
  validationError,
} from '../common/catalog/catalog-errors.js';
import { parseSort, type SortTerm } from '../common/catalog/catalog-query.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AuditoriumClosureListQueryDto,
  CreateAuditoriumClosureDto,
} from './dto/auditorium-closure.dto.js';

@Injectable()
export class AuditoriumClosuresService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    cinemaId: string,
    auditoriumId: string,
    query: AuditoriumClosureListQueryDto,
  ) {
    await this.assertAuditorium(cinemaId, auditoriumId);
    const sort = parseSort(
      query.sort,
      ['startsAt', 'endsAt', 'createdAt'],
      [{ field: 'startsAt', direction: 'asc' }],
    );
    const where: Prisma.AuditoriumClosureWhereInput = {
      auditoriumId,
      reason: query.q
        ? { contains: query.q, mode: 'insensitive' }
        : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditoriumClosure.findMany({
        where,
        orderBy: this.orderBy(sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.auditoriumClosure.count({ where }),
    ]);
    return { items, total };
  }

  async create(
    cinemaId: string,
    auditoriumId: string,
    createdBy: string,
    dto: CreateAuditoriumClosureDto,
  ) {
    const reason = dto.reason.trim();
    if (!reason) {
      validationError('A closure reason is required.', [
        { field: 'reason', issue: 'required' },
      ]);
    }

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) {
      validationError('endsAt must be after startsAt.', [
        { field: 'endsAt', issue: 'must_be_after_startsAt' },
      ]);
    }

    await this.assertAuditorium(cinemaId, auditoriumId);
    return this.prisma.auditoriumClosure.create({
      data: { auditoriumId, createdBy, reason, startsAt, endsAt },
    });
  }

  async endEarly(cinemaId: string, id: string) {
    const closure = await this.prisma.auditoriumClosure.findFirst({
      where: { id, auditorium: { cinemaId } },
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        endedEarlyAt: true,
      },
    });
    if (!closure) notFound('Auditorium closure');

    const now = new Date();
    if (
      closure.endedEarlyAt ||
      closure.startsAt > now ||
      closure.endsAt <= now
    ) {
      businessRuleError('Only an active closure can be ended early.');
    }

    const updated = await this.prisma.auditoriumClosure.updateMany({
      where: {
        id,
        endedEarlyAt: null,
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      data: { endedEarlyAt: now },
    });
    if (updated.count !== 1) {
      businessRuleError('Only an active closure can be ended early.');
    }

    return this.prisma.auditoriumClosure.findUniqueOrThrow({
      where: { id },
    });
  }

  private async assertAuditorium(cinemaId: string, auditoriumId: string) {
    const auditorium = await this.prisma.auditorium.findFirst({
      where: { id: auditoriumId, cinemaId },
      select: { id: true },
    });
    if (!auditorium) notFound('Auditorium');
  }

  private orderBy(
    terms: SortTerm[],
  ): Prisma.AuditoriumClosureOrderByWithRelationInput[] {
    return terms.map(({ field, direction }) => {
      if (field === 'endsAt') return { endsAt: direction };
      if (field === 'createdAt') return { createdAt: direction };
      return { startsAt: direction };
    });
  }
}
