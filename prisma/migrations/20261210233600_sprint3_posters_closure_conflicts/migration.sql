CREATE TYPE file_category AS ENUM (
    'payment_evidence',
    'ticket_pdf',
    'poster',
    'import_file',
    'other'
);

CREATE TABLE file_objects (
    id uuid NOT NULL,
    cinema_id uuid NOT NULL,
    category file_category NOT NULL,
    storage_key text NOT NULL,
    original_name text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL,
    checksum_sha256 text NOT NULL,
    scan_status text NOT NULL DEFAULT 'pending',
    uploaded_by_user_id uuid,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    updated_at timestamptz(6) NOT NULL,
    CONSTRAINT file_objects_pkey PRIMARY KEY (id),
    CONSTRAINT file_objects_size_bytes_check CHECK (size_bytes >= 0),
    CONSTRAINT file_objects_checksum_sha256_check
        CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT file_objects_scan_status_check
        CHECK (scan_status IN ('pending', 'clean', 'infected', 'skipped')),
    CONSTRAINT file_objects_cinema_id_fkey
        FOREIGN KEY (cinema_id) REFERENCES cinemas(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT file_objects_uploaded_by_user_id_fkey
        FOREIGN KEY (uploaded_by_user_id) REFERENCES staff_users(id)
        ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX file_objects_storage_key_key ON file_objects (storage_key);
CREATE INDEX file_objects_cinema_category_created_at_idx
    ON file_objects (cinema_id, category, created_at);

ALTER TABLE events ADD COLUMN poster_file_id uuid;
ALTER TABLE events
    ADD CONSTRAINT events_poster_file_id_fkey
    FOREIGN KEY (poster_file_id) REFERENCES file_objects(id)
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX events_poster_file_id_idx ON events (poster_file_id);

CREATE VIEW v_closure_conflicts AS
SELECT
    s.id AS show_id,
    c.id AS closure_id,
    s.auditorium_id
FROM shows s
JOIN auditorium_closures c
    ON c.auditorium_id = s.auditorium_id
    AND tstzrange(s.starts_at, s.ends_at, '[)')
        && tstzrange(c.starts_at, COALESCE(c.ended_early_at, c.ends_at), '[)')
WHERE s.status = 'scheduled';
