# Cinema Ticket Booking System

## Database Design

**Document:** `DATABASE_DESIGN.md`\
**Version:** 1.0 (Draft)\
**Date:** 26 November 2026\
**Based on:** SRS v1.2 (requirements, business rules) and `SYSTEM_ARCHITECTURE.md` v1.1 (PostgreSQL + Prisma, modular monolith)

------------------------------------------------------------------------

## 1. Purpose and Scope

This document defines the logical and physical database design: entities, columns, relationships, constraints, indexes, and the critical SQL rules that make the SRS business rules true at database level (no double booking, one payment one booking, append-only audit, no overlapping shows).

It does **not** contain the final `schema.prisma` or migration files; those are derived from this document. SRS identifiers (FR-, NFR-, BR-, OI-) are cited in parentheses.

### 1.1 Global conventions

| Topic | Convention |
|---|---|
| Database | PostgreSQL 15+ with extension `btree_gist` (required for the show-overlap exclusion constraint) |
| Naming | `snake_case`, plural table names (Prisma models use `@@map`) |
| Primary keys | `id uuid primary key default gen_random_uuid()` on every table unless stated. Not repeated in the table definitions below. `audit_records` uses `bigint generated always as identity` |
| Timestamps | `timestamptz`, stored in UTC. Every table has `created_at timestamptz not null default now()`; mutable tables also have `updated_at`. Not repeated below. Presentation uses the cinema timezone (`cinemas.timezone`, default `Africa/Addis_Ababa`) |
| Money | `numeric(12,2)` with `currency char(3) not null default 'ETB'`; `CHECK (amount >= 0)` unless stated |
| Enumerations | Native PostgreSQL enums (Prisma `enum`) for stable state sets (section 3). Data-driven sets (event types, seat categories) are tables (FR-EVT-11) |
| Emails | Stored lower-cased; `CHECK (email = lower(email))`. Lookups use the stored value |
| Deletes | No hard deletes of business records. Use status / `is_active` / `revoked_at`. Retention is indefinite (NFR-RET-01) |
| Multi-branch | Tenant-scoped tables carry `cinema_id` (NFR-ARCH-01, NFR-EXT-01) |
| Foreign keys | `ON DELETE RESTRICT` by default. Cascade is used only for pure child rows (e.g. `seats` of an auditorium that has never been used) and is called out |
| Customers | There is **no customers table** (no accounts, SRS 1.2). Contact details are a snapshot on `reservations`, which also makes anonymization simple (section 8) |

### 1.2 Configuration values (not hard-coded)

Stored in `app_settings` (section 4.9) so they can change without a release:

| Key | Default | Source |
|---|---|---|
| `hold_minutes` | 10 | FR-BKG-05 |
| `decision_window_minutes` | 30 | FR-PAY-14 |
| `otp_expiry_minutes` / `otp_max_attempts` | 5 / 3 | FR-AUTH-02 |
| `staff_visible_upcoming_days` | *not set (OI-15)* | FR-TKT-17 |
| `max_seats_per_booking` | *not set (OI-14)* | OI-14 |

------------------------------------------------------------------------

## 2. Entity-Relationship Diagrams

Diagrams show relationships only; columns are in section 4.

### 2.1 Catalog, auditoriums and scheduling

```mermaid
erDiagram
    CINEMAS ||--o{ AUDITORIUMS : has
    CINEMAS ||--o{ EVENT_TYPES : defines
    CINEMAS ||--o{ SEAT_CATEGORIES : defines
    AUDITORIUMS ||--o{ SEATS : contains
    SEAT_CATEGORIES ||--o{ SEATS : classifies
    AUDITORIUMS ||--o{ AUDITORIUM_CLOSURES : "closed by"
    EVENT_TYPES ||--o{ EVENTS : types
    EVENTS ||--o{ EVENT_PRICES : "default prices"
    EVENTS ||--o{ SHOWS : schedules
    AUDITORIUMS ||--o{ SHOWS : hosts
    SHOWS ||--o{ SHOW_PRICES : prices
    SHOWS ||--o{ SHOW_SEATS : inventory
    SEATS ||--o{ SHOW_SEATS : "instance of"
    SHOWS ||--o{ SHOW_SCHEDULE_CHANGES : "changed by"
    EVENTS ||--o| FINANCIAL_ARRANGEMENTS : "financed by"
    FINANCIAL_ARRANGEMENTS ||--o{ ORGANIZER_PAYMENTS : records
    EVENTS ||--o{ GUEST_INVITATIONS : invites
    HOSTING_INQUIRIES }o--o| EVENTS : "converted to"
```

### 2.2 Booking, payment and refund

```mermaid
erDiagram
    SHOWS ||--o{ RESERVATIONS : "booked for"
    RESERVATIONS ||--|{ RESERVATION_ITEMS : contains
    SHOW_SEATS ||--o{ RESERVATION_ITEMS : "reserved as"
    SHOW_SEATS }o--o| RESERVATIONS : "currently held/booked by"
    GUEST_INVITATIONS ||--o{ RESERVATIONS : authorizes
    RESERVATIONS ||--o{ PAYMENTS : "evidence submitted for"
    PAYMENTS ||--o{ PAYMENT_EVIDENCE : has
    PAYMENTS ||--o{ PAYMENT_VERIFICATION_ATTEMPTS : "verified by"
    PAYMENTS ||--o| PAYMENT_ALLOCATIONS : "consumed by"
    RESERVATIONS ||--o{ PAYMENT_ALLOCATIONS : "paid by"
    PAYMENTS ||--o{ PAYMENT_CORRECTIONS : "corrected by"
    PAYMENTS ||--o{ REFUNDS : "refunded by"
    PAYMENT_EVIDENCE }o--o| FILE_OBJECTS : stores
```

### 2.3 Tickets, check-in and customer follow-up

```mermaid
erDiagram
    RESERVATIONS ||--o{ TICKETS : issues
    SHOW_SEATS ||--o{ TICKETS : "one per seat"
    TICKETS ||--o{ CHECK_IN_RECORDS : "scanned/arrived/seated"
    STAFF_USERS ||--o{ CHECK_IN_RECORDS : performs
    SHOWS ||--o{ CANCELLATIONS : "cancelled by"
    EVENTS ||--o{ CANCELLATIONS : "cancelled by"
    RESERVATIONS ||--o{ CUSTOMER_FOLLOW_UPS : "needs"
    CANCELLATIONS ||--o{ CUSTOMER_FOLLOW_UPS : causes
    SHOW_SCHEDULE_CHANGES ||--o{ CUSTOMER_FOLLOW_UPS : causes
    CUSTOMER_FOLLOW_UPS ||--o{ FOLLOW_UP_ATTEMPTS : "contacted via"
```

### 2.4 Identity, access and platform

```mermaid
erDiagram
    CINEMAS ||--o{ STAFF_USERS : employs
    STAFF_USERS ||--o{ USER_SESSIONS : "signs in"
    STAFF_USERS ||--o{ STAFF_INVITATIONS : invites
    STAFF_USERS ||--o{ AUDIT_RECORDS : "acts in"
    CINEMAS ||--o{ APP_SETTINGS : configures
    CINEMAS ||--o{ NOTIFICATIONS : sends
    EMAIL_OTPS }o--o| STAFF_USERS : "MFA for"
    EMAIL_OTPS }o--o| GUEST_INVITATIONS : "verifies"
```

------------------------------------------------------------------------

## 3. Enumerations

| Enum | Values | Source |
|---|---|---|
| `user_role` | staff, admin, owner | 2.3 |
| `user_status` | invited, active, inactive | FR-STA-05 |
| `event_visibility` | public, invitation_only | FR-EVT-07 |
| `event_status` | draft, published, unpublished, cancelled | FR-EVT-03 |
| `financial_model` | standard, venue_rental, revenue_sharing | FR-FIN-01 |
| `show_status` | scheduled, cancelled, completed | 3.4 |
| `seat_state` | available, held, booked | 7.3 |
| `reservation_source` | online, walk_in | 6.1 |
| `reservation_status` | pending_payment, payment_verification_pending, **awaiting_customer_decision**, confirmed, completed, cancelled | 3.5, FR-BKG-20 |
| `reservation_cancel_reason` | hold_expired, verification_failed, decision_lapsed, refund_requested, show_cancelled, event_cancelled, schedule_change_rejected, closure, other | derived |
| `payment_source` | online, counter | 3.6 |
| `payment_method` | links_et, cash, bank_transfer, mobile_transfer | FR-PAY-20 |
| `payment_status` | pending, verification_pending, verified, failed, allocated, refund_requested, refund_processing, refunded, refund_failed | 3.6.2 |
| `evidence_kind` | receipt_screenshot, payment_link | FR-PAY-08 |
| `verification_result` | success, failed, timeout, error | FR-PAY-05 |
| `correction_status` | pending, approved, rejected | FR-PAY-31 |
| `refund_status` | requested, rejected, processing, refunded, failed | FR-REF-06 |
| `refund_reason` | customer_request, cancellation, schedule_change_rejected, auditorium_closure, unallocatable_payment | FR-REF-01 |
| `actor_type` | customer, staff_user, system | derived |
| `ticket_state` | valid, arrived, seated, cancelled | FR-TKT-16 |
| `ticket_cancel_reason` | show_cancelled, event_cancelled, refunded, schedule_change_rejected, closure, other | FR-TKT-16, BR-21 |
| `check_in_action` | scan, arrived, seated | FR-TKT-09 to 13 |
| `scan_result` | valid, already_checked_in, cancelled, not_found | FR-TKT-10, 15 |
| `otp_purpose` | admin_mfa, booking_retrieval, guest_verification | `EmailOTP` |
| `otp_status` | active, used, expired, locked | FR-AUTH-02 |
| `invitation_status` | active, revoked | FR-INV-05 |
| `inquiry_status` | pending, reviewing, approved, rejected | FR-INQ-03 |
| `message_status` | new, read, resolved | FR-CON-03 |
| `follow_up_cause` | cancellation, schedule_change | 6.1 |
| `follow_up_status` | open, contacted, decided, closed | 3.10 |
| `follow_up_decision` | accepted_new_schedule, rejected_new_schedule, refund_requested, no_decision | FR-CHG-06 |
| `notification_channel` | email, dashboard | FR-NOT-01 |
| `notification_status` | queued, sent, failed, read | FR-NOT-03 |
| `organizer_direction` | rental_received, organizer_paid | FR-FIN-02/03 |
| `file_category` | payment_evidence, ticket_pdf, poster, import_file, other | architecture 13 |

Derived invitation states (invited, verified, booked, expired, revoked; FR-INV-08) are computed from columns, not stored.

------------------------------------------------------------------------

## 4. Table Definitions

`id`, `created_at` and (where mutable) `updated_at` are omitted from every table. "FK" means a foreign key to the named table.

### 4.1 Identity and access

**`cinemas`** - branch / cinema (multi-branch ready)

| Column | Type | Notes |
|---|---|---|
| name | text | not null |
| address, phone, email | text | public contact details (FR-CON-05) |
| timezone | text | not null, default `Africa/Addis_Ababa` |
| is_active | boolean | default true |

**`staff_users`** - staff, admins, owner (not customers)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas, null | null only for `owner` (all branches) |
| role | user_role | not null |
| full_name | text | not null |
| email | text | not null, unique, lower-case |
| phone | text | |
| password_hash | text | Argon2id or bcrypt (NFR-SEC-02); null until invitation accepted |
| status | user_status | not null |
| failed_login_count | smallint | default 0 (brute-force protection) |
| locked_until | timestamptz | |
| last_login_at | timestamptz | |

Checks: `role = 'owner' OR cinema_id IS NOT NULL`. MFA is **derived from role** (required for admin and owner, not for staff; FR-AUTH-02/03), so it is not a column.

**`user_sessions`** - server-side sessions, inactivity expiry (NFR-SEC-04)

| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK staff_users | not null |
| refresh_token_hash | text | unique, never the raw token |
| ip, user_agent | text | |
| last_activity_at | timestamptz | not null |
| expires_at | timestamptz | not null |
| revoked_at | timestamptz | |

**`staff_invitations`** - staff/admin onboarding links (FR-STA-02..04, FR-AUTH-05)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| email | text | not null |
| role | user_role | `staff` (by admin) or `admin` (by owner) |
| invited_by | uuid FK staff_users | not null |
| token_hash | text | unique; single-use, time-limited |
| expires_at | timestamptz | not null |
| used_at, revoked_at | timestamptz | |

**`email_otps`** - all OTPs (admin MFA, booking retrieval, guest verification)

| Column | Type | Notes |
|---|---|---|
| purpose | otp_purpose | not null |
| email | text | not null |
| user_id | uuid FK staff_users | for `admin_mfa` |
| guest_invitation_id | uuid FK guest_invitations | for `guest_verification` |
| code_hash | text | not null; never the raw code |
| attempts | smallint | default 0 |
| max_attempts | smallint | default 3 |
| expires_at | timestamptz | created + 5 minutes |
| status | otp_status | not null |
| verified_at | timestamptz | |

**`customer_access_sessions`** - short-lived session after OTP booking retrieval (FR-BKG-19)

| Column | Type | Notes |
|---|---|---|
| email | text | not null; access limited to this email |
| token_hash | text | unique |
| expires_at | timestamptz | not null (short-lived) |

### 4.2 Catalog and auditoriums

**`event_types`** (FR-EVT-11): `cinema_id`, `name` (unique per cinema, case-insensitive), `is_active`. Seeded: Movies, Series, Festivals, Premieres, Special Events, Special Screenings.

**`seat_categories`**: `cinema_id`, `code`, `name`; case-insensitive unique (`cinema_id`, `code`) and (`cinema_id`, `name`). Data-driven so pricing tiers can change.

**`file_objects`** - metadata only; binaries live in private storage (local filesystem in development, private object storage in staging/production)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| cinema_id | uuid FK cinemas | |
| category | file_category | not null |
| storage_key | text | unique |
| original_name, mime_type | text | |
| size_bytes | bigint | |
| checksum_sha256 | text | |
| scan_status | text | pending / clean / infected / skipped |
| uploaded_by_user_id | uuid FK staff_users | null for customer uploads |
| created_at, updated_at | timestamptz | |

**`events`**

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| event_type_id | uuid FK event_types | not null |
| title | text | not null |
| description | text | |
| poster_file_id | uuid FK file_objects | nullable; private storage key is never exposed |
| duration_minutes | int | `> 0` |
| runs_from, runs_to | date | optional event dates |
| visibility | event_visibility | not null, default public |
| status | event_status | not null, default draft |
| financial_model | financial_model | not null, default standard |
| default_auditorium_id | uuid FK auditoriums | FR-EVT-06 |
| setup_buffer_minutes, cleanup_buffer_minutes | int | nullable per-event override (FR-SCH-11) |
| created_by | uuid FK staff_users | |

Rule: customers can see an event only when `status = 'published' AND visibility = 'public'` (FR-EVT-13).

**`event_prices`**: `event_id`, `seat_category_id`, `price`; unique (`event_id`, `seat_category_id`). Default prices copied to `show_prices` when a show is created (FR-EVT-08, FR-SCH-03).

**`auditoriums`**

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| name | text | unique per cinema |
| capacity | int | `> 0` |
| layout | jsonb | rendering data for the seat map (2D and 3D) |
| default_setup_minutes, default_cleanup_minutes | int | not null, default 0, `>= 0` (FR-SCH-11) |
| is_active | boolean | default true |

**`seats`**: `auditorium_id` (FK, cascade only while unused), `row_label`, `seat_number`, `seat_category_id`, `layout_x`, `layout_y`, `is_active`. Unique (`auditorium_id`, `row_label`, `seat_number`).

**`auditorium_closures`** (FR-AUD-04/05): `auditorium_id`, `reason`, `starts_at`, `ends_at`, `ended_early_at`, `created_by`. Check `ends_at > starts_at`.

### 4.3 Shows and inventory

**`shows`**

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| event_id | uuid FK events | not null |
| auditorium_id | uuid FK auditoriums | not null |
| starts_at, ends_at | timestamptz | not null, `ends_at > starts_at` |
| setup_minutes, cleanup_minutes | int | **effective** buffers, resolved at creation: show override, else event override, else auditorium default (FR-SCH-11) |
| occupied_from, occupied_to | timestamptz | maintained by trigger: `starts_at - setup`, `ends_at + cleanup` (FR-SCH-12) |
| status | show_status | not null, default scheduled |
| created_by | uuid FK staff_users | |

Constraint: **exclusion constraint on `(auditorium_id, tstzrange(occupied_from, occupied_to))` for non-cancelled shows** (section 5.1; BR-13, FR-SCH-10). Buffers are not shown to customers (FR-SCH-13).

**`show_prices`**: `show_id`, `seat_category_id`, `price`; unique (`show_id`, `seat_category_id`).

**`show_seats`** - the single seat-inventory table shared by online and walk-in sales (BR-02, FR-BKG-11)

| Column | Type | Notes |
|---|---|---|
| show_id | uuid FK shows | not null |
| seat_id | uuid FK seats | not null |
| row_label, seat_number | text, int | immutable seat-label snapshot at show creation |
| seat_category_id | uuid FK seat_categories | immutable pricing-category snapshot |
| layout_x, layout_y | double precision | immutable seat-position snapshot; nullable |
| state | seat_state | not null, default available |
| hold_expires_at | timestamptz | set while `held` and evidence not yet submitted; **NULL while held means protected by timely evidence** (section 5.2) |
| reservation_id | uuid FK reservations | current holder/owner |

Show creation copies these seat properties into `show_seats` in the same transaction. Later auditorium layout edits affect future shows only; existing show maps and prices use the snapshots.

Unique (`show_id`, `seat_id`) (NFR-INT-01). Checks: `state = 'available'` implies `reservation_id IS NULL AND hold_expires_at IS NULL`; `state = 'booked'` implies `reservation_id IS NOT NULL AND hold_expires_at IS NULL`. Rows are generated when a show is created, so later seat-layout edits do not alter existing shows.

**`show_schedule_changes`** (FR-CHG-01..03): `show_id`, `old_starts_at`, `old_ends_at`, `new_starts_at`, `new_ends_at`, `old_auditorium_id`, `new_auditorium_id`, `reason`, `changed_by`, `changed_at`. The auditorium columns cover closure resolution by moving a show.

### 4.4 Reservations

**`reservations`**

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| show_id | uuid FK shows | not null |
| public_reference | text | unique short booking code for customer lookups |
| source | reservation_source | not null |
| status | reservation_status | not null, default pending_payment |
| contact_name, contact_email, contact_phone | text | all required (FR-BKG-13); anonymizable |
| language | char(2) | en / am / om, for notifications |
| guest_invitation_id | uuid FK guest_invitations | for invitation-only events |
| created_by_user_id | uuid FK staff_users | required for walk-in (FR-WLK-09) |
| evidence_submitted_at | timestamptz | |
| decision_deadline_at | timestamptz | set when status is `awaiting_customer_decision` (created + 30 min) |
| confirmed_at, cancelled_at | timestamptz | |
| cancel_reason | reservation_cancel_reason | required when cancelled |
| anonymized_at | timestamptz | NFR-PRV-02 |

Checks: `source = 'walk_in'` implies `created_by_user_id IS NOT NULL`; `status = 'awaiting_customer_decision'` implies `decision_deadline_at IS NOT NULL`; `status = 'cancelled'` implies `cancel_reason IS NOT NULL`.

**`reservation_items`**: `reservation_id`, `show_seat_id`, `unit_price`; unique (`reservation_id`, `show_seat_id`). Keeps the seat/price history of a reservation even after the seat is released.

### 4.5 Payments, corrections and refunds

**`payments`**

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| submitted_reservation_id | uuid FK reservations | reservation the evidence was first submitted for |
| source | payment_source | not null |
| method | payment_method | not null |
| status | payment_status | not null, default pending |
| amount | numeric(12,2) | `> 0` |
| currency | char(3) | default `ETB` |
| provider_reference | text | Links.et transaction reference |
| receiver_account | text | expected receiver (FR-PAY-02) |
| provider_status | text | last provider status |
| recorded_by_user_id | uuid FK staff_users | required for counter payments |
| verified_at | timestamptz | |

Unique index on `provider_reference` where not null (BR-06, FR-PAY-06). Checks: `source = 'online'` implies `method = 'links_et'`; `source = 'counter'` implies `method IN ('cash','bank_transfer','mobile_transfer') AND recorded_by_user_id IS NOT NULL` (FR-PAY-20..22). Staff cannot set an online payment to `verified` (BR-18) - enforced in the application service and by role grants.

**`payment_evidence`**: `payment_id`, `kind`, `file_object_id` (screenshot), `payment_url` (link), `submitted_at`. Check: screenshot requires `file_object_id`; link requires `payment_url`.

**`payment_verification_attempts`** (append-only; FR-PAY-05): `payment_id`, `attempt_no`, `requested_at`, `responded_at`, `result`, `error_code`, `provider_response` (jsonb, redacted summary). Unique (`payment_id`, `attempt_no`).

**`payment_allocations`** - the one-payment-one-booking rule (BR-06/07, FR-PAY-03/07)

| Column | Type | Notes |
|---|---|---|
| payment_id | uuid FK payments | not null, **unique** |
| reservation_id | uuid FK reservations | not null |
| allocated_amount | numeric(12,2) | |
| allocated_at | timestamptz | not null |

A payment can be consumed once; a reservation may have several payments (extra amount collected separately, FR-PAY-13).

**`payment_corrections`** (FR-PAY-30..33): `payment_id`, `requested_by`, `requested_value`, `reason`, `status`, `approved_value`, `reviewed_by`, `reviewed_at`. The original `payments` row is never edited; the effective amount comes from view `v_payment_effective_amount` (section 5.7).

**`refunds`** (manual workflow, FR-REF-01..11)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| payment_id | uuid FK payments | not null |
| reservation_id | uuid FK reservations | |
| amount | numeric(12,2) | `> 0` |
| reason | refund_reason | not null |
| status | refund_status | not null, default requested |
| requested_by_type | actor_type | customer / staff_user / system |
| requested_by_user_id | uuid FK staff_users | |
| requested_at | timestamptz | not null |
| reviewed_by | uuid FK staff_users | authorized Admin (Finance duty) |
| reviewed_at | timestamptz | |
| rejection_reason | text | required when `rejected` (FR-REF-03) |
| processed_by | uuid FK staff_users | |
| channel | text | provider dashboard or other channel |
| transaction_reference | text | refund transaction reference |
| refunded_at | timestamptz | |
| failure_reason | text | required when `failed` |

Unique index on `transaction_reference` where not null (FR-REF-07). Cumulative-amount cap by trigger (section 5.5). Approval moves `requested` to `processing` (FR-REF-06); `rejected` returns the payment to `verified` if it was unallocated.

### 4.6 Tickets and check-in

**`tickets`** - one per confirmed seat (BR-09, FR-TKT-02)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| reservation_id | uuid FK reservations | not null |
| show_id | uuid FK shows | denormalized for fast scan screens |
| show_seat_id | uuid FK show_seats | not null |
| token_hash | text | unique; SHA-256 of a random 128-bit token. The QR holds only the raw token (FR-TKT-03/04) |
| state | ticket_state | not null, default valid |
| cancel_reason | ticket_cancel_reason | required when cancelled (BR-21) |
| issued_at, cancelled_at | timestamptz | |

Unique partial index on `show_seat_id` where `state <> 'cancelled'`. Check: `(state = 'cancelled') = (cancel_reason IS NOT NULL)`.

**`check_in_records`** (append-only; FR-TKT-14/15)

| Column | Type | Notes |
|---|---|---|
| ticket_id | uuid FK tickets | not null |
| action | check_in_action | scan, arrived, seated |
| result | scan_result | for scans |
| staff_user_id | uuid FK staff_users | not null |
| method | text | camera / manual_lookup |
| occurred_at | timestamptz | not null |

Unique (`ticket_id`, `action`) where `action IN ('arrived','seated')`, so a repeated scan can never create a second check-in. Scan attempts are logged as `scan` rows with their result.

### 4.7 Invitations and import

**`guest_invitations`** (FR-INV-01..09)

| Column | Type | Notes |
|---|---|---|
| event_id | uuid FK events | not null |
| guest_name | text | |
| email | text | not null |
| token_hash | text | unique; unguessable link token |
| status | invitation_status | default active |
| expires_at | timestamptz | |
| max_bookings, max_seats | int | nullable limits (OI-14) |
| bookings_used, seats_used | int | default 0; `<= max` when set |
| verified_at | timestamptz | set after OTP |
| revoked_at, revoked_by | timestamptz / uuid | |
| import_batch_id | uuid FK guest_import_batches | |
| created_by | uuid FK staff_users | |

Unique (`event_id`, `email`).

**`guest_import_batches`**: `event_id`, `uploaded_by`, `file_object_id`, `total_rows`, `accepted_rows`, `rejected_rows`, `duplicate_rows`, `report` (jsonb), `status` (FR-INV-02; template pending OI-12).

### 4.8 Cancellations, follow-up and communication

**`cancellations`** (FR-CAN-01..04)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| event_id | uuid FK events | not null |
| show_id | uuid FK shows | null = whole event |
| auditorium_closure_id | uuid FK auditorium_closures | set when caused by a closure (FR-AUD-07) |
| reason | text | |
| cancelled_by | uuid FK staff_users | not null |
| cancelled_at | timestamptz | not null |
| message_subject, message_body | text | admin-composed email |
| message_approved_by | uuid FK staff_users | **required before send** (BR-19) |
| message_approved_at, message_sent_at | timestamptz | |

**`customer_follow_ups`** (FR-CAN-05..07, FR-CHG-04..06)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | not null |
| reservation_id | uuid FK reservations | not null |
| cause | follow_up_cause | not null |
| cancellation_id | uuid FK cancellations | |
| schedule_change_id | uuid FK show_schedule_changes | |
| status | follow_up_status | default open |
| assigned_to_user_id | uuid FK staff_users | |
| decision | follow_up_decision | |
| decided_at | timestamptz | |
| notes | text | |

Check: exactly one of `cancellation_id`, `schedule_change_id` is set and matches `cause`. Unique per (`reservation_id`, source).

**`follow_up_attempts`**: `follow_up_id`, `staff_user_id`, `attempted_at`, `channel` (default phone), `outcome`, `customer_response`.

**`notifications`** (FR-NOT-01..03)

| Column | Type | Notes |
|---|---|---|
| cinema_id | uuid FK cinemas | |
| channel | notification_channel | not null |
| type | text | e.g. booking_confirmation, ticket, refund_outcome, cancellation, schedule_change |
| recipient_user_id | uuid FK staff_users | dashboard notifications |
| recipient_role | user_role | role-wide dashboard notifications |
| recipient_email | text | email notifications |
| language | char(2) | |
| related_entity_type, related_entity_id | text / uuid | |
| payload | jsonb | template variables, no secrets |
| status | notification_status | default queued |
| attempts | int | default 0 |
| last_error | text | |
| sent_at, read_at | timestamptz | |

**`hosting_inquiries`** (FR-INQ-01..05): `applicant_name`, `organization_name`, `email`, `phone`, `proposed_title`, `description`, `expected_attendance`, `preferred_start_at`, `additional_requirements`, `status` (default pending), `reviewed_by`, `converted_event_id`. Approval does not create an event (BR-20).

**`contact_messages`** (FR-CON-01..04): `sender_name`, `email`, `phone`, `subject`, `message`, `status` (default new), `handled_by`, `handled_at`.

### 4.9 Event finance, settings, audit, platform

**`financial_arrangements`** (FR-FIN-01..05)

| Column | Type | Notes |
|---|---|---|
| event_id | uuid FK events | not null, unique |
| model | financial_model | `venue_rental` or `revenue_sharing` |
| organizer_name, organizer_contact | text | |
| rental_amount | numeric(12,2) | required for `venue_rental` |
| organizer_share_pct | numeric(5,2) | `0..100`, required for `revenue_sharing` |
| terms | jsonb | extension point for future models (FR-FIN-04) |
| created_by | uuid FK staff_users | |

**`organizer_payments`** (append-only): `arrangement_id`, `direction`, `amount`, `paid_at`, `reference`, `recorded_by`, `note`, `reverses_id` (corrections are new linked rows, BR-14).

**`app_settings`**: `cinema_id`, `key`, `value` (jsonb), `updated_by`; unique (`cinema_id`, `key`).

**`audit_records`** (append-only; AUD-01..05)

| Column | Type | Notes |
|---|---|---|
| id | bigint identity | primary key |
| cinema_id | uuid | |
| occurred_at | timestamptz | not null, default now() |
| actor_type | actor_type | not null |
| actor_user_id | uuid | null for customer/system |
| action | text | not null, e.g. `refund.approved` |
| entity_type, entity_id | text / uuid | |
| before_data, after_data | jsonb | sensitive fields redacted |
| request_id | text | correlation id |
| ip | inet | |

Technical errors go to the logging stack, not this table (AUD-05).

**`idempotency_keys`**: `scope`, `key`, `request_hash`, `response` (jsonb), `expires_at`; unique (`scope`, `key`). Used for retryable operations (NFR-INT-03, architecture 15).

------------------------------------------------------------------------

## 5. Critical Constraints and Transactional Patterns

These rules must live in PostgreSQL, not only in application code (NFR-INT-01, architecture 7 and 8). Prisma cannot express most of them, so they ship as hand-written SQL migrations (section 9).

### 5.1 No overlapping shows (BR-13, FR-SCH-10, FR-SCH-12)

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- keep occupied_from/to in sync: start - setup buffer, end + cleanup buffer
CREATE FUNCTION shows_set_occupied() RETURNS trigger AS $$
BEGIN
  NEW.occupied_from := NEW.starts_at - make_interval(mins => NEW.setup_minutes);
  NEW.occupied_to   := NEW.ends_at   + make_interval(mins => NEW.cleanup_minutes);
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER shows_occupied_bi BEFORE INSERT OR UPDATE ON shows
  FOR EACH ROW EXECUTE FUNCTION shows_set_occupied();

ALTER TABLE shows ADD CONSTRAINT shows_no_overlap
  EXCLUDE USING gist (
    auditorium_id WITH =,
    tstzrange(occupied_from, occupied_to) WITH &&
  ) WHERE (status <> 'cancelled');
```

Different auditoriums may overlap (FR-SCH-05). Changing a buffer never rewrites existing shows silently: a job re-checks them and flags conflicts (FR-SCH-13).

### 5.2 Seat holds, expiry and timely evidence (BR-03/04/05, FR-BKG-05..10)

A seat is **available** when:

```sql
state = 'available'
OR (state = 'held' AND hold_expires_at IS NOT NULL AND hold_expires_at < now())
```

so correctness never depends on the expiry job having run (ADR-020). `hold_expires_at IS NULL` on a held seat means evidence was submitted in time and the seat is protected while verification is pending (NFR-REL-01).

**Hold (all-or-nothing, concurrency-safe).** Row locks make the second concurrent request re-evaluate the `WHERE` after the first commits, so exactly one wins:

```sql
UPDATE show_seats
SET state = 'held', reservation_id = $reservation,
    hold_expires_at = now() + make_interval(mins => $hold_minutes)
WHERE show_id = $show AND seat_id = ANY($seat_ids)
  AND (state = 'available'
       OR (state = 'held' AND hold_expires_at IS NOT NULL AND hold_expires_at < now()))
RETURNING id;
-- if rows returned <> number of requested seats: ROLLBACK -> "seat unavailable"
```

**Evidence submitted in time** (same transaction as inserting `payment_evidence` and setting `reservations.evidence_submitted_at`):

```sql
UPDATE show_seats SET hold_expires_at = NULL
WHERE reservation_id = $reservation AND state = 'held' AND hold_expires_at > now();
-- fewer rows than seats => evidence was late; do not protect the hold
```

**Confirm after verification** (inside the payment-allocation transaction, 5.3):

```sql
UPDATE show_seats SET state = 'booked', hold_expires_at = NULL
WHERE reservation_id = $reservation AND state = 'held';
-- fewer rows than reservation_items => seats lost: set reservation to
-- awaiting_customer_decision (30-minute window, FR-BKG-20); payment stays 'verified'
```

**Release** (failed verification, no evidence by expiry, cancellation): set `state = 'available', reservation_id = NULL, hold_expires_at = NULL`. The reconciliation job marks reservations whose seats were taken over as `cancelled / hold_expired`.

### 5.3 One payment, one booking (BR-06/07, FR-PAY-03/07/12)

```sql
CREATE UNIQUE INDEX payments_provider_reference_uq
  ON payments (provider_reference) WHERE provider_reference IS NOT NULL;

-- allocation = consumption; UNIQUE makes a second consumption impossible
ALTER TABLE payment_allocations ADD CONSTRAINT payment_allocations_payment_uq UNIQUE (payment_id);
```

Allocation transaction: `SELECT ... FROM payments WHERE id = $p FOR UPDATE`; require `status = 'verified'` and no refund in progress; insert the allocation; set `payments.status = 'allocated'`; book seats; set reservation `confirmed`; issue tickets (jobs generate PDFs afterwards). Reusing a verified payment for new seats (FR-PAY-10/11) creates a **new** reservation and allocates the same payment to it; the old reservation moves to `cancelled`.

### 5.4 Append-only tables (BR-14, NFR-SEC-07, AUD-03)

```sql
CREATE FUNCTION forbid_update_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;

-- apply to: audit_records, payment_verification_attempts, check_in_records,
--           organizer_payments, payment_allocations, show_schedule_changes
CREATE TRIGGER audit_records_ro BEFORE UPDATE OR DELETE ON audit_records
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();
```

Also `REVOKE UPDATE, DELETE, TRUNCATE` on these tables from the application role. Corrections are new rows (`payment_corrections`, `organizer_payments.reverses_id`).

### 5.5 Refund limits (FR-REF-07/08)

```sql
CREATE FUNCTION refunds_check_cap() RETURNS trigger AS $$
DECLARE pay numeric; used numeric;
BEGIN
  PERFORM 1 FROM payments WHERE id = NEW.payment_id FOR UPDATE;  -- serialize per payment
  SELECT effective_amount INTO pay FROM v_payment_effective_amount
   WHERE payment_id = NEW.payment_id;
  SELECT COALESCE(SUM(amount),0) INTO used FROM refunds
   WHERE payment_id = NEW.payment_id AND id <> NEW.id
     AND status IN ('requested','processing','refunded');
  IF used + NEW.amount > pay THEN
    RAISE EXCEPTION 'refund exceeds payment amount';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER refunds_cap_biu BEFORE INSERT OR UPDATE OF amount, status ON refunds
  FOR EACH ROW EXECUTE FUNCTION refunds_check_cap();

CREATE UNIQUE INDEX refunds_txn_ref_uq ON refunds (transaction_reference)
  WHERE transaction_reference IS NOT NULL;
```

A payment with a pending or completed refund is not reusable: the allocation transaction rejects it (5.3), and the payment status mirrors the refund status (`refund_requested` / `refund_processing` / `refunded`).

### 5.6 Tickets and check-in (BR-09..12, FR-TKT-15)

```sql
CREATE UNIQUE INDEX tickets_active_seat_uq ON tickets (show_seat_id) WHERE state <> 'cancelled';
CREATE UNIQUE INDEX checkin_once_uq ON check_in_records (ticket_id, action)
  WHERE action IN ('arrived','seated');
ALTER TABLE tickets ADD CONSTRAINT tickets_cancel_reason_ck
  CHECK ((state = 'cancelled') = (cancel_reason IS NOT NULL));
```

QR validation looks up `token_hash` (unique index) so it stays well under 2 seconds (NFR-PERF-04). Marking arrived and seated are separate operations; scanning alone changes nothing (BR-11/12).

### 5.7 Views

```sql
-- effective payment amount after approved corrections (original row untouched)
CREATE VIEW v_payment_effective_amount AS
SELECT p.id AS payment_id,
       COALESCE((SELECT c.approved_value FROM payment_corrections c
                 WHERE c.payment_id = p.id AND c.status = 'approved'
                 ORDER BY c.reviewed_at DESC LIMIT 1), p.amount) AS effective_amount
FROM payments p;

-- closure conflicts: shows that overlap a closure and are not yet cancelled/moved (FR-AUD-08)
CREATE VIEW v_closure_conflicts AS
SELECT s.id AS show_id, c.id AS closure_id, s.auditorium_id
FROM shows s
JOIN auditorium_closures c
  ON c.auditorium_id = s.auditorium_id
 AND tstzrange(s.starts_at, s.ends_at) && tstzrange(c.starts_at, COALESCE(c.ended_early_at, c.ends_at))
WHERE s.status = 'scheduled';
```

Staff visibility (FR-TKT-17): shows with `starts_at` between today (cinema timezone) and today + `staff_visible_upcoming_days`.

------------------------------------------------------------------------

## 6. Index Plan

Primary keys, unique constraints and foreign-key indexes are assumed. Foreign-key columns used in joins get an index (PostgreSQL does not create them automatically).

| Table | Index | Purpose |
|---|---|---|
| events | (cinema_id, status, visibility) | public event listing |
| shows | (event_id, starts_at); (auditorium_id, starts_at); gist exclusion (5.1) | show lists, scheduling |
| show_seats | unique (show_id, seat_id); (show_id, state); (reservation_id); partial (hold_expires_at) WHERE state = 'held' AND hold_expires_at IS NOT NULL | seat map, holds, expiry job |
| reservations | (show_id, status); (lower contact_email); (public_reference) unique; (status, decision_deadline_at) WHERE status = 'awaiting_customer_decision' | booking retrieval, window job |
| reservation_items | (show_seat_id) | seat to booking lookup |
| payments | unique provider_reference; (status, created_at); (submitted_reservation_id) | verification queue, failed list |
| payment_verification_attempts | (payment_id, attempt_no) unique | retry history |
| refunds | (status, requested_at); (payment_id); unique transaction_reference | refund queue (FR-REF-09) |
| tickets | unique token_hash; (reservation_id); (show_id, state) | scan, ticket list, attendance |
| check_in_records | (ticket_id); (staff_user_id, occurred_at) | history, staff activity report |
| guest_invitations | unique token_hash; unique (event_id, email) | link access |
| email_otps | (email, purpose, created_at DESC) | OTP lookup and rate limiting |
| customer_follow_ups | (status, assigned_to_user_id); (reservation_id) | staff task list |
| notifications | (status, queued_at); (recipient_user_id, read_at) | queue and dashboard |
| audit_records | (entity_type, entity_id, occurred_at); (actor_user_id, occurred_at) | audit review |
| payments / refunds / reservations | (cinema_id, created_at) | date-range reports (NFR-PERF-05) |

Reports (FR-RPT) read from these tables; if they exceed the 5-second target, add materialized views or the `report aggregation` job (architecture 12).

------------------------------------------------------------------------

## 7. SRS Traceability

| SRS area | Main tables |
|---|---|
| 3.1 Events, 3.1.1 Invitations | event_types, events, event_prices, guest_invitations, guest_import_batches, email_otps |
| 3.2 Hosting inquiries | hosting_inquiries |
| 3.3 Auditoriums and seats | auditoriums, seats, seat_categories, auditorium_closures, v_closure_conflicts |
| 3.4 Show scheduling | shows (exclusion constraint), show_prices, show_schedule_changes |
| 3.5 Booking | reservations, reservation_items, show_seats, customer_access_sessions |
| 3.6 Payments, corrections, refunds | payments, payment_evidence, payment_verification_attempts, payment_allocations, payment_corrections, refunds |
| 3.7 / 3.8 Tickets, check-in | tickets, check_in_records |
| 3.9 Walk-in sales | reservations (source = walk_in), payments (source = counter), show_seats |
| 3.10 / 3.11 Cancellation, schedule change | cancellations, show_schedule_changes, customer_follow_ups, follow_up_attempts |
| 3.12 Event finance | financial_arrangements, organizer_payments |
| 3.13 Reporting | read queries and views over the tables above |
| 3.14 Contact | contact_messages |
| 3.15 Staff and authentication | staff_users, user_sessions, staff_invitations, email_otps |
| 3.16 Notifications | notifications |
| 9 Audit | audit_records |
| NFR-ARCH-01 multi-branch | `cinema_id` on tenant tables, cinemas |
| NFR-RET-01, NFR-PRV-02 | `anonymized_at` columns, section 8 |

------------------------------------------------------------------------

## 8. Retention, Privacy and Growth

-   **Retention:** indefinite for all records initially (NFR-RET-01). No cron deletes anything. The schema keeps categories separable so per-category policies can be added later.
-   **Anonymization (NFR-PRV-02):** a controlled procedure (Owner-approved, audited) overwrites personal fields in place and sets `anonymized_at`, keeping amounts, dates, and references: `reservations.contact_*`, `guest_invitations.guest_name/email`, `hosting_inquiries`, `contact_messages`, `email_otps.email`, and evidence files in object storage. Financial rows stay intact. Legal review is pending (OI-11).
-   **Growth:** with indefinite retention, `audit_records`, `notifications`, `payment_verification_attempts`, and `check_in_records` grow without bound. Plan monthly range partitioning on `audit_records` (by `occurred_at`) from the start; the others can be partitioned later. Archiving must preserve append-only guarantees.
-   **Backups:** managed PostgreSQL with PITR/WAL archiving to meet RPO <= 15 minutes and RTO <= 1 hour (NFR-BKP-01..03); restore tests per architecture 18.
-   **Sensitive data:** payment evidence files and ticket PDFs are in private object storage; the database holds metadata only. Tokens, OTPs, and passwords are stored hashed.

------------------------------------------------------------------------

## 9. Implementation Notes for Prisma

| Concern | Approach |
|---|---|
| Enums | Prisma `enum` mapped to PostgreSQL enums |
| Exclusion constraint (5.1), triggers (5.1, 5.4, 5.5), views (5.7) | Hand-written SQL in a Prisma migration (`migration.sql`); keep them in the repo and reviewed like code |
| Partial unique indexes | Raw SQL migration (Prisma only models plain `@@unique`) |
| CHECK constraints | Raw SQL migration |
| Hold/confirm updates (5.2) | `$queryRaw` / `$executeRaw` inside `prisma.$transaction` |
| Row locks (`FOR UPDATE`) | `$queryRaw` inside an interactive transaction |
| App DB role | Separate migration role (DDL) and runtime role without UPDATE/DELETE on append-only tables |
| Drift | CI runs `prisma migrate diff` so raw-SQL objects are not dropped by later migrations |

Concurrency tests are mandatory (NFR-TST-02): many parallel hold requests for one seat must yield exactly one winner, and parallel allocations of one payment must yield exactly one allocation.

------------------------------------------------------------------------

## 10. Open Design Questions

| # | Question | Impact |
|---|---|---|
| D-1 | **Reallocating a verified payment to a cheaper booking:** the SRS covers a higher total (extra collected) but not a lower one. Refund the difference, forfeit it, or forbid cheaper reallocation? | `payment_allocations.allocated_amount`, refunds |
| D-2 | **Late evidence:** the SRS implies a customer can still pay after the hold expired (FR-PAY-10), leading to the 30-minute window. Confirm that evidence submitted after expiry is accepted and verified. | reservation transitions, 5.2 |
| D-3 | **Content translations:** are event titles and descriptions needed in Amharic and Afaan Oromo, or only the UI? If yes, add `event_translations`. | events |
| D-4 | **VAT/tax:** not mentioned in the SRS. Is VAT included in prices or reported separately? | payments, reports |
| D-5 | **Seat-layout changes** after shows exist: show-seat identity, category and position are snapshotted at show creation; layout edits apply only to future shows. | seats, show_seats |
| D-6 | **QR token format:** random 128-bit token (this design) vs signed token (architecture item 14). | tickets |
| D-7 | **No customers table:** confirm that contact snapshots on reservations are enough, with no cross-booking customer profile. | reservations |
| D-8 | Open SRS items that affect data: max seats per booking and default invitation limit (OI-14), staff visibility days (OI-15), bulk-import template (OI-12), default buffers (OI-13). | `app_settings`, guest_import_batches |

------------------------------------------------------------------------

**End of document**
