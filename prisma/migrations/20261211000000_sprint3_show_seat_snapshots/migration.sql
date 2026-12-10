ALTER TABLE show_seats
    ADD COLUMN row_label text,
    ADD COLUMN seat_number integer,
    ADD COLUMN seat_category_id uuid,
    ADD COLUMN layout_x double precision,
    ADD COLUMN layout_y double precision;

UPDATE show_seats show_seat
SET
    row_label = seat.row_label,
    seat_number = seat.seat_number,
    seat_category_id = seat.seat_category_id,
    layout_x = seat.layout_x,
    layout_y = seat.layout_y
FROM seats seat
WHERE seat.id = show_seat.seat_id;

ALTER TABLE show_seats
    ALTER COLUMN row_label SET NOT NULL,
    ALTER COLUMN seat_number SET NOT NULL,
    ALTER COLUMN seat_category_id SET NOT NULL,
    ADD CONSTRAINT show_seats_seat_category_id_fkey
        FOREIGN KEY (seat_category_id) REFERENCES seat_categories(id)
        ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX show_seats_show_seat_category_idx
    ON show_seats (show_id, seat_category_id);
