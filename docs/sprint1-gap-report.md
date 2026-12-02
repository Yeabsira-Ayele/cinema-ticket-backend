# Sprint 1 database gap report

Inventory before Sprint 1 migrations, against `DATABASE_DESIGN.md` sections
4.1-4.3. Status describes the existing database schema; the resolution column
records the Sprint 1A action.

| Design table | Status | Existing difference | Sprint 1A resolution |
|---|---|---|---|
| `cinemas` | Missing | No cinema/tenant table exists. | Create and seed the default cinema. |
| `staff_users` | Differs | `AdminUser` has auth-specific username, role, lockout and activity fields; it has no `cinema_id`, `full_name`, `phone` or design `user_status`. Its role enum only supports `ADMIN` and `STAFF`. | Preserve the Prisma `AdminUser` API and existing roles, map its table to `staff_users`, and add `cinema_id`; do not add `OWNER`. |
| `user_sessions` | Differs | Existing `AdminSession` stores refresh-token hashes and expiry/revocation data, but has no `last_activity_at` and uses legacy naming. | Preserve the existing auth session model/table and behavior; no catalog endpoint depends on this table. |
| `staff_invitations` | Missing | No invitation table exists. | Out of Sprint 1 scope. |
| `email_otps` | Missing | No OTP table exists. | Out of Sprint 1 scope. |
| `customer_access_sessions` | Missing | No customer access-session table exists. | Out of Sprint 1 scope. |
| `event_types` | Missing | Legacy `ContentType` is global and has no cinema scope or case-insensitive per-cinema uniqueness. | Create tenant-scoped `event_types` and seed the six specified types. |
| `seat_categories` | Missing | Legacy `SeatType` enum is fixed and is not tenant-scoped. | Create tenant-scoped `seat_categories` and seed `standard` and `vip`. |
| `file_objects` | Missing | No file metadata table exists. | Out of Sprint 1 scope; poster uploads are excluded. |
| `events` | Differs | Legacy `Content` uses a CUID, references `ContentType`, and has no cinema, visibility, financial model, date range, default auditorium or event prices. | Add the separate tenant-scoped `events` catalog model; retain legacy content tables unchanged. |
| `event_prices` | Missing | No event price table exists. | Create tenant-scoped event prices using `numeric(12,2)`. |
| `auditoriums` | Differs | Legacy `Auditorium` uses a CUID and lacks cinema scope, capacity, JSON layout and setup/cleanup defaults. | Retain the legacy model for existing relations; add the design-aligned `auditoriums` table. |
| `seats` | Differs | Legacy `Seat` uses a CUID, fixed `SeatType`, 3D coordinates and no tenant-scoped category relation. | Retain the legacy model for existing relations; add the design-aligned `seats` table with active state and per-auditorium seat uniqueness. |
| `auditorium_closures` | Missing | No closures table exists. | Out of Sprint 1 scope. |
| `shows` | Differs | Legacy `Showtime` depends on `Schedule`, has no cinema scope or effective buffers, and uses booking status rather than the design show status. | Add the design-aligned `shows` table and overlap exclusion constraint; retain legacy schedules/showtimes. |
| `show_prices` | Missing | No show-specific price snapshot table exists. | Create tenant-scoped show prices. |
| `show_seats` | Differs | Legacy `ShowtimeSeat` is tied to `Showtime` and has a different state model; it does not represent the design inventory rows. | Retain legacy relations; add design-aligned `show_seats` with the required uniqueness and state checks. |
| `show_schedule_changes` | Missing | No schedule-change history table exists. | Out of Sprint 1 scope. |

`app_settings` (section 4.9, outside the requested 4.1-4.3 inventory) is also
missing and will be created as a tenant-scoped table. Existing `AdminAuditLog`
is retained for compatibility and will be linked to the default cinema.
`event_prices` and `show_prices` also carry `is_active` so PUT replacement can
retain removed price rows instead of hard-deleting them.
