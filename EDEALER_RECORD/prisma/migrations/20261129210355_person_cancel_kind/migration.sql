-- CreateEnum
CREATE TYPE "PersonCancelKind" AS ENUM ('CHANGED', 'REVOKED');

-- AlterTable
ALTER TABLE "persons" ADD COLUMN     "cancel_kind" "PersonCancelKind";
