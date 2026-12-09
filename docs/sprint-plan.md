# Development Sprint Plan

Thirteen sprints, about one week each. Sprints 11 and 13 may need longer. Every sprint has backend and frontend work, and ends in a demo that stakeholders can click through.

## Overview

| Sprint | Focus | Phase |
|---|---|---|
| 1 | Foundation and admin sign-in | MVP |
| 2 | Cinema setup | MVP |
| 3 | Movies and shows to the public site | MVP |
| 4 | Booking and seat holds | MVP |
| 5 | Payment and confirmation | MVP |
| 6 | Tickets and entry at the door | MVP |
| 7 | Hardening and release | MVP |
| 8 | Email and booking retrieval | After MVP |
| 9 | Refunds (manual workflow) | After MVP |
| 10 | Walk-in sales and payment corrections | After MVP |
| 11 | Cancellations, schedule changes and follow-ups | After MVP |
| 12 | Invitations, inquiries and contact | After MVP |
| 13 | Reports, finance and administration | After MVP |

## Rules for every sprint

- Demo on the deployed environment (staging from Sprint 2), not only on your laptop.
- A sprint is done only when its demo works end to end. If the frontend or the backend part is missing, the sprint is not done.
- No mock data in anything you show. If a screen isn't real yet, hide it instead of showing sample data.
- Test the risky parts as you go. Seat holds and payment allocation get concurrency tests in their own sprints.

---

# MVP

## Sprint 1: Foundation and admin sign-in

**Backend:** Project setup, PostgreSQL and migrations, staff/admin/owner users, login, refresh tokens, role guards, seeded first admin, CORS and environments.

**Frontend (admin app):** Login screen, protected routes, role-based navigation, logout.

**Demo:** The admin signs in and sees a dashboard. A staff user signs in and sees only the staff menu. A wrong password is rejected.

**Also:** Request the Links.et contract now, because Sprint 5 needs it.

## Sprint 2: Cinema setup

**Backend:** Event types, seat categories, auditoriums, seat layouts, temporary closures.

**Frontend (admin app):** Screens for each, plus a seat layout editor.

**Demo:** The admin builds Hall 1 with rows, seats and VIP/standard categories, and the saved layout reloads correctly.

## Sprint 3: Movies and shows to the public site

**Backend:** Events with poster upload, prices, publish and unpublish, shows with overlap prevention (including setup and cleanup buffers), seat rows generated per show, and the public catalog endpoints (events, shows, seat map).

**Frontend:** Admin events and shows screens. The public site (public-web) shows the movie list, showtimes and a read-only seat map.

**Demo:** The admin creates and publishes a movie and a show. It appears on the public site within seconds, with real prices and seats. A conflicting show is rejected. An unpublished movie disappears.

## Sprint 4: Booking and seat holds

**Backend:** Reservations, the all-or-nothing seat hold, the one-time reservation token, 10-minute expiry and cleanup, and a status endpoint. A concurrency test is mandatory.

**Frontend (public site):** Seat selection, customer form, countdown, "seat taken" handling, and a live seat map that refreshes.

**Demo:** Two browsers pick the same seat, and exactly one wins. The other sees "seat taken". An unpaid hold releases after 10 minutes and the seat turns available for everyone.

## Sprint 5: Payment and confirmation

**Backend:** Evidence upload with private storage, payment tables, verification queue, the Links.et adapter and webhook, polling fallback, the allocation transaction, and failure handling.

**Frontend (public site):** Payment instructions, receipt or link submission, a "verifying payment" state, then confirmed, failed or "seats lost" screens.

**Admin app:** A read-only list of payments, with failed and stalled verifications.

**Demo:** A customer pays and uploads a receipt, the status changes to confirmed without manual work, and the seat shows as booked everywhere. The admin sees the payment. A bad receipt releases the seats.

**Risk:** This sprint is the most likely to slip, because it depends on Links.et. If Links.et is late, replace the adapter with an admin approval screen for this sprint, and say so to stakeholders.

## Sprint 6: Tickets and entry at the door

**Backend:** One ticket with a QR token per seat, PDF generation, ticket download, staff scan, manual lookup, arrived and seated actions, repeated-scan handling, and cancelled tickets scanning as invalid.

**Frontend:** The ticket view and download on the public site, and the staff scan page with camera and manual fallback.

**Demo:** The customer downloads the ticket. Staff scan it and mark the customer arrived, then seated. A second scan shows "already checked in" with the time and the staff member.

## Sprint 7: Hardening and release

**Backend:** MFA for Admin and Owner, rate limits on public endpoints, audit records for key actions, logging, monitoring, backups, and a staging environment.

**Frontend:** The MFA step, error and offline states, and the sample-data screens hidden from navigation.

**Demo:** One scripted run of the whole story on staging, from the admin creating a movie to a customer booking, paying, receiving a ticket and being scanned in. After that, the system is ready for testers.

---

# After the MVP

## Sprint 8: Email and booking retrieval

**Backend:** Email provider integration with delivery tracking and retries, trilingual templates (English, Amharic, Afaan Oromo), booking confirmation and ticket emails, email OTP (5-minute expiry, 3 attempts, rate-limited, no leaking of whether an email has bookings), and customer sessions. Add the `/my/bookings` endpoints, and move ticket access from the reservation token to OTP as the specs require.

**Frontend (public site):** "My bookings" page with email, OTP entry, booking list, payment status and ticket download. Language switcher on every page.

**Admin app:** A notifications list showing email delivery status, including failures.

**Demo:** A customer books, receives the confirmation email with tickets, then on another device enters their email, gets an OTP and sees the booking. After 3 wrong codes the OTP is locked.

**Settle before starting:** Which email provider and sending domain.

## Sprint 9: Refunds (manual workflow)

**Backend:** Refund requests, created by the system or by the customer in the three eligible cases (cancelled program, schedule change the customer cannot accept, paid but no seat obtained). Admin review (approve or reject with a reason), recording of the external refund reference, status tracking, the refund cap per payment, tickets invalid on approval, and a fixed-template email on Refunded or Rejected. Also the decision-window expiry job that creates a refund request automatically.

**Frontend:** A refund button in "My bookings" when eligible. In the admin app, the refund queue with status filters, an approve/reject/record screen, and failed-refund visibility.

**Demo:** A customer whose paid seats were lost requests a refund, the admin approves it, records the transaction reference, and the customer gets the email. Scanning the refunded ticket shows "refunded".

**Settle before starting:** Whether customer-paid method fees are refunded (open question OI-13).

## Sprint 10: Walk-in sales and payment corrections

**Backend:** The atomic walk-in sale (hold, counter payment, booking and tickets in one transaction) using the same seat inventory as online sales, cash/bank/mobile transfer methods, ticket printing and sending, staff correction requests, and admin approval that keeps the original record.

**Frontend (staff app):** The walk-in sales screen, with seat selection, customer details and payment method, then print. A correction request form. Admin approval queue.

**Demo:** Staff sell two seats for cash at the counter. The seats disappear from the public site immediately, and the tickets print. A correction request is approved, and history shows both the original and corrected values.

**Settle before starting:** What happens when a counter customer overpays, and the maximum seats per booking.

## Sprint 11: Cancellations, schedule changes and follow-ups

**Backend:** Cancelling a show or event, closing an auditorium with a conflict list, and schedule changes validated against overlap. For each, the admin writes, approves and sends the message. Sending creates refund requests, invalidates tickets and emails customers. Staff follow-up tasks and the recorded contact attempts and customer decisions.

**Frontend (admin and staff apps):** Cancellation and schedule-change screens with the message composer and approval step, the closure-conflict dashboard, and the staff follow-up list with call logging and decision recording.

**Demo:** The admin cancels a show, reviews the email, and sends it. Customers get the email, refund requests appear, tickets scan as invalid, and staff see a follow-up list. A schedule change works the same way, and accepted customers keep their tickets.

## Sprint 12: Invitations, inquiries and contact

**Backend:** Invitation-only events with individual and bulk (Excel/CSV) guest import, unique links, OTP verification, expiry, revocation and booking limits, enforced on the server. Hosting inquiries with status changes, and contact messages.

**Frontend:** The invitation page for guests, with OTP and access to the hidden event. The public inquiry and contact forms. In the admin app, guest management with import results, the inquiry list and the message list.

**Demo:** The admin imports 50 guests from a file. A guest opens their link, verifies by OTP, and books. An uninvited visitor, a revoked link and a forwarded link all fail. A submitted inquiry appears in the admin app.

**Settle before starting:** The bulk-import template and limits (OI-12), and the default invitation booking limit.

## Sprint 13: Reports, finance and administration

**Backend:** Venue rental and revenue-sharing arrangements with organizer payments, the three report families, the audit record review for the Owner, staff and admin management with invitations, system settings, and the controlled anonymization procedure.

**Frontend (admin app):** Report pages with filters, the event finance screen, the audit log, user management and settings.

**Demo:** The admin opens the monthly report and the numbers match the bookings from earlier sprints. A revenue-sharing event shows the organizer's share and the amount outstanding. The Owner reviews who approved a refund and when.

**Settle before starting:** Whether revenue sharing is calculated on gross or net of refunds, and how distributor payments are recorded, which currently have no data model.

---

## Launch notes

- If stakeholders need a public launch earlier than Sprint 13, the natural cut is after Sprint 9, since refunds are the first thing customers will ask about once real money is involved.
- Before launch: get a legal review of indefinite data retention (OI-11).
