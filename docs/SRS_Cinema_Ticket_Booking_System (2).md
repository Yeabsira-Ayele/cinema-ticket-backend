# Cinema Ticket Booking System
## Software Requirements Specification (SRS)

| Field | Value |
|---|---|
| **Document version** | 1.2 (Draft) |
| **Date** | 26 November 2026 |
| **Status** | Consolidated draft; v1.0 and v1.1 open issues resolved and consistency fixes applied (see Section 12) |
| **Source documents** | Functional Requirements Document (FRD) v1.0; Agreed Non-Functional Requirements (NFR) table |
| **Format basis** | Structured after ISO/IEC/IEEE 29148 and IEEE 830 |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Overall Description](#2-overall-description)
3. [System Features and Functional Requirements](#3-system-features-and-functional-requirements)
4. [External Interface Requirements](#4-external-interface-requirements)
5. [Non-Functional Requirements](#5-non-functional-requirements)
6. [Data Requirements](#6-data-requirements)
7. [State Models](#7-state-models)
8. [Business Rules](#8-business-rules)
9. [Audit and Logging Requirements](#9-audit-and-logging-requirements)
10. [Release Scope](#10-release-scope)
11. [Assumptions, Dependencies and Constraints](#11-assumptions-dependencies-and-constraints)
12. [Resolved Decisions and Open Issues](#12-resolved-decisions-and-open-issues)
13. [Appendices](#13-appendices)

---

# 1. Introduction

## 1.1 Purpose

This Software Requirements Specification (SRS) describes the functional and non-functional requirements of the **Cinema Ticket Booking System**. It consolidates the Functional Requirements Document (FRD v1.0) and the agreed non-functional requirements into a single reference for stakeholders, designers, developers, testers, and project managers.

The document is intended to:

- Provide a shared, unambiguous understanding of what the system must do and the qualities it must exhibit.
- Serve as the basis for architecture, design, implementation, and test planning.
- Serve as the baseline against which delivered software is accepted.

## 1.2 Scope

The Cinema Ticket Booking System is a centralized web platform for managing:

- Cinema events (movies, series, festivals, premieres, special events, special screenings)
- Show schedules and auditoriums
- Assigned-seat inventory
- Online ticket reservation without customer accounts
- Payment verification through the Links.et payment provider
- QR-code ticket generation, validation, arrival and seating tracking
- Walk-in (counter) ticket sales
- Cancellation, schedule-change handling, customer communication, and refunds
- Event-hosting inquiries and contact messages
- Financial arrangements for externally organized events (venue rental, revenue sharing)
- Operational and financial reporting
- Staff, administrator, and owner management with role-based access control

**Out of scope for the initial release** (see [Section 10](#10-release-scope)): customer accounts with passwords/profiles, dedicated payment-transfer workflow between events, advanced fraud detection, loyalty programs, promotional codes, advanced analytics, and complex accounting integrations.

## 1.3 Definitions, Acronyms and Abbreviations

| Term | Definition |
|---|---|
| **Admin** | An administrator with broad operational access. |
| **Allocated payment** | A verified payment that has been consumed by a confirmed reservation. |
| **Auditorium** | A physical screening hall with a defined seating layout. |
| **Event** | A screenable or bookable item (movie, series, festival, premiere, special event, special screening). |
| **Show** | A scheduled instance of an event in a specific auditorium at a specific date and time. |
| **Hold** | A temporary reservation of seats pending payment-evidence submission. |
| **Links.et** | The external payment verification provider integrated by the system. |
| **MVP** | Minimum Viable Product; the initial release. |
| **Owner** | The highest-privilege user of the system. |
| **Payment evidence** | A receipt screenshot, payment link, or similar proof supplied by the customer. |
| **RBAC** | Role-Based Access Control. |
| **RPO / RTO** | Recovery Point Objective / Recovery Time Objective. |
| **Staff** | Ordinary cinema employees with restricted access. |
| **Walk-in sale** | A ticket sale completed in person at the cinema counter. |
| **WCAG** | Web Content Accessibility Guidelines. |
| **OTP** | One-time password. |
| **MFA** | Multi-factor authentication. |
| **CI/CD** | Continuous Integration / Continuous Deployment. |

## 1.4 References

1. Cinema Ticket Booking System — Functional Requirements Document v1.0 (25 November 2026).
2. Agreed Non-Functional Requirements table (this document, Section 5).
3. ISO/IEC/IEEE 29148:2018 — Requirements engineering.
4. WCAG 2.1 — Web Content Accessibility Guidelines, Level AA.
5. Links.et API documentation (to be supplied by the provider).

## 1.5 Document Conventions

- Requirement keywords: **must / shall** = mandatory; **should** = recommended; **may** = optional.
- Functional requirement IDs follow the pattern `FR-<AREA>-<NN>` and, where they originate from the FRD, retain the original FRD identifier.
- Non-functional requirement IDs follow the pattern `NFR-<CATEGORY>-<NN>`.
- Requirements introduced by this SRS to make FRD statements testable are marked **(derived)**.

## 1.6 Document Overview

Section 2 describes the product context and users. Section 3 specifies functional requirements by feature area. Section 4 covers external interfaces. Section 5 specifies non-functional requirements. Sections 6–9 cover data, state models, business rules, and audit. Sections 10–12 cover release scope, assumptions, and open issues.

---

# 2. Overall Description

## 2.1 Product Perspective

The system is a new, self-contained web application with a public customer-facing website and a secured back-office (staff, admin, owner). It integrates with external services for payment verification (Links.et) and email delivery. It is designed as a **modular monolith** that can later support multiple cinemas and branches.

```
 Customers (web, no login) ─┐
                            ├──► Web Application (modular monolith) ──► Database
 Staff / Admin / Owner ─────┘            │                                │
                                          ├──► Links.et (payment verify)   └─► Backups / PITR
                                          ├──► Email service
                                          └──► Monitoring / Logging
```

## 2.2 Product Functions (Summary)

1. Event, show, auditorium, and seat-layout management
2. Customer booking with seat selection and timed seat holds
3. Payment evidence submission and backend verification via Links.et
4. Reservation and ticket lifecycle management
5. QR ticket generation, scanning, arrival and seating tracking
6. Walk-in sales
7. Event/show cancellation and schedule-change workflows with customer notification and staff follow-up
8. Refund tracking
9. External-event financial models (venue rental, revenue sharing)
10. Financial and operational reporting
11. Event-hosting inquiries and contact messages
12. Staff invitation, authentication, and RBAC
13. Notifications and audit records
14. Static policy pages and multilingual UI

## 2.3 User Classes and Characteristics

| User class | Description | Authentication | Technical skill |
|---|---|---|---|
| **Customer** | Members of the public buying tickets, submitting inquiries or messages. | None for purchases; email OTP only to retrieve bookings or access invitation-only events | Low–moderate |
| **Staff** | Counter and floor employees: scanning, check-in, walk-in sales, customer follow-up. | Login (MFA not required) | Low–moderate |
| **Admin** | Operations managers: events, shows, auditoriums, reports, communications, staff invitations. | Login + OTP (MFA required) | Moderate |
| **Owner** | Cinema owner: full access, admin management, system settings, audit review. | Login + OTP (MFA required) | Moderate |

### Role Permission Summary

| Capability | Customer | Staff | Admin | Owner |
|---|:-:|:-:|:-:|:-:|
| Browse events / view seats / book | ✔ | – | – | – |
| Submit hosting inquiry / contact message | ✔ | – | – | – |
| Scan / validate tickets | – | ✔ | ✔ | ✔ |
| Mark arrived / seated | – | ✔ | ✔ | ✔ |
| Walk-in sales | – | ✔ | ✔ | ✔ |
| Record customer follow-up outcomes | – | ✔ | ✔ | ✔ |
| Submit payment correction request | – | ✔ | ✔ | ✔ |
| Approve payment corrections | – | – | ✔ (authorized) | ✔ |
| Review / process / record refunds | – | – | ✔ (authorized) | ✔ |
| Manage guest invitations (invitation-only events) | – | – | ✔ | ✔ |
| Manage events, shows, auditoriums | – | – | ✔ | ✔ |
| Cancel events/shows, change schedules | – | – | ✔ | ✔ |
| View financial reports | – | – (restricted) | ✔ (authorized) | ✔ |
| Invite / activate / deactivate staff | – | – | ✔ (authorized) | ✔ |
| Create / remove administrators | – | – | – | ✔ |
| System-wide settings, audit review | – | – | – | ✔ |

Finance duties (reviewing and recording refunds, approving payment corrections) are performed by authorized Admin users; there is no separate Finance role in the MVP.

## 2.4 Operating Environment

- Web application accessible from Chrome, Edge, Firefox, and Safari on mobile, tablet, laptop, and desktop devices.
- Server-side deployed on cloud infrastructure, designed for portability across providers.
- Separate development, staging, and production environments.

## 2.5 Design and Implementation Constraints

- Architecture: modular monolith with support for future multi-cinema/branch data separation.
- Database-level enforcement of seat uniqueness (no double booking).
- Payment verification must be performed by the backend; frontend claims are never trusted.
- HTTPS is mandatory for all traffic.
- Static policy pages are release-managed, not admin-editable.
- Languages: English, Amharic (አማርኛ), Afaan Oromo.

## 2.6 Assumptions and Dependencies

See [Section 11](#11-assumptions-dependencies-and-constraints).

---

# 3. System Features and Functional Requirements

## 3.1 Event Management

**Description:** Admins create and manage events of configurable types, with pricing, visibility, and auditorium assignment.

| ID | Requirement |
|---|---|
| FR-EVT-01 | Admin can create an event. |
| FR-EVT-02 | Admin can edit event information. |
| FR-EVT-03 | Admin can publish and unpublish events. |
| FR-EVT-04 | Admin can manage descriptions, images, dates, durations, and other relevant information. |
| FR-EVT-05 | Admin can select the event type. |
| FR-EVT-06 | Admin can assign an event to an auditorium. |
| FR-EVT-07 | Admin can define whether an event is publicly accessible or invitation-only. |
| FR-EVT-08 | Admin can manage event ticket prices. |
| FR-EVT-09 | Admin can view reservations associated with each event. |
| FR-EVT-10 | Admin can cancel an event (see §3.10). |
| FR-EVT-11 *(derived)* | Event types shall be data-driven. Initial types: Movies, Series, Festivals, Premieres, Special Events, Special Screenings. Authorized admins can add new types without code changes. |
| FR-EVT-12 *(derived)* | Events support assigned seating; admins configure seating arrangement and pricing per event. Special screenings follow the standard event workflow. |
| FR-EVT-13 *(derived)* | Only published, public events are visible to customers; invitation-only events are accessible only through the guest invitation mechanism (§3.1.1). |

### 3.1.1 Invitation-Only Events and Guest Invitations

| ID | Requirement |
|---|---|
| FR-INV-01 | Admins can add guests to an invitation-only event individually. |
| FR-INV-02 | Admins can bulk-import guests from Excel (.xlsx) or CSV files. The system validates rows, rejects or flags invalid and duplicate entries, and reports the result of the import. |
| FR-INV-03 | The system generates a **unique, unguessable invitation link** for each guest. Links are delivered by email and/or made available to the admin. |
| FR-INV-04 | Guests must **verify their email using OTP** before gaining access (OTP rules per FR-AUTH-02). |
| FR-INV-05 | Invitations support **expiration, revocation, and configurable booking limits** (e.g., maximum seats/bookings per invitation). |
| FR-INV-06 | The **backend enforces** invitation access restrictions; invalid, expired, revoked, unverified, or limit-exhausted invitations are rejected, and invitation-only event details/seat availability are not exposed without valid access. |
| FR-INV-07 | Invitation access does **not** automatically issue a ticket. The guest must still select seats and complete the booking flow; ticket generation follows normal confirmation rules. |
| FR-INV-08 *(derived)* | Admins can view invitation status per guest (invited, verified, booked, expired, revoked) and booking usage against the limit. |
| FR-INV-09 *(derived)* | Invitation creation, import, revocation, and limit changes are audited (§9). |

## 3.2 Event-Hosting Inquiries

| ID | Requirement |
|---|---|
| FR-INQ-01 | Customers can submit event-hosting inquiries. |
| FR-INQ-02 | Admin can view submitted inquiries. |
| FR-INQ-03 | Admin can update inquiry status: **Pending, Reviewing, Approved, Rejected**. |
| FR-INQ-04 | Approval does not automatically create an event; admin must create or convert it into an event. |
| FR-INQ-05 *(derived)* | The inquiry form collects: applicant name, organization name (optional), email, phone, proposed event title, description, expected attendance, preferred date/time, additional requirements. |

## 3.3 Auditorium and Seating Management

| ID | Requirement |
|---|---|
| FR-AUD-01 | Admin can create and manage auditoriums. |
| FR-AUD-02 | Admin can define auditorium capacity. |
| FR-AUD-03 | Admin can configure seats and seating layouts. |
| FR-AUD-04 | Admin can temporarily close an auditorium. |
| FR-AUD-05 | Admin can specify the reason and duration of a closure. |
| FR-AUD-06 | The system must prevent new bookings for affected shows while the auditorium is unavailable. |
| FR-AUD-07 | When an auditorium is closed, the system lists all affected shows and their confirmed reservations. The admin must resolve each affected show by either cancelling it (§3.10) or changing its schedule or auditorium (§3.11). Customer emails, staff follow-up, and refunds then follow those existing workflows. |
| FR-AUD-08 *(derived)* | Each affected show that has not yet been cancelled or rescheduled is flagged "closure conflict - action required" on the admin dashboard until resolved. |

## 3.4 Show Scheduling

| ID | Requirement |
|---|---|
| FR-SCH-01 | Admin can create shows and assign them to events and auditoriums. |
| FR-SCH-02 | Admin can set show dates and start/end times. |
| FR-SCH-03 | Admin can configure ticket availability and pricing. |
| FR-SCH-04 | The same auditorium must not host overlapping shows or events. |
| FR-SCH-05 | Different auditoriums can host events simultaneously. |
| FR-SCH-06 | The system must prevent bookings for unavailable or closed auditoriums. |
| FR-SCH-07 | Admin can change show schedules (see §3.11). |
| FR-SCH-08 | Affected customers must be notified when a schedule changes. |
| FR-SCH-09 | Staff must receive notifications about schedule changes and follow up with affected customers. |
| FR-SCH-10 *(derived)* | Overlap checks shall be enforced at database level in addition to application validation. |
| FR-SCH-11 | Setup and cleanup buffers shall be **configurable by authorized administrators** (default per auditorium, with per-show/event override). |
| FR-SCH-12 | Scheduling conflict checks and overlap prevention shall **take the buffers into account**: a show occupies its auditorium from (start − setup buffer) to (end + cleanup buffer). |
| FR-SCH-13 *(derived)* | Buffers are an internal scheduling concern and are not shown to customers as part of the show time. Changing a buffer shall flag, not silently alter, any existing shows that would then conflict. |

## 3.5 Customer Booking and Reservation

**Description:** Customers book without accounts by providing contact details, selecting seats, and submitting payment evidence within the hold window.

| ID | Requirement |
|---|---|
| FR-BKG-01 | Customers can select an event and show. |
| FR-BKG-02 | Customers can view the auditorium seating layout. |
| FR-BKG-03 | Customers can view available, held, and booked seats. |
| FR-BKG-04 | Customers can select available seats. |
| FR-BKG-05 | The system must temporarily hold selected seats for **10 minutes**. |
| FR-BKG-06 | The 10-minute period is the deadline for submitting required payment evidence. |
| FR-BKG-07 | If evidence is submitted within the period, the hold must not expire merely because verification is pending. |
| FR-BKG-08 | If evidence is not submitted before the hold expires, seats are released. |
| FR-BKG-09 | If payment verification fails, affected seats are released. |
| FR-BKG-10 | If two customers attempt to reserve the same seat, the first successfully persisted hold receives the seat. |
| FR-BKG-11 | Online and walk-in sales use the same seat availability records. |
| FR-BKG-12 | Once booked, a seat becomes immediately unavailable to others. |
| FR-BKG-13 *(derived)* | The booking form collects full name, email address, and phone number (all required). No account, email OTP, or phone OTP is required to make a purchase (OTP is required only for booking retrieval, FR-BKG-16/17, and invitation-only access, FR-INV-04). |
| FR-BKG-14 *(derived)* | A customer shall be able to see the payment verification status of their booking, through the booking retrieval flow (FR-BKG-16 to FR-BKG-19). |
| FR-BKG-15 *(derived)* | The seating view shall reflect seat state changes without requiring a full page reload where feasible (e.g., polling or push) and shall re-validate seat state on submission. |
| FR-BKG-16 | The system shall allow customers to **retrieve all bookings associated with their registered email address** without creating an account. |
| FR-BKG-17 | Customers must **verify email ownership through OTP** before accessing their booking history and tickets. |
| FR-BKG-18 | After verification, customers can view their bookings, payment verification status, and tickets (view/download), and request a refund when eligible. |
| FR-BKG-19 *(derived)* | OTP rules follow FR-AUTH-02 (5-minute expiry, 3 attempts); OTP requests are rate-limited; responses do not reveal whether an email has bookings; the verified access session is short-lived and limited to that email. |
| FR-BKG-20 *(derived)* | When a payment is verified but the original seats are no longer available, the reservation moves to *Awaiting Customer Decision* for 30 minutes. The payment stays Verified (unallocated) and locked. The customer can choose other seats or another show using the same payment (→ Confirmed) or request a refund (→ Cancelled, refund request created). If the window lapses, the reservation becomes Cancelled and a refund request is created (FR-PAY-15). The remaining time is shown in the customer's booking view. |

### Reservation Statuses

`Pending Payment` → `Payment Verification Pending` → `Confirmed` → `Completed`; `Payment Verification Pending` → `Awaiting Customer Decision` (verified payment, seats unavailable; 30-minute window, FR-BKG-20) → `Confirmed` or `Cancelled`; and `Cancelled` from other applicable states. A verified payment does not by itself confirm a reservation; seat availability must also be confirmed.

## 3.6 Payment Management

| ID | Requirement |
|---|---|
| FR-PAY-01 | The backend must verify submitted payment evidence through Links.et. |
| FR-PAY-02 | The backend must verify transaction reference, amount, currency, expected receiver, and transaction status. |
| FR-PAY-03 | The system must prevent the same provider transaction from being consumed by multiple reservations. |
| FR-PAY-04 | Payment verification must not depend on a success message sent by the frontend. |
| FR-PAY-05 | The system must record payment verification attempts and results. |
| FR-PAY-06 | A payment transaction reference must be unique within the system. |
| FR-PAY-07 | A payment already allocated to a confirmed reservation cannot be reused. |
| FR-PAY-08 *(derived)* | Customers may submit evidence as a receipt screenshot or payment link, per the supported provider flow. |
| FR-PAY-09 *(derived)* | Verification calls shall be safely retryable (idempotent) and pending verifications shall be recovered automatically after a server restart. |

### 3.6.1 Payment Reuse and Refunds

| ID | Requirement |
|---|---|
| FR-PAY-10 | If payment succeeds but the requested seats are no longer available, the customer can choose other available seats or another show using the same eligible payment, or request a refund. |
| FR-PAY-11 | A verified, unconsumed payment may be reused for an eligible reservation or refunded. |
| FR-PAY-12 | A payment that has been allocated, or is already being refunded, must not be reused. |
| FR-PAY-13 | If the new total exceeds the existing payment, the additional amount must be collected separately. |
| FR-PAY-14 | When a verified payment cannot be allocated because the original seats are no longer available, a **30-minute decision window** applies: the customer must choose another available seat/show using the same payment, or request a refund. During the window the payment remains Verified (unallocated) and cannot be used by any other reservation. |
| FR-PAY-15 *(derived)* | If the customer makes no decision within the 30-minute window, the system shall automatically create a refund request for the unallocated payment (confirmed, OI-9). |

### 3.6.2 Payment Statuses

`Pending`, `Verification Pending`, `Verified`, `Failed`, `Allocated`, `Refund Requested`, `Refund Processing`, `Refunded`, `Refund Failed`. The system must distinguish refund **initiation** from refund **completion**.

### 3.6.3 Walk-in (Counter) Payments

| ID | Requirement |
|---|---|
| FR-PAY-20 | Staff can record payments for physical sales via **Cash** or **Bank/Mobile transfer**. |
| FR-PAY-21 | Online payments follow provider verification; staff must not manually mark an online payment as verified. |
| FR-PAY-22 | Counter payments are recorded separately from online payments. |

### 3.6.4 Financial Record Corrections

| ID | Requirement |
|---|---|
| FR-PAY-30 | Staff can submit a correction request for an incorrectly recorded cash/counter amount. |
| FR-PAY-31 | An authorized admin can approve or reject the request. |
| FR-PAY-32 | The original transaction remains in audit history. |
| FR-PAY-33 | The system records the requested correction, approved value, requester, approver, and time. |

### 3.6.5 Manual Refund Processing

For the MVP, refunds are processed **manually** outside the system; the system manages the request, review, and status tracking.

| ID | Requirement |
|---|---|
| FR-REF-01 | The system creates a **refund request** when a refund is needed (customer request when eligible, event/show cancellation, rejected schedule change, auditorium closure, or unallocatable payment). |
| FR-REF-02 | A refund request records the payment, amount, reason/source, requester, and time. |
| FR-REF-03 | An authorized **Finance/Admin** user reviews the request and approves or rejects it (a rejection requires a reason). |
| FR-REF-04 | For approved requests, Finance processes the refund through the **provider's dashboard or another payment channel**, outside the system. |
| FR-REF-05 | Finance records the **refund transaction reference**, channel, date, and amount in the system. |
| FR-REF-06 | The system updates refund and payment status: Refund Requested → Refund Processing → Refunded, or Refund Failed (with reason). Refund statuses distinguish initiation from completion. |
| FR-REF-07 | The refund transaction reference must be unique; the refunded amount cannot exceed the payment amount (including cumulative refunds). |
| FR-REF-08 | A payment with a pending or completed refund cannot be reused; tickets of the refunded reservation become invalid no later than refund approval (FR-TKT-08). |
| FR-REF-09 | The admin dashboard provides a refund queue with status filters and visibility of failed refunds (NFR-ADM-01). |
| FR-REF-10 | The system automatically emails the customer, using a fixed template, when a refund request becomes *Refunded* (with date and transaction reference) or *Rejected* (with the reason). No other refund notifications are required in the MVP. |
| FR-REF-11 *(derived)* | All refund actions (creation, review, processing, recording, failure) are audited (§9). |

## 3.7 Ticket Generation and Management

| ID | Requirement |
|---|---|
| FR-TKT-01 | The system generates tickets after successful reservation confirmation. |
| FR-TKT-02 | Each reserved seat receives its own unique QR-code ticket. |
| FR-TKT-03 | Each QR code contains a secure, unpredictable ticket identifier or token. |
| FR-TKT-04 | QR codes must not expose customer personal information. |
| FR-TKT-05 | Customers can view all tickets associated with their booking. |
| FR-TKT-06 | Customers can download or share individual tickets. |
| FR-TKT-07 | The system should support downloading all tickets in one document. |
| FR-TKT-08 | Cancelled and refunded tickets become invalid. |

## 3.8 Ticket Validation, Arrival and Seating

Scanning, arrival confirmation, and seating confirmation are **separate operations**.

| ID | Requirement |
|---|---|
| FR-TKT-09 | Staff can scan a ticket QR code (including via mobile camera where available). |
| FR-TKT-10 | The system checks whether the ticket is valid, cancelled (showing the cancellation reason, e.g. refunded), or already checked in. |
| FR-TKT-11 | Staff can manually look up a ticket if scanning fails. |
| FR-TKT-12 | After successful validation, staff can mark the customer as arrived. |
| FR-TKT-13 | Staff can separately mark the customer as seated. |
| FR-TKT-14 | The system records arrival and seating times and the responsible staff member. |
| FR-TKT-15 | A repeated scan must not create another check-in; the system shows that the ticket is already checked in, with relevant check-in information. |
| FR-TKT-16 *(derived)* | Attendance states: **Valid, Arrived, Seated, Cancelled**. A cancelled ticket records a **cancellation reason** (event/show cancelled, refunded, schedule change rejected, closure, other). The system retains check-in history. |
| FR-TKT-17 *(derived)* | Staff can see shows scheduled for today and for a configurable number of upcoming days, and only the reservations of those shows. Staff cannot see shows outside that window. |

## 3.9 Walk-in Ticket Sales

| ID | Requirement |
|---|---|
| FR-WLK-01 | Staff can access a dedicated walk-in sales interface. |
| FR-WLK-02 | Staff can select an event and show. |
| FR-WLK-03 | Staff can view available seats. |
| FR-WLK-04 | Staff can select seats and enter customer details. |
| FR-WLK-05 | Staff can select the counter payment method. |
| FR-WLK-06 | Staff can record the payment. |
| FR-WLK-07 | The system confirms the reservation and generates individual QR tickets after successful counter payment recording. |
| FR-WLK-08 | Staff can print or send tickets to customers. |
| FR-WLK-09 | The system records which staff member completed the sale. |
| FR-WLK-10 | Walk-in sales update the same seat availability used by online customers. |

## 3.10 Event and Show Cancellation

| ID | Requirement |
|---|---|
| FR-CAN-01 | Admin can cancel an event or show. |
| FR-CAN-02 | The system identifies all affected confirmed reservations and ticket holders. |
| FR-CAN-03 | Admin can compose a custom cancellation email. |
| FR-CAN-04 | Admin reviews and sends the message to affected customers (no automatic send without admin approval). |
| FR-CAN-05 | The system notifies staff about the cancellation and required customer follow-up. |
| FR-CAN-06 | Staff can call affected customers using registered phone numbers. |
| FR-CAN-07 | Staff can record contact attempts and customer responses. |
| FR-CAN-08 | The system supports refund initiation for affected paid reservations by creating refund requests handled via the manual workflow (§3.6.5). |
| FR-CAN-09 | Cancelled event tickets become invalid. |
| FR-CAN-10 | Admin can monitor refund and communication statuses. |

**Refund policy (MVP):** The default approach is refunding affected customers. Moving an existing payment to another event is a future enhancement. The system must distinguish the states: *Customer contacted*, *Customer decision recorded*, *Refund requested*, *Refund processing*, *Refund completed*, *Refund failed*. Sending a cancellation email does not imply the customer has accepted or received a refund.

## 3.11 Show Schedule Changes

| ID | Requirement |
|---|---|
| FR-CHG-01 | Admin can change the date or time of a scheduled show. |
| FR-CHG-02 | The system identifies affected ticket holders. |
| FR-CHG-03 | The system emails customers the new schedule. |
| FR-CHG-04 | Staff receive a dashboard notification. |
| FR-CHG-05 | Staff contact affected customers by phone when necessary. |
| FR-CHG-06 | Staff record whether customers accept or reject the new schedule. |
| FR-CHG-07 | If accepted, existing tickets remain valid. |
| FR-CHG-08 | If rejected, the system supports the refund process. |
| FR-CHG-09 *(derived)* | A schedule change must be validated against the overlap rule (FR-SCH-04) before being saved. |

## 3.12 External Event Financial Management

| ID | Requirement |
|---|---|
| FR-FIN-01 | Admin selects the applicable financial model when creating or configuring an event. |
| FR-FIN-02 | **Venue Rental:** admin records the agreed fixed rental amount; the system records payments received from the organizer; reports show rental revenue and outstanding amounts. |
| FR-FIN-03 | **Revenue Sharing:** the system records ticket revenue; admin defines the sharing arrangement; the system calculates organizer and cinema shares and tracks amounts owed and paid to the organizer. |
| FR-FIN-04 | The financial design shall allow additional arrangements to be introduced later without full redesign (e.g., strategy/pluggable model design). |
| FR-FIN-05 *(derived)* | Changes to financial arrangements are audited (§9). |

## 3.13 Reporting

Reports support filtering by date range, event, show, payment method, and other relevant categories. Normal reports must be produced within 5 seconds (NFR-PERF-05).

| ID | Requirement |
|---|---|
| FR-RPT-01 | **Movie reports** (authorized Admin, Owner): tickets sold; tickets available; gross ticket revenue; revenue by movie; revenue by show; online vs counter tickets; payment method breakdown; refund amounts; distributor payments and cinema earnings where applicable. |
| FR-RPT-02 | **External event reports:** event ticket sales; total collected revenue; venue rental income; organizer revenue share; cinema revenue share; payments made to organizers; outstanding organizer payments; refunds and adjustments. |
| FR-RPT-03 | **General reports** (authorized Admin, Owner): total revenue; revenue over a selected period; total reservations; total tickets sold; refund summaries; payment method summaries; online vs walk-in; staff sales activity; financial transaction history. |
| FR-RPT-04 *(derived)* | Staff do not have unrestricted access to financial reports. |

## 3.14 Contact Management and Communication

| ID | Requirement |
|---|---|
| FR-CON-01 | Customers can submit contact messages. |
| FR-CON-02 | Admin can view submitted messages. |
| FR-CON-03 | Admin can mark messages as read or resolved. |
| FR-CON-04 | Admin cannot reply through the dashboard in the MVP. |
| FR-CON-05 | The public website displays the cinema's official phone number and email. |
| FR-COM-01 | The system supports email for: booking confirmation, ticket delivery, schedule changes, cancellations, and refund-related communication where applicable. |
| FR-COM-02 | Cancellation emails must be composed and approved by an admin before sending. |
| FR-COM-03 | No automatic admin email notification for contact messages is required in the MVP. |

## 3.15 Staff Management and Authentication

| ID | Requirement |
|---|---|
| FR-STA-01 | The owner can create and manage administrator accounts. |
| FR-STA-02 | Authorized admins can invite ordinary staff. |
| FR-STA-03 | Invitations are sent via email. |
| FR-STA-04 | Invited staff use an invitation link to set up credentials. |
| FR-STA-05 | Admin can activate or deactivate staff accounts. |
| FR-STA-06 | The system enforces role-based permissions. |
| FR-AUTH-01 | The system provides secure authentication for staff, admins, and the owner. |
| FR-AUTH-02 | **Admin and Owner** authentication requires MFA via OTP in addition to login credentials: OTP expires after **5 minutes**; maximum **3 attempts** per OTP. The same OTP rules apply to customer/guest email verification. |
| FR-AUTH-03 | Staff authenticate with credentials only; **MFA is not required for staff**. |
| FR-AUTH-04 | The initial admin account is created through a secure seeding process. |
| FR-AUTH-05 *(derived)* | Invitation links are single-use and time-limited. |

## 3.16 Notifications

| ID | Requirement |
|---|---|
| FR-NOT-01 | The system provides dashboard and email notifications for: event/show cancellation, schedule changes, required customer follow-up, important refund updates, and relevant operational updates. |
| FR-NOT-02 | Staff receive notifications for customer follow-up after cancellations and schedule changes. |
| FR-NOT-03 | The system keeps a record of important notifications and their status (e.g., queued, sent, failed, read). |
| FR-NOT-04 | No additional dashboard notifications (e.g., new bookings) are required in the MVP beyond those listed above. |

## 3.17 Static Policy Pages and Localization

| ID | Requirement |
|---|---|
| FR-POL-01 | The public site contains: Privacy Policy, Terms and Conditions, Ticket Booking Policy, Cancellation and Refund Policy. |
| FR-POL-02 | These pages are static in the MVP and are updated only through the application release process. |
| FR-LOC-01 | The UI is available in English, Amharic, and Afaan Oromo (see NFR-USE-05). |

---

# 4. External Interface Requirements

## 4.1 User Interfaces

| Interface | Users | Key characteristics |
|---|---|---|
| Public website | Customers | Event browsing, show schedules, seat map, booking form, payment evidence upload, ticket view/download, inquiry and contact forms, policy pages. Mobile-first. |
| Staff dashboard | Staff | Fast operation: QR scan, manual lookup, arrived/seated actions, walk-in sales, follow-up task list, correction requests. |
| Admin dashboard | Admin | Event/show/auditorium management, reservations, inquiries, messages, cancellations, schedule changes, communication composer, refund monitoring, reports, staff invitations. |
| Owner dashboard | Owner | All admin capabilities plus admin management, system settings, audit review. |

UI requirements: responsive layout (mobile, tablet, laptop, desktop), WCAG 2.1 AA, three supported languages, clear status indicators for seats (available / held / booked), reservations, payments, and tickets.

## 4.2 Hardware Interfaces

- Device camera (mobile/tablet/laptop) for QR scanning, where available through the browser.
- Printers (receipt/ticket) for walk-in ticket printing, via browser printing.

## 4.3 Software Interfaces

| Interface | Purpose | Notes |
|---|---|---|
| **Links.et** | Verify payment evidence | Backend-to-provider; verify reference, amount, currency, receiver, status; log all attempts; handle timeouts and retries safely. No automated refund integration in the MVP (manual refunds, §3.6.5). |
| **Email service** | Booking confirmations, tickets, notifications, staff invitations, OTP delivery (all OTPs are email-based), cancellations, refund outcomes | Delivery status tracked; failures retried and visible to admins. |
| **Monitoring / logging stack** | Health and error visibility | Application, server, and database metrics. |
| **Backup storage** | Daily backups, PITR | Where supported by the database platform. |

## 4.4 Communications Interfaces

- All client–server communication over HTTPS (TLS).
- REST (or equivalent) API with authenticated back-office endpoints and public booking endpoints protected against abuse (rate limits).
- Outbound HTTPS to Links.et and the email provider.

---

# 5. Non-Functional Requirements

## 5.1 Performance

| ID | Requirement |
|---|---|
| NFR-PERF-01 | Page loading shall take under **3 seconds**. |
| NFR-PERF-02 | API responses shall take under **1 second** (except the operations covered by NFR-PERF-03 and NFR-PERF-04). |
| NFR-PERF-03 | Seat availability and reservation operations shall complete under **2 seconds**. |
| NFR-PERF-04 | QR validation shall complete under **2 seconds**. |
| NFR-PERF-05 | Normal financial reports shall be produced under **5 seconds**. |

*Measurement basis (derived): under the planned load of NFR-SCAL-01, at the 95th percentile, excluding external-provider latency (e.g., Links.et) which is tracked separately.*

NFR-PERF-03 and NFR-PERF-04 are the specific targets for those operations; NFR-PERF-02 applies to all other API endpoints.

## 5.2 Scalability and Architecture

| ID | Requirement |
|---|---|
| NFR-SCAL-01 | The system shall support **500–1,000 simultaneous customers** as the initial planning target. |
| NFR-ARCH-01 | The architecture shall support future **multiple cinemas and branches** (e.g., branch/cinema identifiers on relevant entities and branch-scoped permissions). |
| NFR-ARCH-02 | The system shall use a **modular monolith** architecture with clear module boundaries (e.g., events, scheduling, booking, payments, tickets, notifications, reporting, identity). |
| NFR-EXT-01 | The design shall allow future cinemas, branches, and financial arrangements without major redesign. |

## 5.3 Availability, Reliability and Recovery

| ID | Requirement |
|---|---|
| NFR-AVL-01 | Target uptime: **99.5%**. |
| NFR-REL-01 | Payment failures shall result in *pending verification* state, support safe retries, and **never cause premature seat release after timely evidence submission**. |
| NFR-REL-02 | The system shall automatically recover pending operations (e.g., payment verifications, notifications, seat-hold expirations) after a server restart. |
| NFR-BKP-01 | Backups shall be taken at least **daily**; point-in-time recovery shall be provided where supported. |
| NFR-BKP-02 | **RPO** shall not exceed **15 minutes**. |
| NFR-BKP-03 | **RTO** shall not exceed **1 hour**. |

## 5.4 Security

| ID | Requirement |
|---|---|
| NFR-SEC-01 | **HTTPS** is mandatory for all traffic. |
| NFR-SEC-02 | Passwords shall be hashed using **Argon2id or bcrypt**. |
| NFR-SEC-03 | Authorization shall be enforced by **backend RBAC**; UI hiding is not a security control. |
| NFR-SEC-04 | Sessions shall expire automatically after inactivity. |
| NFR-SEC-05 | The system shall protect against SQL injection, XSS, CSRF, brute-force attacks, session hijacking, and unauthorized API access. |
| NFR-SEC-06 | Sensitive customer and payment information shall be protected (encryption in transit; encryption at rest for sensitive fields/storage as appropriate). |
| NFR-SEC-07 | Financial and audit records shall be protected from unauthorized change (append-only/immutable approach for audit and financial history). |
| NFR-SEC-08 *(derived)* | Uploaded payment-evidence files shall be validated (type, size), scanned/sanitized as practical, and stored with restricted access. |
| NFR-SEC-09 *(derived)* | Public endpoints (booking, uploads, inquiries, contact) shall have rate limiting and bot-abuse protection. |
| NFR-SEC-10 *(derived)* | Secrets (API keys, credentials) shall be kept out of source code and managed per environment. |

## 5.5 Data and Transaction Integrity

| ID | Requirement |
|---|---|
| NFR-INT-01 | **Double booking shall be prevented at the database level** (e.g., unique constraints/transactional locking on show-seat). |
| NFR-INT-02 | Transactions, tickets, refunds, and reservations shall remain **consistent and traceable**. |
| NFR-INT-03 *(derived)* | Critical state changes (seat hold, payment allocation, ticket issuance) shall be atomic and idempotent. |

## 5.6 Usability, Accessibility and Compatibility

| ID | Requirement |
|---|---|
| NFR-USE-01 | The UI shall be responsive across mobile, tablet, laptop, and desktop. |
| NFR-USE-02 | The staff dashboard shall be optimized for quick operations (minimal clicks for scan → arrive → seat and walk-in sale). |
| NFR-USE-03 | Accessibility target: **WCAG 2.1 AA**. |
| NFR-USE-04 | Supported browsers: **Chrome, Edge, Firefox, Safari** (current stable versions). |
| NFR-USE-05 | Supported languages: **English, Amharic, Afaan Oromo**. |
| NFR-USE-06 | QR scanning shall use mobile camera support where available, with manual lookup as a fallback. |

## 5.7 Maintainability, Testing and Operations

| ID | Requirement |
|---|---|
| NFR-MNT-01 | The codebase shall follow the modular monolith structure with documented module interfaces. |
| NFR-TST-01 | The system shall have **unit, integration, and end-to-end tests**. |
| NFR-TST-02 *(derived)* | Concurrency tests shall cover simultaneous seat selection for the same seat. |
| NFR-LOG-01 | Technical errors and operational failures shall be logged. |
| NFR-ADM-01 | The admin dashboard shall provide visibility into **failed payment verifications and refunds**. |
| NFR-MON-01 | Application, server, and database health shall be monitored, with alerting on critical conditions. |

## 5.8 Data Retention and Privacy

| ID | Requirement |
|---|---|
| NFR-RET-01 | The initial business policy is **indefinite retention of all records** (operational, financial, and personal). The data model shall allow separate per-category retention policies to be introduced later. |
| NFR-PRV-01 | Access to customer information shall be restricted by role. |
| NFR-PRV-02 | No automatic deletion occurs under the indefinite-retention policy; however, the system shall support **anonymization or removal** of personal data where legally required (e.g., verified legal request), preserving financial integrity. Legal review of this policy is recommended (OI-11). |

## 5.9 Hosting, Environments and Deployment

| ID | Requirement |
|---|---|
| NFR-HOST-01 | Initial hosting is **cloud-based**, with **infrastructure portability** (e.g., containerization, avoiding provider lock-in). |
| NFR-ENV-01 | Separate **development, staging, and production** environments. |
| NFR-DEP-01 | **Automated CI/CD** shall run tests before any production deployment. |

---

# 6. Data Requirements

## 6.1 Logical Entities

| Entity | Key attributes (indicative) |
|---|---|
| **Cinema / Branch** | id, name, address, contact details (supports future multi-branch) |
| **User** | id, role (Staff/Admin/Owner), name, email, password hash, status (active/inactive), MFA settings |
| **Invitation** | id, email, role, token hash, expiry, status (staff invitation) |
| **GuestInvitation** | id, event, guest name, email, token hash, expiry, status (active/revoked/expired), booking limit, bookings used |
| **EmailOTP** | id, email, purpose (booking retrieval / guest verification / admin MFA), code hash, expiry, attempts, status |
| **EventType** | id, name, active flag |
| **Event** | id, type, title, description, images, duration, visibility (public/invitation-only), published flag, financial model, status |
| **Auditorium** | id, branch, name, capacity, layout, default setup/cleanup buffers, status |
| **AuditoriumClosure** | id, auditorium, reason, start, end |
| **Seat** | id, auditorium, row, number, category |
| **Show** | id, event, auditorium, start/end time, setup/cleanup buffer overrides, pricing, status |
| **ShowSeat** | show, seat, state (available/held/booked), hold expiry, reservation ref — *unique per show+seat* |
| **Reservation** | id, show, customer name/email/phone, status, source (online/walk-in), created-by staff (if walk-in) |
| **Payment** | id, reservation, provider reference (unique), amount, currency, method, status, receiver, evidence reference |
| **PaymentVerificationAttempt** | id, payment, request/response summary, result, timestamp |
| **PaymentCorrection** | id, original payment, requested value, approved value, requester, approver, status, timestamps |
| **Refund** | id, payment, amount, reason/source, status, requester, reviewer, processor, provider/channel transaction reference, initiated/completed timestamps, failure or rejection reason |
| **Ticket** | id, reservation, seat, secure token, status, attendance state, cancellation reason |
| **CheckInRecord** | id, ticket, action (scan/arrived/seated), staff, timestamp |
| **FinancialArrangement** | id, event, model (rental/revenue share/…), terms, organizer details |
| **OrganizerPayment / RentalPayment** | id, arrangement, amount, direction, date |
| **HostingInquiry** | id, applicant details, event details, status |
| **ContactMessage** | id, sender details, message, status (new/read/resolved) |
| **Notification** | id, type, audience, payload, status, timestamps |
| **CustomerFollowUp** | id, reservation, cause (cancellation/schedule change), staff, attempts, outcome/decision |
| **AuditRecord** | id, actor, action, entity, before/after, timestamp |

## 6.2 Data Integrity Rules

- Unique constraint on (show, seat) for confirmed/held inventory.
- Unique constraint on provider transaction reference.
- Exclusion constraint (or equivalent) to prevent overlapping shows per auditorium.
- Financial and audit records are append-only; corrections create new linked records.
- QR tokens are random, unguessable, and stored hashed where possible.

---

# 7. State Models

## 7.1 Reservation

```
Pending Payment ──(evidence submitted ≤10 min)──► Payment Verification Pending
      │                                                  │
      │ (hold expires / no evidence)                     ├─(verified + seats available)─► Confirmed ─► Completed
      ▼                                                  ├─(verification failed)────────► Cancelled (seats released)
  Cancelled (seats released)                             └─(verified, seats unavailable)► Awaiting Customer Decision (30 min)
                                                                  ├─(other seats/show, same payment)────────► Confirmed
                                                                  └─(refund requested / window lapses)──────► Cancelled + refund request
Confirmed ──(event/show cancelled, refund)──► Cancelled
```

## 7.2 Payment

```
Pending → Verification Pending → Verified → Allocated
                  │                  │
                  └──► Failed        └──► Refund Requested → Refund Processing → Refunded | Refund Failed
```
*Allocated and refund-in-progress payments cannot be reused.*

## 7.3 Seat (per show)

`Available → Held (10 min / until evidence handled) → Booked`; `Held → Available` on expiry or failed verification.

## 7.4 Ticket

`Valid → Arrived → Seated`; `Valid/Arrived → Cancelled` (with a recorded reason such as cancelled or refunded). A repeated scan never creates a second check-in.

## 7.5 Hosting Inquiry

`Pending → Reviewing → Approved | Rejected`.

---

# 8. Business Rules

| ID | Rule |
|---|---|
| BR-01 | A seat cannot be confirmed for two different reservations for the same show. |
| BR-02 | Online and walk-in bookings share the same seat inventory. |
| BR-03 | A seat hold lasts 10 minutes for payment-evidence submission. |
| BR-04 | Submitting evidence within the hold period prevents automatic release solely because verification is pending. |
| BR-05 | A failed payment releases the affected seats. |
| BR-06 | A provider transaction cannot be consumed by more than one reservation. |
| BR-07 | A consumed payment cannot be reused. |
| BR-08 | A verified but unused payment may be reused or refunded when eligible. |
| BR-09 | Every confirmed seat receives its own unique ticket. |
| BR-10 | Cancelled or refunded tickets cannot be used for entry. |
| BR-11 | Scanning a ticket does not automatically mark the customer as seated. |
| BR-12 | Ticket validation, arrival confirmation, and seating confirmation are separate operations. |
| BR-13 | An auditorium cannot host overlapping shows. |
| BR-14 | Financial corrections must preserve the original transaction history. |
| BR-15 | Only authorized users can access administrative and financial operations. |
| BR-16 | A cancelled event must trigger the appropriate customer communication and refund workflow. |
| BR-17 | Schedule changes must trigger customer notification and staff follow-up. |
| BR-18 | Staff must not manually mark an online payment as verified. |
| BR-19 | Cancellation emails require admin approval before sending. |
| BR-20 | Approving a hosting inquiry does not create an event automatically. |
| BR-21 | A cancelled ticket records a cancellation reason. |
| BR-22 | An auditorium closure that affects scheduled shows must be resolved by cancelling or rescheduling each affected show. |

---

# 9. Audit and Logging Requirements

| ID | Requirement |
|---|---|
| AUD-01 | The system shall record important administrative and financial actions, identifying the responsible user and time. |
| AUD-02 | Audited actions include: event creation/changes; show schedule changes; event cancellation; reservation changes; payment corrections; refund initiation and updates; staff ticket check-ins; customer arrival and seating confirmation; staff invitations and account changes; financial arrangement changes. |
| AUD-03 | Audit records shall be protected from modification or deletion by unauthorized users (NFR-SEC-07). |
| AUD-04 | The owner can review audit records; admins can review relevant staff activity. |
| AUD-05 | Technical errors and operational failures shall be logged separately from audit records (NFR-LOG-01). |

---

# 10. Release Scope

## 10.1 MVP (Initial Release)

- Event and movie management
- Auditorium and seating management
- Show scheduling
- Online seat reservations
- Links.et payment verification
- QR-code ticket generation
- Ticket scanning and attendance management
- Walk-in ticket sales
- Staff, admin, and owner roles
- Cancellation and refund management
- Schedule-change communication
- Event-hosting inquiries
- Contact management
- Basic financial reports
- Venue rental and revenue-sharing arrangements
- Invitation-only events with guest invitations (individual and bulk import)
- Customer booking retrieval via email OTP
- Manual refund request and tracking workflow
- Static policy pages

## 10.2 Future Enhancements (Not in MVP)

- Customer accounts with passwords/profiles (booking retrieval via email OTP is included in the MVP)
- Dedicated workflow to move an existing payment to another event
- Advanced fraud detection and duplicate-submission protection
- Advanced automated customer communication
- Additional financial models and complex accounting integrations
- Advanced analytics and forecasting
- Loyalty and membership programs
- Promotional codes and discount campaigns
- More advanced refund automation

---

# 11. Assumptions, Dependencies and Constraints

## 11.1 Assumptions

- Customers have internet access and a modern browser and can provide a valid email address and phone number.
- Links.et provides a verification interface capable of validating reference, amount, currency, receiver, and status.
- A reliable email delivery service is available.
- Cinema staff have access to devices with cameras for QR scanning, or can use manual lookup.
- Refunds are executed manually by Finance/Admin outside the system; the system tracks request, review, and status (§3.6.5). Finance duties are performed by authorized Admin users (no separate Finance role in the MVP).

## 11.2 Dependencies

- Availability and API stability of Links.et.
- Email service availability and deliverability.
- Cloud hosting provider and managed database capabilities (PITR support).
- Translation of UI content into Amharic and Afaan Oromo.

## 11.3 Constraints

- Static policy pages change only through releases.
- Admins cannot reply to contact messages from the dashboard in the MVP.
- Customer OTP verification is not used for ordinary purchases; it is required only for booking retrieval and invitation-only access.

---

# 12. Resolved Decisions and Open Issues

## 12.1 Decisions Resolved in v1.1 and v1.2

| # | Original issue | Decision | SRS reference |
|---|---|---|---|
| OI-1 | Staff MFA | MFA is **not required for staff**; required for **Admin and Owner** only. | FR-AUTH-02, FR-AUTH-03 |
| OI-2 | 30-minute decision window | **Applies** when a verified payment cannot be allocated because the original seats are no longer available. | FR-PAY-14, FR-PAY-15 |
| OI-3 | Setup/cleanup buffers | **Configurable** by authorized admins and considered in conflict checks. | FR-SCH-11 to FR-SCH-13 |
| OI-4 | Refund processing | **Manual**: system creates request → Finance/Admin reviews → Finance processes via provider dashboard or other channel → records transaction reference → system updates status. | §3.6.5 |
| OI-5 | Additional notifications | **None needed** beyond cancellation, schedule-change, and refund-outcome (Refunded / Rejected) emails. | FR-NOT-04, FR-REF-10 |
| OI-6 | Invitation-only access | Individual and bulk (Excel/CSV) guests; unique links; email OTP verification; expiry, revocation, booking limits; backend enforcement; access does not issue a ticket. | §3.1.1 |
| OI-7 | Data retention | **Indefinite retention** of all records as the initial policy. | NFR-RET-01, NFR-PRV-02 |
| OI-8 | Booking retrieval without accounts | Customers retrieve all bookings by registered email after **OTP email verification**. | FR-BKG-16 to FR-BKG-19 |
| OI-9 | Lapsed 30-minute window | **Confirmed:** a lapse cancels the reservation and automatically creates a refund request. | FR-BKG-20, FR-PAY-15 |
| OI-10 | Finance role | **Confirmed:** Finance duties are performed by authorized Admin users; no separate role in the MVP. | §2.3, §11.1 |
| G-1 | No status for the 30-minute window | New reservation status **Awaiting Customer Decision**. | FR-BKG-20, §7.1 |
| G-2 | Auditorium closure handling | Admin resolves each affected show by cancelling or rescheduling; existing workflows handle emails, follow-up, and refunds. | FR-AUD-07/08, BR-22 |
| G-3 | Staff show visibility | Staff see today's and a configurable number of upcoming days' shows; no staff-to-show assignment. | FR-TKT-17 |
| G-4 | Refund notifications | Automatic email when a refund is Refunded or Rejected. | FR-REF-10, OI-5 |
| G-5 | Refunded vs. cancelled tickets | Single Cancelled state with a recorded reason. | FR-TKT-10/16, BR-21 |
| G-6 | Report access wording | "Authorized Admin and Owner" used consistently. | FR-RPT-01/03 |
| G-7 | Overlapping performance targets | PERF-03 and PERF-04 are specific; PERF-02 covers all other endpoints. | NFR-PERF-02 |
| G-8 | OTP delivery wording | All OTPs are email-based. | §4.3 |

## 12.2 Remaining Open Issues

| # | Issue | Impact |
|---|---|---|
| OI-11 | Legal review of indefinite retention of personal data and the process for legally required removal. | Privacy, compliance |
| OI-12 | Define bulk-import template (columns), maximum file size/rows, and duplicate-handling rules. | FR-INV-02 |
| OI-13 | Define default setup/cleanup buffer values and whether a refund is made for a customer's payment-method fees. | FR-SCH-11, FR-REF-02 |
| OI-14 | Define the maximum number of tickets/seats per booking and the default invitation booking limit. | FR-BKG, FR-INV-05 |
| OI-15 | Define the default number of upcoming days of shows visible to staff. | FR-TKT-17 |

---

# 13. Appendices

## Appendix A — Requirement Traceability (FRD Section → SRS Section)

| FRD section | SRS section |
|---|---|
| 1 Introduction | 1, 2 |
| 2 User Roles and Permissions | 2.3 |
| 3 Content and Event Management | 3.1, 3.2 |
| 4 Auditorium and Seating / Show Scheduling | 3.3, 3.4 |
| 5 Customer Booking and Reservation | 3.5 |
| 6 Payment Management | 3.6 |
| 7 Ticket Generation and Management | 3.7, 3.8 |
| 8 Walk-in Ticket Sales | 3.9 |
| 9 Event and Show Cancellation | 3.10 |
| 10 Show Schedule Changes | 3.11 |
| 11 Event Financial Management | 3.12 |
| 12 Financial Reporting | 3.13 |
| 13 Contact Management | 3.14 |
| 14 Staff Invitations and Authentication | 3.15 |
| 15 Notifications | 3.16 |
| 16 Policies and Static Pages | 3.17 |
| 17 Business Rules | 8 |
| 18 Audit and Activity Records | 9 |
| 19 MVP Scope / 20 Future Enhancements | 10 |
| 21 Items Requiring Final Confirmation | 12 |
| NFR table | 5 |

## Appendix B — Non-Functional Requirement Source Mapping

| Source category | SRS IDs |
|---|---|
| Performance | NFR-PERF-01…05 |
| Scalability | NFR-SCAL-01 |
| Architecture / Extensibility | NFR-ARCH-01/02, NFR-EXT-01 |
| Availability | NFR-AVL-01 |
| Payment failures / Automatic recovery | NFR-REL-01/02 |
| HTTPS, Password, Authorization, Sessions, Web security, Data protection, Audit records, Evidence files, Rate limiting, Secrets | NFR-SEC-01…10 |
| Booking / Financial integrity | NFR-INT-01…03 |
| Backups, RPO, RTO | NFR-BKP-01…03 |
| Responsiveness, Staff experience, Languages, Accessibility, Browsers, QR scanning | NFR-USE-01…06 |
| Maintainability | NFR-MNT-01 |
| Testing | NFR-TST-01/02 |
| Logging, Administration, Monitoring | NFR-LOG-01, NFR-ADM-01, NFR-MON-01 |
| Data retention, Privacy, Data removal | NFR-RET-01, NFR-PRV-01/02 |
| Hosting, Environments, Deployment | NFR-HOST-01, NFR-ENV-01, NFR-DEP-01 |

## Appendix C — Suggested Acceptance Criteria (Samples)

| Area | Criterion |
|---|---|
| Double booking | Given two customers submitting the same seat concurrently, exactly one hold succeeds and the other receives a clear "seat unavailable" response. |
| Hold expiry | A hold with no evidence is released at 10 minutes; a hold with evidence submitted at ≤10 minutes is not released while verification is pending. |
| Payment reuse | A transaction reference already allocated to a reservation is rejected for any new reservation. |
| Frontend trust | Marking a payment "success" from the client has no effect without backend provider verification. |
| Repeated scan | Scanning an already checked-in ticket shows previous check-in time and staff and creates no new check-in. |
| Cancellation | After an admin cancels a show, all its tickets scan as invalid, affected customers are listed, and staff see follow-up tasks. |
| Correction | An approved counter-payment correction shows both the original and corrected values with requester and approver in history. |
| Performance | Seat reservation requests complete in under 2 seconds at the 95th percentile with 1,000 simulated concurrent customers. |
| Recovery | After a forced server restart, pending payment verifications resume without releasing seats held under timely evidence. |
| Buffers | With a 15-minute cleanup buffer configured, a show cannot be scheduled to start within 15 minutes after the previous show ends in the same auditorium. |
| 30-minute window | A verified payment with unavailable seats stays unallocated for 30 minutes and cannot be consumed by another reservation during that time. |
| Manual refund | A refund request moves to Refunded only after Finance records a unique transaction reference; the payment cannot be reused meanwhile. |
| Invitations | A revoked, expired, or limit-exhausted invitation link is rejected by the backend; a valid verified invitation grants access but issues no ticket until booking completes. |
| Booking retrieval | A customer sees booking history only after a valid OTP for their email; after 3 failed attempts or 5 minutes the OTP is invalid. |
| Awaiting decision | A verified payment with unavailable seats puts the reservation in Awaiting Customer Decision with a visible 30-minute countdown; choosing new seats confirms it, and a lapse cancels it and creates a refund request. |
| Auditorium closure | Closing an auditorium lists affected shows and flags each as "closure conflict" until it is cancelled or rescheduled. |
| Staff visibility | A staff user cannot view a show outside today and the configured upcoming-days window. |
| Refund email | Marking a refund Refunded or Rejected sends the customer an email with the reference or the rejection reason, with no admin action beyond the status change. |
| Cancelled ticket | Scanning a ticket cancelled because of a refund shows it as invalid with the reason "refunded". |

---

**End of SRS Draft v1.2**
