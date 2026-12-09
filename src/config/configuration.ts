import Joi from 'joi';

export const configurationValidationSchema = Joi.object({
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  DEFAULT_CINEMA_ID: Joi.string()
    .guid({ version: ['uuidv4'] })
    .default('00000000-0000-4000-8000-000000000001'),
  PUBLIC_RATE_LIMIT: Joi.number().integer().positive().default(120),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: Joi.string()
    .pattern(/^[1-9]\d*[smhd]$/)
    .default('15m'),
  REFRESH_TTL_DAYS: Joi.number().integer().positive().default(7),
  COOKIE_SECURE: Joi.boolean().truthy('true').falsy('false').default(true),
  COOKIE_DOMAIN: Joi.string().allow('').optional(),
  LOGIN_MAX_ATTEMPTS: Joi.number().integer().positive().default(5),
  LOCKOUT_MINUTES: Joi.number().integer().positive().default(15),
  CORS_ORIGINS: Joi.string().allow('').default(''),
  SEED_ADMIN_EMAIL: Joi.string().email().lowercase().empty('').optional(),
  SEED_ADMIN_PASSWORD: Joi.string().min(12).empty('').optional(),
})
  .with('SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD')
  .with('SEED_ADMIN_PASSWORD', 'SEED_ADMIN_EMAIL');
