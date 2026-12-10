## Sprint 1 setup

The backend uses NestJS, Prisma, and PostgreSQL. Create a local `.env` from
`.env.example`, set the database URL and a strong JWT secret, and configure
credentials for the seed accounts. Do not commit `.env` or use example values
as production secrets.

### Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV` | No | `development` (unless `NODE_ENV=production`) | `development`, `staging`, or `production`; non-production seed accounts are enabled only in the first two |
| `PORT` | No | `3000` | API port |
| `DATABASE_URL` | Yes | - | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | Yes | - | Random secret of at least 32 characters |
| `JWT_ACCESS_TTL` | No | `15m` | Access-token lifetime (`s`, `m`, `h`, or `d`) |
| `REFRESH_TTL_DAYS` | No | `7` | Refresh-session lifetime |
| `SESSION_IDLE_TTL_MINUTES` | No | `30` | Idle timeout; authenticated API activity extends it |
| `COOKIE_SECURE` | No | `true` | Set to `false` only for local HTTP development |
| `COOKIE_DOMAIN` | No | - | Cookie domain, if needed |
| `LOGIN_MAX_ATTEMPTS` | No | `5` | Consecutive failures before lockout |
| `LOCKOUT_MINUTES` | No | `15` | Account lockout period |
| `CORS_ORIGINS` | Yes for browser clients | empty | Comma-separated exact browser origins allowed to send credentials and perform cookie-authenticated mutations |
| `SEED_OWNER_EMAIL` | Seed only | - | Owner account email; required in every environment |
| `SEED_OWNER_PASSWORD` | Seed only | - | Owner password (minimum 12 characters) |
| `SEED_ADMIN_EMAIL` | Development/staging seed only | - | Admin account email |
| `SEED_ADMIN_PASSWORD` | Development/staging seed only | - | Admin password (minimum 12 characters) |
| `SEED_STAFF_EMAIL` | Development/staging seed only | - | Staff account email |
| `SEED_STAFF_PASSWORD` | Development/staging seed only | - | Staff password (minimum 12 characters) |

For local development, set `COOKIE_SECURE=false` and include the actual
frontend origin in `CORS_ORIGINS` (for example `http://localhost:3001`). In
staging, set `APP_ENV=staging` even when `NODE_ENV=production` so the staging
Admin and Staff seeds are enabled. Production seeds only the Owner.

### Run the backend

```sh
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run start:dev
```

`db:seed` is safe to run more than once: existing configured accounts with the
expected role are left unchanged, while an email already assigned to a different
role is reported as an error. On a fresh database, migrations must complete
before seeding. Never reset or drop a database containing data as part of setup.

## Authentication and authorization

The backend supports `OWNER`, `ADMIN`, and `STAFF`. OWNER inherits ADMIN route
access; staff-only and owner-only endpoints remain separately guarded. All
routes require an active session by default. Mark intentionally public routes
with `@Public()` and declare permissions with `@Roles(...)`.

Passwords use Argon2id. Access and refresh tokens are HttpOnly cookies; refresh
tokens are rotated and stored only as SHA-256 hashes. Session activity is
updated on authenticated requests and sessions idle longer than
`SESSION_IDLE_TTL_MINUTES` are revoked. Credentialed CORS uses the configured
origin allowlist. State-changing browser requests with an Origin header must
match that allowlist, including login; requests without Origin are treated as
non-browser clients. Cookies use `SameSite=Strict`.

### Run the admin/staff frontend

From `cinema-monorepo/frontend/admin-staff`, set
`NEXT_PUBLIC_API_URL=http://localhost:3000/api/v1` and run:

```sh
npm install
npm run dev -- -p 3001
```

The backend `CORS_ORIGINS` must include `http://localhost:3001`. The admin app
uses the versioned `/api/v1/auth/login`, `/api/v1/auth/me`,
`/api/v1/auth/refresh`, and `/api/v1/auth/logout` routes. OTP, password
recovery, invitation acceptance, and sample operational screens are not enabled.

Run frontend checks from its directory with `npm run lint`,
`npm run typecheck`, and `npm run build`.