import { HttpStatus, Injectable } from '@nestjs/common';
import { EventStatus, Prisma, ShowStatus } from '@prisma/client';
import {
  businessRuleError,
  notFound,
  validationError,
} from '../common/catalog/catalog-errors.js';
import { parseFilterList, parseSort, validateDateRange } from '../common/catalog/catalog-query.js';
import {
  CatalogHttpException,
  money,
  prismaErrorCode,
} from '../common/catalog/catalog-response.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { PriceInputDto } from '../content/dto/event.dto.js';
import type {
  CreateShowDto,
  ShowListQueryDto,
  UpdateShowDto,
} from './dto/show.dto.js';
import {
  copyEventPrices,
  resolveEffectiveBuffers,
  type PriceSnapshot,
} from './show-rules.js';

const showInclude = {
  event: {
    select: {
      id: true,
      title: true,
      eventType: { select: { id: true, name: true } },
    },
  },
  auditorium: { select: { id: true, name: true, capacity: true } },
  prices: {
    where: { isActive: true },
    include: { seatCategory: { select: { id: true, code: true, name: true } } },
    orderBy: { seatCategory: { code: 'asc' } },
  },
  showSeats: { select: { state: true } },
} satisfies Prisma.ShowInclude;

type ShowDetail = Prisma.ShowGetPayload<{ include: typeof showInclude }>;

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(cinemaId: string, query: ShowListQueryDto) {
    const statuses = parseFilterList(
      query.status,
      Object.values(ShowStatus),
      'status',
    ) as ShowStatus[] | undefined;
    validateDateRange(query.from, query.to);
    const sort = parseSort(query.sort, ['startsAt'], [
      { field: 'startsAt', direction: 'asc' },
    ]);
    const where: Prisma.ShowWhereInput = {
      cinemaId,
      eventId: query.eventId,
      auditoriumId: query.auditoriumId,
      status: statuses ? { in: statuses } : undefined,
      startsAt:
        query.from || query.to
          ? {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            }
          : undefined,
      ...(query.q
        ? {
            event: {
              title: { contains: query.q, mode: 'insensitive' },
            },
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.show.findMany({
        where,
        include: showInclude,
        orderBy: { startsAt: sort[0]?.direction ?? 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.show.count({ where }),
    ]);
    return { items: items.map((item) => this.serializeShow(item)), total };
  }

  async get(cinemaId: string, id: string) {
    const show = await this.prisma.show.findFirst({
      where: { id, cinemaId },
      include: showInclude,
    });
    if (!show) notFound('Show');
    return this.serializeShow(show);
  }

  async create(cinemaId: string, adminId: string, dto: CreateShowDto) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) {
      validationError('endsAt must be after startsAt.', [
        { field: 'endsAt', issue: 'must_be_after_startsAt' },
      ]);
    }

    let conflictRange:
      | {
          auditoriumId: string;
          occupiedFrom: Date;
          occupiedTo: Date;
        }
      | undefined;
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const [event, auditorium] = await Promise.all([
          tx.event.findFirst({
            where: { id: dto.eventId, cinemaId },
            include: {
              prices: {
                where: { isActive: true },
                select: {
                  seatCategoryId: true,
                  price: true,
                  currency: true,
                },
              },
            },
          }),
          tx.auditorium.findFirst({
            where: { id: dto.auditoriumId, cinemaId },
            include: {
              seats: {
                where: { isActive: true },
                select: {
                  id: true,
                  rowLabel: true,
                  seatNumber: true,
                  seatCategoryId: true,
                  layoutX: true,
                  layoutY: true,
                },
              },
            },
          }),
        ]);
        if (!event) notFound('Event');
        if (!auditorium) notFound('Auditorium');
        if (event.status === EventStatus.cancelled) {
          businessRuleError('Shows cannot be created for a cancelled event.');
        }
        if (!auditorium.isActive) {
          businessRuleError('Shows cannot be created in an inactive auditorium.');
        }
        if (
          auditorium.seats.length === 0 ||
          auditorium.seats.length !== auditorium.capacity
        ) {
          businessRuleError(
            'The auditorium must have an active seat list matching its capacity.',
            [
              {
                field: 'seats',
                issue: 'active_seat_count_must_match_capacity',
                activeSeatCount: auditorium.seats.length,
                capacity: auditorium.capacity,
              },
            ],
          );
        }

        const buffers = resolveEffectiveBuffers(dto, event, auditorium);
        const prices =
          dto.prices == null
            ? copyEventPrices(
                event.prices.map((price) => ({
                  seatCategoryId: price.seatCategoryId,
                  price: price.price.toFixed(2),
                  currency: price.currency,
                })),
              )
            : this.toPriceSnapshots(dto.prices);
        const requiredSeatCategoryIds = [
          ...new Set(auditorium.seats.map(({ seatCategoryId }) => seatCategoryId)),
        ];
        const priceCategoryIds = [
          ...new Set(prices.map(({ seatCategoryId }) => seatCategoryId)),
        ];
        if (priceCategoryIds.length !== prices.length) {
          validationError('A seat category can only be priced once.', [
            { field: 'prices', issue: 'duplicate_seat_category' },
          ]);
        }
        if (priceCategoryIds.length) {
          const categoryCount = await tx.seatCategory.count({
            where: { cinemaId, id: { in: priceCategoryIds } },
          });
          if (categoryCount !== priceCategoryIds.length) {
            notFound('Seat category');
          }
        }
        this.assertRequiredSeatCategoryPrices(
          requiredSeatCategoryIds,
          prices,
        );
        const occupiedFrom = new Date(
          startsAt.getTime() - buffers.setupMinutes * 60_000,
        );
        const occupiedTo = new Date(
          endsAt.getTime() + buffers.cleanupMinutes * 60_000,
        );
        conflictRange = {
          auditoriumId: auditorium.id,
          occupiedFrom,
          occupiedTo,
        };
        const closureOverlaps = await tx.$queryRaw<{ isClosed: boolean }[]>(
          Prisma.sql`
            SELECT EXISTS (
              SELECT 1
              FROM auditorium_closures closure
              WHERE closure.auditorium_id = ${auditorium.id}::uuid
                AND closure.starts_at < ${endsAt}
                AND COALESCE(closure.ended_early_at, closure.ends_at) > ${startsAt}
            ) AS "isClosed"
          `,
        );
        if (closureOverlaps[0]?.isClosed) {
          businessRuleError('The show overlaps an auditorium closure.', [
            { field: 'auditoriumId', issue: 'auditorium_closed' },
          ]);
        }

        const show = await tx.show.create({
          data: {
            cinemaId,
            eventId: event.id,
            auditoriumId: auditorium.id,
            startsAt,
            endsAt,
            ...buffers,
            occupiedFrom,
            occupiedTo,
            createdBy: adminId,
          },
          select: { id: true },
        });
        if (prices.length) {
          await tx.showPrice.createMany({
            data: prices.map((price) => ({
              showId: show.id,
              seatCategoryId: price.seatCategoryId,
              price: price.price,
              currency: price.currency,
            })),
          });
        }
        await tx.showSeat.createMany({
          data: auditorium.seats.map((seat) => ({
            showId: show.id,
            seatId: seat.id,
            rowLabel: seat.rowLabel,
            seatNumber: seat.seatNumber,
            seatCategoryId: seat.seatCategoryId,
            layoutX: seat.layoutX,
            layoutY: seat.layoutY,
          })),
        });
        return show.id;
      });
      return this.get(cinemaId, id);
    } catch (error) {
      if (this.isOverlapViolation(error)) {
        if (!conflictRange) throw error;
        const conflictingShow = await this.prisma.show.findFirst({
          where: {
            auditoriumId: conflictRange.auditoriumId,
            status: { not: ShowStatus.cancelled },
            occupiedFrom: { lt: conflictRange.occupiedTo },
            occupiedTo: { gt: conflictRange.occupiedFrom },
          },
          select: { id: true },
          orderBy: { startsAt: 'asc' },
        });
        throw new CatalogHttpException(
          HttpStatus.CONFLICT,
          'SHOW_OVERLAP',
          'The auditorium is already occupied during this show, including setup and cleanup buffers.',
          conflictingShow ? [{ showId: conflictingShow.id }] : [],
        );
      }
      if (prismaErrorCode(error) === 'P2002') {
        throw new CatalogHttpException(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'The show inventory conflicts with existing records.',
        );
      }
      throw error;
    }
  }

  async update(
    cinemaId: string,
    id: string,
    dto: UpdateShowDto,
  ) {
    if (Object.keys(dto).length === 0) validationError('No changes were provided.');
    const existing = await this.prisma.show.findFirst({
      where: { id, cinemaId },
      select: {
        id: true,
        auditoriumId: true,
        startsAt: true,
        endsAt: true,
        setupMinutes: true,
        cleanupMinutes: true,
      },
    });
    if (!existing) notFound('Show');
    const occupiedFrom = new Date(
      existing.startsAt.getTime() -
        (dto.setupMinutes ?? existing.setupMinutes) * 60_000,
    );
    const occupiedTo = new Date(
      existing.endsAt.getTime() +
        (dto.cleanupMinutes ?? existing.cleanupMinutes) * 60_000,
    );
    try {
      await this.prisma.show.update({
        where: { id },
        data: {
          ...(dto.setupMinutes !== undefined
            ? { setupMinutes: dto.setupMinutes }
            : {}),
          ...(dto.cleanupMinutes !== undefined
            ? { cleanupMinutes: dto.cleanupMinutes }
            : {}),
        },
      });
    } catch (error) {
      if (this.isOverlapViolation(error)) {
        const conflictingShow = await this.prisma.show.findFirst({
          where: {
            id: { not: id },
            auditoriumId: existing.auditoriumId,
            status: { not: ShowStatus.cancelled },
            occupiedFrom: { lt: occupiedTo },
            occupiedTo: { gt: occupiedFrom },
          },
          select: { id: true },
          orderBy: { startsAt: 'asc' },
        });
        throw new CatalogHttpException(
          HttpStatus.CONFLICT,
          'SHOW_OVERLAP',
          'The updated buffers overlap another show in this auditorium.',
          conflictingShow ? [{ showId: conflictingShow.id }] : [],
        );
      }
      throw error;
    }
    return this.get(cinemaId, id);
  }

  async replacePrices(
    cinemaId: string,
    showId: string,
    prices: PriceInputDto[],
  ) {
    const show = await this.prisma.show.findFirst({
      where: { id: showId, cinemaId },
      select: { id: true },
    });
    if (!show) notFound('Show');
    const snapshots = this.toPriceSnapshots(prices);
    await this.assertPriceCategories(cinemaId, snapshots);
    const showSeats = await this.prisma.showSeat.findMany({
      where: { showId },
      select: { seatCategoryId: true },
    });
    this.assertRequiredSeatCategoryPrices(
      [...new Set(showSeats.map(({ seatCategoryId }) => seatCategoryId))],
      snapshots,
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.showPrice.updateMany({
        where: { showId, isActive: true },
        data: { isActive: false },
      });
      for (const price of snapshots) {
        await tx.showPrice.upsert({
          where: {
            showId_seatCategoryId: {
              showId,
              seatCategoryId: price.seatCategoryId,
            },
          },
          update: {
            price: price.price,
            currency: price.currency,
            isActive: true,
          },
          create: {
            showId,
            seatCategoryId: price.seatCategoryId,
            price: price.price,
            currency: price.currency,
          },
        });
      }
    });
    return this.get(cinemaId, showId);
  }

  private async assertPriceCategories(
    cinemaId: string,
    prices: PriceSnapshot[],
  ) {
    const ids = prices.map(({ seatCategoryId }) => seatCategoryId);
    if (new Set(ids).size !== ids.length) {
      validationError('A seat category can only be priced once.', [
        { field: 'prices', issue: 'duplicate_seat_category' },
      ]);
    }
    if (!ids.length) return;
    const count = await this.prisma.seatCategory.count({
      where: { cinemaId, id: { in: ids } },
    });
    if (count !== new Set(ids).size) notFound('Seat category');
  }

  private assertRequiredSeatCategoryPrices(
    requiredSeatCategoryIds: string[],
    prices: PriceSnapshot[],
  ) {
    const pricedCategoryIds = new Set(
      prices.map(({ seatCategoryId }) => seatCategoryId),
    );
    const missingCategoryIds = requiredSeatCategoryIds.filter(
      (id) => !pricedCategoryIds.has(id),
    );
    if (missingCategoryIds.length) {
      validationError(
        'Every seat category used by the show must have a price.',
        [
          {
            field: 'prices',
            issue: 'missing_seat_category_prices',
            seatCategoryIds: missingCategoryIds,
          },
        ],
      );
    }
  }

  private toPriceSnapshots(prices: PriceInputDto[]): PriceSnapshot[] {
    return prices.map((price) => ({
      seatCategoryId: price.seatCategoryId,
      price: price.price,
      currency: 'ETB',
    }));
  }

  private serializeShow(show: ShowDetail) {
    const states = show.showSeats.map(({ state }) => state);
    const { cinemaId: _cinemaId, ...data } = show;
    return {
      ...data,
      prices: data.prices.map((price) => ({
        ...price,
        price: money(price.price),
      })),
      showSeats: undefined,
      seatCounts: {
        total: states.length,
        available: states.filter((state) => state === 'available').length,
        held: states.filter((state) => state === 'held').length,
        booked: states.filter((state) => state === 'booked').length,
      },
    };
  }

  private isOverlapViolation(error: unknown): boolean {
    if (prismaErrorCode(error) === '23P01') return true;
    const text = this.errorText(error);
    return (
      text.includes('23P01') ||
      text.includes('shows_no_overlap_per_auditorium')
    );
  }

  private errorText(
    error: unknown,
    seen: Set<object> = new Set<object>(),
  ): string {
    if (typeof error === 'string') return error;
    if (!error || typeof error !== 'object' || seen.has(error)) return '';
    seen.add(error);
    const parts: string[] = [];
    if (error instanceof Error) parts.push(error.message);
    const record = error as Record<string, unknown>;
    for (const key of ['code', 'constraint', 'database_error', 'meta', 'cause']) {
      if (key in record) {
        parts.push(this.errorText(record[key], seen));
        if (typeof record[key] === 'string') parts.push(record[key]);
      }
    }
    return parts.join(' ');
  }
}
