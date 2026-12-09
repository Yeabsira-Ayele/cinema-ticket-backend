CREATE TYPE reservation_source AS ENUM ('online', 'walk_in');
CREATE TYPE reservation_status AS ENUM (
    'pending_payment',
    'payment_verification_pending',
    'awaiting_customer_decision',
    'confirmed',
    'completed',
    'cancelled'
);
CREATE TYPE reservation_cancel_reason AS ENUM (
    'hold_expired',
    'verification_failed',
    'decision_lapsed',
    'refund_requested',
    'show_cancelled',
    'event_cancelled',
    'schedule_change_rejected',
    'closure',
    'other'
);

CREATE TABLE auditorium_closures (
    id uuid NOT NULL,
    auditorium_id uuid NOT NULL,
    reason text NOT NULL,
    starts_at timestamptz(6) NOT NULL,
    ends_at timestamptz(6) NOT NULL,
    ended_early_at timestamptz(6),
    created_by uuid NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT auditorium_closures_pkey PRIMARY KEY (id),
    CONSTRAINT auditorium_closures_time_check CHECK (ends_at > starts_at),
    CONSTRAINT auditorium_closures_auditorium_id_fkey
        FOREIGN KEY (auditorium_id) REFERENCES auditoriums(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT auditorium_closures_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES staff_users(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX auditorium_closures_auditorium_time_idx
    ON auditorium_closures (auditorium_id, starts_at, ends_at);

CREATE TABLE guest_invitations (
    id uuid NOT NULL,
    event_id uuid NOT NULL,
    guest_name text,
    email text NOT NULL,
    token_hash text NOT NULL,
    status text NOT NULL DEFAULT 'active',
    expires_at timestamptz(6),
    max_bookings integer,
    max_seats integer,
    bookings_used integer NOT NULL DEFAULT 0,
    seats_used integer NOT NULL DEFAULT 0,
    verified_at timestamptz(6),
    revoked_at timestamptz(6),
    revoked_by uuid,
    created_by uuid NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT guest_invitations_pkey PRIMARY KEY (id),
    CONSTRAINT guest_invitations_token_hash_key UNIQUE (token_hash),
    CONSTRAINT guest_invitations_status_check CHECK (status IN ('active', 'revoked')),
    CONSTRAINT guest_invitations_usage_check CHECK (
        bookings_used >= 0
        AND seats_used >= 0
        AND (max_bookings IS NULL OR bookings_used <= max_bookings)
        AND (max_seats IS NULL OR seats_used <= max_seats)
    ),
    CONSTRAINT guest_invitations_event_id_fkey
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT guest_invitations_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES staff_users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT guest_invitations_revoked_by_fkey
        FOREIGN KEY (revoked_by) REFERENCES staff_users(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX guest_invitations_event_email_ci_key
    ON guest_invitations (event_id, lower(email));

CREATE TABLE reservations (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    show_id uuid NOT NULL,
    public_reference text NOT NULL,
    source reservation_source NOT NULL,
    status reservation_status NOT NULL DEFAULT 'pending_payment',
    contact_name text NOT NULL,
    contact_email text NOT NULL,
    contact_phone text NOT NULL,
    language char(2) NOT NULL,
    guest_invitation_id uuid,
    created_by_user_id uuid,
    reservation_token_hash char(64) NOT NULL,
    reservation_token_expires_at timestamptz(6) NOT NULL,
    evidence_submitted_at timestamptz(6),
    decision_deadline_at timestamptz(6),
    confirmed_at timestamptz(6),
    cancelled_at timestamptz(6),
    cancel_reason reservation_cancel_reason,
    anonymized_at timestamptz(6),
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT reservations_pkey PRIMARY KEY (id),
    CONSTRAINT reservations_public_reference_key UNIQUE (public_reference),
    CONSTRAINT reservations_reservation_token_hash_key UNIQUE (reservation_token_hash),
    CONSTRAINT reservations_language_check CHECK (language IN ('en', 'am', 'om')),
    CONSTRAINT reservations_contact_email_lowercase_check CHECK (contact_email = lower(contact_email)),
    CONSTRAINT reservations_walk_in_creator_check CHECK (source <> 'walk_in' OR created_by_user_id IS NOT NULL),
    CONSTRAINT reservations_decision_deadline_check CHECK (
        status <> 'awaiting_customer_decision' OR decision_deadline_at IS NOT NULL
    ),
    CONSTRAINT reservations_cancel_reason_check CHECK (
        status <> 'cancelled' OR cancel_reason IS NOT NULL
    ),
    CONSTRAINT reservations_cinema_id_fkey
        FOREIGN KEY (cinema_id) REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT reservations_show_id_fkey
        FOREIGN KEY (show_id) REFERENCES shows(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT reservations_guest_invitation_id_fkey
        FOREIGN KEY (guest_invitation_id) REFERENCES guest_invitations(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT reservations_created_by_user_id_fkey
        FOREIGN KEY (created_by_user_id) REFERENCES staff_users(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX reservations_show_status_idx ON reservations (show_id, status);
CREATE INDEX reservations_contact_email_lower_idx ON reservations (lower(contact_email));
CREATE INDEX reservations_decision_deadline_idx
    ON reservations (status, decision_deadline_at)
    WHERE status = 'awaiting_customer_decision';
CREATE INDEX reservations_cinema_created_at_idx ON reservations (cinema_id, created_at);

CREATE TABLE reservation_items (
    id uuid NOT NULL,
    reservation_id uuid NOT NULL,
    show_seat_id uuid NOT NULL,
    unit_price numeric(12, 2) NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    CONSTRAINT reservation_items_pkey PRIMARY KEY (id),
    CONSTRAINT reservation_items_reservation_show_seat_key UNIQUE (reservation_id, show_seat_id),
    CONSTRAINT reservation_items_unit_price_check CHECK (unit_price >= 0),
    CONSTRAINT reservation_items_reservation_id_fkey
        FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT reservation_items_show_seat_id_fkey
        FOREIGN KEY (show_seat_id) REFERENCES show_seats(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX reservation_items_show_seat_idx ON reservation_items (show_seat_id);

ALTER TABLE show_seats
    ADD CONSTRAINT show_seats_reservation_id_fkey
    FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE RESTRICT ON UPDATE CASCADE;
