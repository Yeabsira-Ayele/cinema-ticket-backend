import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AdminRole,
  EventStatus,
  EventVisibility,
  Prisma,
  ReservationStatus,
  SeatState,
  ShowStatus,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { ReservationHoldCleanupService } from '../../src/public-catalog/reservation-hold-cleanup.service.js';

describe('Public catalog (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let eventTypeId: string;
  let seatCategoryId: string;
  let vipCategoryId: string;
  let adminId: string;
  let auditoriumId: string;
  let publicEventId: string;
  let draftEventId: string;
  let unpublishedEventId: string;
  let invitationEventId: string;
  let inactiveEventTypeId: string;
  let publicShowId: string;
  let pastShowId: string;
  let cancelledShowId: string;
  let draftShowId: string;
  let unpublishedShowId: string;
  let privateShowId: string;
  let sortEventIds: string[];
  let sortShowDates: Date[];
  let seatIds: string[];
  let eventIds: string[] = [];
  let showIds: string[] = [];
  let reservationIds: string[] = [];

  const cinemaId = '00000000-0000-4000-8000-000000000001';
  const suffix = randomUUID();
  const names = {
    public: `Public fixture ${suffix}`,
    draft: `Draft fixture ${suffix}`,
    unpublished: `Unpublished fixture ${suffix}`,
    invitation: `Invitation fixture ${suffix}`,
    sortPrefix: `Sort fixture ${suffix}`,
  };

  function futureDate(days: number): Date {
    const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    date.setUTCHours(12, 0, 0, 0);
    return date;
  }

  function cinemaDate(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  async function createEvent(
    title: string,
    visibility = EventVisibility.public,
    status = EventStatus.published,
  ) {
    const event = await prisma.event.create({
      data: {
        cinemaId,
        eventTypeId,
        title,
        description: 'Public catalog test description',
        durationMinutes: 90,
        visibility,
        status,
        createdBy: adminId,
      },
    });
    eventIds.push(event.id);
    await prisma.eventPrice.create({
      data: {
        eventId: event.id,
        seatCategoryId,
        price: new Prisma.Decimal('350.00'),
      },
    });
    return event;
  }

  async function createShow(
    eventId: string,
    startsAt: Date,
    status = ShowStatus.scheduled,
  ) {
    const endsAt = new Date(startsAt.getTime() + 90 * 60 * 1000);
    const show = await prisma.show.create({
      data: {
        cinemaId,
        eventId,
        auditoriumId,
        startsAt,
        endsAt,
        setupMinutes: 5,
        cleanupMinutes: 10,
        occupiedFrom: new Date(startsAt.getTime() - 5 * 60 * 1000),
        occupiedTo: new Date(endsAt.getTime() + 10 * 60 * 1000),
        status,
        createdBy: adminId,
      },
    });
    showIds.push(show.id);
    await prisma.showPrice.create({
      data: {
        showId: show.id,
        seatCategoryId,
        price: new Prisma.Decimal('350.00'),
      },
    });
    return show;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    const eventType = await prisma.eventType.findFirstOrThrow({
      where: { cinemaId, name: 'Movies' },
      select: { id: true },
    });
    eventTypeId = eventType.id;
    const inactiveEventType = await prisma.eventType.create({
      data: {
        cinemaId,
        name: `Inactive type ${suffix}`,
        isActive: false,
      },
      select: { id: true },
    });
    inactiveEventTypeId = inactiveEventType.id;
    const category = await prisma.seatCategory.findFirstOrThrow({
      where: { cinemaId, code: 'standard' },
      select: { id: true },
    });
    seatCategoryId = category.id;
    const vipCategory = await prisma.seatCategory.findFirstOrThrow({
      where: { cinemaId, code: 'vip' },
      select: { id: true },
    });
    vipCategoryId = vipCategory.id;

    const admin = await prisma.adminUser.create({
      data: {
        cinemaId,
        username: `public-test-${suffix}`,
        email: `public-test-${suffix}@example.test`,
        passwordHash: 'not-used-by-public-test',
        role: AdminRole.ADMIN,
      },
      select: { id: true },
    });
    adminId = admin.id;
    const auditorium = await prisma.auditorium.create({
      data: {
        cinemaId,
        name: `Public test ${suffix}`,
        capacity: 5,
        layout: { rows: 1 },
      },
      select: { id: true },
    });
    auditoriumId = auditorium.id;

    const seats = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        prisma.seat.create({
          data: {
            auditoriumId,
            rowLabel: 'A',
            seatNumber: index + 1,
            seatCategoryId,
            layoutX: index * 40,
            layoutY: 10,
            isActive: index !== 4,
          },
          select: { id: true },
        }),
      ),
    );
    seatIds = seats.map(({ id }) => id);

    const publicEvent = await createEvent(names.public);
    publicEventId = publicEvent.id;
    const draftEvent = await createEvent(
      names.draft,
      EventVisibility.public,
      EventStatus.draft,
    );
    draftEventId = draftEvent.id;
    const unpublishedEvent = await createEvent(
      names.unpublished,
      EventVisibility.public,
      EventStatus.unpublished,
    );
    unpublishedEventId = unpublishedEvent.id;
    const invitationEvent = await createEvent(
      names.invitation,
      EventVisibility.invitation_only,
    );
    invitationEventId = invitationEvent.id;

    const baseStart = futureDate(5);
    const publicShow = await createShow(publicEvent.id, baseStart);
    publicShowId = publicShow.id;
    draftShowId = (await createShow(draftEvent.id, futureDate(10))).id;
    unpublishedShowId = (await createShow(unpublishedEvent.id, futureDate(11)))
      .id;
    const privateShow = await createShow(invitationEvent.id, futureDate(6));
    privateShowId = privateShow.id;
    pastShowId = (await createShow(publicEvent.id, futureDate(-2))).id;
    cancelledShowId = (
      await createShow(publicEvent.id, futureDate(7), ShowStatus.cancelled)
    ).id;

    const sortEventA = await createEvent(`${names.sortPrefix} A`);
    const sortEventZ = await createEvent(`${names.sortPrefix} Z`);
    const sortShowA = await createShow(sortEventA.id, futureDate(9));
    const sortShowZ = await createShow(sortEventZ.id, futureDate(8));
    sortEventIds = [sortEventA.id, sortEventZ.id];
    sortShowDates = [sortShowA.startsAt, sortShowZ.startsAt];

    const eventSeatIds = seatIds.slice(0, 4);
    const now = Date.now();
    const bookedReservationId = randomUUID();
    const inventory = [
      {
        id: randomUUID(),
        showId: publicShow.id,
        seatId: eventSeatIds[0]!,
        rowLabel: 'A',
        seatNumber: 1,
        seatCategoryId,
        layoutX: 0,
        layoutY: 10,
        state: SeatState.available,
      },
      {
        id: randomUUID(),
        showId: publicShow.id,
        seatId: eventSeatIds[1]!,
        rowLabel: 'A',
        seatNumber: 2,
        seatCategoryId,
        layoutX: 40,
        layoutY: 10,
        state: SeatState.held,
        holdExpiresAt: new Date(now + 60_000),
      },
      {
        id: randomUUID(),
        showId: publicShow.id,
        seatId: eventSeatIds[2]!,
        rowLabel: 'A',
        seatNumber: 3,
        seatCategoryId,
        layoutX: 80,
        layoutY: 10,
        state: SeatState.held,
        holdExpiresAt: new Date(now - 60_000),
      },
      {
        id: randomUUID(),
        showId: publicShow.id,
        seatId: eventSeatIds[3]!,
        rowLabel: 'A',
        seatNumber: 4,
        seatCategoryId,
        layoutX: 120,
        layoutY: 10,
        state: SeatState.booked,
        reservationId: bookedReservationId,
      },
    ];
    reservationIds.push(bookedReservationId);
    await prisma.reservation.create({
      data: {
        id: bookedReservationId,
        cinemaId,
        showId: publicShow.id,
        publicReference: `CTB-SEED-${suffix}`,
        source: 'online',
        status: ReservationStatus.confirmed,
        contactName: 'Booked seat fixture',
        contactEmail: `booked-${suffix}@example.test`,
        contactPhone: '+251900000000',
        language: 'en',
        reservationTokenHash: randomUUID().replaceAll('-', '').repeat(2),
        reservationTokenExpiresAt: futureDate(10),
      },
    });
    const createdInventory = await prisma.showSeat.createMany({
      data: inventory,
    });
    expect(createdInventory.count).toBe(4);
  });

  afterAll(async () => {
    if (prisma && adminId) {
      await prisma.$transaction(async (tx) => {
        await tx.reservationItem.deleteMany({
          where: { showSeat: { showId: { in: showIds } } },
        });
        await tx.reservationItem.deleteMany({
          where: { reservationId: { in: reservationIds } },
        });
        await tx.idempotencyKey.deleteMany({
          where: { scope: `hold:${cinemaId}` },
        });
        await tx.showSeat.deleteMany({ where: { showId: { in: showIds } } });
        await tx.reservation.deleteMany({
          where: { id: { in: reservationIds } },
        });
        await tx.reservation.deleteMany({
          where: { showId: { in: showIds } },
        });
        await tx.auditoriumClosure.deleteMany({
          where: { auditoriumId },
        });
        await tx.showPrice.deleteMany({ where: { showId: { in: showIds } } });
        await tx.show.deleteMany({ where: { id: { in: showIds } } });
        await tx.eventPrice.deleteMany({
          where: { eventId: { in: eventIds } },
        });
        await tx.event.deleteMany({ where: { id: { in: eventIds } } });
        await tx.seat.deleteMany({ where: { id: { in: seatIds } } });
        await tx.auditorium.deleteMany({ where: { id: auditoriumId } });
        await tx.eventType.delete({ where: { id: inactiveEventTypeId } });
        await tx.adminUser.delete({ where: { id: adminId } });
      });
    }
    await app?.close();
  });

  it('serves cinema contact and active event types without authentication', async () => {
    const cinemaResponse = await request(app.getHttpServer())
      .get('/api/v1/public/cinema')
      .expect(200);
    expect(cinemaResponse.body.data.timezone).toBe('Africa/Addis_Ababa');
    expect(cinemaResponse.body.data).not.toHaveProperty('isActive');

    const typesResponse = await request(app.getHttpServer())
      .get('/api/v1/public/event-types')
      .expect(200);
    expect(typesResponse.body.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Movies' })]),
    );
    expect(
      typesResponse.body.data.some(
        (type: { id: string }) => type.id === inactiveEventTypeId,
      ),
    ).toBe(false);
    expect(typesResponse.body.meta).toEqual({});
  });

  it('lists only published public events and hides other visibility states', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/public/events')
      .expect(200);
    const ids = (response.body.data as Array<{ id: string }>).map(
      ({ id }) => id,
    );
    expect(ids).toContain(publicEventId);
    expect(ids).not.toContain(draftEventId);
    expect(ids).not.toContain(unpublishedEventId);
    expect(ids).not.toContain(invitationEventId);

    for (const eventId of [
      draftEventId,
      unpublishedEventId,
      invitationEventId,
    ]) {
      await request(app.getHttpServer())
        .get(`/api/v1/public/events/${eventId}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/v1/public/events/${eventId}/shows`)
        .expect(404);
    }
    for (const showId of [draftShowId, unpublishedShowId, privateShowId]) {
      await request(app.getHttpServer())
        .get(`/api/v1/public/shows/${showId}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/v1/public/shows/${showId}/seats`)
        .expect(404);
    }
    for (const showId of [pastShowId, cancelledShowId]) {
      await request(app.getHttpServer())
        .get(`/api/v1/public/shows/${showId}/seats`)
        .expect(404);
    }
  });

  it('applies event filters, both sorts, and pagination metadata', async () => {
    const date = cinemaDate(futureDate(5));
    const filtered = await request(app.getHttpServer())
      .get(
        `/api/v1/public/events?typeId=${eventTypeId}&q=${encodeURIComponent(names.public)}&from=${date}&to=${date}`,
      )
      .expect(200);
    expect(filtered.body.data.map((event: { id: string }) => event.id)).toEqual(
      [publicEventId],
    );

    const titleSorted = await request(app.getHttpServer())
      .get(
        `/api/v1/public/events?q=${encodeURIComponent(names.sortPrefix)}&sort=title:asc`,
      )
      .expect(200);
    expect(
      titleSorted.body.data.map((event: { id: string }) => event.id),
    ).toEqual(sortEventIds);

    const timeSorted = await request(app.getHttpServer())
      .get(
        `/api/v1/public/events?q=${encodeURIComponent(names.sortPrefix)}&sort=nextShowAt:desc`,
      )
      .expect(200);
    expect(
      timeSorted.body.data.map((event: { id: string }) => event.id),
    ).toEqual([sortEventIds[0], sortEventIds[1]]);
    expect(timeSorted.body.data[0].nextShowAt).toBe(
      sortShowDates[0]!.toISOString(),
    );

    const page = await request(app.getHttpServer())
      .get(
        `/api/v1/public/events?q=${encodeURIComponent(names.sortPrefix)}&page=2&pageSize=1`,
      )
      .expect(200);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toMatchObject({
      page: 2,
      pageSize: 1,
      total: 2,
      totalPages: 2,
    });

    await request(app.getHttpServer())
      .get('/api/v1/public/events?sort=createdAt:asc')
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/public/events?cinemaId=00000000-0000-4000-8000-000000000099')
      .expect(400);
  });

  it('lists future scheduled shows only and returns public event details', async () => {
    const eventResponse = await request(app.getHttpServer())
      .get(`/api/v1/public/events/${publicEventId}`)
      .expect(200);
    expect(eventResponse.body.data.durationMinutes).toBe(90);
    expect(eventResponse.body.data.prices[0].price).toBe('350.00');
    expect(eventResponse.body.data).not.toHaveProperty('financialModel');

    const showsResponse = await request(app.getHttpServer())
      .get(`/api/v1/public/events/${publicEventId}/shows`)
      .expect(200);
    expect(
      showsResponse.body.data.map((show: { id: string }) => show.id),
    ).toEqual([publicShowId]);
    expect(JSON.stringify(showsResponse.body)).not.toMatch(
      /setupMinutes|cleanupMinutes|occupiedFrom|occupiedTo/i,
    );
  });

  it('keeps show seat snapshots unchanged after the auditorium layout changes', async () => {
    const mapResponse = await request(app.getHttpServer())
      .get(`/api/v1/public/shows/${publicShowId}/seats`)
      .expect(200);
    expect(mapResponse.headers['cache-control']).toBe('no-store');
    expect(mapResponse.body.data.seats).toHaveLength(4);
    expect(
      mapResponse.body.data.seats.map((seat: { state: string }) => seat.state),
    ).toEqual(['available', 'held', 'available', 'booked']);
    expect(JSON.stringify(mapResponse.body)).not.toMatch(
      /reservationId|holdExpiresAt|holder|setupMinutes|cleanupMinutes|occupiedFrom|occupiedTo/i,
    );
    const snapshotSeat = mapResponse.body.data.seats[0];
    expect(snapshotSeat).toMatchObject({
      rowLabel: 'A',
      seatNumber: 1,
      categoryCode: 'standard',
      layoutX: 0,
      layoutY: 10,
    });

    await prisma.seat.update({
      where: { id: seatIds[0] },
      data: {
        rowLabel: 'Z',
        seatNumber: 99,
        seatCategoryId: vipCategoryId,
        layoutX: 999,
        layoutY: 999,
        isActive: false,
      },
    });
    const reloadedMap = await request(app.getHttpServer())
      .get(`/api/v1/public/shows/${publicShowId}/seats`)
      .expect(200);
    expect(reloadedMap.body.data.seats[0]).toMatchObject({
      rowLabel: 'A',
      seatNumber: 1,
      categoryCode: 'standard',
      layoutX: 0,
      layoutY: 10,
    });
    await prisma.seat.update({
      where: { id: seatIds[0] },
      data: {
        rowLabel: 'A',
        seatNumber: 1,
        seatCategoryId,
        layoutX: 0,
        layoutY: 10,
        isActive: true,
      },
    });

    const showResponse = await request(app.getHttpServer())
      .get(`/api/v1/public/shows/${publicShowId}`)
      .expect(200);
    expect(showResponse.body.data.availability).toEqual({
      available: 2,
      held: 1,
      booked: 1,
    });

    const counts = mapResponse.body.data.seats.reduce(
      (acc: Record<string, number>, seat: { state: string }) => {
        acc[seat.state] = (acc[seat.state] ?? 0) + 1;
        return acc;
      },
      {},
    );
    expect(showResponse.body.data.availability).toEqual({
      available: counts.available,
      held: counts.held,
      booked: counts.booked,
    });
    expect(JSON.stringify(showResponse.body)).not.toMatch(
      /setupMinutes|cleanupMinutes|occupiedFrom|occupiedTo/i,
    );
  });

  it('creates only one reservation when two requests hold the same seat', async () => {
    const event = await createEvent(`Concurrent reservation ${suffix}`);
    const show = await createShow(event.id, futureDate(15));
    await prisma.showSeat.create({
      data: {
        showId: show.id,
        seatId: seatIds[0]!,
        rowLabel: 'A',
        seatNumber: 1,
        seatCategoryId,
        layoutX: 0,
        layoutY: 10,
      },
    });

    const body = {
      seatIds: [seatIds[0]!],
      contact: {
        fullName: 'Concurrent Guest',
        email: `Concurrent-${suffix}@example.test`,
        phone: '+251911223344',
      },
      language: 'en',
    };
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        request(app.getHttpServer())
          .post(`/api/v1/public/shows/${show.id}/reservations`)
          .set(
            'Idempotency-Key',
            `concurrent-${suffix.slice(0, 8)}-${String(index).padStart(4, '0')}`,
          )
          .send(body),
      ),
    );

    const statuses = responses.map(({ status }) => status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(9);
    const created = responses.find(({ status }) => status === 201)!;
    const conflict = responses.find(({ status }) => status === 409)!;
    const reservation = created.body.data.reservation as {
      id: string;
      publicReference: string;
      status: string;
      source: string;
      showId: string;
      items: Array<{
        seatId: string;
        rowLabel: string;
        seatNumber: number;
        unitPrice: string;
      }>;
      totalAmount: string;
      currency: string;
      holdExpiresAt: string;
      createdAt: string;
    };
    reservationIds.push(reservation.id);
    expect(reservation).toMatchObject({
      status: 'pending_payment',
      source: 'online',
      showId: show.id,
      totalAmount: '350.00',
      currency: 'ETB',
    });
    expect(reservation.publicReference).toMatch(/^CTB-[A-Z2-9]{8}$/);
    expect(reservation.items).toEqual([
      {
        seatId: seatIds[0],
        rowLabel: 'A',
        seatNumber: 1,
        unitPrice: '350.00',
      },
    ]);
    expect(new Date(reservation.holdExpiresAt).getTime()).toBeGreaterThan(
      Date.now() + 9 * 60 * 1000,
    );
    expect(created.body.data.reservationToken).toMatch(/^rt_[a-f0-9]{64}$/);
    expect(conflict.body.error).toMatchObject({
      code: 'SEAT_UNAVAILABLE',
      details: { seatIds: [seatIds[0]] },
    });

    const stored = await prisma.reservation.findUniqueOrThrow({
      where: { id: reservation.id },
      select: { contactEmail: true, reservationTokenHash: true },
    });
    expect(stored.contactEmail).toBe(body.contact.email.toLowerCase());
    expect(stored.reservationTokenHash).not.toBe(
      created.body.data.reservationToken,
    );
    expect(stored.reservationTokenHash).toHaveLength(64);
  });

  it('holds an overlapping seat set all-or-nothing', async () => {
    const event = await createEvent(`Overlapping reservation ${suffix}`);
    const show = await createShow(event.id, futureDate(16));
    for (const [index, seatId] of seatIds.slice(1, 4).entries()) {
      await prisma.showSeat.create({
        data: {
          showId: show.id,
          seatId,
          rowLabel: 'B',
          seatNumber: index + 1,
          seatCategoryId,
          layoutX: index * 40,
          layoutY: 20,
        },
      });
    }
    const bodyA = {
      seatIds: seatIds.slice(1, 3),
      contact: {
        fullName: 'Overlap Guest A',
        email: `overlap-a-${suffix}@example.test`,
        phone: '+251911223345',
      },
      language: 'en',
    };
    const bodyB = {
      seatIds: seatIds.slice(2, 4),
      contact: {
        fullName: 'Overlap Guest B',
        email: `overlap-b-${suffix}@example.test`,
        phone: '+251911223346',
      },
      language: 'en',
    };
    const responses = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/public/shows/${show.id}/reservations`)
        .set('Idempotency-Key', `overlap-a-${suffix.slice(0, 16)}`)
        .send(bodyA),
      request(app.getHttpServer())
        .post(`/api/v1/public/shows/${show.id}/reservations`)
        .set('Idempotency-Key', `overlap-b-${suffix.slice(0, 16)}`)
        .send(bodyB),
    ]);
    expect(
      responses
        .map(({ status }) => status)
        .sort((left, right) => left - right),
    ).toEqual([201, 409]);
    const winning = responses.find(({ status }) => status === 201)!;
    reservationIds.push(winning.body.data.reservation.id);
    const losing = responses.find(({ status }) => status === 409)!;
    expect(losing.body.error.code).toBe('SEAT_UNAVAILABLE');
    expect(losing.body.error.details.seatIds).toBeDefined();
    await expect(
      prisma.reservation.count({
        where: { showId: show.id, status: ReservationStatus.pending_payment },
      }),
    ).resolves.toBe(1);
  });

  it('replays the same idempotency key and rejects a changed body', async () => {
    const event = await createEvent(`Idempotent reservation ${suffix}`);
    const show = await createShow(event.id, futureDate(17));
    await prisma.showSeat.create({
      data: {
        showId: show.id,
        seatId: seatIds[1]!,
        rowLabel: 'C',
        seatNumber: 1,
        seatCategoryId,
        layoutX: 0,
        layoutY: 30,
      },
    });
    const body = {
      seatIds: [seatIds[1]!],
      contact: {
        fullName: 'Idempotent Guest',
        email: `idempotent-${suffix}@example.test`,
        phone: '+251911223347',
      },
      language: 'en',
    };
    const first = await request(app.getHttpServer())
      .post(`/api/v1/public/shows/${show.id}/reservations`)
      .set('Idempotency-Key', `replay-${suffix.slice(0, 16)}`)
      .send(body);
    if (first.status !== 201) {
      throw new Error(
        `Replay hold failed (${first.status}): ${JSON.stringify(first.body)}`,
      );
    }
    reservationIds.push(first.body.data.reservation.id);

    const replay = await request(app.getHttpServer())
      .post(`/api/v1/public/shows/${show.id}/reservations`)
      .set('Idempotency-Key', `replay-${suffix.slice(0, 16)}`)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.reservation.id).toBe(first.body.data.reservation.id);
    expect(replay.body.data.reservationToken).toBe(
      first.body.data.reservationToken,
    );

    await request(app.getHttpServer())
      .post(`/api/v1/public/shows/${show.id}/reservations`)
      .set('Idempotency-Key', `replay-${suffix.slice(0, 16)}`)
      .send({
        ...body,
        contact: { ...body.contact, phone: '+251911223348' },
      })
      .expect(422)
      .expect(({ body: changed }) =>
        expect(changed.error.code).toBe('IDEMPOTENCY_KEY_REUSED'),
      );
  });

  it('allows an expired hold to be taken and cleanup does not release the new holder', async () => {
    const event = await createEvent(`Expired hold ${suffix}`);
    const show = await createShow(event.id, futureDate(18));
    const oldReservationId = randomUUID();
    await prisma.reservation.create({
      data: {
        id: oldReservationId,
        cinemaId,
        showId: show.id,
        publicReference: `CTB-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
        source: 'online',
        status: ReservationStatus.pending_payment,
        contactName: 'Old Holder',
        contactEmail: `old-${suffix}@example.test`,
        contactPhone: '+251911223349',
        language: 'en',
        reservationTokenHash: randomUUID().replaceAll('-', '').repeat(2),
        reservationTokenExpiresAt: new Date(Date.now() - 60_000),
      },
    });
    reservationIds.push(oldReservationId);
    const showSeat = await prisma.showSeat.create({
      data: {
        showId: show.id,
        seatId: seatIds[2]!,
        rowLabel: 'D',
        seatNumber: 1,
        seatCategoryId,
        layoutX: 0,
        layoutY: 40,
        state: SeatState.held,
        holdExpiresAt: new Date(Date.now() - 60_000),
        reservationId: oldReservationId,
      },
    });

    const held = await request(app.getHttpServer())
      .post(`/api/v1/public/shows/${show.id}/reservations`)
      .set('Idempotency-Key', `expired-${suffix.slice(0, 16)}`)
      .send({
        seatIds: [seatIds[2]!],
        contact: {
          fullName: 'New Holder',
          email: `new-${suffix}@example.test`,
          phone: '+251911223350',
        },
        language: 'en',
      })
      .expect(201);
    reservationIds.push(held.body.data.reservation.id);

    await app.get(ReservationHoldCleanupService).releaseExpiredHolds();
    const seatAfterCleanup = await prisma.showSeat.findUniqueOrThrow({
      where: { id: showSeat.id },
    });
    expect(seatAfterCleanup.state).toBe(SeatState.held);
    expect(seatAfterCleanup.reservationId).toBe(held.body.data.reservation.id);
    await expect(
      prisma.reservation.findUniqueOrThrow({
        where: { id: oldReservationId },
        select: { status: true, cancelReason: true },
      }),
    ).resolves.toMatchObject({
      status: ReservationStatus.cancelled,
      cancelReason: 'hold_expired',
    });
  });

  it('reveals nothing when the reservation token is missing or wrong', async () => {
    const event = await createEvent(`Token view ${suffix}`);
    const show = await createShow(event.id, futureDate(19));
    await prisma.showSeat.create({
      data: {
        showId: show.id,
        seatId: seatIds[3]!,
        rowLabel: 'E',
        seatNumber: 1,
        seatCategoryId,
        layoutX: 0,
        layoutY: 50,
      },
    });
    const held = await request(app.getHttpServer())
      .post(`/api/v1/public/shows/${show.id}/reservations`)
      .set('Idempotency-Key', `token-view-${suffix.slice(0, 12)}`)
      .send({
        seatIds: [seatIds[3]!],
        contact: {
          fullName: 'Token Guest',
          email: `token-${suffix}@example.test`,
          phone: '+251911223351',
        },
        language: 'en',
      })
      .expect(201);
    reservationIds.push(held.body.data.reservation.id);

    await request(app.getHttpServer())
      .get(`/api/v1/public/reservations/${held.body.data.reservation.id}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/reservations/${held.body.data.reservation.id}`)
      .set('X-Reservation-Token', `rt_${'0'.repeat(64)}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/reservations/${held.body.data.reservation.id}`)
      .set('X-Reservation-Token', held.body.data.reservationToken)
      .expect(200);
  });

  it('rejects a reservation when the auditorium is closed during the show', async () => {
    const event = await createEvent(`Closed auditorium ${suffix}`);
    const show = await createShow(event.id, futureDate(20));
    await prisma.auditoriumClosure.create({
      data: {
        auditoriumId,
        reason: 'E2E closure',
        startsAt: new Date(show.startsAt.getTime() - 60 * 60 * 1000),
        endsAt: new Date(show.endsAt.getTime() + 60 * 60 * 1000),
        createdBy: adminId,
      },
    });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/public/shows/${show.id}/reservations`)
      .set('Idempotency-Key', `closed-${suffix.slice(0, 16)}`)
      .send({
        seatIds: [seatIds[0]!],
        contact: {
          fullName: 'Closed Show Guest',
          email: 'closed-show@example.test',
          phone: '+251911223344',
        },
        language: 'en',
      })
      .expect(422);
    expect(response.body.error.code).toBe('SHOW_NOT_BOOKABLE');
  });

  it('keeps admin routes protected and returns an error envelope when rate limited', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/events').expect(401);

    const statuses: number[] = [];
    let rateLimitedResponse:
      { body: { error?: { code?: string } }; status: number } | undefined;
    for (let index = 0; index < 121; index += 1) {
      const response = await request(app.getHttpServer()).get('/api/v1/public/cinema');
      statuses.push(response.status);
      if (response.status === 429) rateLimitedResponse = response;
    }
    expect(statuses).toContain(429);
    expect(rateLimitedResponse?.body.error?.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
