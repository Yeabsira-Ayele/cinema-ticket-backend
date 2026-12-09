# Cinema Management and Ticketing System

## System Architecture Document

**Document:** `SYSTEM_ARCHITECTURE.md`\
**Version:** 1.1\
**Date:** 26 November 2026\
**Status:** Architecture baseline aligned with SRS v1.1 --- implementation
details may be refined during development

------------------------------------------------------------------------

## 1. Purpose

This document describes the technical architecture of the Cinema
Management and Ticketing System. It defines the major components, their
responsibilities, communication patterns, data ownership, integrations,
security boundaries, deployment model, and important business rules.

The system supports movies, series, festivals, premieres, and special
events. It provides show and event management, seat selection, bookings,
payment-evidence verification through Links.et, ticket issuance,
invitations, refunds, and administrative operations.

This document complements the Software Requirements Specification (SRS
v1.1). It does not replace the detailed database schema, API
specification, or UI/UX design.

Where this document and the SRS differ, the **SRS is authoritative for
requirements and business rules**; this document is authoritative for
technical design. SRS identifiers (FR-, NFR-, BR-, OI-) are cited in
parentheses. Section 23 lists what changed from v1.0.

## 2. Architecture Goals

-   Keep business rules and transactional operations on the backend.
-   Prevent double-booking at the database level (NFR-INT-01) and reuse
    of a single payment for multiple reservations.
-   Support both public and invitation-only booking flows.
-   Keep the application maintainable through clear module boundaries
    (NFR-ARCH-02, NFR-MNT-01).
-   Support real-time administrative and seat-availability updates
    without making WebSockets the source of truth.
-   Process slow or retryable work asynchronously and recover it
    automatically after a restart (NFR-REL-02).
-   Store private customer documents securely.
-   Allow the frontend and backend to be deployed independently.
-   Support future cinemas, branches, and financial arrangements without
    major redesign (NFR-ARCH-01, NFR-EXT-01).
-   Deliver the UI in English, Amharic, and Afaan Oromo and meet
    WCAG 2.1 AA (NFR-USE-03, NFR-USE-05).
-   Support recovery, monitoring, and future growth without starting
    with microservices.

### Quality targets inherited from the SRS

| Area | Target | SRS ref. |
|---|---|---|
| Page load | < 3 s | NFR-PERF-01 |
| API response | < 1 s | NFR-PERF-02 |
| Seat availability and reservation operations | < 2 s | NFR-PERF-03 |
| QR validation | < 2 s | NFR-PERF-04 |
| Normal financial reports | < 5 s | NFR-PERF-05 |
| Concurrent customers (planning target) | 500-1,000 | NFR-SCAL-01 |
| Availability | 99.5% uptime | NFR-AVL-01 |
| RPO / RTO | <= 15 min / <= 1 h | NFR-BKP-02/03 |

Performance is measured at the 95th percentile under the planned load,
excluding external-provider (Links.et) latency, which is tracked
separately.

## 3. High-Level Architecture

The system uses a **modular monolith** for the backend. The frontend and
backend are separate deployable applications.

``` mermaid
flowchart TB
    C[Customer Browser] --> FE[Next.js Frontend]
    A[Admin / Staff Browser] --> FE
    FE -->|HTTPS REST API| BE[NestJS Backend]
    FE <-->|WebSocket events| BE
    BE --> DB[(Managed PostgreSQL)]
    BE --> R[(Redis)]
    BE --> OBJ[(Private Object Storage)]
    BE --> PAY[Links.et Payment Verification]
    BE --> MAIL[Email Provider]
    R --> WORK[Background Workers]
    WORK --> DB
    WORK --> OBJ
    WORK --> MAIL
    WORK --> PAY
```

### Main components

| Component | Responsibility |
|---|---|
| Next.js frontend | Customer booking experience, staff operations screens, and admin/owner dashboards; trilingual UI |
| Three.js | Visual auditorium and seat-selection presentation (with an accessible 2D alternative, see section 6) |
| NestJS backend | Business rules, authentication, authorization, booking and payment workflows |
| PostgreSQL | Persistent source of truth for users, shows, seats, bookings, payments, refunds, tickets, check-ins, invitations, and audit records |
| Prisma | Database access and schema/migration management (raw SQL for constraints it cannot model, see section 7) |
| Redis + BullMQ | Background job queue, retries, and scheduled jobs |
| Private object storage | Receipt evidence, ticket PDFs, and other private files |
| Links.et | Payment verification integration (verification only; no refund API in the MVP) |
| Email provider | OTPs, invitations, booking updates, ticket delivery, cancellation and schedule-change emails |
| WebSockets | Live dashboard and seat-availability notifications |

## 4. Technology Stack

### Frontend

-   Next.js
-   TypeScript
-   Three.js for auditorium visualization (visualization layer only)
-   Zustand for client-side UI state
-   TanStack Query for server-state fetching, caching, and
    synchronization
-   REST API communication over HTTPS
-   WebSockets for live updates
-   An i18n library for English, Amharic, and Afaan Oromo, with Ethiopic
    (Ge'ez) script font support
-   Browser camera-based QR scanning for staff, with manual lookup as a
    fallback (NFR-USE-06)
-   Supported browsers: current stable Chrome, Edge, Firefox, and Safari
    (NFR-USE-04)

**State-management boundary**

-   Zustand: temporary UI state such as selected seats, filters, open
    dialogs, and floor-plan interaction.
-   TanStack Query: backend-owned data such as shows, seat availability,
    bookings, payment status, and dashboard data.
-   The browser must not be trusted to decide whether a seat is
    available, a payment is valid, or a ticket can be issued.

### Backend

-   NestJS
-   TypeScript
-   Modular monolith architecture
-   Layered architecture with domain-oriented module boundaries
-   REST API
-   WebSocket gateway for live updates
-   Prisma ORM

### Data and infrastructure

-   Managed PostgreSQL as the primary database
-   Redis for BullMQ queues and job coordination
-   Private cloud object storage in production
-   Local filesystem or local storage emulator during development
-   Separate frontend and backend deployments

## 5. Backend Architecture

The backend is a **modular monolith**, not a collection of independently
deployed microservices. Each module owns a specific business capability
and exposes services or interfaces to other modules.

Recommended internal layers:

1.  **Presentation layer:** controllers, DTOs, guards, WebSocket
    gateways.
2.  **Application layer:** use cases and workflow orchestration.
3.  **Domain layer:** business rules, entities, policies, and domain
    services.
4.  **Infrastructure layer:** Prisma repositories, Redis queues, email,
    storage, and external API adapters.

Controllers should remain thin. Important business decisions belong in
application/domain services, not in controllers or frontend code.

### 5.1 Core modules

| Module | Main responsibilities | SRS ref. |
|---|---|---|
| Auth | Sign-in, Argon2id/bcrypt password hashing, sessions with inactivity expiry, OTP verification (Admin/Owner MFA, booking retrieval, guest verification), authentication guards | 3.15, NFR-SEC |
| Admin & Staff | Owner-managed administrators, admin-invited staff, single-use time-limited invitation links, activation/deactivation, roles and permissions, staff-to-show assignment | FR-STA, FR-TKT-17 |
| Users / Customers | Guest booking identity (name, email, phone), email-OTP booking retrieval; no customer accounts | FR-BKG-13, 16-19 |
| Content | Events of data-driven types (movies, series, festivals, premieres, special events, special screenings), visibility (public / invitation-only), publishing | 3.1 |
| Venues & Auditoriums | Cinemas/branches, auditoriums, seating layouts, seat definitions, temporary closures | 3.3 |
| Shows & Schedules | Showtimes, pricing, overlap prevention including configurable setup/cleanup buffers, schedule changes | 3.4, 3.11 |
| Seat Inventory | Per-show seat state, temporary holds, locking, release, concurrency protection; shared by online and walk-in sales | 3.5, BR-01/02 |
| Bookings | Reservation lifecycle, customer details, selected seats, booking status | 3.5 |
| Payments | Payment evidence, Links.et verification, payment status, unique payment usage, 30-minute decision window, counter payments, correction requests and approval | 3.6 |
| Refunds | Manual refund requests, review, Finance recording of transaction reference, status tracking | 3.6.5 |
| Tickets | Ticket generation, unique per-seat QR tokens, PDF generation | 3.7 |
| Check-in & Attendance | QR scan, manual lookup, arrived and seated as separate operations, check-in history, repeated-scan handling | 3.8 |
| Walk-in Sales | Counter sales interface, counter payment recording, ticket printing/sending | 3.9 |
| Cancellations & Schedule Changes | Affected-reservation identification, admin-approved cancellation emails, staff follow-up tasks, customer decisions, refund triggering | 3.10, 3.11 |
| Invitations | Guest lists, individual and bulk import, unique links, expiration, revocation, booking limits, OTP ownership checks | 3.1.1 |
| Notifications | Email templates, OTPs, booking and ticket emails, dashboard notifications, delivery status records | 3.16 |
| Event Finance | Venue rental, revenue sharing (pluggable financial models), organizer payments | 3.12 |
| Inquiries & Contact | Event-hosting inquiries and status, contact messages | 3.2, 3.14 |
| Reports & Dashboard | Operational and financial reports, sales, occupancy, live dashboard data | 3.13 |
| Audit Logs | Append-only record of important administrative, financial, and check-in actions | 9 |

Modules should communicate through application services or explicit
events rather than directly modifying another module's tables.

### 5.2 Cross-cutting concerns

-   **Branch scoping:** relevant entities carry a cinema/branch
    identifier and permissions can be branch-scoped, so multi-branch
    support does not require a redesign (NFR-ARCH-01).
-   **Localization:** UI strings and email templates exist in English,
    Amharic, and Afaan Oromo. Recording the customer's language at
    booking time lets notifications be sent in that language
    (recommended).
-   **Time:** store timestamps in UTC and present schedules in the
    cinema's configured local timezone (expected: Africa/Addis_Ababa;
    to be added to the SRS).
-   **Static policy pages:** Privacy Policy, Terms and Conditions,
    Ticket Booking Policy, and Cancellation and Refund Policy are
    release-managed and not editable from the dashboard (FR-POL-02).

## 6. Frontend Architecture

Organize the Next.js application by feature/domain rather than placing
all pages and components in one large folder.

Suggested feature areas:

-   Customer discovery and content details
-   Show/event selection
-   Auditorium and seat selection
-   Booking and customer details
-   Payment instructions and evidence submission
-   Booking status, OTP-based booking retrieval, and ticket download
-   Event-hosting inquiry, contact form, and static policy pages
-   Language switcher (English, Amharic, Afaan Oromo)
-   Admin authentication (with OTP MFA for Admin and Owner)
-   Staff operations: QR scan, manual lookup, arrived/seated, walk-in
    sales, follow-up task list, payment correction requests
-   Admin dashboard
-   Content and show management, including buffers and auditorium
    closures
-   Auditorium and seat-layout management
-   Booking and payment management
-   Cancellation, schedule-change, and customer-communication tools
-   Refund queue and failed-verification/refund visibility
-   Invitation and guest management (including bulk import)
-   External-event financial arrangements
-   Inquiries and contact messages
-   Reports, settings, and (Owner) audit review

### Three.js boundary

Three.js is a visualization layer only. It renders the auditorium,
seats, and selection feedback.

The backend remains authoritative for: - Seat availability - Seat holds
and expiration - Booking ownership and status - Price calculation -
Payment verification - Ticket issuance

A seat that appears selectable in the 3D view must still be validated by
the backend when the customer attempts to hold or book it.

**Accessibility and performance.** A 3D view must not be the only way to
choose seats. The seat-selection feature shall provide an equivalent 2D
seat map or list that is keyboard-operable, screen-reader friendly, and
meets WCAG 2.1 AA (NFR-USE-03). Three.js shall be loaded lazily so it
does not break the 3-second page-load target on mobile devices
(NFR-PERF-01, NFR-USE-01), and the 2D view shall be used automatically
when WebGL is unavailable or the device is underpowered.

## 7. Database Architecture

PostgreSQL is the primary persistent data store and the source of truth.

Prisma is used for: - Schema definition - Database migrations - Typed
database access - Transaction management

The database is expected to contain entities in these conceptual areas
(indicative list; see SRS section 6.1 for attributes):

-   Cinemas/branches
-   Administrators, staff, roles, permissions, sessions, and staff-show
    assignments
-   Customers (guest contact details) and email OTP records
-   Content items and data-driven event types
-   Auditoriums, seats, seating layouts, closures, and default
    setup/cleanup buffers
-   Shows (with buffer overrides), schedules, and pricing
-   Per-show seat inventory (ShowSeat: available / held / booked, hold
    expiry, reservation reference)
-   Reservations and reservation-seat assignments
-   Payments, payment verification attempts, and evidence metadata
-   Payment correction requests
-   Refund records (status, reviewer, processor, channel, unique
    transaction reference)
-   Tickets, QR-token metadata, and check-in records
-   Staff invitations and guest invitations
-   Customer follow-ups (cancellation / schedule-change outcomes)
-   Financial arrangements and organizer/rental payments
-   Hosting inquiries and contact messages
-   Notification delivery records
-   Audit logs

The final entity relationships, indexes, constraints, and field
definitions belong in a separate `DATABASE_DESIGN.md` document.

### Data consistency rules

-   Use database transactions for operations that update multiple
    related records.
-   Enforce uniqueness in PostgreSQL wherever possible; application
    checks alone are insufficient.
-   A seat must not be confirmed for two active bookings for the same
    show: unique constraint on (show, seat) for held/booked inventory
    (BR-01, NFR-INT-01).
-   A verified payment reference/transaction must not be consumed by
    more than one booking: unique provider transaction reference
    (BR-06, FR-PAY-06).
-   Overlapping shows in the same auditorium are prevented by a
    database exclusion constraint over the occupied interval
    (start - setup buffer, end + cleanup buffer), in addition to
    application validation (BR-13, FR-SCH-10/12). Changing a buffer
    flags, and does not silently alter, existing conflicting shows
    (FR-SCH-13).
-   A refund transaction reference is unique, and cumulative refunds for
    a payment never exceed the payment amount (FR-REF-07); enforce this
    inside a transaction that locks the payment row.
-   Financial and audit records are append-only; corrections create new
    linked records and the original remains in history (BR-14,
    NFR-SEC-07).
-   QR tokens, invitation tokens, and OTP codes are random and stored
    hashed where possible.
-   Store timestamps in UTC and apply the cinema's configured timezone
    when presenting schedules.
-   Redis is not the permanent record of bookings, payments, or seat
    ownership.
-   Retention: records are kept indefinitely as the initial policy
    (NFR-RET-01); the model must allow per-category retention later and
    support anonymization/removal of personal data where legally
    required while preserving financial integrity (NFR-PRV-02).

### Prisma limitations

Prisma does not natively model PostgreSQL exclusion constraints (which
require the `btree_gist` extension), partial unique indexes in every
case, or `SELECT ... FOR UPDATE`. These shall be implemented through
hand-written SQL migrations and `$queryRaw`/`$executeRaw` inside
transactions, and documented in `DATABASE_DESIGN.md`.

## 8. Booking and Seat-Locking Architecture

Seat selection is a multi-step backend-controlled process.

1.  The customer selects a show and views current seat availability.
2.  The frontend requests a seat hold.
3.  The backend validates the show, seats, price, and current
    availability.
4.  The backend creates the hold using a database transaction and
    concurrency-safe checks.
5.  The customer submits the required payment evidence before the
    configured deadline.
6.  The backend records the evidence and starts verification.
7.  The backend confirms the booking only after successful verification
    and final seat validation.
8.  The ticket module issues tickets after the booking is confirmed.

### Important payment-evidence deadline

The configured **10-minute deadline applies to submitting the required
payment evidence** (receipt screenshot or payment URL). It is not a
deadline for Links.et verification to finish.

-   If the customer submits evidence within 10 minutes, do not release
    the seat merely because verification is still pending.
-   Verification may continue after the evidence-submission deadline.
-   If payment fails, release the held seats according to the booking
    workflow.
-   If verification succeeds but the original seats are no longer
    available, apply the reallocation-or-refund workflow described
    below.

### Seat and reservation states

-   **Seat (per show):** Available -> Held -> Booked; Held -> Available
    on expiry or failed verification.
-   **Reservation:** Pending Payment -> Payment Verification Pending ->
    Confirmed -> Completed; Cancelled from applicable states.
-   A verified payment does not by itself confirm a reservation; seat
    availability must also be confirmed (SRS section 3.5).

### Hold expiry correctness

-   Each hold stores its expiry timestamp in PostgreSQL. A hold without
    evidence whose expiry has passed is treated as available by every
    availability query and by every new-hold transaction, even if the
    expiry job has not yet run.
-   BullMQ delayed jobs and the reconciliation job are for cleanup and
    notification; correctness never depends on a job having run
    (NFR-REL-02).
-   Once evidence is submitted within the deadline, the hold is marked
    accordingly and is not released only because verification is pending
    (NFR-REL-01).
-   Held seats with verification pending longer than a configured
    threshold appear in the admin failed/stalled-verification view
    (NFR-ADM-01) instead of being silently released or held forever. The
    threshold is to be defined.

### Concurrency protection

The backend must protect seat allocation against simultaneous requests.
Use database transactions and appropriate row-level locking or
equivalent concurrency-safe database operations. Redis may help
coordinate work, but it must not be the only protection against
double-booking. Concurrency tests for simultaneous selection of the same
seat are mandatory (NFR-TST-02).

A scheduled reconciliation job should detect and repair stale or
inconsistent holds and statuses. It must use database state and
carefully defined transition rules.

### Walk-in sales

Walk-in (counter) sales use the same ShowSeat inventory and the same
transactional hold/confirm path as online bookings (BR-02, FR-WLK-10).
Staff record a Cash or Bank/Mobile transfer counter payment, recorded
separately from online payments; tickets are generated after the counter
payment is recorded, and the selling staff member is stored.

### Booking limits

The maximum number of seats per booking and the default invitation
booking limit are not yet defined (SRS OI-14); the backend shall enforce
them once configured.

## 9. Payment Verification and Refund Architecture

Links.et is integrated through a dedicated payment adapter/service. The
rest of the application should not depend on provider-specific response
formats.

### Payment flow

1.  Customer receives payment instructions.
2.  Customer submits a receipt screenshot or payment link within the
    10-minute evidence-submission window.
3.  Backend stores the evidence file privately, if applicable, and
    records its metadata.
4.  A background job performs or retries payment verification through
    the Links.et integration.
5.  The payment record is updated with the verification result.
6.  On successful verification, the booking workflow attempts final
    confirmation.
7.  On failure, the booking workflow releases the seats and updates the
    customer.

The backend verifies the transaction reference, amount, currency,
expected receiver, and transaction status (FR-PAY-02), and records every
verification attempt and result (FR-PAY-05). Verification does not
depend on any success message from the frontend (FR-PAY-04). Calls are
idempotent and safely retryable, and pending verifications resume
automatically after a restart (FR-PAY-09). How the transaction reference
is obtained from a screenshot or link is part of the Links.et contract
still to be defined (section 22).

### Payment statuses

Pending, Verification Pending, Verified, Failed, Allocated, Refund
Requested, Refund Processing, Refunded, Refund Failed. Refund initiation
and completion are distinct states.

### One-payment-one-booking rule

A provider transaction can be allocated to only one confirmed
reservation. The system must enforce this in the database and backend
workflow.

-   A payment that is **Allocated**, or that has a pending or completed
    refund, must never be reused.
-   A payment that is **Verified but not allocated** may be reused for
    an eligible reservation, or refunded (BR-08).
-   If the new total exceeds the payment, the additional amount is
    collected separately (FR-PAY-13).

### Successful payment, seats no longer available

If payment is successfully verified but the original reservation cannot
be confirmed because the seats are no longer available:

-   Offer the customer the choice to select another available seat/show
    using the same verified payment, or request a refund.
-   The decision window is 30 minutes. During it the payment stays
    Verified (unallocated) and cannot be used by any other reservation.
-   The same payment may be attached to only one final reservation.
-   If the customer does not choose within 30 minutes, the system
    automatically **creates a refund request** in the manual refund
    workflow below (SRS FR-PAY-15; confirmation pending, OI-9). It does
    not call a provider refund API.
-   Record every transition and provider interaction for auditability.

### Manual refund workflow (MVP)

Refunds are executed manually outside the system. The system manages
the request, review, and status tracking (SRS section 3.6.5).

1.  A refund request is created (customer request when eligible,
    event/show cancellation, rejected schedule change, auditorium
    closure, or an unallocatable payment). It records the payment,
    amount, reason/source, requester, and time.
2.  An authorized Admin performing the Finance duty reviews it and
    approves or rejects it; a rejection requires a reason.
3.  For approved requests, Finance pays the customer through the
    provider's dashboard or another channel, outside the system.
4.  Finance records the refund transaction reference, channel, date,
    and amount.
5.  Status moves Refund Requested -> Refund Processing -> Refunded, or
    Refund Failed (with reason).

Rules:

-   The refund transaction reference is unique and cumulative refunds
    never exceed the payment amount.
-   A payment with a pending or completed refund cannot be reused.
-   Tickets of the refunded reservation become invalid no later than
    refund approval.
-   Refund-request creation is idempotent: retrying a job must not
    create duplicate requests.
-   Failed refunds and failed payment verifications are visible in the
    admin dashboard (NFR-ADM-01).
-   All refund actions are audited. No refund notifications beyond those
    in SRS section 3.16 are required in the MVP (FR-REF-10).

### Counter payments and corrections

-   Staff record physical-sale payments as Cash or Bank/Mobile transfer,
    separately from online payments (FR-PAY-20, FR-PAY-22).
-   Staff cannot manually mark an online payment as verified (BR-18).
-   A staff member can submit a correction request for a wrongly
    recorded counter amount; an authorized Admin approves or rejects it.
    The original transaction remains in history, and the request,
    approved value, requester, approver, and time are recorded
    (FR-PAY-30 to 33).

## 10. Invitation-Only Events

Some events are accessible only to invited guests.

-   Admins can add invited guests individually or bulk-import them using
    Excel (.xlsx) or CSV. Rows are validated, invalid and duplicate
    entries are rejected or flagged, and the import result is reported.
    The template, size limits, and duplicate rules are still to be
    defined (SRS OI-12).
-   Each invitation is represented by an individually generated,
    unguessable invitation link tied to an authorized guest-list entry.
-   The guest must verify ownership of the invited email address through
    OTP (5-minute expiry, 3 attempts) before booking.
-   Invitations support expiration, revocation, and configurable booking
    limits.
-   Invitation access is enforced by the backend on every relevant
    booking operation. Invalid, expired, revoked, unverified, or
    limit-exhausted invitations are rejected, and invitation-only event
    details and seat availability are not exposed without valid access.
-   An invitation grants permission to book; it is not itself a ticket.
    The guest must still select seats and complete the normal booking
    flow.
-   A forwarded invitation link must not bypass the invited-email
    ownership check.
-   Admins can see invitation status per guest (invited, verified,
    booked, expired, revoked) and usage against the limit. Invitation
    creation, import, revocation, and limit changes are audited.

Public events do not require an invitation. The backend determines
whether a show/event is public or invitation-only.

## 11. Authentication and Authorization

Administrative access is separate from customer booking identity.

### Roles

Customer (no login), Staff, Admin, and Owner, with the permission matrix
in SRS section 2.3. The Owner creates and removes administrators;
authorized Admins invite, activate, and deactivate staff. In the MVP
"Finance" duties (reviewing and recording refunds, approving payment
corrections) are performed by authorized Admin users; there is no
separate Finance role (SRS OI-10, confirmation pending). Staff see only
shows and reservations assigned to them or relevant to their duties
(FR-TKT-17).

### Administrative onboarding

The initial privileged administrator is provisioned through a secure
seeding process. Staff activate their accounts through an emailed,
single-use, time-limited invitation link and set their own credentials
(FR-AUTH-05).

### Authentication policy

-   **Admin and Owner:** credentials plus email OTP as MFA.
-   **Staff:** credentials only; MFA is not required (SRS OI-1).
-   **OTP rules (all uses):** 5-minute expiry, maximum 3 attempts per
    OTP, rate-limited requests, and responses that do not reveal whether
    an email address is known.
-   Passwords are hashed with Argon2id or bcrypt; sessions expire after
    inactivity.

### Customers

Customers purchase tickets without an account and without OTP (FR-BKG-13).
Email OTP is required only to retrieve bookings and tickets
(FR-BKG-16 to 19) and to access invitation-only events (FR-INV-04). The
verified access session is short-lived and limited to that email.

### Authorization

Use role-based access control (RBAC) and enforce permissions in backend
guards/services. Hiding a button in the frontend is not authorization.

Security requirements include: - Short-lived, single-use OTPs and
invitation tokens - Expiration and revocation checks - Rate limiting for
sign-in, OTP, and payment-evidence endpoints - Secure session or token
handling - Input validation and output sanitization - Least-privilege
role permissions - Audit logging for sensitive administrative actions -
Secrets stored in deployment environment/secret management, never in
source control

The exact session/token strategy and the detailed permission matrix
implementation should be documented in `SECURITY_DESIGN.md` and
finalized before implementation.

## 12. Background Jobs

Use **BullMQ with Redis** for asynchronous and scheduled work. This is
the recommended approach because email delivery, PDF generation, payment
verification, retries, and scheduled expiry/reconciliation should not
block normal HTTP requests.

Example job categories:

| Queue / job | Purpose |
|---|---|
| Payment verification | Verify submitted evidence with Links.et and retry transient failures; resume after restart |
| Email delivery | Send OTPs, invitations, booking updates, tickets, and admin-approved cancellation/schedule-change emails; track status and retry failures |
| Ticket generation | Generate ticket PDFs and QR-code assets after confirmation |
| Hold expiry | Clean up holds eligible for expiration (a backstop; availability queries already honour expiry timestamps) |
| Decision-window expiry | After 30 minutes without a customer decision on an unallocatable verified payment, create a refund request |
| Refund tracking | Surface stalled or failed refund requests and reconcile statuses; no provider refund API call in the MVP |
| Reconciliation | Check stale holds, pending payments, and inconsistent workflow states |
| Guest bulk import | Validate and process Excel/CSV guest lists and report results |
| Report aggregation | Prepare heavier dashboard/report calculations if needed (normal reports < 5 s) |

### Job reliability rules

-   Jobs must be idempotent.
-   Configure bounded retries with backoff for transient failures.
-   Separate permanent failures from retryable failures.
-   Record job/business outcomes in PostgreSQL.
-   Do not treat Redis queue completion as proof that a business
    transaction succeeded.
-   Pending operations (verifications, notifications, expirations) must
    recover automatically after a server restart (NFR-REL-02).
-   Add monitoring for failed and repeatedly retried jobs.

## 13. File and Document Storage

Use a **hybrid storage strategy**.

### Development

Use local filesystem storage or a local object-storage emulator so
developers can work without production cloud credentials.

### Production

Use private cloud object storage (S3-compatible or the selected cloud
provider's equivalent).

Store files such as: - Payment receipt screenshots - Generated ticket
PDFs - Content posters and promotional images - Other approved uploaded
documents

### Database metadata

PostgreSQL stores metadata, not the binary file itself. Metadata may
include: - File identifier and storage key - File category - Related
booking/payment/content record - MIME type and size - Uploading user or
system actor - Creation timestamp - Processing status

Private receipts and ticket PDFs must not be exposed through public
permanent URLs. Use authenticated access or short-lived signed URLs.
Apply file type/size validation and malware scanning where available.

## 14. Real-Time Updates

Use NestJS WebSocket gateways for real-time dashboard updates and
relevant seat/status changes.

Examples:

-   Payment verification completed
-   Booking confirmed or cancelled
-   Refund status changed
-   Seat availability changed
-   Dashboard counters updated (including live booking counts; these are
    live updates, not additional notification records, so SRS FR-NOT-04
    still holds)

WebSockets are a notification channel, not the source of truth.

When a client receives an event, it should refresh or update the
relevant TanStack Query cache. On reconnect, the client must fetch
current state through the REST API because events may have been missed.
The seating view must also re-validate seat state on submission
(FR-BKG-15).

Two channel classes:

-   **Public seat-state channel:** unauthenticated, one channel per
    public show, carrying only seat-state changes (seat id and
    available/held/booked) and no personal or payment data. Guests need
    it because customers have no accounts. Channels for
    invitation-only shows require valid invitation access.
-   **Back-office channels:** authenticated and authorized per role and
    channel. Do not broadcast private customer or payment information to
    unauthorized clients.

If the API runs on more than one instance, the gateway needs a shared
adapter (for example Redis pub/sub) so events reach clients connected to
other instances.

## 15. API and Communication

Use REST APIs over HTTPS for normal application operations.

Recommended API conventions: - Version the API, for example `/api/v1`. -
Validate request DTOs. - Use consistent response and error formats. -
Apply authentication and authorization guards. - Use pagination and
filtering for large admin lists. - Use idempotency keys for sensitive
retryable operations where appropriate. - Document endpoints with
OpenAPI/Swagger.

Use WebSockets only for live notifications. Use background queues for
slow or retryable operations. Use PostgreSQL transactions for
business-critical state changes.

## 16. Deployment Architecture

Deploy the frontend and backend separately.

``` mermaid
flowchart TB
    U[Users] --> HOST[Frontend Hosting / CDN]
    HOST --> NEXT[Next.js Application]
    NEXT --> API[Backend Hosting]
    API --> NEST[NestJS API]
    NEST --> PG[(Managed PostgreSQL)]
    NEST --> REDIS[(Managed Redis)]
    NEST --> STORE[Private Object Storage]
    NEST --> EXT[Links.et]
    NEST --> EMAIL[Email Provider]
    REDIS --> WORKER[Background Worker Process]
    WORKER --> PG
    WORKER --> STORE
    WORKER --> EXT
    WORKER --> EMAIL
```

Production deployment components:

-   Next.js frontend hosting
-   NestJS backend/API hosting
-   Background worker process using the same backend codebase and queue
    processors
-   Managed PostgreSQL
-   Managed Redis
-   Private object storage
-   Email provider
-   Links.et integration

The API and worker may be deployed as separate processes/instances while
remaining part of the same NestJS codebase. This does not require
microservices.

Use separate development, staging, and production environments
(NFR-ENV-01). Apply database migrations through a controlled deployment
step. Store secrets in the hosting platform's secret manager/environment
configuration.

The CI/CD pipeline must run unit, integration, and end-to-end tests
(including seat-concurrency tests) before any production deployment
(NFR-DEP-01, NFR-TST-01/02). Containerize the frontend, API, and worker
and avoid provider-specific lock-in so the system stays portable
(NFR-HOST-01).

## 17. Security and Privacy

-   Enforce HTTPS in production.
-   Apply RBAC on the backend; UI hiding is not a security control.
-   Keep payment evidence and ticket files private.
-   Never store raw passwords or OTPs; hash passwords with Argon2id or
    bcrypt.
-   Expire sessions after inactivity.
-   Avoid putting sensitive information in URLs, logs, or WebSocket
    messages.
-   QR codes carry only a secure, unpredictable token and no personal
    information.
-   Validate uploaded file types and sizes; scan where available.
-   Rate-limit authentication, OTP, verification, and all public
    endpoints (booking, uploads, inquiries, contact) and add bot-abuse
    protection.
-   Protect against common web risks including injection, CSRF where
    applicable, XSS, brute force, session hijacking, and insecure direct
    object references.
-   Restrict CORS to trusted frontend origins.
-   Keep audit trails for administrative, check-in, and payment-related
    actions; keep audit and financial history append-only and protected
    from modification.
-   Encrypt sensitive data in transit and, where appropriate, at rest.
-   Restrict access to customer information by role (NFR-PRV-01).
-   Retention: indefinite retention is the initial policy (NFR-RET-01);
    support anonymization or removal of personal data where legally
    required, preserving financial integrity (NFR-PRV-02). Legal review
    is pending (SRS OI-11).

A detailed threat model and security checklist should be maintained
separately.

## 18. Reliability, Backup, and Recovery

PostgreSQL is the authoritative store and must have automated backups
enabled through the managed database provider.

Targets from the SRS: availability 99.5% (NFR-AVL-01); backups at least
daily with point-in-time recovery; **RPO <= 15 minutes**; **RTO <= 1
hour** (NFR-BKP-01 to 03). Meeting a 15-minute RPO requires continuous
WAL archiving / PITR, not only daily snapshots, so the chosen managed
database must support it.

Recommended operational controls:

-   Automated database backups and point-in-time recovery.
-   Periodic restore tests; a backup is not proven until restoration has
    been tested.
-   Health checks for API, database, Redis, workers, and external
    integrations.
-   Centralized structured logs with correlation/request IDs, kept
    separate from audit records.
-   Error tracking and alerts for API failures, queue failures, payment
    verification delays, and email delivery problems.
-   Reconciliation jobs for workflows interrupted by outages.
-   Graceful handling of Links.et, email, Redis, or object-storage
    outages: verification stays pending and retries, and seats held
    under timely evidence are not released.

Backup retention, alert thresholds, and detailed service-level
objectives must be agreed and recorded before production launch.

## 19. Observability

Monitor at least (NFR-MON-01, with alerting on critical conditions):

-   API availability, latency, and error rates
-   Database connection health and slow queries
-   Redis availability and queue depth
-   Failed, delayed, and repeatedly retried jobs
-   Payment verification success/failure, processing time, and age of
    pending verifications
-   Booking and seat-hold inconsistencies, including expired holds not
    yet cleaned up
-   Refund requests stalled in Requested/Processing and failed refunds
-   Email delivery failures
-   Object-storage errors
-   WebSocket connection and delivery health

Never log passwords, OTP values, full payment credentials, or private
file contents.

## 20. Architecture Decision Records

| ID | Decision | Status |
|---|---|---|
| ADR-001 | Next.js frontend with Three.js for auditorium visualization, plus an accessible 2D seat-selection alternative | Agreed |
| ADR-002 | NestJS backend using a modular monolith and layered/domain-oriented boundaries | Agreed |
| ADR-003 | PostgreSQL as primary database with Prisma (raw SQL migrations for exclusion/partial constraints and row locking) | Agreed |
| ADR-004 | Frontend and backend deployed separately; PostgreSQL managed | Agreed |
| ADR-005 | Zustand + TanStack Query for frontend state | Agreed |
| ADR-006 | WebSockets for real-time dashboard and seat-state updates (public seat channel carries no personal data) | Agreed |
| ADR-007 | BullMQ + Redis for background and scheduled jobs | Recommended architecture |
| ADR-008 | Hybrid file storage: local in development, private cloud object storage in production | Agreed |
| ADR-009 | REST for normal operations; WebSockets for notifications | Recommended architecture |
| ADR-010 | PostgreSQL remains source of truth for bookings, payments, and seat ownership | Required design rule |
| ADR-011 | Invitation-only events use individual invitation links and invited-email OTP verification | Agreed |
| ADR-012 | Payment evidence must be submitted within 10 minutes; verification can continue afterward | Agreed |
| ADR-013 | A verified payment can be allocated to only one reservation; if original seats are unavailable, the customer has 30 minutes to reallocate or request a refund, and a lapse creates a refund request | Agreed (lapse behaviour pending SRS OI-9) |
| ADR-014 | Refunds are processed manually outside the system; the system tracks request, review, and status (no provider refund API in the MVP) | Agreed (SRS OI-4) |
| ADR-015 | MFA via email OTP for Admin and Owner only; Staff use credentials only | Agreed (SRS OI-1) |
| ADR-016 | Customers need no account or OTP to purchase; email OTP only for booking retrieval and invitation-only access | Agreed (SRS OI-8) |
| ADR-017 | UI in English, Amharic, and Afaan Oromo; trilingual email templates | Agreed (NFR-USE-05) |
| ADR-018 | Show overlap prevented by a database exclusion constraint that includes configurable setup/cleanup buffers | Agreed (SRS OI-3) |
| ADR-019 | Data model carries branch/cinema identifiers to support future multi-branch operation | Agreed (NFR-ARCH-01) |
| ADR-020 | Hold expiry is derived from database timestamps; background jobs are cleanup, not the source of correctness | Required design rule |

## 21. Separate Documents to Maintain

Keep the following documents alongside this architecture document:

  -----------------------------------------------------------------------
  Document                            Contents
  ----------------------------------- -----------------------------------
  `SRS.md`                            Functional and non-functional
                                      requirements and complete business
                                      rules

  `SYSTEM_ARCHITECTURE.md`            Components, modules, boundaries,
                                      integrations, deployment, and
                                      reliability

  `DATABASE_DESIGN.md`                ER diagram, entities, fields,
                                      relations, indexes, constraints,
                                      and migrations

  `API_SPECIFICATION.md`              Endpoints, DTOs, authentication,
                                      errors, and WebSocket events

  `SECURITY_DESIGN.md`                Roles, permissions, sessions, OTP,
                                      threat model, and security controls

  `DEPLOYMENT_GUIDE.md`               Environment variables,
                                      infrastructure, CI/CD, migrations,
                                      backups, and recovery runbooks

  `TEST_STRATEGY.md`                  Unit, integration, end-to-end,
                                      concurrency, payment, and recovery
                                      testing
  -----------------------------------------------------------------------

## 22. Items to Finalize Before Production

The architecture establishes the direction, but the following
operational details still need explicit values or implementation
specifications:

1.  Links.et API contract, authentication method, callback/polling
    behavior, and how the transaction reference is obtained from a
    screenshot or payment link.
2.  Confirmation that a lapsed 30-minute decision window automatically
    creates a refund request (SRS OI-9).
3.  Confirmation that Finance is performed by authorized Admin users
    (SRS OI-10).
4.  Legal review of indefinite retention and the removal process (SRS
    OI-11).
5.  Bulk guest-import template, size/row limits, and duplicate rules
    (SRS OI-12).
6.  Default setup/cleanup buffer values and whether payment-method fees
    are refunded (SRS OI-13).
7.  Maximum seats per booking and default invitation booking limit (SRS
    OI-14).
8.  Exact seat-hold state machine, locking SQL, and the maximum age of a
    pending verification before escalation.
9.  Session/token strategy and detailed permission-matrix
    implementation (`SECURITY_DESIGN.md`).
10. Email provider and delivery-domain configuration.
11. Production object-storage provider, access policy, and retention
    rules.
12. Queue retry limits, backoff values, and alert thresholds.
13. Production hosting provider, regions, scaling limits, and CI/CD
    process; confirmation that the managed database supports the PITR
    needed for the 15-minute RPO.
14. Ticket QR-code validation and anti-duplication rules.
15. Cinema timezone setting and Amharic / Afaan Oromo translations
    (SRS dependency).
16. Final API contracts and database constraints.

## 23. Change Log (v1.0 to v1.1, aligned with SRS v1.1)

| Area | v1.0 | v1.1 | SRS ref. |
|---|---|---|---|
| Refunds | Automatic initiation; provider refund capabilities open | Manual workflow; lapse of 30-minute window creates a refund request | OI-4, FR-PAY-15, 3.6.5 |
| Payment reuse | "Must not be reused even if no ticket was issued" | Only allocated or refund-in-progress payments are barred; verified unallocated payments may be reused or refunded | BR-07/08, FR-PAY-10 to 14 |
| MFA | Policy left open | Admin and Owner via OTP; Staff credentials only | OI-1, FR-AUTH-02/03 |
| Customer OTP | Unclear for booking | No OTP to purchase; OTP for retrieval and invitation-only access | FR-BKG-13, 16-19 |
| Modules | No walk-in, check-in, cancellation/schedule-change, finance, or inquiry modules | Added (section 5.1) | 3.8 to 3.14 |
| Seat map | 3D only | Accessible 2D alternative and lazy loading | NFR-USE-03, NFR-PERF-01 |
| Localization | Not covered | Three languages, Ethiopic fonts, trilingual emails | NFR-USE-05 |
| Branches | Implicit | Branch identifiers and branch-scoped permissions | NFR-ARCH-01 |
| DB constraints | Generic | Exclusion constraint with buffers, refund and payment uniqueness, append-only history, Prisma raw SQL | FR-SCH-10 to 13, FR-REF-07, BR-14 |
| Hold expiry | Job-based | Derived from DB timestamps; stalled-verification visibility | NFR-REL-01/02, NFR-ADM-01 |
| WebSockets | Authenticated only | Public PII-free seat channel plus authenticated back-office channels | FR-BKG-15 |
| RPO / RTO | To be agreed | 15 minutes / 1 hour; PITR required | NFR-BKP-02/03 |
| Retention | "Define policies" | Indefinite initially; anonymization on legal request | NFR-RET-01, NFR-PRV-02 |
| Open items | Generic list | Mapped to SRS OI-9 to OI-14 | 12.2 |

**End of document**
