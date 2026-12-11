import Joi from 'joi';

export const configurationValidationSchema = Joi.object({
  APP_ENV: Joi.string()
    .valid('development', 'staging', 'production')
    .optional(),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  DEFAULT_CINEMA_ID: Joi.string()
    .guid({ version: ['uuidv4'] })
    .default('00000000-0000-4000-8000-000000000001'),
  PUBLIC_RATE_LIMIT: Joi.number().integer().positive().default(120),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  IDEMPOTENCY_TOKEN_KEY: Joi.string().min(32).optional(),
  JWT_ACCESS_TTL: Joi.string()
    .pattern(/^[1-9]\d*[smhd]$/)
    .default('15m'),
  REFRESH_TTL_DAYS: Joi.number().integer().positive().default(7),
  SESSION_IDLE_TTL_MINUTES: Joi.number().integer().positive().default(30),
  COOKIE_SECURE: Joi.boolean().truthy('true').falsy('false').default(true),
  COOKIE_DOMAIN: Joi.string().allow('').optional(),
  LOGIN_MAX_ATTEMPTS: Joi.number().integer().positive().default(5),
  LOCKOUT_MINUTES: Joi.number().integer().positive().default(15),
  CORS_ORIGINS: Joi.string().allow('').default(''),
  FILE_STORAGE_DRIVER: Joi.string().valid('local', 's3').optional(),
  FILE_STORAGE_LOCAL_DIR: Joi.string().default('var/files'),
  S3_BUCKET: Joi.string().optional(),
  S3_REGION: Joi.string().default('us-east-1'),
  S3_ENDPOINT: Joi.string().uri().optional(),
  S3_ACCESS_KEY_ID: Joi.string().optional(),
  S3_SECRET_ACCESS_KEY: Joi.string().optional(),
  S3_FORCE_PATH_STYLE: Joi.boolean()
    .truthy('true')
    .falsy('false')
    .default(false),
  SEED_ADMIN_EMAIL: Joi.string().email().lowercase().empty('').optional(),
  SEED_ADMIN_PASSWORD: Joi.string().min(12).empty('').optional(),
  SEED_OWNER_EMAIL: Joi.string().email().lowercase().empty('').optional(),
  SEED_OWNER_PASSWORD: Joi.string().min(12).empty('').optional(),
  SEED_STAFF_EMAIL: Joi.string().email().lowercase().empty('').optional(),
  SEED_STAFF_PASSWORD: Joi.string().min(12).empty('').optional(),
})
  .with('SEED_OWNER_EMAIL', 'SEED_OWNER_PASSWORD')
  .with('SEED_OWNER_PASSWORD', 'SEED_OWNER_EMAIL')
  .with('SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD')
  .with('SEED_ADMIN_PASSWORD', 'SEED_ADMIN_EMAIL')
  .with('SEED_STAFF_EMAIL', 'SEED_STAFF_PASSWORD')
  .with('SEED_STAFF_PASSWORD', 'SEED_STAFF_EMAIL');
