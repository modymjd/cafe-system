-- Development baseline: schema for cafes, staff, and server-side sessions.
-- No default users, passwords, or plaintext TOTP secrets are created.
CREATE TYPE "staff_role" AS ENUM ('admin', 'cashier', 'waiter');
CREATE TABLE "cafes" (
  "id" UUID NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "cafes_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "users" (
  "id" UUID NOT NULL,
  "cafe_id" UUID NOT NULL,
  "email" VARCHAR(320) NOT NULL,
  "display_name" VARCHAR(200) NOT NULL,
  "password_hash" VARCHAR(255) NOT NULL,
  "role" "staff_role" NOT NULL DEFAULT 'cashier',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "mfa_secret_encrypted" TEXT,
  "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "sessions" (
  "id" UUID NOT NULL,
  "cafe_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "revoked_at" TIMESTAMPTZ(3),
  "mfa_verified_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_cafe_id_email_key" ON "users"("cafe_id", "email");
CREATE UNIQUE INDEX "users_cafe_id_id_key" ON "users"("cafe_id", "id");
CREATE INDEX "users_cafe_id_active_idx" ON "users"("cafe_id", "active");
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");
CREATE INDEX "sessions_cafe_id_user_id_idx" ON "sessions"("cafe_id", "user_id");
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");
ALTER TABLE "users" ADD CONSTRAINT "users_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_cafe_id_user_id_fkey" FOREIGN KEY ("cafe_id", "user_id") REFERENCES "users"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
