-- Turns login_attempts into auth_attempts, which also counts registration
-- attempts. Renames instead of dropping, so no row is lost: existing rows are
-- failed logins and get kind 'login'.

-- RenameTable
ALTER TABLE "login_attempts" RENAME TO "auth_attempts";
ALTER TABLE "auth_attempts" RENAME CONSTRAINT "login_attempts_pkey" TO "auth_attempts_pkey";
ALTER SEQUENCE "login_attempts_id_seq" RENAME TO "auth_attempts_id_seq";

-- AddColumn
ALTER TABLE "auth_attempts" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'login';
ALTER TABLE "auth_attempts" ALTER COLUMN "kind" DROP DEFAULT;

-- Indexes: the old ones are replaced by ones that start with kind.
DROP INDEX "login_attempts_email_createdAt_idx";
DROP INDEX "login_attempts_ip_createdAt_idx";
ALTER INDEX "login_attempts_createdAt_idx" RENAME TO "auth_attempts_createdAt_idx";

-- CreateIndex
CREATE INDEX "auth_attempts_kind_email_createdAt_idx" ON "auth_attempts"("kind", "email", "createdAt");

-- CreateIndex
CREATE INDEX "auth_attempts_kind_ip_createdAt_idx" ON "auth_attempts"("kind", "ip", "createdAt");
