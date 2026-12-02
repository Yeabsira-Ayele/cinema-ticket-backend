ALTER TABLE cinemas
    ADD CONSTRAINT cinemas_email_lowercase_check
    CHECK (email IS NULL OR email = lower(email));
