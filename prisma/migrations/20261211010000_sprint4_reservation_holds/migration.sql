CREATE TABLE "idempotency_keys" (
  "id" uuid NOT NULL,
  "scope" text NOT NULL,
  "key" varchar(64) NOT NULL,
  "request_hash" char(64) NOT NULL,
  "status" text NOT NULL DEFAULT 'in_progress',
  "response" jsonb,
  "reservation_id" uuid,
  "reservation_token_ciphertext" text,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "idempotency_keys_scope_key_key"
  ON "idempotency_keys"("scope", "key");
CREATE INDEX "idempotency_keys_expires_at_idx"
  ON "idempotency_keys"("expires_at");

ALTER TABLE "idempotency_keys"
  ADD CONSTRAINT "idempotency_keys_reservation_id_fkey"
  FOREIGN KEY ("reservation_id")
  REFERENCES "reservations"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;
