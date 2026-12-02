CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE event_visibility AS ENUM ('public', 'invitation_only');
CREATE TYPE event_status AS ENUM ('draft', 'published', 'unpublished', 'cancelled');
CREATE TYPE financial_model AS ENUM ('standard', 'venue_rental', 'revenue_sharing');
CREATE TYPE show_status AS ENUM ('scheduled', 'cancelled', 'completed');
CREATE TYPE seat_state AS ENUM ('available', 'held', 'booked');

CREATE TABLE cinemas (
    id uuid NOT NULL,
    name text NOT NULL,
    address text,
    phone text,
    email text,
    timezone text NOT NULL DEFAULT 'Africa/Addis_Ababa',
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT cinemas_pkey PRIMARY KEY (id)
);

INSERT INTO cinemas (id, name, timezone, updated_at)
VALUES ('00000000-0000-4000-8000-000000000001', 'Cinema', 'Africa/Addis_Ababa', now());

ALTER TABLE "AdminUser" RENAME TO staff_users;
ALTER TABLE staff_users
    ADD COLUMN cinema_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE staff_users
    ADD CONSTRAINT staff_users_cinema_id_fkey
    FOREIGN KEY (cinema_id) REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AdminAuditLog"
    ADD COLUMN cinema_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "AdminAuditLog"
    ADD CONSTRAINT "AdminAuditLog_cinema_id_fkey"
    FOREIGN KEY (cinema_id) REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE app_settings (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT app_settings_pkey PRIMARY KEY (id),
    CONSTRAINT app_settings_cinema_id_key_key UNIQUE (cinema_id, key),
    CONSTRAINT app_settings_cinema_id_fkey FOREIGN KEY (cinema_id)
        REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE event_types (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    name text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT event_types_pkey PRIMARY KEY (id),
    CONSTRAINT event_types_cinema_id_fkey FOREIGN KEY (cinema_id)
        REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX event_types_cinema_name_ci_key ON event_types (cinema_id, lower(name));
CREATE INDEX event_types_cinema_active_idx ON event_types (cinema_id, is_active);

CREATE TABLE seat_categories (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT seat_categories_pkey PRIMARY KEY (id),
    CONSTRAINT seat_categories_cinema_id_fkey FOREIGN KEY (cinema_id)
        REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX seat_categories_cinema_code_ci_key ON seat_categories (cinema_id, lower(code));
CREATE UNIQUE INDEX seat_categories_cinema_name_ci_key ON seat_categories (cinema_id, lower(name));

CREATE TABLE auditoriums (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    name text NOT NULL,
    capacity integer NOT NULL,
    layout jsonb NOT NULL DEFAULT '{}'::jsonb,
    default_setup_minutes integer NOT NULL DEFAULT 0,
    default_cleanup_minutes integer NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT auditoriums_pkey PRIMARY KEY (id),
    CONSTRAINT auditoriums_capacity_check CHECK (capacity > 0),
    CONSTRAINT auditoriums_setup_nonnegative_check CHECK (default_setup_minutes >= 0),
    CONSTRAINT auditoriums_cleanup_nonnegative_check CHECK (default_cleanup_minutes >= 0),
    CONSTRAINT auditoriums_cinema_id_fkey FOREIGN KEY (cinema_id)
        REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX auditoriums_cinema_name_ci_key ON auditoriums (cinema_id, lower(name));
CREATE INDEX auditoriums_cinema_active_idx ON auditoriums (cinema_id, is_active);

CREATE TABLE events (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    event_type_id uuid NOT NULL,
    title text NOT NULL,
    description text,
    duration_minutes integer,
    runs_from date,
    runs_to date,
    visibility event_visibility NOT NULL DEFAULT 'public',
    status event_status NOT NULL DEFAULT 'draft',
    financial_model financial_model NOT NULL DEFAULT 'standard',
    default_auditorium_id uuid,
    setup_buffer_minutes integer,
    cleanup_buffer_minutes integer,
    created_by uuid NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT events_pkey PRIMARY KEY (id),
    CONSTRAINT events_duration_check CHECK (duration_minutes IS NULL OR duration_minutes > 0),
    CONSTRAINT events_dates_check CHECK (runs_from IS NULL OR runs_to IS NULL OR runs_to >= runs_from),
    CONSTRAINT events_setup_buffer_check CHECK (setup_buffer_minutes IS NULL OR setup_buffer_minutes >= 0),
    CONSTRAINT events_cleanup_buffer_check CHECK (cleanup_buffer_minutes IS NULL OR cleanup_buffer_minutes >= 0),
    CONSTRAINT events_cinema_id_fkey FOREIGN KEY (cinema_id)
        REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT events_event_type_id_fkey FOREIGN KEY (event_type_id)
        REFERENCES event_types(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT events_default_auditorium_id_fkey FOREIGN KEY (default_auditorium_id)
        REFERENCES auditoriums(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT events_created_by_fkey FOREIGN KEY (created_by)
        REFERENCES staff_users(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX events_cinema_status_idx ON events (cinema_id, status);
CREATE INDEX events_cinema_created_at_idx ON events (cinema_id, created_at);

CREATE TABLE event_prices (
    id uuid NOT NULL,
    event_id uuid NOT NULL,
    seat_category_id uuid NOT NULL,
    price numeric(12,2) NOT NULL,
    currency char(3) NOT NULL DEFAULT 'ETB',
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT event_prices_pkey PRIMARY KEY (id),
    CONSTRAINT event_prices_price_check CHECK (price >= 0),
    CONSTRAINT event_prices_event_id_seat_category_id_key UNIQUE (event_id, seat_category_id),
    CONSTRAINT event_prices_event_id_fkey FOREIGN KEY (event_id)
        REFERENCES events(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT event_prices_seat_category_id_fkey FOREIGN KEY (seat_category_id)
        REFERENCES seat_categories(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE seats (
    id uuid NOT NULL,
    auditorium_id uuid NOT NULL,
    row_label text NOT NULL,
    seat_number integer NOT NULL,
    seat_category_id uuid NOT NULL,
    layout_x double precision,
    layout_y double precision,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT seats_pkey PRIMARY KEY (id),
    CONSTRAINT seats_seat_number_check CHECK (seat_number > 0),
    CONSTRAINT seats_row_label_check CHECK (length(trim(row_label)) > 0),
    CONSTRAINT seats_auditorium_id_row_label_seat_number_key UNIQUE (auditorium_id, row_label, seat_number),
    CONSTRAINT seats_auditorium_id_fkey FOREIGN KEY (auditorium_id)
        REFERENCES auditoriums(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT seats_seat_category_id_fkey FOREIGN KEY (seat_category_id)
        REFERENCES seat_categories(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX seats_auditorium_active_idx ON seats (auditorium_id, is_active);

CREATE TABLE shows (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    event_id uuid NOT NULL,
    auditorium_id uuid NOT NULL,
    starts_at timestamptz(6) NOT NULL,
    ends_at timestamptz(6) NOT NULL,
    setup_minutes integer NOT NULL DEFAULT 0,
    cleanup_minutes integer NOT NULL DEFAULT 0,
    occupied_from timestamptz(6) NOT NULL,
    occupied_to timestamptz(6) NOT NULL,
    status show_status NOT NULL DEFAULT 'scheduled',
    created_by uuid NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT shows_pkey PRIMARY KEY (id),
    CONSTRAINT shows_time_check CHECK (ends_at > starts_at),
    CONSTRAINT shows_setup_check CHECK (setup_minutes >= 0),
    CONSTRAINT shows_cleanup_check CHECK (cleanup_minutes >= 0),
    CONSTRAINT shows_occupied_range_check CHECK (occupied_to > occupied_from),
    CONSTRAINT shows_cinema_id_fkey FOREIGN KEY (cinema_id)
        REFERENCES cinemas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT shows_event_id_fkey FOREIGN KEY (event_id)
        REFERENCES events(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT shows_auditorium_id_fkey FOREIGN KEY (auditorium_id)
        REFERENCES auditoriums(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT shows_created_by_fkey FOREIGN KEY (created_by)
        REFERENCES staff_users(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE FUNCTION maintain_show_occupied_range() RETURNS trigger AS $$
BEGIN
    NEW.occupied_from := NEW.starts_at - make_interval(mins => NEW.setup_minutes);
    NEW.occupied_to := NEW.ends_at + make_interval(mins => NEW.cleanup_minutes);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER shows_occupied_range_trigger
BEFORE INSERT OR UPDATE OF starts_at, ends_at, setup_minutes, cleanup_minutes
ON shows
FOR EACH ROW EXECUTE FUNCTION maintain_show_occupied_range();

ALTER TABLE shows
    ADD CONSTRAINT shows_no_overlap_per_auditorium
    EXCLUDE USING gist (
        auditorium_id WITH =,
        tstzrange(occupied_from, occupied_to, '[)') WITH &&
    )
    WHERE (status <> 'cancelled');
CREATE INDEX shows_cinema_starts_at_idx ON shows (cinema_id, starts_at);
CREATE INDEX shows_event_starts_at_idx ON shows (event_id, starts_at);

CREATE TABLE show_prices (
    id uuid NOT NULL,
    show_id uuid NOT NULL,
    seat_category_id uuid NOT NULL,
    price numeric(12,2) NOT NULL,
    currency char(3) NOT NULL DEFAULT 'ETB',
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT show_prices_pkey PRIMARY KEY (id),
    CONSTRAINT show_prices_price_check CHECK (price >= 0),
    CONSTRAINT show_prices_show_id_seat_category_id_key UNIQUE (show_id, seat_category_id),
    CONSTRAINT show_prices_show_id_fkey FOREIGN KEY (show_id)
        REFERENCES shows(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT show_prices_seat_category_id_fkey FOREIGN KEY (seat_category_id)
        REFERENCES seat_categories(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE show_seats (
    id uuid NOT NULL,
    show_id uuid NOT NULL,
    seat_id uuid NOT NULL,
    state seat_state NOT NULL DEFAULT 'available',
    hold_expires_at timestamptz(6),
    reservation_id uuid,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT show_seats_pkey PRIMARY KEY (id),
    CONSTRAINT show_seats_show_id_seat_id_key UNIQUE (show_id, seat_id),
    CONSTRAINT show_seats_available_state_check CHECK (
        state <> 'available' OR (reservation_id IS NULL AND hold_expires_at IS NULL)
    ),
    CONSTRAINT show_seats_booked_state_check CHECK (
        state <> 'booked' OR (reservation_id IS NOT NULL AND hold_expires_at IS NULL)
    ),
    CONSTRAINT show_seats_show_id_fkey FOREIGN KEY (show_id)
        REFERENCES shows(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT show_seats_seat_id_fkey FOREIGN KEY (seat_id)
        REFERENCES seats(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX show_seats_show_state_idx ON show_seats (show_id, state);

INSERT INTO event_types (id, cinema_id, name, updated_at)
VALUES
    ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Movies', now()),
    ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Series', now()),
    ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Festivals', now()),
    ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'Premieres', now()),
    ('10000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Special Events', now()),
    ('10000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001', 'Special Screenings', now());

INSERT INTO seat_categories (id, cinema_id, code, name, updated_at)
VALUES
    ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'standard', 'Standard', now()),
    ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'vip', 'VIP', now());
