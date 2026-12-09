import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { AdminRole, PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const databaseUrl = process.env.DATABASE_URL;
const environment =
  process.env.APP_ENV ??
  (process.env.NODE_ENV === 'production' ? 'production' : 'development');
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ownerEmail = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
const ownerPassword = process.env.SEED_OWNER_PASSWORD;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed the cinema');
}
if (!['development', 'staging', 'production'].includes(environment)) {
  throw new Error('APP_ENV must be development, staging, or production');
}
if (process.env.NODE_ENV === 'production' && environment === 'development') {
  throw new Error('Set APP_ENV=staging or APP_ENV=production for production deployments');
}
if (!ownerEmail || !ownerPassword || ownerPassword.length < 12) {
  throw new Error(
    'Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD (at least 12 characters) before seeding',
  );
}

const isNonProduction =
  environment === 'development' || environment === 'staging';
const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
const adminPassword = process.env.SEED_ADMIN_PASSWORD;
const staffEmail = process.env.SEED_STAFF_EMAIL?.trim().toLowerCase();
const staffPassword = process.env.SEED_STAFF_PASSWORD;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

async function ensureAccount(
  email: string,
  password: string,
  role: AdminRole,
  label: string,
): Promise<void> {
  if (!emailPattern.test(email) || password.length < 12) {
    throw new Error(
      `Configured ${label} credentials must include an email and a 12-character password`,
    );
  }

  const existing = await prisma.adminUser.findUnique({
    where: { email },
    select: { id: true, role: true },
  });
  if (existing) {
    if (existing.role !== role) {
      throw new Error(
        `Configured ${label} email already belongs to a different role`,
      );
    }
    console.info(`${label} account already exists; no changes made.`);
    return;
  }

  const username =
    email
      .split('@')[0]
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .slice(0, 50) || role.toLowerCase();
  const usernameOwner = await prisma.adminUser.findUnique({
    where: { username },
    select: { id: true },
  });
  if (usernameOwner) {
    throw new Error(
      `Cannot create ${label}: derived username is already in use`,
    );
  }

  await prisma.adminUser.create({
    data: {
      username,
      email,
      passwordHash: await argon2.hash(password, {
        type: argon2.argon2id,
      }),
      role,
    },
  });
  console.info(`${label} account created.`);
}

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
    {
      id: '20000000-0000-4000-8000-000000000001',
      code: 'standard',
      name: 'Standard',
    },
    { id: '20000000-0000-4000-8000-000000000002', code: 'vip', name: 'VIP' },
  ];
  for (const category of seatCategories) {
    if (
      !(await prisma.seatCategory.findUnique({ where: { id: category.id } }))
    ) {
      await prisma.seatCategory.create({
        data: { ...category, cinemaId },
      });
    }
  }

  await ensureAccount(ownerEmail, ownerPassword, AdminRole.OWNER, 'OWNER');
  if (isNonProduction) {
    if (!adminEmail || !adminPassword || !staffEmail || !staffPassword) {
      throw new Error(
        'Development and staging require SEED_ADMIN_EMAIL/PASSWORD and SEED_STAFF_EMAIL/PASSWORD',
      );
    }
    await ensureAccount(adminEmail, adminPassword, AdminRole.ADMIN, 'ADMIN');
    await ensureAccount(staffEmail, staffPassword, AdminRole.STAFF, 'STAFF');
  }
} finally {
  await prisma.$disconnect();
}
