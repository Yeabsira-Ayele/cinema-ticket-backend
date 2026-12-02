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
