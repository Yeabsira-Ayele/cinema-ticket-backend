import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AdminRole, EventStatus, EventVisibility } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { randomBytes, randomUUID } from 'node:crypto';
import { AppModule } from '../../src/app.module.js';
import { PrismaService as AppPrismaService } from '../../src/prisma/prisma.service.js';
import { FileStorageService } from '../../src/files/file-storage.service.js';

describe('Back-office catalog (e2e)', () => {
  let app: INestApplication;
  let prisma: AppPrismaService;
  let cinemaId: string;
  let foreignCinemaId: string;
  let adminId: string;
  let ownerId: string;
  let staffId: string;
  let foreignAdminId: string;
  let adminToken: string;
  let ownerToken: string;
  let staffToken: string;
  let foreignToken: string;
  let eventTypeId: string;
  let standardCategoryId: string;
  let vipCategoryId: string;
  let foreignCategoryId: string;
  let fixtureEventId: string;

  const catalogCinemaId = '00000000-0000-4000-8000-000000000001';
  const suffix = randomUUID();
  const posterObjects = new Map<string, Buffer>();
  const posterFileIds: string[] = [];

  async function createUser(
    targetCinemaId: string,
    role: AdminRole,
    username: string,
  ) {
    const user = await prisma.adminUser.create({
      data: {
        cinemaId: targetCinemaId,
        username: `${username}-${suffix}`,
        email: `${username}-${suffix}@example.test`,
        passwordHash: 'not-used-by-token-test',
        role,
      },
    });
    const session = await prisma.adminSession.create({
      data: {
        adminId: user.id,
        refreshTokenHash: randomBytes(32).toString('hex'),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const token = await app.get(JwtService).signAsync({
      sub: user.id,
      role,
      sid: session.id,
    });
    return { user, token };
  }

  async function createAuditorium(name: string, capacity = 2) {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/auditoriums')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `${name}-${suffix}`,
        capacity,
        layout: { rows: 1 },
        defaultSetupMinutes: 0,
        defaultCleanupMinutes: 0,
      })
      .expect(201);
    const auditorium = response.body.data as { id: string };
    const seats = Array.from({ length: capacity }, (_, index) => ({
      rowLabel: 'A',
      seatNumber: index + 1,
      seatCategoryId: standardCategoryId,
      layoutX: index * 10,
      layoutY: 0,
    }));
    await request(app.getHttpServer())
      .put(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats })
      .expect(200);
    return auditorium;
  }

  async function createEvent(title: string, prices = true) {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventTypeId,
        title: `${title}-${suffix}`,
        durationMinutes: 90,
        ...(prices
          ? {
              prices: [{ seatCategoryId: standardCategoryId, price: '350.00' }],
            }
          : { prices: [] }),
      })
      .expect(201);
    return response.body.data as { id: string };
  }

  async function createShow(
    eventId: string,
    auditoriumId: string,
    startsAt: Date,
    endsAt: Date,
    buffers: { setupMinutes?: number; cleanupMinutes?: number } = {},
  ) {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/shows')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventId,
        auditoriumId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        prices: null,
        ...buffers,
      });
    return response;
  }

  beforeAll(async () => {
    process.env.DEFAULT_CINEMA_ID = catalogCinemaId;
    cinemaId = catalogCinemaId;
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(FileStorageService)
      .useValue({
        put: async (key: string, bytes: Buffer) => {
          posterObjects.set(key, Buffer.from(bytes));
        },
        get: async (key: string) => {
          const bytes = posterObjects.get(key);
          if (!bytes) throw new Error('Poster test object was not found.');
          return bytes;
        },
        delete: async (key: string) => {
          posterObjects.delete(key);
        },
      })
      .compile();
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
    prisma = app.get(AppPrismaService);

    await prisma.cinema.upsert({
      where: { id: catalogCinemaId },
      create: {
        id: catalogCinemaId,
        name: `Catalog test ${suffix}`,
        timezone: 'Africa/Addis_Ababa',
      },
      update: {},
    });
    const foreignCinema = await prisma.cinema.create({
      data: { name: `Foreign test ${suffix}`, timezone: 'Africa/Addis_Ababa' },
    });
    foreignCinemaId = foreignCinema.id;

    const admin = await createUser(cinemaId, AdminRole.ADMIN, 'catalog-admin');
    adminId = admin.user.id;
    adminToken = admin.token;
    const owner = await createUser(cinemaId, AdminRole.OWNER, 'catalog-owner');
    ownerId = owner.user.id;
    ownerToken = owner.token;
    const staff = await createUser(cinemaId, AdminRole.STAFF, 'catalog-staff');
    staffId = staff.user.id;
    staffToken = staff.token;
    const foreignAdmin = await createUser(
      foreignCinemaId,
      AdminRole.ADMIN,
      'foreign-admin',
    );
    foreignAdminId = foreignAdmin.user.id;
    foreignToken = foreignAdmin.token;

    const eventType =
      (await prisma.eventType.findFirst({
        where: { cinemaId, name: 'Movies' },
      })) ??
      (await prisma.eventType.create({
        data: { cinemaId, name: 'Movies' },
      }));
    eventTypeId = eventType.id;
    const standard =
      (await prisma.seatCategory.findFirst({
        where: { cinemaId, code: 'standard' },
      })) ??
      (await prisma.seatCategory.create({
        data: { cinemaId, code: 'standard', name: 'Standard' },
      }));
    standardCategoryId = standard.id;
    const vip =
      (await prisma.seatCategory.findFirst({
        where: { cinemaId, code: 'vip' },
      })) ??
      (await prisma.seatCategory.create({
        data: { cinemaId, code: 'vip', name: 'VIP' },
      }));
    vipCategoryId = vip.id;
    const foreignCategory = await prisma.seatCategory.create({
      data: { cinemaId: foreignCinemaId, code: 'standard', name: 'Standard' },
    });
    foreignCategoryId = foreignCategory.id;

    const fixtureEvent = await createEvent('fixture');
    fixtureEventId = fixtureEvent.id;
  });

  afterAll(async () => {
    if (prisma && cinemaId) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await prisma.$transaction(async (tx) => {
        const showIds = (
          await tx.show.findMany({
            where: { cinemaId },
            select: { id: true },
          })
        ).map(({ id }) => id);
        await tx.reservationItem.deleteMany({
          where: { showSeat: { showId: { in: showIds } } },
        });
        await tx.idempotencyKey.deleteMany({
          where: { scope: `hold:${cinemaId}` },
        });
        await tx.showSeat.updateMany({
          where: { showId: { in: showIds } },
          data: {
            state: 'available',
            reservationId: null,
            holdExpiresAt: null,
          },
        });
        await tx.reservation.deleteMany({ where: { cinemaId } });
        await tx.showSeat.deleteMany({ where: { showId: { in: showIds } } });
        await tx.showPrice.deleteMany({ where: { showId: { in: showIds } } });
        await tx.show.deleteMany({ where: { cinemaId } });
        const eventIds = (
          await tx.event.findMany({
            where: { cinemaId },
            select: { id: true },
          })
        ).map(({ id }) => id);
        await tx.eventPrice.deleteMany({
          where: { eventId: { in: eventIds } },
        });
        await tx.event.deleteMany({ where: { cinemaId } });
        await tx.fileObject.deleteMany({
          where: { id: { in: posterFileIds } },
        });
        await tx.auditoriumClosure.deleteMany({
          where: {
            auditorium: { cinemaId: { in: [cinemaId, foreignCinemaId] } },
          },
        });
        await tx.seat.deleteMany({
          where: { auditorium: { cinemaId: { in: [cinemaId, foreignCinemaId] } } },
        });
        await tx.auditorium.deleteMany({
          where: { cinemaId: { in: [cinemaId, foreignCinemaId] } },
        });
        await tx.seatCategory.deleteMany({ where: { cinemaId: foreignCinemaId } });
        await tx.adminAuditLog.deleteMany({
          where: { cinemaId: { in: [cinemaId, foreignCinemaId] } },
        });
        await tx.adminSession.deleteMany({
          where: {
            adminId: { in: [adminId, ownerId, staffId, foreignAdminId] },
          },
        });
        await tx.adminUser.deleteMany({
          where: {
            id: { in: [adminId, ownerId, staffId, foreignAdminId] },
          },
        });
        await tx.cinema.deleteMany({
          where: { id: foreignCinemaId },
        });
      }, {
        maxWait: 10_000,
        timeout: 30_000,
      });
    }
    await app?.close();
  });

  it('creates an auditorium, seats, event and show with matching inventory', async () => {
    const auditorium = await createAuditorium('demo-auditorium');
    const eventResponse = await request(app.getHttpServer())
      .post('/api/v1/admin/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventTypeId,
        title: `Demo ${suffix}`,
        durationMinutes: 100,
      })
      .expect(201);
    const eventId = eventResponse.body.data.id as string;
    await request(app.getHttpServer())
      .put(`/api/v1/admin/events/${eventId}/prices`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        prices: [
          { seatCategoryId: standardCategoryId, price: '350.00' },
          { seatCategoryId: vipCategoryId, price: '600.00' },
        ],
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);

    const startsAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 90 * 60 * 1000);
    const showResponse = await createShow(
      eventId,
      auditorium.id,
      startsAt,
      endsAt,
    );
    expect(showResponse.status).toBe(201);
    expect(showResponse.body.data.prices).toHaveLength(2);
    expect(showResponse.body.data.prices[0].price).toMatch(/^\d+\.\d{2}$/);
    const showId = showResponse.body.data.id as string;
    await expect(prisma.showSeat.count({ where: { showId } })).resolves.toBe(2);
  });

  it('requires a price for every seat category in the show snapshot', async () => {
    const auditorium = await createAuditorium('category-price-auditorium');
    const event = await createEvent('category-price-event');
    await request(app.getHttpServer())
      .put(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        seats: [
          {
            rowLabel: 'A',
            seatNumber: 1,
            seatCategoryId: standardCategoryId,
            layoutX: 0,
            layoutY: 0,
          },
          {
            rowLabel: 'A',
            seatNumber: 2,
            seatCategoryId: vipCategoryId,
            layoutX: 10,
            layoutY: 0,
          },
        ],
      })
      .expect(200);

    const response = await createShow(
      event.id,
      auditorium.id,
      new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
      new Date(Date.now() + 6 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000),
    );
    expect(response.status).toBe(400);
    expect(response.body.error.details).toContainEqual(
      expect.objectContaining({
        field: 'prices',
        issue: 'missing_seat_category_prices',
      }),
    );
  });

  it('rejects overlapping shows, including cleanup-buffer-only overlap', async () => {
    const auditorium = await createAuditorium('overlap-auditorium');
    const event = await createEvent('overlap-event');
    const startsAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
    const first = await createShow(event.id, auditorium.id, startsAt, endsAt, {
      cleanupMinutes: 30,
    });
    expect(first.status).toBe(201);
    const firstId = first.body.data.id as string;

    const sameTime = await createShow(
      event.id,
      auditorium.id,
      startsAt,
      endsAt,
    );
    expect(sameTime.status).toBe(409);
    expect(sameTime.body.error.code).toBe('SHOW_OVERLAP');
    expect(sameTime.body.error.details).toContainEqual({ showId: firstId });

    const cleanupOnly = await createShow(
      event.id,
      auditorium.id,
      endsAt,
      new Date(endsAt.getTime() + 60 * 60 * 1000),
    );
    expect(cleanupOnly.status).toBe(409);
    expect(cleanupOnly.body.error.code).toBe('SHOW_OVERLAP');

    await expect(
      prisma.show.create({
        data: {
          cinemaId,
          eventId: event.id,
          auditoriumId: auditorium.id,
          startsAt,
          endsAt,
          setupMinutes: 0,
          cleanupMinutes: 0,
          occupiedFrom: startsAt,
          occupiedTo: endsAt,
          createdBy: adminId,
        },
      }),
    ).rejects.toThrow();
  });

  it('allows simultaneous shows in separate auditoriums and enforces unique show seats', async () => {
    const event = await createEvent('parallel-event');
    const auditoriumOne = await createAuditorium('parallel-one');
    const auditoriumTwo = await createAuditorium('parallel-two');
    const startsAt = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
    const first = await createShow(
      event.id,
      auditoriumOne.id,
      startsAt,
      endsAt,
    ).then((response) => {
      expect(response.status).toBe(201);
      return response;
    });
    const second = await createShow(
      event.id,
      auditoriumTwo.id,
      startsAt,
      endsAt,
    ).then((response) => {
      expect(response.status).toBe(201);
      return response;
    });

    const firstShowId = first.body.data.id as string;
    const firstSeat = (
      await prisma.showSeat.findFirstOrThrow({
        where: { showId: firstShowId },
        select: {
          seatId: true,
          rowLabel: true,
          seatNumber: true,
          seatCategoryId: true,
          layoutX: true,
          layoutY: true,
        },
      })
    );
    await expect(
      prisma.showSeat.create({
        data: { showId: firstShowId, ...firstSeat },
      }),
    ).rejects.toThrow();
    expect(second.body.data.id).not.toBe(firstShowId);
  });

  it('returns 422 when an event without a price is published', async () => {
    const event = await createEvent('without-price', false);
    const response = await request(app.getHttpServer())
      .post(`/api/v1/admin/events/${event.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(422);
    expect(response.body.error.code).toBe('BUSINESS_RULE_VIOLATION');
  });

  it('keeps published invitation-only events and their shows out of the public catalog', async () => {
    const auditorium = await createAuditorium('invitation-only-auditorium');
    const event = await createEvent('invitation-only-event');
    const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 90 * 60 * 1000);
    const show = await createShow(
      event.id,
      auditorium.id,
      startsAt,
      endsAt,
    );
    expect(show.status).toBe(201);
    const showId = show.body.data.id as string;

    await prisma.event.update({
      where: { id: event.id },
      data: {
        status: EventStatus.published,
        visibility: EventVisibility.invitation_only,
      },
    });

    const listed = await request(app.getHttpServer())
      .get('/api/v1/public/events')
      .expect(200);
    expect(
      listed.body.data.map((item: { id: string }) => item.id),
    ).not.toContain(event.id);
    await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}/shows`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/shows/${showId}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/shows/${showId}/seats`)
      .expect(404);
  });

  it('publishes public events and hides their details and poster after unpublishing', async () => {
    const event = await createEvent('poster-event');
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    await request(app.getHttpServer())
      .put(`/api/v1/admin/events/${event.id}/poster`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', jpeg, {
        filename: 'poster.png',
        contentType: 'image/png',
      })
      .expect(415);

    const upload = await request(app.getHttpServer())
      .put(`/api/v1/admin/events/${event.id}/poster`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', jpeg, {
        filename: 'poster.jpg',
        contentType: 'image/jpeg',
      })
      .expect(200);
    posterFileIds.push(upload.body.data.id as string);
    expect(upload.body.data.sizeBytes).toBe(jpeg.length);

    const adminPoster = await request(app.getHttpServer())
      .get(`/api/v1/admin/events/${event.id}/poster`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminPoster.headers['content-type']).toMatch(/image\/jpeg/);

    await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}/poster`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}`)
      .expect(404);

    const published = await request(app.getHttpServer())
      .post(`/api/v1/admin/events/${event.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);
    expect(published.body.data.status).toBe(EventStatus.published);
    expect(published.body.data.visibility).toBe(EventVisibility.public);

    const publicEvent = await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}`)
      .expect(200);
    expect(publicEvent.body.data.id).toBe(event.id);

    const publicPoster = await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}/poster`)
      .expect(200);
    expect(publicPoster.headers['cache-control']).toBe(
      'public, max-age=5, must-revalidate',
    );
    expect(publicPoster.headers['content-type']).toMatch(/image\/jpeg/);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/events/${event.id}/unpublish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/events/${event.id}/poster`)
      .expect(404);
  });

  it('rejects show patches containing time or auditorium changes', async () => {
    const auditorium = await createAuditorium('immutable-show');
    const event = await createEvent('immutable-event');
    const startsAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
    const show = await createShow(
      event.id,
      auditorium.id,
      startsAt,
      endsAt,
    ).then((response) => {
      expect(response.status).toBe(201);
      return response;
    });
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/shows/${show.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        startsAt: new Date(startsAt.getTime() + 60_000).toISOString(),
        auditoriumId: randomUUID(),
      })
      .expect(400);
  });

  it('rejects shows in an inactive auditorium', async () => {
    const auditorium = await createAuditorium('inactive-auditorium');
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/auditoriums/${auditorium.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false })
      .expect(200);
    const event = await createEvent('inactive-auditorium-event');
    const startsAt = new Date(Date.now() + 12 * 24 * 60 * 60 * 1000);
    const response = await createShow(
      event.id,
      auditorium.id,
      startsAt,
      new Date(startsAt.getTime() + 60 * 60 * 1000),
    );
    expect(response.status).toBe(422);
  });

  it('rejects case-insensitive duplicate event type names', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/event-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'mOVIES' })
      .expect(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('allows OWNER and rejects unauthenticated setup requests', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/event-types')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/admin/closure-conflicts')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/admin/events/00000000-0000-4000-8000-000000000001/poster')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/admin/auditoriums/00000000-0000-4000-8000-000000000001/closures')
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/admin/event-types')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
  });

  it('rejects duplicate seat category codes and names', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/admin/seat-categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'STANDARD', name: `Second standard ${suffix}` })
      .expect(409);
    await request(app.getHttpServer())
      .post('/api/v1/admin/seat-categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: `second-${suffix}`, name: 'standard' })
      .expect(409);
  });

  it('saves seat replacements atomically and deactivates omitted seats', async () => {
    const auditorium = await createAuditorium('seat-replacement');
    const failed = await request(app.getHttpServer())
      .put(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        seats: [
          {
            rowLabel: 'A',
            seatNumber: 1,
            seatCategoryId: vipCategoryId,
          },
          {
            rowLabel: 'A',
            seatNumber: 2,
            seatCategoryId: foreignCategoryId,
          },
        ],
      })
      .expect(404);
    expect(failed.body.error.code).toBe('NOT_FOUND');

    await request(app.getHttpServer())
      .put(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        seats: [
          {
            rowLabel: 'A',
            seatNumber: 1,
            seatCategoryId: standardCategoryId,
          },
          {
            rowLabel: 'A',
            seatNumber: 1,
            seatCategoryId: vipCategoryId,
          },
        ],
      })
      .expect(400);

    const unchanged = await request(app.getHttpServer())
      .get(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(unchanged.body.data).toHaveLength(2);
    expect(
      unchanged.body.data.every(
        (seat: { seatCategoryId: string; isActive: boolean }) =>
          seat.seatCategoryId === standardCategoryId && seat.isActive,
      ),
    ).toBe(true);

    await request(app.getHttpServer())
      .put(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        seats: [
          {
            rowLabel: 'A',
            seatNumber: 1,
            seatCategoryId: vipCategoryId,
            layoutX: 10,
            layoutY: 0,
          },
        ],
      })
      .expect(200);

    const saved = await request(app.getHttpServer())
      .get(`/api/v1/admin/auditoriums/${auditorium.id}/seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(saved.body.data).toHaveLength(2);
    expect(saved.body.data.find((seat: { seatNumber: number }) => seat.seatNumber === 2).isActive).toBe(false);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/admin/auditoriums/${auditorium.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detail.body.data.capacity).toBe(1);
    expect(detail.body.data.activeSeatCount).toBe(1);
  });

  it('creates, lists and ends an active auditorium closure early', async () => {
    const auditorium = await createAuditorium('closure-auditorium');
    const startsAt = new Date(Date.now() - 60_000);
    const endsAt = new Date(Date.now() + 60 * 60_000);
    const created = await request(app.getHttpServer())
      .post(`/api/v1/admin/auditoriums/${auditorium.id}/closures`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Maintenance',
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      })
      .expect(201);
    const closureId = created.body.data.id as string;
    expect(created.body.data.reason).toBe('Maintenance');

    const listed = await request(app.getHttpServer())
      .get(`/api/v1/admin/auditoriums/${auditorium.id}/closures?page=1&pageSize=10`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listed.body.data.map((closure: { id: string }) => closure.id)).toContain(closureId);
    expect(listed.body.meta).toMatchObject({ page: 1, pageSize: 10, total: 1 });

    const ended = await request(app.getHttpServer())
      .patch(`/api/v1/admin/auditorium-closures/${closureId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);
    expect(ended.body.data.endedEarlyAt).toBeTruthy();

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/auditorium-closures/${closureId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(422);
  });

  it('reports closure conflicts and rejects shows during a closure', async () => {
    const auditorium = await createAuditorium('closure-conflict-auditorium');
    const event = await createEvent('closure-conflict-event');
    const startsAt = new Date(Date.now() + 12 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
    const show = await createShow(event.id, auditorium.id, startsAt, endsAt);
    expect(show.status).toBe(201);
    const showId = show.body.data.id as string;
    const closure = await request(app.getHttpServer())
      .post(`/api/v1/admin/auditoriums/${auditorium.id}/closures`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Maintenance during scheduled show',
        startsAt: startsAt.toISOString(),
        endsAt: new Date(endsAt.getTime() + 3 * 60 * 60 * 1000).toISOString(),
      })
      .expect(201);

    const conflicts = await request(app.getHttpServer())
      .get('/api/v1/admin/closure-conflicts')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(conflicts.body.data).toContainEqual(
      expect.objectContaining({
        showId,
        closureId: closure.body.data.id,
        auditoriumId: auditorium.id,
        confirmedReservationCount: 0,
      }),
    );

    const blockedStart = new Date(endsAt.getTime() + 60 * 60 * 1000);
    const blocked = await createShow(
      event.id,
      auditorium.id,
      blockedStart,
      new Date(blockedStart.getTime() + 60 * 60 * 1000),
    );
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('BUSINESS_RULE_VIOLATION');
  });

  it('rejects invalid closure times and prevents cross-cinema closure reads', async () => {
    const auditorium = await createAuditorium('invalid-closure');
    const instant = new Date().toISOString();
    const invalid = await request(app.getHttpServer())
      .post(`/api/v1/admin/auditoriums/${auditorium.id}/closures`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Invalid', startsAt: instant, endsAt: instant })
      .expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const foreignAuditorium = await prisma.auditorium.create({
      data: {
        cinemaId: foreignCinemaId,
        name: `foreign-closure-${suffix}`,
        capacity: 1,
      },
    });
    await request(app.getHttpServer())
      .get(`/api/v1/admin/auditoriums/${foreignAuditorium.id}/closures`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('rejects sort fields outside each endpoint allow-list', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/shows?sort=eventId:asc')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('hides another cinema catalog and prevents changes by its users', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/admin/events/${fixtureEventId}`)
      .set('Authorization', `Bearer ${foreignToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/events/${fixtureEventId}`)
      .set('Authorization', `Bearer ${foreignToken}`)
      .send({ title: 'stolen update' })
      .expect(404);
  });

  it('returns 403 to STAFF for every catalog route', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const routes: Array<{
      method: 'get' | 'post' | 'patch' | 'put';
      path: string;
    }> = [
      { method: 'get', path: '/api/v1/admin/event-types' },
      { method: 'post', path: '/api/v1/admin/event-types' },
      { method: 'patch', path: `/api/v1/admin/event-types/${id}` },
      { method: 'get', path: '/api/v1/admin/seat-categories' },
      { method: 'post', path: '/api/v1/admin/seat-categories' },
      { method: 'patch', path: `/api/v1/admin/seat-categories/${id}` },
      { method: 'get', path: '/api/v1/admin/auditoriums' },
      { method: 'post', path: '/api/v1/admin/auditoriums' },
      { method: 'get', path: `/api/v1/admin/auditoriums/${id}` },
      { method: 'patch', path: `/api/v1/admin/auditoriums/${id}` },
      { method: 'get', path: `/api/v1/admin/auditoriums/${id}/seats` },
      { method: 'put', path: `/api/v1/admin/auditoriums/${id}/seats` },
      { method: 'get', path: `/api/v1/admin/auditoriums/${id}/closures` },
      { method: 'get', path: '/api/v1/admin/closure-conflicts' },
      { method: 'post', path: `/api/v1/admin/auditoriums/${id}/closures` },
      { method: 'patch', path: `/api/v1/admin/auditorium-closures/${id}` },
      { method: 'get', path: '/api/v1/admin/events' },
      { method: 'post', path: '/api/v1/admin/events' },
      { method: 'get', path: `/api/v1/admin/events/${id}` },
      { method: 'get', path: `/api/v1/admin/events/${id}/poster` },
      { method: 'put', path: `/api/v1/admin/events/${id}/poster` },
      { method: 'patch', path: `/api/v1/admin/events/${id}` },
      { method: 'put', path: `/api/v1/admin/events/${id}/prices` },
      { method: 'post', path: `/api/v1/admin/events/${id}/publish` },
      { method: 'post', path: `/api/v1/admin/events/${id}/unpublish` },
      { method: 'get', path: '/api/v1/admin/shows' },
      { method: 'post', path: '/api/v1/admin/shows' },
      { method: 'get', path: `/api/v1/admin/shows/${id}` },
      { method: 'patch', path: `/api/v1/admin/shows/${id}` },
      { method: 'put', path: `/api/v1/admin/shows/${id}/prices` },
    ];

    for (const route of routes) {
      const call = request(app.getHttpServer())
        [route.method](route.path)
        .set('Authorization', `Bearer ${staffToken}`);
      if (
        route.method === 'post' ||
        route.method === 'patch' ||
        route.method === 'put'
      ) {
        await call.send({}).expect(403);
      } else {
        await call.expect(403);
      }
    }
  });
});
