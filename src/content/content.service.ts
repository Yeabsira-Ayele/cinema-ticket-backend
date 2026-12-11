import { Injectable, Logger } from '@nestjs/common';
import {
  EventStatus,
  EventVisibility,
  FinancialModel,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { FileStorageService } from '../files/file-storage.service.js';
import {
  type UploadedPosterFile,
  validatePosterUpload,
} from '../files/poster-upload.js';
import {
  conflict,
  notFound,
  validationError,
  businessRuleError,
} from '../common/catalog/catalog-errors.js';
import {
  parseFilterList,
  parseSort,
  validateDateRange,
  type SortTerm,
} from '../common/catalog/catalog-query.js';
import { money } from '../common/catalog/catalog-response.js';
import type {
  CreateEventDto,
  EventListQueryDto,
  PriceInputDto,
  UpdateEventDto,
} from './dto/event.dto.js';
import type {
  CreateEventTypeDto,
  EventTypeListQueryDto,
  UpdateEventTypeDto,
} from './dto/event-type.dto.js';

const eventInclude = {
  eventType: { select: { id: true, name: true } },
  defaultAuditorium: { select: { id: true, name: true } },
  prices: {
    where: { isActive: true },
    include: { seatCategory: { select: { id: true, code: true, name: true } } },
    orderBy: { seatCategory: { code: 'asc' } },
  },
} satisfies Prisma.EventInclude;

type EventDetail = Prisma.EventGetPayload<{ include: typeof eventInclude }>;

@Injectable()
export class ContentService {
  private readonly logger = new Logger(ContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fileStorage: FileStorageService,
  ) {}

  async listEventTypes(cinemaId: string, query: EventTypeListQueryDto) {
    const sort = parseSort(query.sort, ['name', 'createdAt'], [
      { field: 'name', direction: 'asc' },
    ]);
    const where: Prisma.EventTypeWhereInput = {
      cinemaId,
      isActive:
        query.isActive === undefined ? undefined : query.isActive === 'true',
      name: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.eventType.findMany({
        where,
        orderBy: this.sortObject(sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.eventType.count({ where }),
    ]);
    return { items: items.map((item) => this.serializeEventType(item)), total };
  }

  async createEventType(cinemaId: string, dto: CreateEventTypeDto) {
    const name = dto.name.trim();
    if (!name) validationError('Name cannot be empty.');
    try {
      const eventType = await this.prisma.eventType.create({
        data: { cinemaId, name },
      });
      return this.serializeEventType(eventType);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('An event type with this name already exists in this cinema.');
      }
      throw error;
    }
  }

  async updateEventType(
    cinemaId: string,
    id: string,
    dto: UpdateEventTypeDto,
  ) {
    if (Object.keys(dto).length === 0) validationError('No changes were provided.');
    const existing = await this.prisma.eventType.findFirst({
      where: { id, cinemaId },
    });
    if (!existing) notFound('Event type');
    if (dto.name !== undefined && !dto.name.trim()) {
      validationError('Name cannot be empty.');
    }

    try {
      const eventType = await this.prisma.eventType.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      return this.serializeEventType(eventType);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('An event type with this name already exists in this cinema.');
      }
      throw error;
    }
  }

  async listEvents(cinemaId: string, query: EventListQueryDto) {
    const status = parseFilterList(
      query.status,
      Object.values(EventStatus),
      'status',
    ) as EventStatus[] | undefined;
    const visibility = parseFilterList(
      query.visibility,
      ['public', 'invitation_only'],
      'visibility',
    ) as ('public' | 'invitation_only')[] | undefined;
    validateDateRange(query.from, query.to);
    const sort = parseSort(query.sort, ['title', 'createdAt', 'nextShowAt'], [
      { field: 'createdAt', direction: 'desc' },
    ]);
    const where: Prisma.EventWhereInput = {
      cinemaId,
      status: status ? { in: status } : undefined,
      visibility: visibility ? { in: visibility } : undefined,
      eventTypeId: query.typeId,
      OR: query.q
        ? [
            { title: { contains: query.q, mode: 'insensitive' } },
            { description: { contains: query.q, mode: 'insensitive' } },
          ]
        : undefined,
      ...(query.from || query.to
        ? {
            AND: [
              query.to ? { runsFrom: { lte: new Date(query.to) } } : {},
              query.from ? { runsTo: { gte: new Date(query.from) } } : {},
            ],
          }
        : {}),
    };
    const total = await this.prisma.event.count({ where });
    const nextShowSort = sort.find(({ field }) => field === 'nextShowAt');
    let items: EventDetail[];
    if (nextShowSort) {
      const ids = await this.eventIdsByNextShow(
        cinemaId,
        query,
        status,
        visibility,
        sort,
      );
      const fetched = ids.length
        ? await this.prisma.event.findMany({
            where: { cinemaId, id: { in: ids } },
            include: eventInclude,
          })
        : [];
      const byId = new Map(fetched.map((event) => [event.id, event]));
      items = ids.flatMap((id) => {
        const event = byId.get(id);
        return event ? [event] : [];
      });
    } else {
      items = await this.prisma.event.findMany({
        where,
        include: eventInclude,
        orderBy: this.eventOrderBy(sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      });
    }
    return { items: items.map((item) => this.serializeEvent(item)), total };
  }

  async getEvent(cinemaId: string, id: string) {
    const event = await this.prisma.event.findFirst({
      where: { id, cinemaId },
      include: eventInclude,
    });
    if (!event) notFound('Event');
    return this.serializeEvent(event);
  }

  async createEvent(
    cinemaId: string,
    adminId: string,
    dto: CreateEventDto,
  ) {
    if (!dto.title.trim()) validationError('Title cannot be empty.');
    this.validateRunDates(dto.runsFrom, dto.runsTo);
    await this.assertEventType(cinemaId, dto.eventTypeId);
    if (dto.defaultAuditoriumId) {
      await this.assertAuditorium(cinemaId, dto.defaultAuditoriumId);
    }
    if (dto.prices) await this.assertPriceCategories(cinemaId, dto.prices);

    const id = await this.prisma.$transaction(async (tx) => {
      const event = await tx.event.create({
        data: {
          cinemaId,
          eventTypeId: dto.eventTypeId,
          title: dto.title.trim(),
          description: dto.description,
          durationMinutes: dto.durationMinutes,
          runsFrom: this.toDate(dto.runsFrom),
          runsTo: this.toDate(dto.runsTo),
          visibility: dto.visibility as EventVisibility | undefined,
          financialModel: dto.financialModel as FinancialModel | undefined,
          defaultAuditoriumId: dto.defaultAuditoriumId,
          setupBufferMinutes: dto.setupBufferMinutes,
          cleanupBufferMinutes: dto.cleanupBufferMinutes,
          createdBy: adminId,
        },
        select: { id: true },
      });
      if (dto.prices?.length) {
        await this.replacePricesInTransaction(tx, event.id, dto.prices);
      }
      return event.id;
    });
    return this.getEvent(cinemaId, id);
  }

  async updateEvent(
    cinemaId: string,
    id: string,
    dto: UpdateEventDto,
  ) {
    if (Object.keys(dto).length === 0) validationError('No changes were provided.');
    const existing = await this.prisma.event.findFirst({
      where: { id, cinemaId },
    });
    if (!existing) notFound('Event');
    if (dto.title !== undefined && !dto.title.trim()) {
      validationError('Title cannot be empty.');
    }

    const runsFrom =
      dto.runsFrom === undefined ? existing.runsFrom : this.toDate(dto.runsFrom);
    const runsTo =
      dto.runsTo === undefined ? existing.runsTo : this.toDate(dto.runsTo);
    if (runsFrom && runsTo && runsTo < runsFrom) {
      validationError('runsTo must not be before runsFrom.', [
        { field: 'runsTo', issue: 'must_be_on_or_after_runsFrom' },
      ]);
    }
    if (dto.eventTypeId) await this.assertEventType(cinemaId, dto.eventTypeId);
    if (dto.defaultAuditoriumId) {
      await this.assertAuditorium(cinemaId, dto.defaultAuditoriumId);
    }

    try {
      await this.prisma.event.update({
        where: { id },
        data: {
          ...(dto.eventTypeId !== undefined
            ? { eventType: { connect: { id: dto.eventTypeId } } }
            : {}),
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.durationMinutes !== undefined
            ? { durationMinutes: dto.durationMinutes }
            : {}),
          ...(dto.runsFrom !== undefined ? { runsFrom } : {}),
          ...(dto.runsTo !== undefined ? { runsTo } : {}),
          ...(dto.visibility !== undefined
            ? { visibility: dto.visibility as EventVisibility }
            : {}),
          ...(dto.financialModel !== undefined
            ? { financialModel: dto.financialModel as FinancialModel }
            : {}),
          ...(dto.defaultAuditoriumId !== undefined
            ? dto.defaultAuditoriumId === null
              ? { defaultAuditorium: { disconnect: true } }
              : { defaultAuditorium: { connect: { id: dto.defaultAuditoriumId } } }
            : {}),
          ...(dto.setupBufferMinutes !== undefined
            ? { setupBufferMinutes: dto.setupBufferMinutes }
            : {}),
          ...(dto.cleanupBufferMinutes !== undefined
            ? { cleanupBufferMinutes: dto.cleanupBufferMinutes }
            : {}),
        },
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        conflict('The event update conflicts with an existing record.');
      }
      throw error;
    }
    return this.getEvent(cinemaId, id);
  }

  async replaceEventPrices(
    cinemaId: string,
    eventId: string,
    prices: PriceInputDto[],
  ) {
    await this.getEvent(cinemaId, eventId);
    await this.assertPriceCategories(cinemaId, prices);
    await this.prisma.$transaction((tx) =>
      this.replacePricesInTransaction(tx, eventId, prices),
    );
    return this.getEvent(cinemaId, eventId);
  }

  async publishEvent(cinemaId: string, id: string) {
    const event = await this.prisma.event.findFirst({
      where: { id, cinemaId },
      include: { prices: { where: { isActive: true }, select: { id: true } } },
    });
    if (!event) notFound('Event');
    if (
      !event.title.trim() ||
      !event.eventTypeId ||
      !event.durationMinutes ||
      event.durationMinutes <= 0 ||
      event.prices.length === 0
    ) {
      const details: { field: string; issue: string }[] = [];
      if (!event.title.trim()) details.push({ field: 'title', issue: 'required' });
      if (!event.eventTypeId) {
        details.push({ field: 'eventTypeId', issue: 'required' });
      }
      if (!event.durationMinutes || event.durationMinutes <= 0) {
        details.push({ field: 'durationMinutes', issue: 'required' });
      }
      if (event.prices.length === 0) {
        details.push({ field: 'prices', issue: 'at_least_one_required' });
      }
      businessRuleError(
        'Publishing requires a title, event type, positive duration, and at least one price.',
        details,
      );
    }
    if (event.status !== EventStatus.draft && event.status !== EventStatus.unpublished) {
      businessRuleError('Only draft or unpublished events can be published.');
    }
    await this.prisma.event.update({
      where: { id },
      data: {
        status: EventStatus.published,
        visibility: EventVisibility.public,
      },
    });
    return this.getEvent(cinemaId, id);
  }

  async unpublishEvent(cinemaId: string, id: string) {
    const event = await this.prisma.event.findFirst({
      where: { id, cinemaId },
      select: { id: true, status: true },
    });
    if (!event) notFound('Event');
    if (event.status !== EventStatus.published) {
      businessRuleError('Only published events can be unpublished.');
    }
    await this.prisma.event.update({
      where: { id },
      data: { status: EventStatus.unpublished },
    });
    return this.getEvent(cinemaId, id);
  }

  async uploadPoster(
    cinemaId: string,
    adminId: string,
    eventId: string,
    file?: UploadedPosterFile,
  ) {
    const poster = validatePosterUpload(file);
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, cinemaId },
      select: { id: true },
    });
    if (!event) notFound('Event');

    const storageKey = `posters/${cinemaId}/${randomUUID()}`;
    await this.fileStorage.put(storageKey, poster.bytes, poster.mimeType);
    try {
      const fileObject = await this.prisma.$transaction(async (tx) => {
        const createdFile = await tx.fileObject.create({
          data: {
            cinemaId,
            category: 'poster',
            storageKey,
            originalName: poster.originalName,
            mimeType: poster.mimeType,
            sizeBytes: BigInt(poster.bytes.length),
            checksumSha256: poster.checksumSha256,
            scanStatus: 'skipped',
            uploadedByUserId: adminId,
          },
          select: { id: true },
        });
        await tx.event.update({
          where: { id: eventId },
          data: { posterFileId: createdFile.id },
        });
        return createdFile;
      });

      return {
        id: fileObject.id,
        mimeType: poster.mimeType,
        sizeBytes: poster.bytes.length,
        checksumSha256: poster.checksumSha256,
        posterUrl: `/api/v1/admin/events/${eventId}/poster`,
      };
    } catch (error) {
      try {
        await this.fileStorage.delete(storageKey);
      } catch (cleanupError) {
        this.logger.error(
          'Could not remove an orphaned poster object after a database failure.',
          cleanupError instanceof Error ? cleanupError.stack : undefined,
        );
      }
      throw error;
    }
  }

  async getAdminPoster(cinemaId: string, eventId: string) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, cinemaId },
      select: {
        posterFile: {
          select: {
            category: true,
            storageKey: true,
            mimeType: true,
            scanStatus: true,
          },
        },
      },
    });
    const file = event?.posterFile;
    if (
      !file ||
      file.category !== 'poster' ||
      !['clean', 'skipped'].includes(file.scanStatus)
    ) {
      notFound('Event poster');
    }
    return {
      bytes: await this.fileStorage.get(file.storageKey),
      mimeType: file.mimeType,
    };
  }

  private async replacePricesInTransaction(
    tx: Prisma.TransactionClient,
    eventId: string,
    prices: PriceInputDto[],
  ) {
    await tx.eventPrice.updateMany({
      where: { eventId, isActive: true },
      data: { isActive: false },
    });
    for (const price of prices) {
      await tx.eventPrice.upsert({
        where: {
          eventId_seatCategoryId: {
            eventId,
            seatCategoryId: price.seatCategoryId,
          },
        },
        update: { price: price.price, currency: 'ETB', isActive: true },
        create: {
          eventId,
          seatCategoryId: price.seatCategoryId,
          price: price.price,
          currency: 'ETB',
        },
      });
    }
  }

  private async assertEventType(cinemaId: string, eventTypeId: string) {
    const type = await this.prisma.eventType.findFirst({
      where: { id: eventTypeId, cinemaId, isActive: true },
      select: { id: true },
    });
    if (!type) notFound('Event type');
  }

  private async assertAuditorium(cinemaId: string, auditoriumId: string) {
    const auditorium = await this.prisma.auditorium.findFirst({
      where: { id: auditoriumId, cinemaId, isActive: true },
      select: { id: true },
    });
    if (!auditorium) notFound('Auditorium');
  }

  private async assertPriceCategories(
    cinemaId: string,
    prices: PriceInputDto[],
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

  private validateRunDates(from?: string | null, to?: string | null) {
    if (from && to && new Date(to).getTime() < new Date(from).getTime()) {
      validationError('runsTo must not be before runsFrom.', [
        { field: 'runsTo', issue: 'must_be_on_or_after_runsFrom' },
      ]);
    }
  }

  private toDate(value?: string | null): Date | null | undefined {
    return value == null ? value : new Date(value);
  }

  private serializeEvent(event: EventDetail) {
    const {
      cinemaId: _cinemaId,
      posterFileId,
      ...data
    } = event;
    return {
      ...data,
      posterUrl: posterFileId
        ? `/api/v1/admin/events/${data.id}/poster`
        : null,
      prices: data.prices.map((price) => ({
        ...price,
        price: money(price.price),
      })),
    };
  }

  private serializeEventType<
    T extends { cinemaId: string },
  >(eventType: T): Omit<T, 'cinemaId'> {
    const { cinemaId: _cinemaId, ...data } = eventType;
    return data;
  }

  private sortObject(terms: SortTerm[]): Prisma.EventTypeOrderByWithRelationInput[] {
    return terms.map(({ field, direction }) =>
      field === 'createdAt' ? { createdAt: direction } : { name: direction },
    );
  }

  private eventOrderBy(
    terms: SortTerm[],
  ): Prisma.EventOrderByWithRelationInput[] {
    const orderBy: Prisma.EventOrderByWithRelationInput[] = [];
    for (const { field, direction } of terms) {
      if (field === 'title') orderBy.push({ title: direction });
      if (field === 'createdAt') orderBy.push({ createdAt: direction });
    }
    return orderBy;
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error !== null &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'P2002'
    );
  }

  private async eventIdsByNextShow(
    cinemaId: string,
    query: EventListQueryDto,
    statuses: EventStatus[] | undefined,
    visibility: ('public' | 'invitation_only')[] | undefined,
    sort: SortTerm[],
  ): Promise<string[]> {
    const filters: Prisma.Sql[] = [Prisma.sql`e.cinema_id = ${cinemaId}`];
    if (statuses?.length) {
      filters.push(Prisma.sql`e.status IN (${Prisma.join(statuses)})`);
    }
    if (visibility?.length) {
      filters.push(Prisma.sql`e.visibility IN (${Prisma.join(visibility)})`);
    }
    if (query.typeId) {
      filters.push(Prisma.sql`e.event_type_id = ${query.typeId}::uuid`);
    }
    if (query.q) {
      const pattern = `%${query.q}%`;
      filters.push(
        Prisma.sql`(e.title ILIKE ${pattern} OR e.description ILIKE ${pattern})`,
      );
    }
    if (query.to) {
      filters.push(Prisma.sql`e.runs_from <= ${query.to}::date`);
    }
    if (query.from) {
      filters.push(Prisma.sql`e.runs_to >= ${query.from}::date`);
    }

    const order = sort.map(({ field, direction }) => {
      const directionSql =
        direction === 'asc' ? Prisma.raw('ASC') : Prisma.raw('DESC');
      if (field === 'nextShowAt') {
        return Prisma.sql`MIN(s.starts_at) ${directionSql} NULLS LAST`;
      }
      const column =
        field === 'title' ? Prisma.raw('e.title') : Prisma.raw('e.created_at');
      return Prisma.sql`${column} ${directionSql}`;
    });
    order.push(Prisma.sql`e.id ASC`);
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT e.id
      FROM events e
      LEFT JOIN shows s
        ON s.event_id = e.id
        AND s.status = 'scheduled'
      WHERE ${Prisma.join(filters, ' AND ')}
      GROUP BY e.id
      ORDER BY ${Prisma.join(order)}
      LIMIT ${query.pageSize}
      OFFSET ${(query.page - 1) * query.pageSize}
    `);
    return rows.map(({ id }) => id);
  }
}
