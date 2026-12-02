import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { AdminRole, PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const databaseUrl = process.env.DATABASE_URL;
const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed the initial administrator');
}
if (!email || !password || password.length < 12) {
  throw new Error(
    'Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (at least 12 characters) before seeding',
  );
}

const username =
  email
    .split('@')[0]
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 50) || 'admin';
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

try {
  const cinemaId = '00000000-0000-4000-8000-000000000001';
  await prisma.cinema.upsert({
    where: { id: cinemaId },
    update: {},
    create: {
      id: cinemaId,
      name: 'Cinema',
      timezone: 'Africa/Addis_Ababa',
    },
  });

  const eventTypes = [
    'Movies',
    'Series',
    'Festivals',
    'Premieres',
    'Special Events',
    'Special Screenings',
  ];
  for (const [index, name] of eventTypes.entries()) {
    const id = `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
    if (!(await prisma.eventType.findUnique({ where: { id } }))) {
      await prisma.eventType.create({
        data: { id, cinemaId, name },
      });
    }
  }

  const seatCategories = [
    { id: '20000000-0000-4000-8000-000000000001', code: 'standard', name: 'Standard' },
    { id: '20000000-0000-4000-8000-000000000002', code: 'vip', name: 'VIP' },
  ];
  for (const category of seatCategories) {
    if (!(await prisma.seatCategory.findUnique({ where: { id: category.id } }))) {
      await prisma.seatCategory.create({
        data: { ...category, cinemaId },
      });
    }
  }

  const existing = await prisma.adminUser.findUnique({
    where: { email },
    select: { id: true },
  });

  if (!existing) {
    await prisma.adminUser.create({
      data: {
        username,
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
        }),
        role: AdminRole.ADMIN,
      },
    });
    console.info('Initial ADMIN account created.');
  } else {
    console.info('Initial ADMIN account already exists; no changes made.');
  }
} finally {
  await prisma.$disconnect();
}
