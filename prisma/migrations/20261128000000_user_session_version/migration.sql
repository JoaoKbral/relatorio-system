-- Session revocation: the session token carries this number and must match it.
-- Additive only: existing users start at 0, the same value old tokens are read as.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;
