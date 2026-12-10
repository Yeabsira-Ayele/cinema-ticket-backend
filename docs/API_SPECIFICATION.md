# Cinema Ticket Booking System

## API Specification

**Document:** `API_SPECIFICATION.md`
**Version:** 1.0 (Draft for review)
**Date:** 26 November 2026
**Based on:** SRS v1.2, `DATABASE_DESIGN.md` v1.0, `SYSTEM_ARCHITECTURE.md` v1.1, and the clarification decisions A1-A10 given by the project owner on 26 November 2026.

SRS identifiers (FR-, NFR-, BR-, OI-), database design items (D-n) and architecture ADRs are cited in parentheses. Items that are **not** decided by the source documents or by the owner's answers are marked **[OPEN Q-nn]** and collected in section 11. Nothing marked OPEN is silently decided; where an endpoint must exist for the workflow to be described, the spec states the proposed behaviour and labels it **Proposed**.

---

## Table of Contents

1. Overview and Conventions
2. Authentication and Authorization
3. Standard Formats: Envelope, Pagination, Errors
4. Cross-Cutting Behaviour: Idempotency, Concurrency, Uploads, Rate Limits, i18n
5. Endpoints by Module
6. External Integrations and Webhooks
7. Real-Time (WebSocket) Contract
8. Security Requirements
9. Traceability: Endpoints to SRS and Database
10. Required Changes to Existing Documents
11. Unresolved Questions and Assumptions
12. Cross-Check Result

---

# 1. Overview and Conventions

## 1.1 Decisions applied from the owner's answers

| # | Decision | Effect on this spec |
|---|---|---|
| A1 | Screenshot: customer uploads a receipt; Links.et extracts the transaction reference (OCR) and verifies it. Payment URL: customer submits a receipt URL; Links.et verifies it. The customer never types a reference. Webhooks are the primary method, polling the fallback. Endpoint `POST /api/v1/webhooks/links`; signatures verified; duplicate transactions rejected. Tickets are issued only after amount, receiver and status are confirmed. | 5.4, 6.1 |
| A2 | Secret random `reservation_token` returned once at hold creation, stored hashed as `reservation_token_hash`, required for reservation-specific public endpoints, never in URLs or logs. | 2.3, 5.3 |
| A3 | Payment verification status and tickets are available only after email OTP, and by email. | 5.4, 5.5 |
| A4 | Every Admin is "authorized"; there is no permission flag. | 2.5 |
| A6 | Single cinema now, `cinema_id` kept on tables. Public requests resolve `cinema_id` from server configuration; admin requests from the authenticated user. No `X-Cinema-Id` header is accepted. | 1.5 |
| A7 | Refund eligibility: (1) cinema cancels the program, (2) cinema changes the schedule and the customer cannot accept, (3) payment succeeded but no seat was obtained. Ticket stays valid on refund request, becomes invalid at refund approval, stays valid on rejection. | 5.11, 5.5 |
| A8 | Schedule change and cancellation: admin writes the message, reviews and approves it, clicks Send. No customer notification before that. Cancellation Send also creates refund requests for all paid reservations, invalidates tickets and QR codes, and emails the customers. | 5.8, 5.9 |
| A9 | One atomic walk-in endpoint reusing the existing reservation and booking services. | 5.12 |
| A10 | One session system (`customer_access_sessions`) with an optional `invitation_id`. | 5.6, 10 |

**Not answered by the owner (defaults are taken as marked, and listed in section 11):** A5 (authentication transport), the section C conventions (taken as proposed), and the section D yes/no items (taken as proposed).

## 1.2 Base URL and versioning

| Item | Value |
|---|---|
| Base path | `/api/v1` (architecture 15). Environment host names are defined in `DEPLOYMENT_GUIDE.md` |
| Versioning | URL path versioning. Breaking changes create `/api/v2`. Additive changes (new optional fields, new endpoints) stay in `v1`. Clients must ignore unknown response fields |
| Transport | HTTPS only (NFR-SEC-01). HTTP is redirected or refused |
| Content type | `application/json; charset=utf-8`, except multipart uploads (section 4.4) |
| Documentation | The implementation exposes OpenAPI/Swagger generated from DTOs (architecture 15). This document is the contract the OpenAPI file must match |

## 1.3 Path families

| Prefix | Audience | Credential |
|---|---|---|
| `/auth/*` | Staff, Admin, Owner sign-in | Credentials, then OTP for Admin/Owner |
| `/public/*` | Customers and guests, no account | None, `X-Reservation-Token`, or `X-Customer-Session` as stated per endpoint |
| `/my/*` | Customer after email OTP | `X-Customer-Session` |
| `/staff/*` | Operations usable by Staff, Admin and Owner | Bearer access token |
| `/admin/*` | Management usable by Admin and Owner (a few Owner-only, marked) | Bearer access token |
| `/webhooks/*` | External providers | Provider signature |
| `/health/*` | Monitoring | None |

Staff-level capabilities are available to Admin and Owner too (SRS 2.3), so shared operations live under `/staff/*` and are not duplicated under `/admin/*`.

## 1.4 General conventions

| Topic | Convention |
|---|---|
| JSON naming | `camelCase` in JSON. Database `snake_case` is mapped by the API layer |
| Identifiers | UUID strings. `publicReference` is a short human-facing booking code, never a credential |
| Timestamps | ISO 8601 in UTC with `Z`, for example `2026-12-05T15:30:00Z`. Clients present them in the cinema timezone (`Africa/Addis_Ababa`, returned by `GET /public/cinema`). Query parameters of type `date` (`YYYY-MM-DD`) are interpreted in the cinema timezone |
| Money | Decimal **strings** with two decimals, plus `currency` (default `ETB`), for example `"350.00"`. Never JSON numbers |
| Enumerations | Lower-case snake_case values exactly as in `DATABASE_DESIGN.md` section 3 |
| Language | Request header `Accept-Language: en | am | om`. Responses with translatable text (errors, emails) use it. `language` stored on a reservation (FR-BKG-13 derived, DB `reservations.language`) drives notification language |
| Booleans/nulls | Absent optional fields are omitted or `null`; clients must tolerate both |
| Deletes | No hard deletes of business records. "Remove" means status change (`inactive`, `revoked`, `unpublished`) |
| Request tracing | Every response carries `X-Request-Id`. A client-provided `X-Request-Id` (max 64 chars) is echoed. The value is stored as `audit_records.request_id` |

## 1.5 Cinema scoping (decision A6)

- Public endpoints never accept a cinema identifier; the server resolves it from configuration (single cinema).
- Back-office endpoints resolve `cinema_id` from the authenticated user's `staff_users.cinema_id`. The Owner has `cinema_id = null` (all branches); until multiple branches exist, the Owner is scoped to the configured cinema.
- No `X-Cinema-Id` header and no `cinemaId` request field is accepted anywhere. If sent, it is ignored and a warning is logged.
- Every query is filtered by the resolved `cinema_id` on tenant-scoped tables, so adding branches later needs no endpoint change.

---

# 2. Authentication and Authorization

## 2.1 Credential types

| Code | Credential | Carried in | Issued by | Used for |
|---|---|---|---|---|
| **P** | none | - | - | Public catalog, seat map, forms, OTP requests |
| **T** | `reservationToken` | Header `X-Reservation-Token` | `POST /public/shows/{showId}/reservations` (returned **once**) | One reservation: evidence upload, countdown, reallocation, refund request |
| **C** | Customer session token | Header `X-Customer-Session` | `POST /public/otp/verify` | Booking history, tickets, payment status |
| **G** | Guest session token | Header `X-Customer-Session` (same system, `invitation_id` set) | `POST /public/invitations/otp/verify` | Invitation-only events and bookings |
| **S / A / O** | Staff / Admin / Owner access token | Header `Authorization: Bearer <accessToken>` | `/auth/login` (+ MFA) | Back office |
| **W** | Provider signature | Header `X-Links-Signature` | Links.et | `POST /webhooks/links` |

`S+` = Staff, Admin or Owner. `A+` = Admin or Owner. `O` = Owner only.

## 2.2 Customer and guest sessions (C and G)

- Created after a successful email OTP (5-minute expiry, 3 attempts; FR-AUTH-02, FR-BKG-17, FR-INV-04).
- One table, `customer_access_sessions`: `invitation_id IS NULL` is a public customer (C); `invitation_id` set is an invitation guest (G) (decision A10). The session token is random, returned once, stored hashed (`token_hash`).
- A session is limited to its `email` (FR-BKG-19). A guest session is additionally limited to the booking permissions of its invitation.
- Lifetime is short and configurable; the value is not defined in the SRS **[OPEN Q-12]**.
- Revoking an invitation invalidates its guest sessions immediately: session validation checks `guest_invitations.status = 'active'` and `revoked_at IS NULL` on every request (no separate revoke column needed).
- Logout: `DELETE /public/session`.

## 2.3 Reservation token (T) (decision A2)

1. A cryptographically secure random token (at least 128 bits) is generated when the hold is created.
2. It is returned once in the `201` response as `reservationToken`.
3. Only its hash is stored (`reservations.reservation_token_hash`, **new column**, see section 10).
4. It is sent only in the `X-Reservation-Token` header. It must never appear in URLs, query strings, logs or error bodies; log redaction must cover this header.
5. A token is valid only for the one reservation it was issued for. A wrong or missing token returns `404 NOT_FOUND` for an existing reservation id (no enumeration).
6. **Mutating endpoints** (evidence submission, reallocation, refund request) accept the token only while the reservation is in an active status: `pending_payment`, `payment_verification_pending`, `awaiting_customer_decision`.
7. **The read endpoint** `GET /public/reservations/{id}` returns the minimal status view (section 5.3) until `reservation_token_expires_at`. **Proposed:** that timestamp is set to the show's `ends_at` at issuance **[OPEN Q-1]**.
8. After confirmation, tickets and payment verification status are available only through the OTP flow and email (decision A3). The token never grants access to tickets.

Endpoints that take a token also accept a valid customer session (C) whose email matches `contact_email`, so a customer who verified by OTP can still act on a reservation after the token is lost.

## 2.4 Back-office authentication (S, A, O) — **Proposed, owner did not answer A5 [OPEN Q-2]**

Proposed transport, consistent with `user_sessions.refresh_token_hash` in the database design:

| Item | Proposal |
|---|---|
| Access token | Short-lived, sent as `Authorization: Bearer`. Lifetime is configuration |
| Refresh token | Opaque random value in an `httpOnly; Secure; SameSite=Strict` cookie `refresh_token`, `Path=/api/v1/auth`. Only its hash is stored. **Rotated on every refresh**; reuse of an old refresh token revokes the session |
| CSRF | The cookie is sent only to `/auth/refresh` and `/auth/logout`. Those two endpoints require the header `X-Requested-With: XMLHttpRequest` and a valid `Origin`. All other endpoints use the Bearer header, so they are not CSRF-exposed |
| Inactivity expiry | `user_sessions.last_activity_at` is updated on use; a session idle longer than the configured timeout is rejected with `401 SESSION_EXPIRED` (NFR-SEC-04). The timeout value is not defined **[OPEN Q-12]** |
| Brute force | `failed_login_count` and `locked_until`. Locked accounts return `423 ACCOUNT_LOCKED` |
| MFA | Required for Admin and Owner (FR-AUTH-02), not for Staff (FR-AUTH-03). Derived from role |

If the owner chooses server sessions in cookies instead, only `2.4`, `5.1` and the CSRF rule in section 8 change.

## 2.5 Authorization rules

- Authorization is enforced by backend guards and services on every endpoint (NFR-SEC-03). UI hiding is not a control.
- Roles: Staff, Admin, Owner. All Admins are "authorized" for finance duties, corrections, invitations and finance reports (decision A4); there is no permission flag.
- **Staff show window (FR-TKT-17):** a Staff user may only read or act on shows with `starts_at` between the start of today (cinema timezone) and today + `staff_visible_upcoming_days`. Outside the window, the show and its reservations behave as non-existent (`404`). The default number of days is not defined **[OPEN Q-13]**. Admin and Owner are not window-limited.
- Staff cannot view financial reports (FR-RPT-04) and cannot mark an online payment verified (BR-18; no endpoint exists for it).
- Admin cannot create, deactivate or modify Admin or Owner accounts; only the Owner can (FR-STA-01).

### Role matrix (summary, derived from SRS 2.3)

| Capability | Customer | Staff | Admin | Owner |
|---|:-:|:-:|:-:|:-:|
| Browse, book, upload evidence, inquiries, contact | ✔ | - | - | - |
| Scan, arrived, seated, walk-in, follow-ups, correction request | - | ✔ | ✔ | ✔ |
| Approve corrections, review/process refunds | - | - | ✔ | ✔ |
| Events, shows, auditoriums, invitations, cancellations, schedule changes | - | - | ✔ | ✔ |
| Financial reports and event finance | - | - | ✔ | ✔ |
| Invite/activate/deactivate staff | - | - | ✔ | ✔ |
| Create/deactivate administrators | - | - | - | ✔ |
| System settings, full audit review, anonymization | - | - | - | ✔ |

---

# 3. Standard Formats

## 3.1 Success envelope

```json
{
  "data": { },
  "meta": { }
}
```

- `data`: the resource or an array of resources.
- `meta`: optional; contains pagination (lists) or processing hints.
- `204 No Content` has no body.

## 3.2 Pagination, filtering, sorting, search (all list endpoints)

| Parameter | Type | Default | Rule |
|---|---|---|---|
| `page` | int >= 1 | 1 | Page-based pagination (proposed convention, section C of the clarification round) |
| `pageSize` | int 1-100 | 25 | Larger values are rejected with `400`, not clamped |
| `sort` | string | endpoint default | Comma list of `field:asc` or `field:desc`. Only allow-listed fields per endpoint; unknown fields return `400 VALIDATION_ERROR` |
| `q` | string (max 100) | - | Case-insensitive search over the endpoint's documented search fields |
| `from`, `to` | date or ISO instant | - | Inclusive range on the endpoint's documented date field |
| Other filters | per endpoint | - | Exact match, enum values, repeatable as comma lists (`status=failed,verification_pending`) |

List response:

```json
{
  "data": [ { "id": "..." } ],
  "meta": { "page": 1, "pageSize": 25, "total": 134, "totalPages": 6 }
}
```

## 3.3 Error envelope

All errors use one shape:

```json
{
  "error": {
    "code": "SEAT_UNAVAILABLE",
    "message": "One or more selected seats are no longer available.",
    "details": [
      { "field": "seatIds[1]", "issue": "unavailable", "value": "5b0c2d1e-0f6a-4a52-9a1b-0b9a3f6f7c21" }
    ],
    "requestId": "req_01JD3Z8Q6K"
  }
}
```

- `code` is stable and machine-readable; `message` is localized per `Accept-Language`.
- `details` is optional; for validation errors it lists every failing field.
- Technical errors never include stack traces, SQL or provider payloads (NFR-LOG-01; those go to logs).

## 3.4 HTTP status codes

| Status | Meaning in this API |
|---|---|
| 200 | Success with body |
| 201 | Resource created (`Location` header with the new resource path where applicable) |
| 202 | Accepted for asynchronous processing (verification, imports, email sending) |
| 204 | Success, no body |
| 400 | Malformed request or failed field validation (`VALIDATION_ERROR`, `INVALID_JSON`) |
| 401 | Missing, expired or invalid credential |
| 403 | Authenticated but not allowed (role, ownership, show outside staff window) |
| 404 | Not found, or deliberately hidden (wrong reservation token, invitation-only data without access) |
| 409 | State conflict or uniqueness violation (seat taken, show overlap, duplicate payment) |
| 410 | Expired or revoked one-time resource (OTP expired, invitation expired/revoked) |
| 413 | Upload too large |
| 415 | Unsupported media type |
| 422 | Request is well-formed but violates a business rule (not eligible, wrong state) |
| 423 | Locked (account locked, OTP locked) |
| 429 | Rate limited (`Retry-After` header) |
| 500 | Unexpected server error |
| 502/503/504 | Provider (Links.et, email, storage) unavailable. Never returned for webhook acknowledgements; see 6.1 |

## 3.5 Error code catalogue

| Code | Status | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | One or more fields invalid. `details` lists them |
| `INVALID_JSON` | 400 | Body is not valid JSON |
| `UNAUTHENTICATED` | 401 | No or invalid credential |
| `SESSION_EXPIRED` | 401 | Idle or absolute session timeout |
| `INVALID_CREDENTIALS` | 401 | Wrong email/password (generic; never states which) |
| `FORBIDDEN` | 403 | Role not allowed |
| `SHOW_OUTSIDE_STAFF_WINDOW` | 403 | Staff acting outside the visible window |
| `NOT_FOUND` | 404 | Resource missing or hidden |
| `SEAT_UNAVAILABLE` | 409 | Seat held/booked by someone else. `details` lists seat ids |
| `SHOW_OVERLAP` | 409 | Exclusion constraint violated (buffers included) |
| `SHOW_NOT_BOOKABLE` | 422 | Show cancelled, completed, unpublished event, or auditorium closed (FR-AUD-06, FR-SCH-06) |
| `MAX_SEATS_EXCEEDED` | 422 | More seats than `max_seats_per_booking` (when configured) |
| `INVITATION_LIMIT_EXHAUSTED` | 422 | Invitation `maxBookings`/`maxSeats` reached |
| `INVITATION_REQUIRED` | 403 | Invitation-only event booked without a valid guest session |
| `INVITATION_EXPIRED` / `INVITATION_REVOKED` | 410 | Invitation unusable |
| `INVITATION_NOT_FOUND` | 404 | Unknown invitation token |
| `OTP_INVALID` | 400 | Wrong code. `details.attemptsRemaining` |
| `OTP_EXPIRED` | 410 | Code older than 5 minutes |
| `OTP_LOCKED` | 423 | 3 failed attempts used |
| `RESERVATION_NOT_ACTIVE` | 422 | Operation needs an active reservation status |
| `HOLD_EXPIRED` | 409 | Evidence submitted after the hold expired (see Q-3) |
| `EVIDENCE_ALREADY_SUBMITTED` | 409 | Reservation already has evidence in verification |
| `UNSUPPORTED_FILE_TYPE` | 415 | File type not allowed |
| `FILE_TOO_LARGE` | 413 | Size limit exceeded |
| `PAYMENT_DUPLICATE_TRANSACTION` | 409 | Provider transaction already consumed (BR-06) |
| `PAYMENT_NOT_REUSABLE` | 422 | Payment allocated or refund in progress (BR-07, FR-PAY-12) |
| `REALLOCATION_TOTAL_BELOW_PAYMENT` | 422 | New total lower than the payment (D-1 open) |
| `REFUND_NOT_ELIGIBLE` | 422 | Refund request outside the three eligible cases |
| `REFUND_EXCEEDS_PAYMENT` | 422 | Cumulative refunds would exceed the payment (FR-REF-07) |
| `REFUND_REFERENCE_DUPLICATE` | 409 | Refund transaction reference reused |
| `INVALID_STATE_TRANSITION` | 422 | Action not allowed from the current status |
| `MESSAGE_NOT_APPROVED` | 422 | Send attempted before approval (BR-19) |
| `ACCOUNT_LOCKED` | 423 | Too many failed logins |
| `IDEMPOTENCY_KEY_REUSED` | 422 | Same key, different request body |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | Same key, original request still running |
| `RATE_LIMITED` | 429 | Too many requests |
| `PROVIDER_UNAVAILABLE` | 503 | External dependency down |
| `INTERNAL_ERROR` | 500 | Unexpected failure |

---

# 4. Cross-Cutting Behaviour

## 4.1 Idempotency (NFR-INT-03, architecture 15)

- Header `Idempotency-Key: <opaque string, 16-64 chars>`. **Required** on endpoints marked "Idem: required"; ignored elsewhere.
- Stored in `idempotency_keys` (`scope` = endpoint + caller, `request_hash` = hash of the body, `response` = stored response, `expires_at`). Retention of keys is not defined **[OPEN Q-12]**.
- Same key + same body: the stored response is replayed with header `Idempotent-Replay: true`.
- Same key + different body: `422 IDEMPOTENCY_KEY_REUSED`.
- Same key while the first request is running: `409 IDEMPOTENCY_IN_PROGRESS`.
- Webhook deliveries are de-duplicated by provider event id under scope `links_webhook` (6.1).

Idem: required endpoints: seat hold, evidence submission, reallocation, refund request, walk-in sale, refund approve, refund record, cancellation send, schedule-change send, correction approve, invitation import.

## 4.2 Transactions and concurrency

All concurrency-critical logic lives in PostgreSQL transactions, never only in application code (NFR-INT-01, ADR-010). Redis/BullMQ is never the sole protection.

| Operation | Mechanism | Database design ref. |
|---|---|---|
| Seat hold | One `UPDATE show_seats ... WHERE state='available' OR (state='held' AND hold_expires_at IS NOT NULL AND hold_expires_at < now()) RETURNING`; if returned rows differ from requested seats, **ROLLBACK** and return `409 SEAT_UNAVAILABLE`. Expired holds are treated as available even if the expiry job has not run (ADR-020) | 5.2 |
| Evidence in time | In the same transaction as inserting `payment_evidence`: `UPDATE show_seats SET hold_expires_at = NULL WHERE reservation_id = $r AND state='held' AND hold_expires_at > now()`. Fewer rows than seats means the evidence was late; the hold is not protected | 5.2 |
| Payment allocation | `SELECT ... FROM payments WHERE id=$p FOR UPDATE`; require `status='verified'` and no refund in progress; insert `payment_allocations` (UNIQUE `payment_id`); set payment `allocated`; book seats; reservation `confirmed`; issue tickets; all in one transaction | 5.3 |
| Seats lost at confirmation | If fewer seats update than reservation items: reservation `awaiting_customer_decision` with `decision_deadline_at = now + decision_window_minutes`; payment stays `verified` | 5.2 |
| Walk-in sale | One transaction: hold + counter payment + allocation + booking + tickets. Any failure rolls back everything (decision A9) | 5.2, 5.3 |
| Refund creation / cap | Trigger locks the payment row (`FOR UPDATE`) and checks cumulative refunds against the effective amount | 5.5 |
| Show overlap | Exclusion constraint `shows_no_overlap`; the API maps SQLSTATE `23P01` to `409 SHOW_OVERLAP` | 5.1 |
| Invitation usage | `bookings_used`/`seats_used` incremented in the hold transaction under a row lock on the invitation | 4.7 |
| Check-in | Partial unique index `checkin_once_uq (ticket_id, action) WHERE action IN ('arrived','seated')`; unique violation is reported as "already checked in", never as an error | 5.6 |
| Cancellation send | Refund requests, ticket invalidation and reservation updates in one transaction; emails queued after commit | 4.8 |

Concurrency tests are mandatory (NFR-TST-02): parallel holds for one seat yield exactly one winner; parallel allocations of one payment yield exactly one allocation.

## 4.3 Asynchronous work

Slow or retryable work runs on BullMQ and returns `202` to the caller: payment verification, email delivery, ticket PDF generation, guest import, report aggregation if needed. The database remains the source of truth; clients observe results by reading the resource or via WebSocket (section 7). Jobs are idempotent and recover after restart (NFR-REL-02).

## 4.4 File uploads

| Upload | Endpoint | Content type | Allowed types | Size limit |
|---|---|---|---|---|
| Payment receipt | `POST /public/reservations/{id}/payment-evidence` | `multipart/form-data`, part `file` | image/jpeg, image/png, image/webp (PDF not allowed unless the Links.et contract supports it) | **TBD [OPEN Q-9]** (proposal: 5 MB) |
| Event poster | `PUT /admin/events/{id}/poster` | `multipart/form-data`, part `file` | image/jpeg, image/png, image/webp | 5 MB (proposed) |
| Guest import | `POST /admin/events/{id}/invitations/import` | `multipart/form-data`, part `file` | `.xlsx`, `.csv` | TBD (OI-12) |

Rules (NFR-SEC-08): validate declared type **and** content signature; reject mismatches with `415`; enforce size with `413`; store binaries privately; write `file_objects` metadata including `checksum_sha256` and `scan_status`; never expose a storage key or permanent public object URL. Posters are streamed through authenticated `GET /admin/events/{id}/poster` for admins. For posters attached to a published, public event, `GET /public/events/{eventId}/poster` streams the bytes through the API only after checking the event's current status and visibility; it returns `404` otherwise and uses `Cache-Control: public, max-age=5, must-revalidate`. All other private files are served only through authenticated endpoints that return a **short-lived signed URL** (`downloadUrl`, `expiresAt`). Development may use local filesystem storage; staging and production use private object storage.

## 4.5 Rate limiting and bot protection (NFR-SEC-09)

Rate limits apply per IP and, where relevant, per email or account. Exceeded limits return `429 RATE_LIMITED` with `Retry-After`. Numeric limits are not defined in the SRS **[OPEN Q-12]**; the proposed table is configuration, not contract.

| Endpoint group | Keyed by | Notes |
|---|---|---|
| `/auth/login`, `/auth/mfa/*` | IP + email | Plus account lockout (2.4) |
| `/public/otp/request`, `/public/invitations/otp/request` | IP + email | Must not reveal whether the email has bookings (FR-BKG-19) |
| `/public/otp/verify`, `/public/invitations/otp/verify` | IP + email | 3 attempts per OTP enforced separately |
| `POST /public/shows/{id}/reservations` | IP | Protects seat holds from abuse |
| `POST .../payment-evidence` | IP + reservation | |
| `/public/hosting-inquiries`, `/public/contact-messages` | IP | Bot-abuse protection mechanism is undecided **[OPEN Q-10]**; endpoints accept an optional `botToken` field reserved for it |
| `/webhooks/links` | Provider IP allow-list (if the provider supplies one) | Signature check comes first |

## 4.6 Localization

`Accept-Language` selects the language of error messages. Event titles and descriptions are returned in one language only until D-3 is decided **[OPEN Q-11]**. Static policy pages are release-managed in the frontend and have no API (FR-POL-02).

## 4.7 Time-dependent availability

A seat is **available** when `state = 'available'` or when it is `held` with a past, non-null `hold_expires_at`. Every read and every hold uses this definition. A held seat whose `hold_expires_at IS NULL` is protected by timely evidence and is reported as `held`.

## 4.8 Notification send pattern (BR-19, decision A8)

Customer-facing cancellation and schedule-change messages follow one sequence; nothing is sent until the last step:

1. `PUT .../message` saves a draft (`subject`, `body`).
2. `POST .../message/approve` records `message_approved_by/at`.
3. `POST .../message/send` requires approval, otherwise `422 MESSAGE_NOT_APPROVED`. The message cannot be edited after approval; editing a draft after approval resets approval.

---

# 5. Endpoints by Module

Column key: **Auth** per section 2.1. **Idem** = `Idempotency-Key` required.

## 5.1 Authentication and Staff Onboarding (`/auth`)

Database: `staff_users`, `user_sessions`, `staff_invitations`, `email_otps`. SRS: 3.15, FR-AUTH-01..05, NFR-SEC-02/04.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| POST | `/auth/login` | P | Email + password. Staff receive tokens. Admin/Owner receive an MFA challenge | 200 | 400, 401, 423, 429 |
| POST | `/auth/mfa/verify` | P | Verify the email OTP for the challenge, then issue tokens | 200 | 400 `OTP_INVALID`, 410 `OTP_EXPIRED`, 423 `OTP_LOCKED` |
| POST | `/auth/mfa/resend` | P | New OTP for the challenge (rate limited) | 202 | 404, 429 |
| POST | `/auth/refresh` | cookie | Rotate refresh token, return new access token | 200 | 401 |
| POST | `/auth/logout` | S+ | Revoke the session (`user_sessions.revoked_at`) | 204 | 401 |
| GET | `/auth/me` | S+ | Current user, role, cinema, permitted capabilities | 200 | 401 |
| POST | `/auth/staff-invitations/inspect` | P | Check an invitation token (body) and return masked email and role | 200 | 404, 410 |
| POST | `/auth/staff-invitations/accept` | P | Set password and activate the account; invitation is single-use (FR-AUTH-05) | 200 | 400, 404, 410 |

Password reset and password change have no requirement in the SRS; no endpoints are defined **[OPEN Q-14]**.

**`POST /auth/login`**

```json
{ "email": "meron.t@example.com", "password": "correct horse battery staple" }
```

Staff response `200`:

```json
{
  "data": {
    "mfaRequired": false,
    "accessToken": "eyJhbGciOi...",
    "accessTokenExpiresAt": "2026-11-26T20:20:00Z",
    "user": { "id": "c4a8...", "fullName": "Meron Tadesse", "role": "staff", "cinemaId": "7d2e..." }
  }
}
```

Admin/Owner response `200` (no tokens yet):

```json
{
  "data": {
    "mfaRequired": true,
    "challengeId": "5f1c0a9e-3d4b-4e8e-b2d1-9a7c6e2f1b30",
    "otpExpiresAt": "2026-11-26T20:05:00Z",
    "maxAttempts": 3
  }
}
```

**`POST /auth/mfa/verify`**: body `{ "challengeId": "...", "code": "482913" }`; success returns the same body as the staff login response. Wrong code: `400 OTP_INVALID` with `details.attemptsRemaining`.

Validation: `email` valid, lower-cased server-side; `password` 1-128 chars on login; on `accept`, password minimum length and rules follow `SECURITY_DESIGN.md` (not yet written); OTP `code` is exactly the configured digits (proposed 6, **[OPEN Q-12]**).

**`POST /auth/staff-invitations/accept`**: `{ "token": "...", "password": "...", "fullName": "Meron Tadesse", "phone": "+251911000111" }`. The token is sent in the body, not the URL, even though the emailed link contains it.

## 5.2 Public Catalog (`/public`)

Database: `cinemas`, `event_types`, `events`, `event_prices`, `shows`, `show_prices`, `show_seats`, `seats`, `seat_categories`. SRS: FR-BKG-01..04, FR-EVT-13, FR-CON-05.

Visibility rule (FR-EVT-13): the public catalog exposes an event only when `status = 'published' AND visibility = 'public'`. Invitation-only events and their shows and seat maps always return `404 NOT_FOUND` from the catalog, including when a guest session exists; guest-session booking flows are separate and out of scope for this sprint. Cancelled and completed shows are not listed but resolve with `status` for customers who already hold bookings.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/public/cinema` | P | Name, address, phone, email, timezone (FR-CON-05) | 200 | - |
| GET | `/public/event-types` | P | Active event types | 200 | - |
| GET | `/public/events` | P | Published public events only | 200 | 400 |
| GET | `/public/events/{eventId}` | P | Event detail: poster, description, duration, default prices | 200 | 404 |
| GET | `/public/events/{eventId}/poster` | P | Stream the poster only while its event is published and public; never return a storage URL | 200 | 404 |
| GET | `/public/events/{eventId}/shows` | P | Upcoming bookable shows of a published public event | 200 | 404 |
| GET | `/public/shows/{showId}` | P | Show detail: times, auditorium name, prices by category, availability counts | 200 | 404 |
| GET | `/public/shows/{showId}/seats` | P | Seat map with per-seat state and price (also the 2D data; architecture 6) | 200 | 404 |

Filters for `GET /public/events`: `typeId`, `q` (title), `from`, `to` (event/show dates), `sort` in `title`, `nextShowAt` (default `nextShowAt:asc`). Show buffers (setup/cleanup) are never exposed (FR-SCH-13).

**`GET /public/shows/{showId}/seats`** response:

```json
{
  "data": {
    "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
    "currency": "ETB",
    "layout": { "rows": 12, "viewBox": [0, 0, 1200, 800] },
    "seats": [
      { "seatId": "b1f2...", "rowLabel": "A", "seatNumber": 1, "categoryCode": "standard", "price": "350.00", "state": "available", "layoutX": 40, "layoutY": 60 },
      { "seatId": "b1f3...", "rowLabel": "A", "seatNumber": 2, "categoryCode": "standard", "price": "350.00", "state": "held", "layoutX": 80, "layoutY": 60 },
      { "seatId": "c9d0...", "rowLabel": "J", "seatNumber": 7, "categoryCode": "vip", "price": "600.00", "state": "booked", "layoutX": 440, "layoutY": 380 }
    ],
    "asOf": "2026-11-26T20:01:12Z"
  }
}
```

`state` is `available | held | booked` as computed by 4.7. The response never includes holder identity or hold times. `Cache-Control: no-store`. Clients re-validate on submission (FR-BKG-15); WebSocket updates (7.1) are an optimization, not the source of truth.

## 5.3 Booking and Reservation (`/public/shows/{showId}/reservations`, `/public/reservations`)

Database: `reservations`, `reservation_items`, `show_seats`, `guest_invitations`, `idempotency_keys`. SRS: 3.5, FR-BKG-05..13, FR-BKG-20, BR-01..05.

| Method | Path | Auth | Idem | Purpose | Success | Errors |
|---|---|---|---|---|---|---|
| POST | `/public/shows/{showId}/reservations` | P (or G for invitation-only) | required | Hold seats atomically and create the reservation | 201 | 400, 403, 404, 409, 422, 429 |
| GET | `/public/reservations/{reservationId}` | T or C | - | Minimal status and countdown view | 200 | 404 |
| POST | `/public/reservations/{reservationId}/payment-evidence` | T or C | required | Submit receipt or payment URL (5.4) | 202 | 400, 409, 413, 415, 422 |
| POST | `/public/reservations/{reservationId}/reallocation` | T or C | required | Use the same verified payment for other seats/show (5.4) | 201 | 409, 422 |
| POST | `/public/reservations/{reservationId}/refund-request` | T or C | required | Request a refund (5.11) | 201 | 422 |

**`POST /public/shows/{showId}/reservations`**

Request:

```json
{
  "seatIds": ["b1f2c3d4-0a11-4b22-8c33-d4e5f6a7b8c9", "b1f3c3d4-0a11-4b22-8c33-d4e5f6a7b8ca"],
  "contact": { "fullName": "Abebe Kebede", "email": "abebe.kebede@example.com", "phone": "+251911223344" },
  "language": "am"
}
```

Validation:

- `seatIds`: required, unique UUIDs, at least 1, at most `max_seats_per_booking` when configured (OI-14; not set means no cap beyond show capacity **[OPEN Q-6]**).
- `contact.fullName`: required, 1-150 chars. `contact.email`: required, valid, stored lower-cased. `contact.phone`: required; proposed pattern is 7-15 digits with optional leading `+` **[OPEN Q-12]**. All three are required (FR-BKG-13).
- `language`: `en | am | om`, defaults to `Accept-Language`.
- Show must be `scheduled`, event `published`, auditorium not closed (FR-AUD-06, FR-SCH-06); otherwise `422 SHOW_NOT_BOOKABLE`.
- Invitation-only event: a valid guest session for that event is required (`403 INVITATION_REQUIRED`); guest limits are enforced (`422 INVITATION_LIMIT_EXHAUSTED`), and `bookings_used` / `seats_used` are updated in the same transaction. When usage is released again (cancelled hold) is undefined **[OPEN Q-7]**.
- Seat prices come from `show_prices` by seat category; any price in the request is ignored. Totals are computed server-side.

Behaviour: one transaction performs the all-or-nothing hold (4.2), inserts `reservations` (`status = pending_payment`, `source = online`), inserts `reservation_items` (`unit_price` snapshot), generates `reservation_token`, and stores its hash. `hold_expires_at = now() + hold_minutes` (default 10; FR-BKG-05).

Response `201`:

```json
{
  "data": {
    "reservation": {
      "id": "0f7a5e2c-9b3d-4d1e-8a6f-2c4b6d8e0a11",
      "publicReference": "CTB-7K4Q9X",
      "status": "pending_payment",
      "source": "online",
      "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
      "items": [
        { "seatId": "b1f2c3d4-0a11-4b22-8c33-d4e5f6a7b8c9", "rowLabel": "A", "seatNumber": 1, "unitPrice": "350.00" },
        { "seatId": "b1f3c3d4-0a11-4b22-8c33-d4e5f6a7b8ca", "rowLabel": "A", "seatNumber": 2, "unitPrice": "350.00" }
      ],
      "totalAmount": "700.00",
      "currency": "ETB",
      "holdExpiresAt": "2026-11-26T20:11:00Z",
      "createdAt": "2026-11-26T20:01:00Z"
    },
    "reservationToken": "rt_8Vq2mZ0cLw5n9RkTjP3xYb7uHdE1sAfGo4iNvC6XeMa"
  }
}
```

The token is shown only in this response. It is not retrievable later; recovery is through email OTP (5.5).

Failure `409`: `SEAT_UNAVAILABLE` with the unavailable `seatIds` in `details`; no seat is held (all-or-nothing, FR-BKG-10).

**`GET /public/reservations/{reservationId}`** (token view; minimal by decision A3)

```json
{
  "data": {
    "id": "0f7a5e2c-9b3d-4d1e-8a6f-2c4b6d8e0a11",
    "publicReference": "CTB-7K4Q9X",
    "status": "awaiting_customer_decision",
    "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
    "seatCount": 2,
    "totalAmount": "700.00",
    "currency": "ETB",
    "holdExpiresAt": null,
    "evidenceSubmittedAt": "2026-11-26T20:04:10Z",
    "decisionDeadlineAt": "2026-11-26T20:41:30Z",
    "serverTime": "2026-11-26T20:12:00Z"
  }
}
```

The view contains **no** contact details, tickets, payment amounts, provider references or verification result details; those are available only through `/my/bookings` after OTP. `serverTime` lets clients compute the countdown without trusting the device clock (FR-BKG-20 requires the remaining time to be shown). `Cache-Control: no-store`.

## 5.4 Payment Evidence, Verification and Reallocation

Database: `payments`, `payment_evidence`, `payment_verification_attempts`, `payment_allocations`, `file_objects`, `show_seats`. SRS: 3.6, FR-PAY-01..15, BR-03..08.

Payment status and provider details are visible to customers only after OTP (`GET /my/bookings/{id}`); admins read them under 5.10.

### 5.4.1 Submit payment evidence

`POST /public/reservations/{reservationId}/payment-evidence` — Auth T or C, Idem required.

Two input forms (FR-PAY-08, decision A1). The customer never enters a transaction reference.

Receipt screenshot: `multipart/form-data` with parts `kind=receipt_screenshot` and `file=<image>`.

Payment URL: `application/json`:

```json
{ "kind": "payment_link", "paymentUrl": "https://links.et/receipt/TX-9F3A2B71C4" }
```

Validation:

- `kind` is `receipt_screenshot | payment_link`; screenshot requires `file`, link requires `paymentUrl` (matches DB check on `payment_evidence`).
- `paymentUrl`: valid `https` URL, max 2048 chars, host must match the Links.et receipt hosts configured on the server (not an open URL fetch; prevents SSRF). The allowed host list comes from the Links.et contract **[OPEN Q-9]**.
- File: type, content signature, size per 4.4.
- Reservation status must be `pending_payment` (or `awaiting_customer_decision` for additional-amount evidence, 5.4.3); otherwise `422 RESERVATION_NOT_ACTIVE`.
- A reservation with evidence already in verification returns `409 EVIDENCE_ALREADY_SUBMITTED`. Whether a customer may resubmit after a failed verification is not defined; after failure the seats are released (BR-05) and the reservation is cancelled **[OPEN Q-3]**.

Behaviour (one transaction, then asynchronous work):

1. Check `hold_expires_at > now()` for the held seats. If the hold already expired: `409 HOLD_EXPIRED`. Late evidence is not accepted in the MVP default; the design leaves this open **(D-2) [OPEN Q-3]**.
2. Store the file privately and insert `file_objects`, `payments` (`status = verification_pending`, `source = online`, `method = links_et`, `amount` = reservation total, `receiver_account` = configured expected receiver, `submitted_reservation_id`), and `payment_evidence`.
3. Set `reservations.evidence_submitted_at = now()`, status `payment_verification_pending`, and `show_seats.hold_expires_at = NULL` for the held seats (timely-evidence protection, FR-BKG-07, NFR-REL-01).
4. After commit, enqueue the verification job (6.1).

Response `202`:

```json
{
  "data": {
    "reservationId": "0f7a5e2c-9b3d-4d1e-8a6f-2c4b6d8e0a11",
    "status": "payment_verification_pending",
    "evidenceSubmittedAt": "2026-11-26T20:04:10Z",
    "holdProtected": true
  }
}
```

The response does not expose the payment record; it contains no success claim. The client observes the outcome by polling `GET /public/reservations/{id}` (status) and by the confirmation email (decision A3).

### 5.4.2 Verification outcome (server-side, no customer endpoint)

Verification is performed only by the backend (FR-PAY-01, FR-PAY-04). The result of a webhook or poll (6.1) is applied in one transaction:

| Result | Payment | Reservation / seats |
|---|---|---|
| Reference, amount, currency, receiver and status all match and the reference is unused | `verified`, then allocation (4.2) sets `allocated` | Seats still held: reservation `confirmed`, seats `booked`, tickets issued, confirmation email queued |
| Verified but seats lost | `verified` (unallocated, locked) | `awaiting_customer_decision`, `decision_deadline_at = now + 30 min` (FR-BKG-20, FR-PAY-14) |
| Mismatch, failed status, or reference already consumed | `failed` | Seats released, reservation `cancelled` with `cancel_reason = verification_failed` (BR-05) |
| Provider timeout/error | stays `verification_pending`; attempt recorded as `timeout`/`error`; retried with backoff | Seats stay held; never released because of a provider outage (NFR-REL-01) |

Every attempt writes a row to `payment_verification_attempts` (FR-PAY-05). What counts as an amount mismatch (underpayment vs overpayment) is not defined **[OPEN Q-8]**.

### 5.4.3 Reallocation of a verified payment

`POST /public/reservations/{reservationId}/reallocation` — Auth T or C, Idem required.

Allowed only when the reservation is `awaiting_customer_decision` and within `decision_deadline_at` (FR-PAY-10, FR-PAY-14). Request:

```json
{
  "showId": "9a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  "seatIds": ["d1e2f3a4-b5c6-4d7e-8f90-a1b2c3d4e5f6", "d1e2f3a4-b5c6-4d7e-8f90-a1b2c3d4e5f7"]
}
```

Behaviour: in one transaction lock the payment (`FOR UPDATE`), require `verified` and no refund in progress, hold the new seats, create a **new** reservation, allocate the same payment to it, and cancel the old one (DB 5.3).

| New total vs payment | Result |
|---|---|
| Equal | New reservation `confirmed`, tickets issued. `201` |
| Higher | New reservation stays `pending_payment` with `additionalAmountDue`; the extra amount is submitted as separate evidence (FR-PAY-13). `201` with its own `reservationToken` |
| Lower | `422 REALLOCATION_TOTAL_BELOW_PAYMENT`. The SRS does not define this case **(D-1) [OPEN Q-4]** |

Response `201` (equal total):

```json
{
  "data": {
    "reservation": { "id": "3b4c5d6e-7f80-4a91-b2c3-d4e5f6a7b8c9", "status": "confirmed", "totalAmount": "700.00", "currency": "ETB" },
    "previousReservationId": "0f7a5e2c-9b3d-4d1e-8a6f-2c4b6d8e0a11",
    "additionalAmountDue": "0.00"
  }
}
```

Errors: `409 SEAT_UNAVAILABLE`, `422 PAYMENT_NOT_REUSABLE`, `422 RESERVATION_NOT_ACTIVE`.

### 5.4.4 Decision window expiry (no endpoint)

A scheduled job (`decision-window expiry`) cancels reservations whose `decision_deadline_at` has passed, sets `cancel_reason = decision_lapsed`, and creates a refund request (FR-PAY-15, OI-9). Creation is idempotent (architecture 9).

## 5.5 Customer Booking Retrieval (OTP) (`/public/otp`, `/my`)

Database: `email_otps`, `customer_access_sessions`, `reservations`, `payments`, `tickets`, `refunds`. SRS: FR-BKG-14, FR-BKG-16..19, FR-TKT-05..07, decision A3.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| POST | `/public/otp/request` | P | Send an OTP to an email for booking retrieval | 202 (always) | 400, 429 |
| POST | `/public/otp/verify` | P | Verify OTP and open a customer session | 200 | 400, 410, 423, 429 |
| DELETE | `/public/session` | C or G | End the session | 204 | 401 |
| GET | `/my/bookings` | C or G | Bookings for the session email | 200 | 401 |
| GET | `/my/bookings/{reservationId}` | C or G | Full booking detail | 200 | 401, 404 |
| GET | `/my/bookings/{reservationId}/tickets` | C or G | Tickets of a confirmed booking | 200 | 401, 404, 422 |
| GET | `/my/bookings/{reservationId}/tickets/{ticketId}/download` | C or G | Signed URL for one ticket PDF | 200 | 401, 404 |
| GET | `/my/bookings/{reservationId}/tickets/download-all` | C or G | Signed URL for one document with all tickets (FR-TKT-07) | 200 | 401, 404 |

`POST /public/otp/request`: `{ "email": "abebe.kebede@example.com", "purpose": "booking_retrieval" }`. Always returns `202` with a `challengeId`, whether or not the email has bookings (FR-BKG-19). The OTP is emailed only if bookings exist; the response and timing do not reveal which. `purpose` here is only `booking_retrieval`; guest verification uses 5.6.

```json
{ "data": { "challengeId": "a3f9d6c2-1b7e-4c58-9e0a-6d2b4f8c1e57", "expiresInSeconds": 300 } }
```

`POST /public/otp/verify`: `{ "challengeId": "...", "email": "...", "code": "482913" }`. Errors: `400 OTP_INVALID` (with `attemptsRemaining`), `410 OTP_EXPIRED` after 5 minutes, `423 OTP_LOCKED` after 3 failures. Success:

```json
{ "data": { "sessionToken": "cs_Nq5vX1sP8dJ2mK7wRz4yTb9uHcE3aLfGo6iV0XeMjA", "expiresAt": "2026-11-26T20:45:00Z", "email": "abebe.kebede@example.com" } }
```

`GET /my/bookings`: filters `status`, `showFrom`, `showTo`; sort `createdAt` or `showStartsAt` (default `createdAt:desc`). Items contain id, `publicReference`, status, show summary, seat count, total, payment status, refund status.

`GET /my/bookings/{reservationId}` (full view, available only with a customer session):

```json
{
  "data": {
    "id": "0f7a5e2c-9b3d-4d1e-8a6f-2c4b6d8e0a11",
    "publicReference": "CTB-7K4Q9X",
    "status": "confirmed",
    "show": { "id": "8e0c...", "eventTitle": "Dune: Part Three", "startsAt": "2026-12-05T15:30:00Z", "endsAt": "2026-12-05T18:05:00Z", "auditoriumName": "Hall 1" },
    "items": [ { "seatId": "b1f2...", "rowLabel": "A", "seatNumber": 1, "unitPrice": "350.00" } ],
    "totalAmount": "700.00",
    "currency": "ETB",
    "payment": { "status": "allocated", "verifiedAt": "2026-11-26T20:05:02Z" },
    "refund": null,
    "decisionDeadlineAt": null,
    "refundEligible": false,
    "contact": { "fullName": "Abebe Kebede", "email": "abebe.kebede@example.com", "phone": "+251911223344" }
  }
}
```

`GET /my/bookings/{id}/tickets` response:

```json
{
  "data": [
    { "ticketId": "e7f8...", "rowLabel": "A", "seatNumber": 1, "state": "valid", "cancelReason": null, "downloadUrl": null }
  ]
}
```

The ticket PDF is fetched through `/download`, which returns `{ "data": { "downloadUrl": "https://files.../t/e7f8...?sig=...", "expiresAt": "2026-11-26T20:20:00Z" } }`. The raw QR token cannot be re-derived from `tickets.token_hash`; QR content is delivered only inside the generated PDF **[OPEN Q-5, D-6]**. Tickets are also emailed at confirmation (FR-COM-01).

A guest session (G) can read only bookings of its own email; invitation-only bookings are included.

## 5.6 Invitation-Only Access (guest side) (`/public/invitations`)

Database: `guest_invitations`, `email_otps`, `customer_access_sessions`. SRS: 3.1.1, FR-INV-03..07, decision A10.

Flow: open link, request OTP, verify OTP, receive a guest session (G) linked to the invitation; access is limited to the invitation's event and limits; revocation invalidates the session.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| POST | `/public/invitations/inspect` | P | Validate the invitation token from the link; returns masked email only | 200 | 404, 410 |
| POST | `/public/invitations/otp/request` | P | Send OTP to the invited email (purpose `guest_verification`) | 202 | 404, 410, 429 |
| POST | `/public/invitations/otp/verify` | P | Verify OTP; open a guest session | 200 | 400, 404, 410, 423 |
| GET | `/public/invitations/current` | G | Event summary, limits, usage for the session's invitation | 200 | 401, 410 |

`POST /public/invitations/inspect`: `{ "invitationToken": "inv_6Hq3..." }`. Response (no event details; FR-INV-06):

```json
{ "data": { "maskedEmail": "a*****e@example.com", "guestName": "Abebe Kebede", "otpRequired": true } }
```

`POST /public/invitations/otp/verify`: `{ "invitationToken": "inv_6Hq3...", "code": "104977" }`. The OTP is delivered **only** to the invited email, so a forwarded link cannot be used without access to that mailbox (architecture 10). Success returns the same shape as 5.5 `otp/verify` plus `invitationId`; the new `customer_access_sessions` row has `invitation_id` set and `email` equal to the invited email.

`GET /public/invitations/current`:

```json
{
  "data": {
    "event": { "id": "6d7e...", "title": "Premiere Night: Abay Rising", "posterUrl": "https://files.../p/6d7e.jpg" },
    "limits": { "maxBookings": 1, "maxSeats": 4 },
    "usage": { "bookingsUsed": 0, "seatsUsed": 0 },
    "expiresAt": "2026-12-01T21:00:00Z"
  }
}
```

An invitation never issues a ticket (FR-INV-07): the guest must hold seats through `POST /public/shows/{showId}/reservations` with the session, and tickets follow normal confirmation rules.

## 5.7 Hosting Inquiries and Contact Messages

Database: `hosting_inquiries`, `contact_messages`. SRS: 3.2, 3.14, BR-20.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| POST | `/public/hosting-inquiries` | P | Submit an event-hosting inquiry (FR-INQ-01) | 201 | 400, 429 |
| POST | `/public/contact-messages` | P | Submit a contact message (FR-CON-01) | 201 | 400, 429 |
| GET | `/admin/hosting-inquiries` | A+ | List (filters `status`, `from`, `to`, `q`) | 200 | 401, 403 |
| GET | `/admin/hosting-inquiries/{id}` | A+ | Detail | 200 | 404 |
| PATCH | `/admin/hosting-inquiries/{id}` | A+ | Set status `pending/reviewing/approved/rejected` (FR-INQ-03) | 200 | 422 |
| GET | `/admin/contact-messages` | A+ | List (filters `status`, `q`, `from`, `to`) | 200 | 401, 403 |
| PATCH | `/admin/contact-messages/{id}` | A+ | Set status `new/read/resolved` (FR-CON-03) | 200 | 404 |

Inquiry request (FR-INQ-05):

```json
{
  "applicantName": "Selam Haile",
  "organizationName": "Addis Film Collective",
  "email": "selam@example.org",
  "phone": "+251922334455",
  "proposedTitle": "Short Film Showcase 2027",
  "description": "A one-night screening of six short films by local directors.",
  "expectedAttendance": 120,
  "preferredStartAt": "2027-01-16T16:00:00Z",
  "additionalRequirements": "Projector for Q&A session",
  "botToken": null
}
```

Validation: `applicantName`, `email`, `phone`, `proposedTitle`, `description`, `expectedAttendance` (int >= 1), `preferredStartAt` (future) required; `organizationName` and `additionalRequirements` optional. Contact message: `senderName`, `email`, `subject` (max 200), `message` (max 5000) required, `phone` optional. Admin cannot reply from the dashboard (FR-CON-04); there is no reply endpoint and no automatic email to admins (FR-COM-03).

Approving an inquiry never creates an event (BR-20). To convert, the admin calls `POST /admin/events` with `hostingInquiryId`; the server sets `hosting_inquiries.converted_event_id`.

## 5.8 Catalog Administration

Database: `event_types`, `seat_categories`, `events`, `event_prices`, `file_objects`, `auditoriums`, `seats`, `auditorium_closures`, `shows`, `show_prices`, `show_seats`, `show_schedule_changes`. SRS: 3.1, 3.3, 3.4.

### 5.8.1 Event types and seat categories (A+)

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/event-types` | List (incl. inactive) |
| POST | `/admin/event-types` | Add a type without code changes (FR-EVT-11). Name unique per cinema, case-insensitive |
| PATCH | `/admin/event-types/{id}` | Rename or set `isActive` |
| GET | `/admin/seat-categories` | List |
| POST | `/admin/seat-categories` | Add (`code`, `name`); `code` unique per cinema |
| PATCH | `/admin/seat-categories/{id}` | Rename |

Success `200/201`; errors `400`, `409` (duplicate), `403`.

### 5.8.2 Events (A+)

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/admin/events` | List. Filters `status`, `visibility`, `typeId`, `q`, `from`, `to`; sort `title`, `createdAt`, `nextShowAt` | 200 | 403 |
| POST | `/admin/events` | Create as `draft` (FR-EVT-01). Optional `hostingInquiryId` | 201 | 400, 409 |
| GET | `/admin/events/{id}` | Detail including prices | 200 | 404 |
| PATCH | `/admin/events/{id}` | Edit (FR-EVT-02/04..08) | 200 | 400, 422 |
| PUT | `/admin/events/{id}/prices` | Replace default prices by seat category (FR-EVT-08) | 200 | 400 |
| PUT | `/admin/events/{id}/poster` | Upload poster (multipart) | 200 | 413, 415 |
| GET | `/admin/events/{id}/poster` | Stream the poster to an authenticated admin for preview | 200 | 404 |
| POST | `/admin/events/{id}/publish` | `draft/unpublished` to `published` (FR-EVT-03) | 200 | 422 |
| POST | `/admin/events/{id}/unpublish` | `published` to `unpublished` | 200 | 422 |
| GET | `/admin/events/{id}/reservations` | Reservations of the event (FR-EVT-09); same filters as 5.10 | 200 | 404 |

Event cancellation is under 5.9 (FR-EVT-10).

`POST /admin/events` request:

```json
{
  "eventTypeId": "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
  "title": "Dune: Part Three",
  "description": "Epic science fiction film.",
  "durationMinutes": 155,
  "runsFrom": "2026-12-05",
  "runsTo": "2026-12-20",
  "visibility": "public",
  "financialModel": "standard",
  "defaultAuditoriumId": "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f70",
  "setupBufferMinutes": null,
  "cleanupBufferMinutes": 15,
  "prices": [
    { "seatCategoryId": "a1b2...", "price": "350.00" },
    { "seatCategoryId": "a1b3...", "price": "600.00" }
  ],
  "hostingInquiryId": null
}
```

Validation: `title` 1-200; `durationMinutes` > 0; `runsTo >= runsFrom`; `price` >= 0 with two decimals; `financialModel` is `standard | venue_rental | revenue_sharing` (the arrangement itself is set under 5.14); buffers are optional non-negative integers (FR-SCH-11). Publishing requires title, type, duration and at least one price.

Event seating arrangement per event (FR-EVT-12) is not separately modelled; layout belongs to the auditorium and pricing to seat categories **[OPEN Q-15]**.

### 5.8.3 Auditoriums, seats and closures (A+)

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/admin/auditoriums` | List | 200 | 403 |
| POST | `/admin/auditoriums` | Create (`name`, `capacity`, `layout`, default buffers) (FR-AUD-01/02) | 201 | 400, 409 |
| GET | `/admin/auditoriums/{id}` | Detail with seat count | 200 | 404 |
| PATCH | `/admin/auditoriums/{id}` | Edit; changing default buffers flags, never silently rewrites existing shows (FR-SCH-13) | 200 | 400, 409 |
| GET | `/admin/auditoriums/{id}/seats` | Seats of the auditorium | 200 | 404 |
| PUT | `/admin/auditoriums/{id}/seats` | Replace/upsert the seat list (FR-AUD-03). Seats used by existing shows are deactivated, not deleted. Edits apply only to future shows (D-5) | 200 | 400, 409 |
| POST | `/admin/auditoriums/{id}/closures` | Close temporarily with `reason`, `startsAt`, `endsAt` (FR-AUD-04/05) | 201 | 400 |
| GET | `/admin/auditoriums/{id}/closures` | Closures | 200 | 404 |
| PATCH | `/admin/auditorium-closures/{id}` | End early (`endedEarlyAt`) | 200 | 404, 422 |
| GET | `/admin/closure-conflicts` | Shows in conflict with a closure, not yet cancelled or moved, with their confirmed reservation counts (FR-AUD-07/08, `v_closure_conflicts`) | 200 | 403 |

Creating a closure immediately blocks new bookings for affected shows (`422 SHOW_NOT_BOOKABLE`; FR-AUD-06) and flags each affected show "closure conflict - action required". The admin resolves each by cancelling it (5.9.1) or changing its schedule/auditorium (5.9.2); no endpoint resolves a conflict in bulk (BR-22).

`PUT /admin/auditoriums/{id}/seats` request:

```json
{
  "seats": [
    { "rowLabel": "A", "seatNumber": 1, "seatCategoryId": "a1b2...", "layoutX": 40, "layoutY": 60, "isActive": true }
  ]
}
```

Validation: (`rowLabel`, `seatNumber`) unique; seat count must equal `capacity` or `capacity` is updated with it (not defined in the SRS **[OPEN Q-15]**).

### 5.8.4 Shows (A+)

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/admin/shows` | List. Filters `eventId`, `auditoriumId`, `status`, `from`, `to`; sort `startsAt` | 200 | 403 |
| POST | `/admin/shows` | Create (FR-SCH-01..03) | 201 | 400, 409 `SHOW_OVERLAP`, 422 |
| GET | `/admin/shows/{id}` | Detail with prices, seat counts, effective buffers | 200 | 404 |
| PATCH | `/admin/shows/{id}` | Edit buffers or prices of a show **without** time/auditorium change | 200 | 400, 409 |
| PUT | `/admin/shows/{id}/prices` | Replace show prices by seat category | 200 | 400 |

Date, time or auditorium changes are **not** done with `PATCH`; they use schedule changes (5.9.2) because they trigger customer communication (BR-17).

`POST /admin/shows` request:

```json
{
  "eventId": "6d7e8f90-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
  "auditoriumId": "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f70",
  "startsAt": "2026-12-05T15:30:00Z",
  "endsAt": "2026-12-05T18:05:00Z",
  "setupMinutes": null,
  "cleanupMinutes": null,
  "prices": null
}
```

Behaviour: effective buffers are resolved once at creation (show override, else event override, else auditorium default; FR-SCH-11). `prices: null` copies event default prices into `show_prices` (FR-SCH-03). One transaction creates the show and snapshots each active seat's label, category and position in `show_seats`; later auditorium layout edits do not alter existing shows (D-5). Every category in the snapshot must have a show price. Overlap including buffers is checked by the exclusion constraint (FR-SCH-04/10/12); a conflict returns `409 SHOW_OVERLAP` with `details` containing the conflicting show id. Different auditoriums may overlap (FR-SCH-05). Validation: `endsAt > startsAt`; auditorium active and not closed in the show interval; event not cancelled.

## 5.9 Cancellations and Schedule Changes

Database: `cancellations`, `customer_follow_ups`, `show_schedule_changes`, `schedule_change_notices` (**new table**, section 10), `refunds`, `tickets`, `reservations`, `notifications`. SRS: 3.10, 3.11, BR-16, BR-17, BR-19, FR-AUD-07, decision A8.

### 5.9.1 Event or show cancellation (A+)

| Method | Path | Idem | Purpose | Success | Errors |
|---|---|---|---|---|---|
| POST | `/admin/cancellations` | - | Start the cancellation of a show or event (FR-CAN-01) and list affected reservations | 201 | 400, 404, 422 |
| GET | `/admin/cancellations` | - | List (filters `status`, `eventId`, `from`, `to`) | 200 | 403 |
| GET | `/admin/cancellations/{id}` | - | Detail: message state, affected reservations, refund and communication statuses (FR-CAN-10) | 200 | 404 |
| PUT | `/admin/cancellations/{id}/message` | - | Save the draft message (FR-CAN-03) | 200 | 422 |
| POST | `/admin/cancellations/{id}/message/approve` | - | Approve the message (BR-19) | 200 | 422 |
| POST | `/admin/cancellations/{id}/message/send` | required | Send (FR-CAN-04); performs the actions below | 202 | 422 `MESSAGE_NOT_APPROVED`, 409 |

`POST /admin/cancellations` request: `{ "scope": "show", "showId": "...", "reason": "Projector failure", "auditoriumClosureId": null }` or `{ "scope": "event", "eventId": "...", "reason": "..." }`. Response `201`:

```json
{
  "data": {
    "id": "f1e2d3c4-b5a6-4978-8a9b-0c1d2e3f4a5b",
    "scope": "show",
    "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
    "reason": "Projector failure",
    "status": "message_pending",
    "affected": { "confirmedReservations": 41, "tickets": 96, "paidAmount": "33600.00", "currency": "ETB" },
    "message": null,
    "cancelledAt": "2026-11-26T20:30:00Z"
  }
}
```

Step 1 (`POST /admin/cancellations`, one transaction): create the `cancellations` row; set the show (or all non-cancelled shows of the event, and the event) to `cancelled` so **no new bookings** are possible; cancel unconfirmed reservations (`pending_payment` / `payment_verification_pending` is treated per **[OPEN Q-16]**); create follow-up tasks for confirmed reservations (FR-CAN-05); raise a dashboard notification for staff (FR-NOT-02). No customer is contacted yet.

Step 2 (`.../message/send`, one transaction, then emails queued after commit), per decision A8:

1. Create refund requests (`reason = cancellation`) for **all paid reservations**, idempotently (a retried request never duplicates).
2. Invalidate associated tickets and QR codes (`state = cancelled`, `cancel_reason = show_cancelled | event_cancelled`; FR-CAN-09, BR-21) and set reservations `cancelled`.
3. Email affected customers the admin-approved message with refund information; record `message_sent_at` and per-recipient `notifications` rows (FR-NOT-03).

Between Step 1 and Step 2 tickets of a cancelled show would remain "valid". **Proposed safeguard:** the scan endpoint (5.12) also checks the show status and reports tickets of a cancelled show as `cancelled` with reason `show_cancelled`, so a cancelled show can never admit customers while the message is pending **[OPEN Q-16]**. The Send step is the point at which refund requests exist; staff follow-up and customer decisions are recorded through 5.9.3.

`PUT .../message` request: `{ "subject": "Cancellation of tonight's 18:30 screening", "body": "Dear customer, ..." }`. Validation: `subject` 1-200, `body` 1-10000; message text should be provided in the languages the admin chooses; per-language templates are not defined **[OPEN Q-11]**.

Send response `202`: `{ "data": { "id": "...", "status": "sending", "refundRequestsCreated": 41, "ticketsInvalidated": 96, "emailsQueued": 41 } }`.

### 5.9.2 Show schedule change (A+)

| Method | Path | Idem | Purpose | Success | Errors |
|---|---|---|---|---|---|
| POST | `/admin/shows/{showId}/schedule-changes` | - | Change date/time and/or auditorium (FR-CHG-01, FR-AUD-07) | 201 | 400, 409 `SHOW_OVERLAP`, 422 |
| GET | `/admin/schedule-changes` | - | List (filters `showId`, `status`, `from`, `to`) | 200 | 403 |
| GET | `/admin/schedule-changes/{id}` | - | Detail with affected reservations and follow-up outcomes | 200 | 404 |
| PUT | `/admin/schedule-changes/{id}/message` | - | Save the customer message draft | 200 | 422 |
| POST | `/admin/schedule-changes/{id}/message/approve` | - | Approve | 200 | 422 |
| POST | `/admin/schedule-changes/{id}/message/send` | required | Email all affected customers | 202 | 422 `MESSAGE_NOT_APPROVED` |

`POST /admin/shows/{showId}/schedule-changes` request:

```json
{
  "newStartsAt": "2026-12-06T16:00:00Z",
  "newEndsAt": "2026-12-06T18:35:00Z",
  "newAuditoriumId": null,
  "reason": "Distributor delivery delay"
}
```

Behaviour: validate the new interval against the overlap rule **before** saving (FR-CHG-09); on success update the show and insert an append-only `show_schedule_changes` row (old/new times and auditorium, reason, `changed_by`). Existing tickets stay valid (FR-CHG-07). Create a `customer_follow_ups` row (`cause = schedule_change`) for each affected confirmed reservation and notify staff on the dashboard (FR-CHG-04, FR-SCH-09). **Customers are emailed only after the admin writes, approves and sends the message** (decision A8). This differs from FR-CHG-03/FR-SCH-08, which describe an automatic email; the SRS must be updated (section 10).

Response `201`:

```json
{
  "data": {
    "id": "a9b8c7d6-e5f4-4a3b-9c2d-1e0f9a8b7c6d",
    "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
    "oldStartsAt": "2026-12-05T15:30:00Z",
    "newStartsAt": "2026-12-06T16:00:00Z",
    "status": "message_pending",
    "affected": { "confirmedReservations": 41, "tickets": 96 }
  }
}
```

### 5.9.3 Staff follow-up (S+) (FR-CAN-05..07, FR-CHG-04..08)

Database: `customer_follow_ups`, `follow_up_attempts`, `refunds`.

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/staff/follow-ups` | Task list. Filters `status`, `cause`, `assignedToMe`, `showId`; sort `createdAt` | 200 | 403 |
| GET | `/staff/follow-ups/{id}` | Detail: customer name, phone, email, booking, attempts. Staff see only follow-ups of shows in their window | 200 | 404 |
| PATCH | `/staff/follow-ups/{id}` | Assign (`assignedToUserId`, self for Staff) or set status | 200 | 422 |
| POST | `/staff/follow-ups/{id}/attempts` | Record a contact attempt: `channel` (default `phone`), `outcome`, `customerResponse` (FR-CAN-07) | 201 | 400 |
| POST | `/staff/follow-ups/{id}/decision` | Record the customer decision | 200 | 422 |

`POST .../decision` request: `{ "decision": "rejected_new_schedule", "notes": "Customer cannot attend on Sunday." }`. `decision` is `accepted_new_schedule | rejected_new_schedule | refund_requested | no_decision`.

Effects: `accepted_new_schedule` leaves tickets valid (FR-CHG-07). `rejected_new_schedule` or `refund_requested` creates a refund request with `reason = schedule_change_rejected` (FR-CHG-08, eligibility case 2); the ticket stays valid until refund approval. For a cancellation follow-up (`cause = cancellation`) the refund request already exists after Send; the decision records the customer's response only (FR-CAN-10 states: contacted, decision recorded, refund requested/processing/completed/failed). A decision on a schedule-change follow-up is rejected with `422 INVALID_STATE_TRANSITION` before the schedule-change message has been sent **[OPEN Q-17]**.

## 5.10 Reservations and Payments (back office)

Database: `reservations`, `reservation_items`, `payments`, `payment_evidence`, `payment_verification_attempts`, `payment_corrections`, `payment_allocations`, `file_objects`. SRS: FR-EVT-09, FR-PAY-30..33, NFR-ADM-01, NFR-PRV-01.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/admin/reservations` | A+ | Search. Filters `showId`, `eventId`, `status`, `source`, `from`, `to`, `q` (public reference, name, email, phone) | 200 | 403 |
| GET | `/admin/reservations/{id}` | A+ | Detail with items, payments, tickets, refunds, follow-ups | 200 | 404 |
| GET | `/staff/shows/{showId}/reservations` | S+ | Reservations of one show in the staff window (FR-TKT-17) | 200 | 403, 404 |
| GET | `/admin/payments` | A+ | List. Filters `status`, `source`, `method`, `reservationId`, `view=failed|stalled`, `from`, `to`, `q` (provider reference); sort `createdAt` | 200 | 403 |
| GET | `/admin/payments/{id}` | A+ | Detail: status, effective amount, verification attempts, evidence, allocations, corrections | 200 | 404 |
| GET | `/admin/payments/{id}/evidence/{evidenceId}/download` | A+ | Signed URL for a receipt file | 200 | 404 |
| POST | `/staff/payment-corrections` | S+ | Request a correction to an incorrectly recorded counter amount (FR-PAY-30) | 201 | 400, 422 |
| GET | `/staff/payment-corrections` | S+ | Own requests (Staff) or all (Admin/Owner) | 200 | 403 |
| GET | `/admin/payment-corrections` | A+ | Review queue. Filters `status`, `from`, `to` | 200 | 403 |
| POST | `/admin/payment-corrections/{id}/approve` | A+ | Approve with `approvedValue` (Idem required) (FR-PAY-31) | 200 | 409, 422 |
| POST | `/admin/payment-corrections/{id}/reject` | A+ | Reject with optional `reason` | 200 | 422 |

Rules:

- No endpoint can set an online payment to `verified` or edit a payment amount (BR-18, BR-14). Corrections are new rows; the original payment is never edited and remains in history (FR-PAY-32). The effective amount comes from `v_payment_effective_amount`.
- A correction may only target a counter payment (`source = 'counter'`); otherwise `422`.
- `GET /admin/payments?view=failed` returns payments with status `failed`; `view=stalled` returns `verification_pending` payments older than the configured threshold (architecture 8: threshold to be defined **[OPEN Q-12]**) (NFR-ADM-01).
- Staff do not receive provider references, receipt files or financial totals. Staff reservation views show only the fields needed for check-in and follow-up.
- A manual "retry verification" action is not required by the SRS and is not defined **[OPEN Q-18]**.

`POST /staff/payment-corrections` request: `{ "paymentId": "...", "requestedValue": "700.00", "reason": "Cash counted as 600 instead of 700" }`. `requestedValue` >= 0, two decimals; `reason` 1-1000 chars.

## 5.11 Refunds (manual workflow, A+ unless stated)

Database: `refunds`, `payments`, `tickets`, `reservations`, `notifications`. SRS: 3.6.5, FR-REF-01..11, decision A7.

| Method | Path | Idem | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/admin/refunds` | - | Queue. Filters `status`, `reason`, `from`, `to`, `q`; sort `requestedAt` (FR-REF-09) | 200 | 403 |
| GET | `/admin/refunds/{id}` | - | Detail with payment, reservation, history | 200 | 404 |
| POST | `/admin/refunds/{id}/approve` | required | `requested` to `processing`; tickets become invalid immediately | 200 | 422 |
| POST | `/admin/refunds/{id}/reject` | - | `requested` to `rejected` with `reason` (required); customer is emailed (FR-REF-10) | 200 | 400, 422 |
| POST | `/admin/refunds/{id}/record` | required | Record the completed external refund: `transactionReference`, `channel`, `refundedAt`, `amount` | 200 | 409, 422 |
| POST | `/admin/refunds/{id}/fail` | - | `processing` to `refund_failed` with `failureReason` | 200 | 400, 422 |

Refund requests are **created by the system** (cancellation Send, rejected schedule change, decision-window lapse, customer request) and by the customer (below). There is no admin "create refund" endpoint (FR-REF-01 lists system-driven sources only).

**Customer-initiated refund** is `POST /public/reservations/{reservationId}/refund-request` (Auth T or C, Idem required). The server accepts it only in eligible cases (decision A7); otherwise `422 REFUND_NOT_ELIGIBLE`:

| Case | Condition | Source in DB |
|---|---|---|
| 1. Program cancelled | The reservation belongs to a cancelled show/event. Refund requests are normally created automatically at Send; this call returns the existing request | `reason = cancellation` |
| 2. Program time changed, customer cannot accept | The reservation has an open `schedule_change` follow-up | `schedule_change_rejected` |
| 3. Paid but no seat obtained | Reservation is `awaiting_customer_decision` (FR-BKG-20) | `unallocatable_payment` |

Any other customer refund request (for example change of mind) is not eligible in the MVP. The SRS only says "when eligible"; the three cases come from the owner's decision A7 and must be added to the SRS (section 10).

Request: `{ "note": "Cannot attend on the new date." }` (optional, max 1000). Response `201`:

```json
{
  "data": {
    "refundId": "b7c6d5e4-f3a2-4b10-9c8d-7e6f5a4b3c2d",
    "status": "requested",
    "amount": "700.00",
    "currency": "ETB",
    "reason": "unallocatable_payment",
    "reservationStatus": "cancelled"
  }
}
```

For case 3, the reservation moves to `cancelled` with `cancel_reason = refund_requested`, the payment moves to `refund_requested`, and seats are not re-held (FR-BKG-20). For cases 1 and 2 the reservation and its tickets stay valid until refund **approval**; the payment status moves to `refund_requested`.

Ticket validity (decision A7, FR-REF-08):

| Refund event | Tickets of the reservation | Payment status |
|---|---|---|
| Requested | Remain valid | `refund_requested` |
| Approved | **Invalid immediately** (`state = cancelled`, `cancel_reason = refunded`), reservation `cancelled` | `refund_processing` |
| Rejected | Remain valid; payment returns to `verified` if it was unallocated, otherwise `allocated` | restored |
| Recorded (completed) | Unchanged | `refunded` |
| Failed | Unchanged (already invalid) | `refund_failed` |

Approval checks that cumulative refunds (`requested`, `processing`, `refunded`) do not exceed the effective payment amount, enforced by the trigger under a payment row lock (`REFUND_EXCEEDS_PAYMENT`). `record` requires a unique `transactionReference` (`409 REFUND_REFERENCE_DUPLICATE`), `amount` greater than 0 and within the cap, `refundedAt` not in the future. A failed refund can be retried only if the transition `refund_failed` back to `processing` is defined, which the SRS does not state **[OPEN Q-19]**. Refund customer emails use a fixed template when the status becomes `refunded` (with date and transaction reference) or `rejected` (with the reason) and no other refund email is sent (FR-REF-10).

`POST /admin/refunds/{id}/record` request:

```json
{
  "transactionReference": "RFD-2026-004417",
  "channel": "Links.et dashboard",
  "refundedAt": "2026-11-28T09:12:00Z",
  "amount": "700.00"
}
```

Response `200`:

```json
{
  "data": {
    "id": "b7c6d5e4-f3a2-4b10-9c8d-7e6f5a4b3c2d",
    "status": "refunded",
    "amount": "700.00",
    "currency": "ETB",
    "transactionReference": "RFD-2026-004417",
    "refundedAt": "2026-11-28T09:12:00Z",
    "processedBy": "c4a8e1f2-0b3d-4a5c-8d7e-6f9a0b1c2d3e"
  }
}
```

## 5.12 Tickets, Check-in and Walk-in Sales (S+)

Database: `tickets`, `check_in_records`, `reservations`, `payments`, `show_seats`. SRS: 3.7, 3.8, 3.9, FR-TKT-09..17, FR-WLK-01..10, BR-09..12.

### 5.12.1 Staff show list and attendance

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/staff/shows` | Shows in the staff window (FR-TKT-17). Filters `date`, `eventId` | 200 | 403 |
| GET | `/staff/shows/{showId}` | Show detail and attendance counters (valid, arrived, seated, cancelled) | 200 | 403, 404 |
| GET | `/staff/shows/{showId}/seats` | Seat map for walk-in sales (same data as the public seat map) | 200 | 404 |
| GET | `/staff/shows/{showId}/tickets` | Tickets with state. Filters `state`, `q` | 200 | 404 |

### 5.12.2 Scan, lookup, arrived, seated

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| POST | `/staff/tickets/scan` | Validate a scanned QR token (FR-TKT-09/10). Scanning does **not** change attendance (BR-11) | 200 | 400, 403 |
| GET | `/staff/tickets/lookup` | Manual lookup when scanning fails (FR-TKT-11): `q` matches booking reference, contact name, email, phone | 200 | 400 |
| GET | `/staff/tickets/{ticketId}` | Ticket with check-in history | 200 | 403, 404 |
| POST | `/staff/tickets/{ticketId}/arrived` | Mark arrived (FR-TKT-12) | 200 | 422 |
| POST | `/staff/tickets/{ticketId}/seated` | Mark seated (FR-TKT-13) | 200 | 422 |

`POST /staff/tickets/scan` request: `{ "token": "tk_3f9a...", "method": "camera" }`; `method` is `camera | manual_lookup`. The raw token is looked up by its SHA-256 hash against the unique `token_hash` index (NFR-PERF-04).

The response is always `200` for a recognised or unrecognised token, because the outcome is data:

```json
{
  "data": {
    "result": "already_checked_in",
    "ticket": {
      "id": "e7f8a9b0-c1d2-4e3f-8a4b-5c6d7e8f9a0b",
      "state": "arrived",
      "rowLabel": "A",
      "seatNumber": 1,
      "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
      "eventTitle": "Dune: Part Three",
      "cancelReason": null
    },
    "previousCheckIn": { "action": "arrived", "occurredAt": "2026-12-05T15:12:44Z", "staffName": "Meron Tadesse" }
  }
}
```

`result` is `valid | already_checked_in | cancelled | not_found` (`scan_result` enum). `cancelled` shows `ticket.cancelReason` (for example `refunded`; FR-TKT-10). A repeated scan creates no second check-in and returns the previous check-in (FR-TKT-15). Each scan with a known ticket writes a `scan` row to `check_in_records`. A scan of a token that matches no ticket cannot be recorded, because `check_in_records.ticket_id` is `NOT NULL` **[OPEN Q-5]**. A ticket of a show outside the staff window returns `403 SHOW_OUTSIDE_STAFF_WINDOW`.

`POST .../arrived` and `.../seated`: empty body (the staff member comes from the token); response `200` with the updated ticket and the new check-in record. Behaviour:

- `arrived` requires ticket `state = valid`; sets `arrived`, inserts a `check_in_records` row (`action = arrived`, `staff_user_id`, `occurred_at`; FR-TKT-14).
- `seated` is a separate operation (BR-12). Whether it requires `arrived` first is not defined **[OPEN Q-20]**.
- A duplicate request (unique `checkin_once_uq`) returns `200` with the existing record and a `alreadyRecorded: true` field, not an error.
- `cancelled` tickets return `422 INVALID_STATE_TRANSITION`.
- Arrival and seating are audited (AUD-02).

### 5.12.3 Walk-in sale (decision A9)

`POST /staff/walk-in-sales` — Auth S+, Idem required. The sale is one atomic operation using the existing reservation, payment-allocation and ticket services. The hold, counter payment recording, confirmation and ticket issue all run in one transaction; any failure rolls back everything (4.2).

Request:

```json
{
  "showId": "8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90",
  "seatIds": ["b1f4c3d4-0a11-4b22-8c33-d4e5f6a7b8cb", "b1f5c3d4-0a11-4b22-8c33-d4e5f6a7b8cc"],
  "customer": { "fullName": "Tigist Alemu", "email": "tigist.alemu@example.com", "phone": "+251922110099" },
  "language": "am",
  "payment": { "method": "cash", "amount": "700.00", "reference": null }
}
```

Validation:

- `payment.method` is `cash | bank_transfer | mobile_transfer` (FR-PAY-20); `links_et` is rejected.
- `payment.amount` must equal the computed total; otherwise `422 VALIDATION_ERROR`. Overpayment or change handling is not defined **[OPEN Q-21]**.
- `payment.reference` is optional free text for bank/mobile transfers.
- Contact fields are required (FR-BKG-13). The show must be in the staff window and bookable.
- Staff cannot send an online payment or mark anything `verified` (BR-18).

Behaviour (one transaction): validate role and window; hold seats with the same SQL as online (4.2); insert `reservations` (`source = walk_in`, `created_by_user_id`, status `confirmed`); insert `payments` (`source = counter`, `method`, `recorded_by_user_id`, status `allocated`); insert `payment_allocations`; mark seats `booked`; issue one ticket per seat (FR-WLK-07); write audit records. PDFs are generated after commit.

Response `201`:

```json
{
  "data": {
    "reservation": {
      "id": "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e01",
      "publicReference": "CTB-2M8TQ4",
      "status": "confirmed",
      "source": "walk_in",
      "totalAmount": "700.00",
      "currency": "ETB"
    },
    "payment": { "id": "9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a", "source": "counter", "method": "cash", "status": "allocated", "amount": "700.00" },
    "tickets": [
      { "id": "e7f8a9b0-c1d2-4e3f-8a4b-5c6d7e8f9a0b", "rowLabel": "C", "seatNumber": 4, "state": "valid" },
      { "id": "f8a9b0c1-d2e3-4f4a-9b5c-6d7e8f9a0b1c", "rowLabel": "C", "seatNumber": 5, "state": "valid" }
    ],
    "recordedBy": { "id": "c4a8e1f2-0b3d-4a5c-8d7e-6f9a0b1c2d3e", "fullName": "Meron Tadesse" }
  }
}
```

Errors: `409 SEAT_UNAVAILABLE` (nothing recorded), `422 SHOW_NOT_BOOKABLE`, `403 SHOW_OUTSIDE_STAFF_WINDOW`.

Printing and sending (FR-WLK-08):

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/staff/reservations/{reservationId}/tickets/print` | Signed URL for a printable document with all tickets of the reservation | 200 | 404 |
| POST | `/staff/reservations/{reservationId}/tickets/send` | Email the tickets to the contact email (optional `email` override) | 202 | 404, 422 |

The raw QR token exists only at issuance; printable output is a generated document (OPEN Q-5).

## 5.13 Invitation Management (admin) (A+)

Database: `guest_invitations`, `guest_import_batches`, `file_objects`, `email_otps`. SRS: 3.1.1, FR-INV-01..09.

| Method | Path | Idem | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/admin/events/{eventId}/invitations` | - | List with derived status and usage. Filters `status` (`invited, verified, booked, expired, revoked`), `q`; sort `createdAt`, `guestName` | 200 | 404 |
| POST | `/admin/events/{eventId}/invitations` | - | Add one guest (FR-INV-01). Only for `invitation_only` events | 201 | 400, 409, 422 |
| PATCH | `/admin/invitations/{id}` | - | Change `expiresAt`, `maxBookings`, `maxSeats` (FR-INV-05); audited | 200 | 422 |
| POST | `/admin/invitations/{id}/revoke` | - | Revoke; guest sessions stop working immediately | 200 | 422 |
| POST | `/admin/invitations/{id}/resend` | - | Rotate the token and email a new link | 202 | 404, 422 |
| POST | `/admin/events/{eventId}/invitations/import` | required | Upload `.xlsx`/`.csv` (FR-INV-02), creates an import batch | 202 | 400, 413, 415 |
| GET | `/admin/invitation-imports/{batchId}` | - | Import result: counts and per-row report | 200 | 404 |

`POST /admin/events/{eventId}/invitations` request:

```json
{
  "guestName": "Abebe Kebede",
  "email": "abebe.kebede@example.com",
  "expiresAt": "2026-12-01T21:00:00Z",
  "maxBookings": 1,
  "maxSeats": 4,
  "sendEmail": true
}
```

Validation: `email` valid and unique per event (`409` on duplicate: unique `event_id + email`); `expiresAt` in the future; `maxBookings`, `maxSeats` are positive integers or null (null means the configured default; the default is not defined, OI-14 **[OPEN Q-6]**).

The raw invitation token is stored only hashed and cannot be recovered. It is returned **once** in the create response (`invitationLink`) when the admin should see it (FR-INV-03: "emailed and/or available to the admin"), and `resend` rotates it **[OPEN Q-22]**.

Response `201`:

```json
{
  "data": {
    "id": "d4e5f6a7-b8c9-4d0e-8f1a-2b3c4d5e6f71",
    "eventId": "6d7e8f90-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
    "guestName": "Abebe Kebede",
    "email": "abebe.kebede@example.com",
    "status": "active",
    "derivedStatus": "invited",
    "expiresAt": "2026-12-01T21:00:00Z",
    "maxBookings": 1,
    "maxSeats": 4,
    "bookingsUsed": 0,
    "seatsUsed": 0,
    "invitationLink": "https://cinema.example/i/inv_6Hq3..."
  }
}
```

Import: `multipart/form-data` with `file`. The architecture runs import as a background job, so the endpoint returns `202` with `batchId`; `GET /admin/invitation-imports/{batchId}` then returns `status`, `totalRows`, `acceptedRows`, `rejectedRows`, `duplicateRows` and a `report` array of `{ "row": 7, "result": "rejected", "reason": "invalid_email" }`. Template columns, row limits and duplicate rules are not defined (OI-12) **[OPEN Q-23]**. Invitation creation, import, revocation and limit changes are audited (FR-INV-09).

## 5.14 Event Finance (A+)

Database: `financial_arrangements`, `organizer_payments`, `payments`, `refunds`. SRS: 3.12, FR-FIN-01..05, BR-14.

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/admin/events/{eventId}/financial-arrangement` | Arrangement for the event | 200 | 404 |
| PUT | `/admin/events/{eventId}/financial-arrangement` | Create or update the arrangement (FR-FIN-01); audited | 200 | 400, 422 |
| GET | `/admin/events/{eventId}/organizer-payments` | Payment ledger (append-only) | 200 | 404 |
| POST | `/admin/events/{eventId}/organizer-payments` | Record a payment: `direction` (`rental_received` or `organizer_paid`), `amount`, `paidAt`, `reference`, `note` | 201 | 400, 422 |
| POST | `/admin/organizer-payments/{id}/reverse` | Correct by adding a linked reversing row (`reverses_id`); the original is never changed (BR-14) | 201 | 404, 422 |
| GET | `/admin/events/{eventId}/financial-summary` | Computed amounts (ticket revenue, shares, paid, outstanding) | 200 | 404 |

`PUT` request:

```json
{
  "model": "revenue_sharing",
  "organizerName": "Addis Film Collective",
  "organizerContact": "selam@example.org",
  "rentalAmount": null,
  "organizerSharePct": "60.00",
  "terms": {}
}
```

Validation: `venue_rental` requires `rentalAmount` (>= 0); `revenue_sharing` requires `organizerSharePct` 0-100; the other field must be null. `terms` is the extension point for future models (FR-FIN-04) and is stored as `jsonb`; its shape is not exposed as part of the v1 contract. `direction` must match the model (`rental_received` only for rental; `organizer_paid` for revenue sharing).

`GET .../financial-summary` response (`revenue_sharing`):

```json
{
  "data": {
    "model": "revenue_sharing",
    "currency": "ETB",
    "ticketRevenue": "84000.00",
    "refunds": "1400.00",
    "organizerShare": "49560.00",
    "cinemaShare": "33040.00",
    "organizerPaid": "20000.00",
    "organizerOutstanding": "29560.00"
  }
}
```

Whether the revenue-sharing base is gross or net of refunds (and of payment-method fees, OI-13) is not defined, so the formula in the example is not part of the contract **[OPEN Q-24]**.

## 5.15 Reports (A+; financial)

Database: reads over `reservations`, `tickets`, `payments`, `refunds`, `shows`, `events`, `financial_arrangements`, `organizer_payments`, `check_in_records`, `audit_records`. SRS: 3.13, FR-RPT-01..04, NFR-PERF-05 (normal reports under 5 seconds).

All report endpoints are read-only `GET`, JSON only (no file export is required by the SRS), `Cache-Control: no-store`. Staff have no access (`403`; FR-RPT-04).

Common filters: `from`, `to` (dates, cinema timezone), `eventId`, `showId`, `paymentMethod`, `source` (`online | counter`).

| Method | Path | Content (SRS) |
|---|---|---|
| GET | `/admin/reports/movies` | Tickets sold; tickets available; gross ticket revenue; revenue by movie; revenue by show; online vs counter tickets; payment method breakdown; refund amounts (FR-RPT-01) |
| GET | `/admin/reports/external-events` | Ticket sales; total revenue; venue rental income; organizer and cinema share; payments to organizers; outstanding organizer amounts; refunds and adjustments (FR-RPT-02) |
| GET | `/admin/reports/general` | Total revenue and revenue over period; reservations; tickets sold; refund summary; payment method summary; online vs walk-in; staff sales activity; transaction history (FR-RPT-03) |
| GET | `/admin/reports/transactions` | Paginated financial transaction history (payments, corrections, refunds); filters as above plus `type`; standard pagination |

"Distributor payments and cinema earnings where applicable" (FR-RPT-01) has no entity in the SRS data model or the database design, so it is not in the v1 response **[OPEN Q-25]**.

`GET /admin/reports/general?from=2026-11-01&to=2026-11-30` response:

```json
{
  "data": {
    "period": { "from": "2026-11-01", "to": "2026-11-30" },
    "currency": "ETB",
    "totals": {
      "grossRevenue": "412650.00",
      "refunds": "9800.00",
      "netRevenue": "402850.00",
      "reservations": 1184,
      "ticketsSold": 2933
    },
    "bySource": [
      { "source": "online", "reservations": 802, "tickets": 2011, "revenue": "281200.00" },
      { "source": "counter", "reservations": 382, "tickets": 922, "revenue": "131450.00" }
    ],
    "byPaymentMethod": [
      { "method": "links_et", "amount": "281200.00" },
      { "method": "cash", "amount": "98200.00" },
      { "method": "bank_transfer", "amount": "21500.00" },
      { "method": "mobile_transfer", "amount": "11750.00" }
    ],
    "staffSales": [
      { "staffUserId": "c4a8e1f2-0b3d-4a5c-8d7e-6f9a0b1c2d3e", "fullName": "Meron Tadesse", "reservations": 211, "tickets": 504, "amount": "70350.00" }
    ],
    "generatedAt": "2026-12-01T06:00:12Z"
  }
}
```

Report amounts use effective payment amounts after approved corrections (`v_payment_effective_amount`). If a report exceeds 5 seconds, aggregation moves to materialized views or the report-aggregation job without changing these contracts (architecture 12).

## 5.16 Users and Staff Management (`/admin/users`)

Database: `staff_users`, `staff_invitations`, `user_sessions`. SRS: 3.15, FR-STA-01..06, FR-AUTH-04.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/admin/users` | A+ | List. Filters `role`, `status`, `q`. Admin sees Staff only; Owner sees Staff and Admins | 200 | 403 |
| GET | `/admin/users/{id}` | A+ | Detail | 200 | 403, 404 |
| PATCH | `/admin/users/{id}` | A+ | Edit `fullName`, `phone` | 200 | 400 |
| POST | `/admin/users/{id}/activate` | A+ | `inactive` to `active` (FR-STA-05) | 200 | 403, 422 |
| POST | `/admin/users/{id}/deactivate` | A+ | `active` to `inactive`; revokes all sessions. This is the only way to "remove" a user (no hard delete) | 200 | 403, 422 |
| POST | `/admin/users/invitations` | A+ | Invite by email: `{ "email": "...", "role": "staff" }`. `role: "admin"` requires Owner (FR-STA-01/02) | 201 | 400, 403, 409 |
| GET | `/admin/users/invitations` | A+ | List invitations. Filters `status` (`pending, used, expired, revoked`) | 200 | 403 |
| POST | `/admin/users/invitations/{id}/revoke` | A+ | Revoke | 200 | 404, 422 |
| POST | `/admin/users/invitations/{id}/resend` | A+ | New single-use time-limited link by email (FR-AUTH-05) | 202 | 404, 422 |

Invitations are single-use and time-limited (FR-AUTH-05); the expiry duration is not defined **[OPEN Q-12]**. The initial Admin/Owner is created by a secure seeding process (FR-AUTH-04), which is not an API. An Owner cannot deactivate their own account.

## 5.17 Notifications (S+)

Database: `notifications`. SRS: 3.16, FR-NOT-01..04, FR-COM-01.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/notifications` | S+ | Dashboard notifications for the current user and role. Filters `read` (`true|false`), `type`; sort `createdAt:desc` | 200 | 401 |
| POST | `/notifications/{id}/read` | S+ | Mark one read | 204 | 404 |
| POST | `/notifications/read-all` | S+ | Mark all read | 204 | 401 |
| GET | `/admin/notifications` | A+ | Notification records incl. email delivery status. Filters `channel`, `status` (`queued, sent, failed, read`), `type`, `from`, `to` | 200 | 403 |

Only the notifications defined by the SRS exist (cancellation, schedule change, required follow-up, important refund updates, operational updates). No "new booking" notifications are created (FR-NOT-04). Live booking counters are WebSocket updates, not notification records (architecture 14). Failed emails are visible to admins; retries are automatic and bounded (section 4.3).

## 5.18 Settings, Audit and Privacy (Owner unless stated)

Database: `app_settings`, `audit_records`, anonymization procedure (DB design 8). SRS: AUD-01..05, NFR-PRV-02, NFR-RET-01, decision A4 and the proposed section D defaults.

| Method | Path | Auth | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/owner/settings` | O | All settings with current values | 200 | 403 |
| PUT | `/owner/settings/{key}` | O | Change one setting; audited | 200 | 400, 404 |
| GET | `/admin/audit-records` | A+ | Audit trail. Owner sees all; Admin sees staff activity only (AUD-04). Filters `action`, `entityType`, `entityId`, `actorUserId`, `from`, `to`; sort `occurredAt:desc` | 200 | 403 |
| POST | `/owner/anonymization-requests` | O | Run the controlled anonymization procedure for a data subject (**provisional**) | 202 | 400, 422 |

Known setting keys (DB design 1.2): `hold_minutes` (10), `decision_window_minutes` (30), `otp_expiry_minutes` (5), `otp_max_attempts` (3), `staff_visible_upcoming_days` (not set), `max_seats_per_booking` (not set). Additional keys needed by this spec: expected receiver account, upload size limits, stalled-verification threshold, session timeouts. They are not in the database design **[OPEN Q-12]**. Settings values are validated per key (types, ranges); unknown keys return `404`.

`audit_records` are append-only; there is no update or delete endpoint (AUD-03, NFR-SEC-07). Audited actions follow AUD-02. Technical errors are logged elsewhere (AUD-05).

The anonymization endpoint overwrites personal fields in place and sets `anonymized_at`, preserving financial rows (DB design 8). It requires a recorded `legalReference` and is audited. It is provisional until legal review (OI-11), so the body is deliberately minimal:

```json
{ "subjectEmail": "abebe.kebede@example.com", "legalReference": "Request 2027-014", "confirm": true }
```

## 5.19 Health (`/health`)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health/live` | P | Process is running (`200 {"status":"ok"}`) |
| GET | `/health/ready` | P | Database, Redis and storage reachable (`200` or `503`); no internal details in the body (NFR-MON-01) |

---

# 6. External Integrations and Webhooks

## 6.1 Links.et payment verification (decision A1)

Links.et is accessed only through a dedicated payment adapter; the rest of the application never depends on provider response formats (architecture 9). The Links.et API documentation (SRS reference 5) has not been provided, so field names below are **provisional** and must be confirmed **[OPEN Q-9]**.

### Flow

1. The customer submits a receipt screenshot or a receipt URL (5.4.1). The customer never types a transaction reference.
2. A background job sends the evidence to Links.et (screenshot content or URL). For screenshots Links.et extracts the transaction reference by OCR and verifies the transaction. Each call is idempotent and every attempt is stored in `payment_verification_attempts` (FR-PAY-05, FR-PAY-09).
3. **Primary result channel: webhook** `POST /webhooks/links`. **Fallback: polling** by the verification job with bounded retries and backoff when no webhook arrives within a configured time. Pending verifications resume after restart (NFR-REL-02).
4. The backend decides the outcome itself (FR-PAY-04). A "success" claim from the frontend or an unverified body is never trusted.

### Verification checks

Tickets are issued **only after** all of these are confirmed (FR-PAY-02, decision A1):

| Check | Source |
|---|---|
| Transaction reference present and **not already consumed** (unique `provider_reference`) | Provider payload, DB unique index |
| Amount equals the reservation total (rule for mismatch **[OPEN Q-8]**) | Provider payload, `reservation_items` |
| Currency equals `ETB` | Provider payload |
| Receiver equals the configured expected receiver account | Provider payload, `payments.receiver_account` |
| Transaction status is successful | Provider payload |

### `POST /webhooks/links`

| Item | Value |
|---|---|
| Auth | Signature header (**provisional** names): `X-Links-Signature` (HMAC of the **raw** body) and `X-Links-Timestamp`. The shared secret is kept in environment secrets (NFR-SEC-10). Header names and algorithm come from the Links.et contract |
| Verification order | 1. Read raw body. 2. Check timestamp tolerance (replay window; value **[OPEN Q-12]**). 3. Verify signature in constant time. 4. Only then parse JSON. Failure: `401`, no body details, logged |
| Idempotency | De-duplicated on the provider event id in `idempotency_keys` (scope `links_webhook`). A duplicate returns `200` and does nothing |
| Response | `200` as soon as the event is durably recorded; processing is asynchronous. Never `5xx` for business outcomes, so the provider does not retry forever. Return `5xx` only if the event could not be recorded |
| Duplicate transaction | If the reference is already consumed by another reservation, the payment is `failed` with `PAYMENT_DUPLICATE_TRANSACTION`, and no seat or ticket changes for the other reservation (BR-06) |
| Matching | The event is linked to the payment by the provider's submission identifier or by the extracted reference. The database has no column for a provider submission id **[OPEN Q-9, section 10]** |

Provisional payload:

```json
{
  "eventId": "evt_01JD40M9ZQ",
  "type": "transaction.verified",
  "submissionId": "sub_7f3a91c2",
  "transaction": {
    "reference": "TX-9F3A2B71C4",
    "amount": "700.00",
    "currency": "ETB",
    "receiverAccount": "1000123456789",
    "status": "successful",
    "paidAt": "2026-11-26T20:03:41Z"
  }
}
```

Failure and edge handling:

| Situation | Behaviour |
|---|---|
| Provider unreachable / timeout | Attempt recorded as `timeout`/`error`; retry with backoff; payment stays `verification_pending`; seats stay held (NFR-REL-01); visible in `GET /admin/payments?view=stalled` |
| Webhook arrives before the submission record is committed | Stored and retried until the payment exists |
| Reference extraction failed (unreadable screenshot) | Payment `failed`; seats released; customer informed by email |
| Provider refund | Not integrated. Refunds are manual (ADR-014); the Links.et adapter exposes verification only |

## 6.2 Email provider

Emails are sent by background jobs from the `notifications` table and the typed email templates in English, Amharic and Afaan Oromo (ADR-017). Delivery status (`queued, sent, failed`) is stored and visible to admins (5.17). Email types used by this API:

| Email | Trigger | Recipient |
|---|---|---|
| OTP | `/auth/login` (Admin/Owner), `/public/otp/request`, `/public/invitations/otp/request`, `/auth/mfa/resend` | The address in the request / invited email / admin account |
| Booking confirmation and tickets | Reservation `confirmed` | Reservation contact email |
| Cancellation message | `.../cancellations/{id}/message/send` | Affected customers |
| Schedule-change message | `.../schedule-changes/{id}/message/send` | Affected customers |
| Refund outcome | Refund `refunded` or `rejected` (fixed template, FR-REF-10) | Reservation contact email |
| Staff/admin invitation | `/admin/users/invitations` | Invitee |
| Guest invitation | `/admin/events/{id}/invitations` (`sendEmail`), `resend` | Guest |

No other emails exist (FR-NOT-04, FR-COM-03).

## 6.3 Private object storage

Receipts, ticket PDFs and posters are stored privately; the database keeps metadata only (`file_objects`). Event posters are streamed through an authenticated admin endpoint; posters for currently published public events may also be streamed through the public endpoint in 5.2 without exposing an object URL. All other private files are returned only as authenticated, short-lived signed URLs (4.4). Development uses local storage or an emulator; staging and production use private object storage (ADR-008).

---

# 7. Real-Time (WebSocket) Contract

WebSockets are a notification channel, not a source of truth (ADR-006, architecture 14). The server pushes JSON messages `{ "type": "...", "channel": "...", "data": {}, "ts": "ISO8601" }`; the client then refreshes the relevant REST resource (TanStack Query cache). After a reconnect the client must re-fetch current state through REST. Endpoint path: `/ws`, authenticated per channel at subscribe time.

## 7.1 Channels and events

| Channel | Auth | Events | Notes |
|---|---|---|---|
| `show:{showId}:seats` | P (public shows); G with matching invitation for invitation-only shows | `seat.changed` `{ seatId, state }` | No personal or payment data (ADR-006). State follows 4.7. Subscribe attempts to an invitation-only show without G are refused (`4403`) |
| `staff:{userId}` | S+ | `notification.created`, `followup.assigned` | Own notifications and assigned follow-ups |
| `admin:operations` | A+ | `payment.updated`, `reservation.updated`, `refund.updated`, `closure.conflict`, `dashboard.counters` | Carries ids and statuses only; the client re-fetches details |
| `admin:refunds` | A+ | `refund.updated` | Refund queue |

Event examples:

```json
{ "type": "seat.changed", "channel": "show:8e0c4f6a-2b1d-4c43-9d7a-1e5f6a7b8c90:seats", "data": { "seatId": "b1f2c3d4-0a11-4b22-8c33-d4e5f6a7b8c9", "state": "held" }, "ts": "2026-11-26T20:01:00Z" }
```

```json
{ "type": "payment.updated", "channel": "admin:operations", "data": { "paymentId": "9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a", "status": "verified" }, "ts": "2026-11-26T20:05:02Z" }
```

Customers do not get a reservation channel; they poll `GET /public/reservations/{id}` (it is minimal by decision A3). If the API runs on more than one instance, a shared adapter (Redis pub/sub) is required (architecture 14). Customer-visible live dashboard counters are not notifications and do not conflict with FR-NOT-04.

---

# 8. Security Requirements

| Requirement | Specification |
|---|---|
| HTTPS | Mandatory; HSTS in production (NFR-SEC-01) |
| Authorization | Backend guards on every endpoint; role and ownership checked per request (NFR-SEC-03). 404 instead of 403 where existence must not leak (reservation token, invitation-only data) |
| Passwords | Argon2id or bcrypt (NFR-SEC-02). Never logged or returned |
| Secrets in storage | OTP codes, session tokens, reservation tokens, invitation tokens, QR tokens and refresh tokens are stored only as hashes; raw values are shown once at issuance (DB design 4.1, 4.6) |
| Sessions | Inactivity expiry; refresh-token rotation with reuse detection (2.4) |
| CSRF | See 2.4: Bearer for API calls; refresh/logout protected by custom header and `Origin` check |
| CORS | Restricted to configured frontend origins; credentials allowed only for them |
| Input validation | Every DTO validated (type, length, enum, range); unknown properties rejected; output sanitized (NFR-SEC-05) |
| Injection / XSS | Parameterized queries (raw SQL only with bound parameters); user text escaped on output and in emails |
| IDOR | Every object access re-checks ownership (email on session, reservation token, cinema scope, staff window) |
| Brute force / abuse | Rate limiting and lockout (4.5); OTP 3 attempts / 5 minutes; no user enumeration on login or OTP request |
| SSRF | Payment URLs are matched against the allow-listed Links.et hosts; the backend never fetches arbitrary URLs |
| File safety | Type, signature and size validation; malware scan where available; private storage; signed URLs (4.4) |
| Webhook security | Signature, timestamp tolerance, replay protection, de-duplication (6.1) |
| Logging | Never log passwords, OTP values, raw tokens (including `X-Reservation-Token`, `X-Customer-Session`, `Authorization`, `Idempotency-Key` values where they could be secrets), or private file contents (architecture 19). Correlated with `X-Request-Id` |
| PII | QR codes contain only the random token (FR-TKT-04). WebSocket public channels carry no personal or payment data. Customer information is restricted by role (NFR-PRV-01) |
| Audit | Administrative, financial, check-in and invitation actions write append-only `audit_records` (AUD-02) |
| Append-only data | API exposes no update/delete for audit, verification attempts, check-ins, organizer payments, allocations or schedule-change history (NFR-SEC-07) |

---

# 9. Traceability: Endpoints to SRS and Database

| Module (section) | Main SRS requirements | Main tables |
|---|---|---|
| Auth (5.1) | 3.15, FR-AUTH-01..05, NFR-SEC-02/04 | staff_users, user_sessions, staff_invitations, email_otps |
| Public catalog (5.2) | FR-BKG-01..04, FR-EVT-13, FR-CON-05 | events, event_types, shows, show_prices, show_seats, seats, cinemas |
| Booking (5.3) | FR-BKG-05..13, FR-BKG-20, BR-01..05 | reservations, reservation_items, show_seats |
| Payments (5.4, 5.10) | FR-PAY-01..15, FR-PAY-20..33, BR-06..08, BR-14, BR-18 | payments, payment_evidence, payment_verification_attempts, payment_allocations, payment_corrections, file_objects |
| Customer retrieval (5.5) | FR-BKG-14, FR-BKG-16..19, FR-TKT-05..07 | email_otps, customer_access_sessions, tickets |
| Invitations (5.6, 5.13) | FR-INV-01..09, BR-20 (not), decision A10 | guest_invitations, guest_import_batches, customer_access_sessions |
| Inquiries/contact (5.7) | FR-INQ-01..05, FR-CON-01..05, BR-20 | hosting_inquiries, contact_messages |
| Catalog admin (5.8) | FR-EVT-01..13, FR-AUD-01..08, FR-SCH-01..13 | events, event_prices, auditoriums, seats, auditorium_closures, shows, show_prices |
| Cancellation/schedule (5.9) | FR-CAN-01..10, FR-CHG-01..09, BR-16, BR-17, BR-19, BR-21, BR-22 | cancellations, customer_follow_ups, follow_up_attempts, show_schedule_changes, schedule_change_notices (new) |
| Refunds (5.11) | FR-REF-01..11, FR-PAY-15, BR-08 | refunds, payments |
| Tickets/check-in/walk-in (5.12) | FR-TKT-01..17, FR-WLK-01..10, BR-09..12 | tickets, check_in_records, reservations, payments |
| Finance (5.14) | FR-FIN-01..05 | financial_arrangements, organizer_payments |
| Reports (5.15) | FR-RPT-01..04 | views and queries over the tables above |
| Users (5.16) | FR-STA-01..06, FR-AUTH-04/05 | staff_users, staff_invitations |
| Notifications (5.17, 6.2) | FR-NOT-01..04, FR-COM-01..03, FR-REF-10 | notifications |
| Settings/audit (5.18) | AUD-01..05, NFR-PRV-02, NFR-RET-01 | app_settings, audit_records |
| Webhooks (6.1) | FR-PAY-01..07, FR-PAY-09, NFR-REL-01/02 | payments, payment_verification_attempts, idempotency_keys |

Business-rule coverage: BR-01 (4.2 hold SQL), BR-02/FR-WLK-10 (walk-in uses the same seat path), BR-03..05 (5.3, 5.4), BR-06/07 (unique reference and allocation), BR-08 (5.4.3), BR-09 (one ticket per seat), BR-10 (scan result `cancelled`), BR-11/12 (separate scan, arrived, seated), BR-13 (SHOW_OVERLAP), BR-14 (no edit endpoints), BR-15 (RBAC), BR-16/17/19/21/22 (5.9), BR-18 (no verify endpoint), BR-20 (inquiry convert).

---

# 10. Required Changes to Existing Documents

Changes needed in the source documents so that implementation can follow this specification without contradicting them. None has been applied; each needs the owner's approval.

## 10.1 Database design (`DATABASE_DESIGN.md`)

| # | Change | Reason |
|---|---|---|
| DB-1 | Add `reservations.reservation_token_hash text` (unique) and `reservations.reservation_token_expires_at timestamptz` | Decision A2 |
| DB-2 | Add `customer_access_sessions.invitation_id uuid null references guest_invitations(id)` | Decision A10 |
| DB-3 | New table `schedule_change_notices` (`schedule_change_id`, `message_subject`, `message_body`, `message_approved_by`, `message_approved_at`, `message_sent_at`) | `show_schedule_changes` is append-only (5.4) so approval/sent fields cannot live there; needed by decision A8 |
| DB-4 | Add a way to store and serve ticket PDFs/QR images per ticket (for example `tickets.file_object_id` or a ticket-level file link) and decide the QR token format (D-6) | `token_hash` cannot reproduce the QR; 5.5 and 5.12 need a downloadable ticket |
| DB-5 | Add a provider submission id to `payments` (for example `provider_submission_id text`) | Webhook matching in 6.1 |
| DB-6 | `check_in_records.ticket_id` is `NOT NULL`: decide how `not_found` scans are logged (nullable column or a separate scan log) | `scan_result` includes `not_found` |
| DB-7 | Add `app_settings` keys: expected receiver account, upload limits, stalled-verification threshold, session/idle timeouts, webhook tolerance, Links.et allowed receipt hosts | Needed by 4.4, 5.10, 6.1 |
| DB-8 | Ensure invitation guest session validity checks `guest_invitations.status`, `revoked_at` and `expires_at` (no column needed) | Decision A10 |
| DB-9 | Payment status `pending` appears in the enum but a payment row is only created at evidence submission (`verification_pending`); confirm whether `pending` is used | Consistency |

## 10.2 SRS (`SRS_Cinema_Ticket_Booking_System`)

| # | Change |
|---|---|
| SRS-1 | FR-SCH-08 and FR-CHG-03 say customers are emailed automatically on a schedule change. Decision A8 requires an admin-written, approved, explicitly sent message; update the requirements and add a BR like BR-19 for schedule changes |
| SRS-2 | FR-CAN-09 says cancelled event tickets become invalid; decision A8 invalidates them at Send. Specify the interval between cancellation and Send (see Q-16) |
| SRS-3 | Add the three refund-eligibility cases (decision A7) under FR-BKG-18 / FR-REF-01 and the ticket-validity rules (valid on request, invalid on approval) |
| SRS-4 | Add reservation-token access to FR-BKG-14 (token view is minimal; payment status only after OTP) |
| SRS-5 | Add password change/reset requirements if wanted (Q-14) |

## 10.3 Architecture (`SYSTEM_ARCHITECTURE.md`)

| # | Change |
|---|---|
| ARC-1 | Update the references to SRS v1.2 and mark OI-9 and OI-10 as confirmed |
| ARC-2 | Remove "staff-to-show assignment" from the Admin & Staff module (5.1) and Section 11 ("Staff see only shows assigned to them"); the SRS (FR-TKT-17, G-3) uses the date window |

---

# 11. Unresolved Questions and Assumptions

## 11.1 Open questions (need a decision)

| ID | Question | Where it matters | Default used in this draft |
|---|---|---|---|
| Q-1 | Reservation token lifetime ("until the permitted access period ends", decision A2) is not defined | 2.3 | Valid for reads until the show's `ends_at`; mutations only in active statuses |
| Q-2 | Authentication transport (A5 was not answered): access token plus refresh cookie, or server sessions in cookies | 2.4, 5.1, 8 | Access token in Bearer header + rotating refresh cookie |
| Q-3 | Late evidence after hold expiry (D-2); resubmission after a failed verification | 5.4.1 | Rejected with `409 HOLD_EXPIRED`; failed verification releases seats and cancels the reservation |
| Q-4 | Reallocating a verified payment to a cheaper booking (D-1) | 5.4.3 | `422 REALLOCATION_TOTAL_BELOW_PAYMENT` |
| Q-5 | Ticket QR delivery: `token_hash` cannot reproduce the QR (D-6); `not_found` scans cannot be logged | 5.5, 5.12 | Tickets served as pre-generated PDFs; `not_found` scans not logged |
| Q-6 | Maximum seats per booking and default invitation limits (OI-14) | 5.3, 5.13 | No cap beyond show capacity until configured |
| Q-7 | When invitation usage (`bookings_used`, `seats_used`) is counted and released | 5.3, 5.13 | Incremented at hold creation; release rules not defined |
| Q-8 | Amount mismatch rule for verification (underpayment, overpayment) | 5.4.2, 6.1 | Any difference fails the verification |
| Q-9 | Links.et contract: payload, signature scheme, polling API, allowed receipt hosts, whether PDFs are accepted, upload size limit, expected receiver source | 4.4, 5.4, 6.1 | Provisional field names; image types only; 5 MB proposed |
| Q-10 | Bot protection mechanism for public forms (NFR-SEC-09) | 4.5, 5.7 | `botToken` field reserved, mechanism undecided |
| Q-11 | Content translation of event titles/descriptions (D-3) and cancellation/schedule-change message languages | 4.6, 5.9 | Single-language content; message text provided as one text |
| Q-12 | Numeric configuration: rate limits, OTP digits, session lifetimes and idle timeout, invitation lifetime, idempotency retention, webhook tolerance, stalled threshold, phone pattern | multiple | Configuration values, not part of the contract |
| Q-13 | Default `staff_visible_upcoming_days` (OI-15) | 2.5 | Not set; the endpoints require the setting before Staff can see upcoming shows |
| Q-14 | Password reset / change for back-office users has no requirement | 5.1 | No endpoint |
| Q-15 | Per-event seating arrangement (FR-EVT-12) vs auditorium-only layout; capacity vs seat count | 5.8 | Layout belongs to the auditorium; per-event only prices |
| Q-16 | Handling of in-progress reservations and the gap between cancellation start and message Send; whether tickets of a cancelled show should scan as cancelled before Send | 5.9.1 | Show cancelled at once; scan reports `cancelled` for tickets of a cancelled show (safeguard) |
| Q-17 | Whether staff may record schedule-change decisions before the message is sent | 5.9.3 | Not allowed |
| Q-18 | Manual "retry verification" action for stalled payments | 5.10 | Not provided |
| Q-19 | Whether `refund_failed` can return to `processing` | 5.11 | No transition defined |
| Q-20 | Whether `seated` requires `arrived` first | 5.12.2 | Not enforced |
| Q-21 | Overpayment / change at the counter | 5.12.3 | Amount must equal total |
| Q-22 | Invitation link shown to admin vs email only; token rotation on resend | 5.13 | Returned once at creation; `resend` rotates the token |
| Q-23 | Guest import template, size and row limits, duplicate rules (OI-12) | 5.13 | Defined by the import job once OI-12 is resolved |
| Q-24 | Revenue-sharing base (gross vs net of refunds and fees) and formula (OI-13) | 5.14 | Formula not part of the contract |
| Q-25 | "Distributor payments and cinema earnings" in movie reports (FR-RPT-01) has no data model | 5.15 | Omitted |

## 11.2 Assumptions made (confirm or correct)

| ID | Assumption |
|---|---|
| AS-1 | Single cinema now; the Owner is scoped to the configured cinema until branches exist (decision A6) |
| AS-2 | The section C conventions proposed in the clarification round (`/api/v1`, page-based pagination, one error envelope, `Idempotency-Key`, `Accept-Language`, WebSocket section, read-only reports) are accepted because they were not objected to |
| AS-3 | The section D items were accepted as proposed: owner endpoints for settings, audit review and anonymization are included; the spec is delivered as a file with a traceability table |
| AS-4 | Walk-in confirmation is immediate and the counter payment is recorded as `allocated` in the same transaction |
| AS-5 | Customer emails for OTP, confirmation and tickets are system emails that need no admin approval |
| AS-6 | `/staff/*` endpoints accept Staff, Admin and Owner; `/admin/*` endpoints accept Admin and Owner |
| AS-7 | No customer-initiated cancellation of an unpaid hold exists (not in the SRS); holds end by expiry, failed verification or cancellation |

---

# 12. Cross-Check Result

| Check | Result |
|---|---|
| Every SRS functional area 3.1-3.17 has endpoints or an explicit "no API" note | Covered: static policy pages (3.17) have no API; FR-CON-04 and FR-COM-03 intentionally have no endpoint |
| Every DB table has an owner module | Covered; `idempotency_keys`, `file_objects`, `app_settings` are cross-cutting |
| Database constraints enforced as designed | Hold, allocation, refund cap, overlap and check-in uniqueness follow `DATABASE_DESIGN.md` section 5 |
| Role rules match SRS 2.3 | Covered, with Admin = authorized (A4) and Owner-only functions marked |
| Conflicts between documents | Listed in section 10: staff-to-show assignment, SRS v1.1/v1.2 mismatch, schedule-change email (SRS-1), append-only `show_schedule_changes`, QR token recoverability, `not_found` scan logging |
| Decisions A1-A4, A6-A10 applied | Yes (section 1.1). A5 was not answered and is marked proposed |
| No unsupported business rule introduced | Everything not stated in the documents or owner answers is marked OPEN or "Proposed" |

**End of document**
