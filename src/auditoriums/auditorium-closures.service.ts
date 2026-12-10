import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  businessRuleError,
  notFound,
  validationError,
} from '../common/catalog/catalog-errors.js';
import { parseSort, type SortTerm } from '../common/catalog/catalog-query.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CatalogListQueryDto } from '../common/dto/catalog-list-query.dto.js';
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

  async listConflicts(cinemaId: string, query: CatalogListQueryDto) {
    const offset = (query.page - 1) * query.pageSize;
    const [items, countRows] = await Promise.all([
      this.prisma.$queryRaw<
        {
          showId: string;
          closureId: string;
          auditoriumId: string;
          eventId: string;
          eventTitle: string;
          auditoriumName: string;
          startsAt: Date;
          endsAt: Date;
          confirmedReservationCount: number;
        }[]
      >(Prisma.sql`
        SELECT
          conflict.show_id AS "showId",
          conflict.closure_id AS "closureId",
          conflict.auditorium_id AS "auditoriumId",
          e.id AS "eventId",
          e.title AS "eventTitle",
          a.name AS "auditoriumName",
          s.starts_at AS "startsAt",
          s.ends_at AS "endsAt",
          COUNT(r.id)::int AS "confirmedReservationCount"
        FROM v_closure_conflicts conflict
        JOIN shows s ON s.id = conflict.show_id
        JOIN events e ON e.id = s.event_id
        JOIN auditoriums a ON a.id = conflict.auditorium_id
        LEFT JOIN reservations r
          ON r.show_id = s.id
          AND r.status = 'confirmed'
        WHERE s.cinema_id = ${cinemaId}::uuid
          AND s.status = 'scheduled'
        GROUP BY
          conflict.show_id,
          conflict.closure_id,
          conflict.auditorium_id,
          e.id,
          a.id,
          s.starts_at,
          s.ends_at
        ORDER BY s.starts_at ASC, conflict.closure_id ASC
        LIMIT ${query.pageSize}
        OFFSET ${offset}
      `),
      this.prisma.$queryRaw<{ total: number }[]>(Prisma.sql`
        SELECT COUNT(*)::int AS total
        FROM v_closure_conflicts conflict
        JOIN shows s ON s.id = conflict.show_id
        WHERE s.cinema_id = ${cinemaId}::uuid
          AND s.status = 'scheduled'
      `),
    ]);
    return {
      items: items.map((item) => ({
        ...item,
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
      })),
      total: countRows[0]?.total ?? 0,
    };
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
