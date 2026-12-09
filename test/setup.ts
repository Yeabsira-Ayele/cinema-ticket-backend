import { randomBytes } from 'node:crypto';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://127.0.0.1:5432/cinema_test';
process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
process.env.COOKIE_SECURE = 'true';
process.env.CORS_ORIGINS = '';
