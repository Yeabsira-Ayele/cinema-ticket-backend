import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, SeatState } from '@prisma/client';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { notFound } from '../common/catalog/catalog-errors.js';
import {
  CatalogHttpException,
  money,
  paginated,
  success,
} from '../common/catalog/catalog-response.js';
import {
  parseSort,
  validateDateRange,
} from '../common/catalog/catalog-query.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FileStorageService } from '../files/file-storage.service.js';
import {
  derivePublicSeatState,
  lowestPublicPrice,
} from './public-catalog.rules.js';
import {
  PublicEventListQueryDto,
  PublicPaginationQueryDto,
} from './dto/public-catalog-query.dto.js';
import { CreateReservationDto } from './dto/create-reservation.dto.js';

interface PublicEventRow {
  id: string;
  title: string;
  typeId: string;
  typeName: string;
  durationMinutes: number | null;
  nextShowAt: Date | null;
  posterFileId: string | null;
  defaultPrices: string[] | null;
}

interface PublicShowRow {
  id: string;
  startsAt: Date;
  endsAt: Date;
  auditoriumName: string;
  available: number;
  held: number;
  booked: number;
}

interface PublicSeatMapRow {
  showId: string;
  layout: Prisma.JsonValue;
  asOf: Date;
  seatId: string | null;
  rowLabel: string | null;
  seatNumber: number | null;
  categoryCode: string | null;
  price: Prisma.Decimal | null;
  state: SeatState | null;
  holdExpiresAt: Date | null;
  layoutX: number | null;
  layoutY: number | null;
}

interface BookableShowRow {
  id: string;
  auditoriumId: string;
  status: string;
  eventStatus: string;
  visibility: string;
  auditoriumIsActive: boolean;
  startsAt: Date;
  endsAt: Date;
  isFuture: boolean;
}

interface ClosureRow {
  isClosed: boolean;
}

interface DatabaseTimeRow {
  holdExpiresAt: Date;
}

interface HeldSeatRow {
  id: string;
  seatId: string;
}

interface ReservationPriceRow {
  showSeatId: string;
  seatId: string;
  rowLabel: string;
  seatNumber: number;
  unitPrice: Prisma.Decimal;
  currency: string;
}

@Injectable()
export class PublicCatalogService {
  private readonly cinemaId: string;
  private readonly idempotencyTokenKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    private readonly fileStorage: FileStorageService,
  ) {
    this.cinemaId = config.getOrThrow<string>('DEFAULT_CINEMA_ID');
    const keySource =
      config.get<string>('IDEMPOTENCY_TOKEN_KEY') ??
      config.getOrThrow<string>('JWT_ACCESS_SECRET');
    this.idempotencyTokenKey = createHash('sha256').update(keySource).digest();
  }

  async getCinema() {
    const cinema = await this.prisma.cinema.findFirst({
      where: { id: this.cinemaId, isActive: true },
      select: {
        name: true,
        address: true,
        phone: true,
        email: true,
        timezone: true,
      },
    });
    if (!cinema) notFound('Cinema');
    return success(cinema);
  }

  async getEventTypes() {
    const eventTypes = await this.prisma.eventType.findMany({
      where: { cinemaId: this.cinemaId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return success(eventTypes);
  }

  async listEvents(query: PublicEventListQueryDto) {
    validateDateRange(query.from, query.to);
    const sort = parseSort(
      query.sort,
      ['title', 'nextShowAt'],
      [{ field: 'nextShowAt', direction: 'asc' }],
    );

    const conditions: Prisma.Sql[] = [
      Prisma.sql`e.cinema_id = ${this.cinemaId}::uuid`,
      Prisma.sql`e.status = 'published'`,
      Prisma.sql`e.visibility = 'public'`,
    ];
    if (query.typeId) {
      conditions.push(Prisma.sql`e.event_type_id = ${query.typeId}::uuid`);
    }
    if (query.q) {
      conditions.push(
        Prisma.sql`POSITION(LOWER(${query.q}) IN LOWER(e.title)) > 0`,
      );
    }
    if (query.from || query.to) {
      const showDateConditions: Prisma.Sql[] = [
        Prisma.sql`date_show.event_id = e.id`,
        Prisma.sql`date_show.cinema_id = e.cinema_id`,
        Prisma.sql`date_show.status = 'scheduled'`,
        Prisma.sql`date_show.starts_at > CURRENT_TIMESTAMP`,
      ];
      if (query.from) {
        showDateConditions.push(
          Prisma.sql`date_show.starts_at >= (${query.from}::date::timestamp AT TIME ZONE cinema.timezone)`,
        );
      }
      if (query.to) {
        showDateConditions.push(
          Prisma.sql`date_show.starts_at < ((${query.to}::date + 1)::timestamp AT TIME ZONE cinema.timezone)`,
        );
      }
      conditions.push(
        Prisma.sql`EXISTS (
          SELECT 1 FROM shows date_show
          WHERE ${Prisma.join(showDateConditions, ' AND ')}
        )`,
      );
    }

    const publicEventsCte = Prisma.sql`
      WITH public_events AS (
        SELECT
          e.id,
          e.title,
          event_type.id AS type_id,
          event_type.name AS type_name,
          e.duration_minutes,
          e.poster_file_id,
          next_show.next_show_at,
          default_price.prices AS default_prices
        FROM events e
        JOIN cinemas cinema ON cinema.id = e.cinema_id
        JOIN event_types event_type
          ON event_type.id = e.event_type_id
          AND event_type.cinema_id = e.cinema_id
        LEFT JOIN LATERAL (
          SELECT MIN(s.starts_at) AS next_show_at
          FROM shows s
          WHERE s.event_id = e.id
            AND s.cinema_id = e.cinema_id
            AND s.status = 'scheduled'
            AND s.starts_at > CURRENT_TIMESTAMP
        ) next_show ON TRUE
        LEFT JOIN LATERAL (
          SELECT ARRAY_AGG(price.price::text ORDER BY price.price) AS prices
          FROM event_prices price
          JOIN seat_categories price_category
            ON price_category.id = price.seat_category_id
            AND price_category.cinema_id = e.cinema_id
          WHERE price.event_id = e.id
            AND price.is_active = TRUE
        ) default_price ON TRUE
        WHERE ${Prisma.join(conditions, ' AND ')}
      )
    `;

    const orderTerms = sort.map(({ field, direction }) => {
      const directionSql =
        direction === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
      return field === 'title'
        ? Prisma.sql`title ${directionSql}`
        : Prisma.sql`next_show_at ${directionSql} NULLS LAST`;
    });
    orderTerms.push(Prisma.sql`title ASC`, Prisma.sql`id ASC`);

    const offset = (query.page - 1) * query.pageSize;
    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<PublicEventRow[]>(
        Prisma.sql`${publicEventsCte}
          SELECT
            id,
            title,
            type_id AS "typeId",
            type_name AS "typeName",
            duration_minutes AS "durationMinutes",
            poster_file_id AS "posterFileId",
            next_show_at AS "nextShowAt",
            default_prices AS "defaultPrices"
          FROM public_events
          ORDER BY ${Prisma.join(orderTerms, ', ')}
          LIMIT ${query.pageSize}
          OFFSET ${offset}`,
      ),
      this.prisma.$queryRaw<{ total: number }[]>(
        Prisma.sql`${publicEventsCte} SELECT COUNT(*)::int AS total FROM public_events`,
      ),
    ]);

    return paginated(
      rows.map((event) => ({
        id: event.id,
        title: event.title,
        type: { id: event.typeId, name: event.typeName },
        durationMinutes: event.durationMinutes,
        posterUrl: event.posterFileId
          ? `/api/v1/public/events/${event.id}/poster`
          : null,
        nextShowAt: event.nextShowAt?.toISOString() ?? null,
        fromPrice: lowestPublicPrice(event.defaultPrices ?? []),
      })),
      query.page,
      query.pageSize,
      countRows[0]?.total ?? 0,
    );
  }

  async getEvent(eventId: string) {
    const event = await this.prisma.event.findFirst({
      where: {
        id: eventId,
        cinemaId: this.cinemaId,
        status: 'published',
        visibility: 'public',
        eventType: { cinemaId: this.cinemaId },
      },
      select: {
        id: true,
        title: true,
        description: true,
        durationMinutes: true,
        posterFileId: true,
        eventType: {
          select: { id: true, name: true },
        },
        prices: {
          where: {
            isActive: true,
            seatCategory: { cinemaId: this.cinemaId },
          },
          select: {
            price: true,
            currency: true,
            seatCategory: { select: { id: true, code: true, name: true } },
          },
          orderBy: { seatCategory: { name: 'asc' } },
        },
      },
    });
    if (!event) notFound('Event');

    return success({
      id: event.id,
      title: event.title,
      type: { id: event.eventType.id, name: event.eventType.name },
      description: event.description,
      durationMinutes: event.durationMinutes,
      posterUrl: event.posterFileId
        ? `/api/v1/public/events/${event.id}/poster`
        : null,
      prices: event.prices.map((price) => ({
        seatCategory: price.seatCategory,
        price: money(price.price),
        currency: price.currency,
      })),
    });
  }

  async getEventPoster(eventId: string) {
    const event = await this.prisma.event.findFirst({
      where: {
        id: eventId,
        cinemaId: this.cinemaId,
        status: 'published',
        visibility: 'public',
      },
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

  async listEventShows(eventId: string, query: PublicPaginationQueryDto) {
    const event = await this.prisma.event.findFirst({
      where: {
        id: eventId,
        cinemaId: this.cinemaId,
        status: 'published',
        visibility: 'public',
        eventType: { cinemaId: this.cinemaId },
      },
      select: { id: true },
    });
    if (!event) notFound('Event');

    const where = {
      eventId: event.id,
      cinemaId: this.cinemaId,
      status: 'scheduled' as const,
      startsAt: { gt: new Date() },
      auditorium: { cinemaId: this.cinemaId },
    };
    const [shows, total] = await Promise.all([
      this.prisma.show.findMany({
        where,
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          auditorium: { select: { id: true, name: true } },
        },
        orderBy: { startsAt: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.show.count({ where }),
    ]);

    return paginated(
      shows.map((show) => ({
        id: show.id,
        startsAt: show.startsAt.toISOString(),
        endsAt: show.endsAt.toISOString(),
        auditorium: show.auditorium,
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  async getShow(showId: string) {
    const rows = await this.prisma.$queryRaw<PublicShowRow[]>(Prisma.sql`
      SELECT
        s.id,
        s.starts_at AS "startsAt",
        s.ends_at AS "endsAt",
        a.name AS "auditoriumName",
        COUNT(ss.id) FILTER (
          WHERE (
            ss.state = 'available'
            OR (ss.state = 'held'
              AND ss.hold_expires_at IS NOT NULL
              AND ss.hold_expires_at <= CURRENT_TIMESTAMP)
          )
        )::int AS available,
        COUNT(ss.id) FILTER (
          WHERE ss.state = 'held'
            AND (ss.hold_expires_at IS NULL
              OR ss.hold_expires_at > CURRENT_TIMESTAMP)
        )::int AS held,
        COUNT(ss.id) FILTER (
          WHERE ss.state = 'booked'
        )::int AS booked
      FROM shows s
      JOIN events e ON e.id = s.event_id AND e.cinema_id = s.cinema_id
      JOIN auditoriums a
        ON a.id = s.auditorium_id AND a.cinema_id = s.cinema_id
      LEFT JOIN show_seats ss ON ss.show_id = s.id
      WHERE s.id = ${showId}::uuid
        AND s.cinema_id = ${this.cinemaId}::uuid
        AND e.status = 'published'
        AND e.visibility = 'public'
      GROUP BY s.id, a.id
    `);
    const show = rows[0];
    if (!show) notFound('Show');

    const prices = await this.prisma.showPrice.findMany({
      where: {
        showId: show.id,
        isActive: true,
        seatCategory: { cinemaId: this.cinemaId },
      },
      select: {
        price: true,
        currency: true,
        seatCategory: { select: { id: true, code: true, name: true } },
      },
      orderBy: { seatCategory: { name: 'asc' } },
    });

    return success({
      id: show.id,
      startsAt: show.startsAt.toISOString(),
      endsAt: show.endsAt.toISOString(),
      auditorium: { name: show.auditoriumName },
      prices: prices.map((price) => ({
        seatCategory: price.seatCategory,
        price: money(price.price),
        currency: price.currency,
      })),
      availability: {
        available: show.available,
        held: show.held,
        booked: show.booked,
      },
    });
  }

  async getShowSeats(showId: string) {
    const rows = await this.prisma.$queryRaw<PublicSeatMapRow[]>(Prisma.sql`
      SELECT
        s.id AS "showId",
        a.layout,
        statement_timestamp() AS "asOf",
        ss.seat_id AS "seatId",
        ss.row_label AS "rowLabel",
        ss.seat_number AS "seatNumber",
        category.code AS "categoryCode",
        sp.price,
        ss.state,
        ss.hold_expires_at AS "holdExpiresAt",
        ss.layout_x AS "layoutX",
        ss.layout_y AS "layoutY"
      FROM shows s
      JOIN events e ON e.id = s.event_id AND e.cinema_id = s.cinema_id
      JOIN auditoriums a
        ON a.id = s.auditorium_id AND a.cinema_id = s.cinema_id
      LEFT JOIN show_seats ss ON ss.show_id = s.id
      LEFT JOIN seat_categories category
        ON category.id = ss.seat_category_id
        AND category.cinema_id = s.cinema_id
      LEFT JOIN show_prices sp
        ON sp.show_id = s.id
        AND sp.seat_category_id = ss.seat_category_id
        AND sp.is_active = TRUE
      WHERE s.id = ${showId}::uuid
        AND s.cinema_id = ${this.cinemaId}::uuid
        AND s.status = 'scheduled'
        AND s.starts_at > CURRENT_TIMESTAMP
        AND e.status = 'published'
        AND e.visibility = 'public'
      ORDER BY ss.row_label ASC, ss.seat_number ASC
    `);
    const first = rows[0];
    if (!first) notFound('Show');
    const asOf = first.asOf;

    return success({
      showId: first.showId,
      currency: 'ETB',
      layout: first.layout,
      seats: rows.flatMap((row) => {
        if (
          !row.seatId ||
          row.rowLabel === null ||
          row.seatNumber === null ||
          row.categoryCode === null ||
          row.state === null
        ) {
          return [];
        }
        return [
          {
            seatId: row.seatId,
            rowLabel: row.rowLabel,
            seatNumber: row.seatNumber,
            categoryCode: row.categoryCode,
            price: row.price ? money(row.price) : null,
            state: derivePublicSeatState(row.state, row.holdExpiresAt, asOf),
            layoutX: row.layoutX,
            layoutY: row.layoutY,
          },
        ];
      }),
      asOf: asOf.toISOString(),
    });
  }

  async createReservation(
    showId: string,
    body: CreateReservationDto,
    acceptLanguage?: string,
    idempotencyKey?: string,
  ) {
    if (
      !idempotencyKey ||
      !/^[A-Za-z0-9_-]{16,64}$/.test(idempotencyKey)
    ) {
      throw new CatalogHttpException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Idempotency-Key is required and must contain 16-64 URL-safe characters.',
      );
    }
    const seatIds = body.seatIds.map((seatId) => seatId.toLowerCase());
    const language = this.resolveReservationLanguage(
      body.language,
      acceptLanguage,
    );
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          showId,
          seatIds: [...seatIds].sort(),
          contact: {
            fullName: body.contact.fullName.trim(),
            email: body.contact.email.trim().toLowerCase(),
            phone: body.contact.phone.trim(),
          },
          language,
        }),
      )
      .digest('hex');
    const reservationId = randomUUID();
    const reservationToken = `rt_${randomBytes(32).toString('hex')}`;
    const reservationTokenHash = createHash('sha256')
      .update(reservationToken)
      .digest('hex');
    const publicReference = this.createPublicReference();

    return this.prisma.$transaction(async (tx) => {
      const scope = `hold:${this.cinemaId}`;
      const existing = await tx.idempotencyKey.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });
      if (
        existing &&
        existing.expiresAt > new Date() &&
        existing.requestHash !== requestHash
      ) {
        throw new CatalogHttpException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'IDEMPOTENCY_KEY_REUSED',
          'The Idempotency-Key was already used with a different request body.',
        );
      }
      if (
        existing &&
        existing.status === 'in_progress' &&
        existing.expiresAt > new Date()
      ) {
        throw new CatalogHttpException(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_IN_PROGRESS',
          'The original reservation request is still in progress.',
        );
      }
      if (
        existing &&
        existing.status === 'completed' &&
        existing.expiresAt > new Date() &&
        existing.requestHash === requestHash &&
        existing.response &&
        existing.reservationTokenCiphertext
      ) {
        const replayed = existing.response as unknown as ReturnType<typeof success>;
        const reservationToken = this.decryptReservationToken(
          existing.reservationTokenCiphertext,
        );
        return {
          replay: true,
          body: success({
            reservation: (
              replayed as { data: { reservation: Record<string, unknown> } }
            ).data.reservation,
            reservationToken,
          }),
        };
      }
      if (existing) {
        await tx.idempotencyKey.delete({
          where: { id: existing.id },
        });
      }

      let idempotencyRecordId: string;
      try {
        const created = await tx.idempotencyKey.create({
          data: {
            scope,
            key: idempotencyKey,
            requestHash,
            status: 'in_progress',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
          select: { id: true },
        });
        idempotencyRecordId = created.id;
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          throw new CatalogHttpException(
            HttpStatus.CONFLICT,
            'IDEMPOTENCY_IN_PROGRESS',
            'The original reservation request is still in progress.',
          );
        }
        throw error;
      }
      const shows = await tx.$queryRaw<BookableShowRow[]>(Prisma.sql`
        SELECT
          s.id,
          s.auditorium_id AS "auditoriumId",
          s.status::text AS status,
          e.status::text AS "eventStatus",
          e.visibility::text AS visibility,
          a.is_active AS "auditoriumIsActive",
          s.starts_at AS "startsAt",
          s.ends_at AS "endsAt",
          s.starts_at > CURRENT_TIMESTAMP AS "isFuture"
        FROM shows s
        JOIN events e ON e.id = s.event_id AND e.cinema_id = s.cinema_id
        JOIN auditoriums a
          ON a.id = s.auditorium_id AND a.cinema_id = s.cinema_id
        WHERE s.id = ${showId}::uuid
          AND s.cinema_id = ${this.cinemaId}::uuid
        FOR UPDATE OF s
      `);
      const show = shows[0];
      if (!show) notFound('Show');

      const closures = await tx.$queryRaw<ClosureRow[]>(Prisma.sql`
        SELECT EXISTS (
          SELECT 1
          FROM auditorium_closures closure
          WHERE closure.auditorium_id = ${show.auditoriumId}::uuid
            AND closure.starts_at < ${show.endsAt}
            AND COALESCE(closure.ended_early_at, closure.ends_at) > ${show.startsAt}
        ) AS "isClosed"
      `);
      if (
        show.status !== 'scheduled' ||
        !show.isFuture ||
        show.eventStatus !== 'published' ||
        show.visibility !== 'public' ||
        !show.auditoriumIsActive ||
        closures[0]?.isClosed
      ) {
        throw new CatalogHttpException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'SHOW_NOT_BOOKABLE',
          'This show is not available for reservations.',
        );
      }

      const databaseTimes = await tx.$queryRaw<DatabaseTimeRow[]>(Prisma.sql`
        SELECT now() + interval '10 minutes' AS "holdExpiresAt"
      `);
      const holdExpiresAt = databaseTimes[0]!.holdExpiresAt;
      const reservation = await tx.reservation.create({
        data: {
          id: reservationId,
          cinemaId: this.cinemaId,
          showId,
          publicReference,
          source: 'online',
          contactName: body.contact.fullName.trim(),
          contactEmail: body.contact.email.trim().toLowerCase(),
          contactPhone: body.contact.phone.trim(),
          language,
          reservationTokenHash,
          reservationTokenExpiresAt: holdExpiresAt,
        },
        select: {
          id: true,
          publicReference: true,
          status: true,
          createdAt: true,
        },
      });

      const heldSeats = await tx.$queryRaw<HeldSeatRow[]>(Prisma.sql`
        UPDATE show_seats
        SET
          state = 'held',
          reservation_id = ${reservationId}::uuid,
          hold_expires_at = now() + interval '10 minutes',
          updated_at = now()
        WHERE show_id = ${showId}::uuid
          AND seat_id IN (${Prisma.join(
            seatIds.map((seatId) => Prisma.sql`${seatId}::uuid`),
          )})
          AND (
            state = 'available'
            OR (
              state = 'held'
              AND hold_expires_at IS NOT NULL
              AND hold_expires_at < now()
            )
          )
        RETURNING id, seat_id AS "seatId"
      `);
      const heldSeatIds = new Set(heldSeats.map(({ seatId }) => seatId));
      if (heldSeats.length !== seatIds.length) {
        const unavailableSeatIds = seatIds.filter(
          (seatId) => !heldSeatIds.has(seatId),
        );
        throw new CatalogHttpException(
          HttpStatus.CONFLICT,
          'SEAT_UNAVAILABLE',
          'One or more selected seats are unavailable.',
          { seatIds: unavailableSeatIds },
        );
      }

      const heldSeatRecordIds = heldSeats.map(({ id }) => id);
      const prices = await tx.$queryRaw<ReservationPriceRow[]>(Prisma.sql`
        SELECT
          show_seat.id AS "showSeatId",
          show_seat.seat_id AS "seatId",
          show_seat.row_label AS "rowLabel",
          show_seat.seat_number AS "seatNumber",
          show_price.price AS "unitPrice",
          show_price.currency
        FROM show_seats show_seat
        JOIN show_prices show_price
          ON show_price.show_id = show_seat.show_id
          AND show_price.seat_category_id = show_seat.seat_category_id
          AND show_price.is_active = TRUE
        WHERE show_seat.id IN (${Prisma.join(
          heldSeatRecordIds.map((id) => Prisma.sql`${id}::uuid`),
        )})
          AND show_seat.reservation_id = ${reservationId}::uuid
        ORDER BY show_seat.row_label ASC, show_seat.seat_number ASC
      `);
      if (
        prices.length !== heldSeats.length ||
        new Set(prices.map(({ currency }) => currency.trim())).size !== 1
      ) {
        throw new CatalogHttpException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'SHOW_NOT_BOOKABLE',
          'The show is missing valid prices for one or more selected seats.',
        );
      }

      await tx.reservationItem.createMany({
        data: prices.map((price) => ({
          id: randomUUID(),
          reservationId,
          showSeatId: price.showSeatId,
          unitPrice: price.unitPrice,
        })),
      });

      const totalAmount = prices.reduce(
        (total, price) => total.plus(price.unitPrice),
        new Prisma.Decimal(0),
      );
      const reservationView = {
        id: reservation.id,
        publicReference: reservation.publicReference,
        status: reservation.status,
        source: 'online',
        showId,
        items: prices.map((price) => ({
          seatId: price.seatId,
          rowLabel: price.rowLabel,
          seatNumber: price.seatNumber,
          unitPrice: money(price.unitPrice),
        })),
        totalAmount: money(totalAmount),
        currency: prices[0]!.currency.trim(),
        holdExpiresAt: holdExpiresAt.toISOString(),
        createdAt: reservation.createdAt.toISOString(),
      };
      const responseBody = success({ reservation: reservationView });
      await tx.idempotencyKey.update({
        where: { id: idempotencyRecordId },
        data: {
          status: 'completed',
          response: responseBody as unknown as Prisma.InputJsonValue,
          reservationId: reservation.id,
          reservationTokenCiphertext:
            this.encryptReservationToken(reservationToken),
        },
      });
      return {
        replay: false,
        body: success({ reservation: reservationView, reservationToken }),
      };
    }, {
      maxWait: 10_000,
      timeout: 30_000,
    });
  }

  async getReservation(reservationId: string, reservationToken?: string) {
    if (
      !reservationToken ||
      !/^rt_[a-f0-9]{64}$/.test(reservationToken)
    ) {
      notFound('Reservation');
    }
    const reservationTokenHash = createHash('sha256')
      .update(reservationToken)
      .digest('hex');
    const reservation = await this.prisma.reservation.findFirst({
      where: {
        id: reservationId,
        cinemaId: this.cinemaId,
        reservationTokenHash,
        reservationTokenExpiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        publicReference: true,
        status: true,
        showId: true,
        reservationTokenExpiresAt: true,
        evidenceSubmittedAt: true,
        decisionDeadlineAt: true,
        items: {
          select: {
            unitPrice: true,
            showSeat: {
              select: {
                seatCategoryId: true,
              },
            },
          },
        },
      },
    });
    if (!reservation) notFound('Reservation');

    const categoryIds = [
      ...new Set(reservation.items.map((item) => item.showSeat.seatCategoryId)),
    ];
    const showPrices = await this.prisma.showPrice.findMany({
      where: {
        showId: reservation.showId,
        isActive: true,
        seatCategoryId: { in: categoryIds },
      },
      select: { currency: true },
      take: 1,
    });
    const totalAmount = reservation.items.reduce(
      (total, item) => total.plus(item.unitPrice),
      new Prisma.Decimal(0),
    );
    const times = await this.prisma.$queryRaw<DatabaseTimeRow[]>(Prisma.sql`
      SELECT now() AS "holdExpiresAt"
    `);
    return success({
      id: reservation.id,
      publicReference: reservation.publicReference,
      status: reservation.status,
      showId: reservation.showId,
      seatCount: reservation.items.length,
      totalAmount: money(totalAmount),
      currency: showPrices[0]?.currency.trim() ?? 'ETB',
      holdExpiresAt: reservation.reservationTokenExpiresAt.toISOString(),
      evidenceSubmittedAt: reservation.evidenceSubmittedAt?.toISOString() ?? null,
      decisionDeadlineAt: reservation.decisionDeadlineAt?.toISOString() ?? null,
      serverTime: times[0]!.holdExpiresAt.toISOString(),
    });
  }

  private encryptReservationToken(reservationToken: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.idempotencyTokenKey, iv);
    const ciphertext = Buffer.concat([
      cipher.update(reservationToken, 'utf8'),
      cipher.final(),
    ]);
    return [
      iv.toString('base64'),
      ciphertext.toString('base64'),
      cipher.getAuthTag().toString('base64'),
    ].join('.');
  }

  private decryptReservationToken(ciphertext: string): string {
    const [ivText, encryptedText, tagText, ...extra] = ciphertext.split('.');
    if (!ivText || !encryptedText || !tagText || extra.length) {
      throw new Error('Invalid encrypted reservation token.');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.idempotencyTokenKey,
      Buffer.from(ivText, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagText, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedText, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  private createPublicReference(): string {
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const bytes = randomBytes(8);
    const suffix = Array.from(bytes, (byte) => alphabet[byte & 31]).join('');
    return `CTB-${suffix}`;
  }

  private resolveReservationLanguage(
    language: CreateReservationDto['language'],
    acceptLanguage: string | undefined,
  ): 'en' | 'am' | 'om' {
    if (language) return language;

    const supportedLanguages = ['en', 'am', 'om'] as const;
    for (const preference of acceptLanguage?.split(',') ?? []) {
      const baseLanguage = preference
        .split(';')[0]
        ?.trim()
        .toLowerCase()
        .split('-')[0];
      const supportedLanguage = supportedLanguages.find(
        (candidate) => candidate === baseLanguage,
      );
      if (supportedLanguage) return supportedLanguage;
    }
    return 'en';
  }
}

