-- CreateEnum
CREATE TYPE "PermissionKind" AS ENUM ('ACTION', 'FIELD');

-- AlterTable
ALTER TABLE "agent_wise_user" ADD COLUMN     "access_role_id" UUID,
ADD COLUMN     "is_owner" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "dealer_wise_user" ADD COLUMN     "access_role_id" UUID;

-- AlterTable
ALTER TABLE "modules" ADD COLUMN     "code" VARCHAR(64),
ADD COLUMN     "custom_label" VARCHAR(255),
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "page_actions" ADD COLUMN     "custom_label" VARCHAR(255),
ADD COLUMN     "in_catalog" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kind" "PermissionKind" NOT NULL DEFAULT 'ACTION';

-- AlterTable
ALTER TABLE "pages" ADD COLUMN     "custom_label" VARCHAR(255),
ADD COLUMN     "in_catalog" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "route" VARCHAR(255);

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "description" TEXT,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "legacy_dealer_role_id" UUID,
ADD COLUMN     "system_key" VARCHAR(32),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "role_pages" (
    "role_page_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "role_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "can_access" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_pages_pkey" PRIMARY KEY ("role_page_id")
);

-- CreateTable
CREATE TABLE "member_permission_overrides" (
    "override_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dwu_id" UUID,
    "awu_id" UUID,
    "action_id" UUID NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "member_permission_overrides_pkey" PRIMARY KEY ("override_id")
);

-- CreateIndex
CREATE INDEX "role_pages_page_id_idx" ON "role_pages"("page_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_pages_role_id_page_id_key" ON "role_pages"("role_id", "page_id");

-- CreateIndex
CREATE INDEX "member_permission_overrides_action_id_idx" ON "member_permission_overrides"("action_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_permission_overrides_dwu_id_action_id_key" ON "member_permission_overrides"("dwu_id", "action_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_permission_overrides_awu_id_action_id_key" ON "member_permission_overrides"("awu_id", "action_id");

-- CreateIndex
CREATE INDEX "agent_wise_user_access_role_id_idx" ON "agent_wise_user"("access_role_id");

-- CreateIndex
CREATE INDEX "dealer_wise_user_access_role_id_idx" ON "dealer_wise_user"("access_role_id");

-- CreateIndex
CREATE UNIQUE INDEX "modules_module_type_code_key" ON "modules"("module_type", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_legacy_dealer_role_id_key" ON "roles"("legacy_dealer_role_id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_type_id_system_key_key" ON "roles"("type_id", "system_key");

-- AddForeignKey
ALTER TABLE "agent_wise_user" ADD CONSTRAINT "agent_wise_user_access_role_id_fkey" FOREIGN KEY ("access_role_id") REFERENCES "roles"("role_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_wise_user" ADD CONSTRAINT "dealer_wise_user_access_role_id_fkey" FOREIGN KEY ("access_role_id") REFERENCES "roles"("role_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_pages" ADD CONSTRAINT "role_pages_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("role_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_pages" ADD CONSTRAINT "role_pages_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "pages"("page_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_permission_overrides" ADD CONSTRAINT "member_permission_overrides_dwu_id_fkey" FOREIGN KEY ("dwu_id") REFERENCES "dealer_wise_user"("dwu_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_permission_overrides" ADD CONSTRAINT "member_permission_overrides_awu_id_fkey" FOREIGN KEY ("awu_id") REFERENCES "agent_wise_user"("awu_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_permission_overrides" ADD CONSTRAINT "member_permission_overrides_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "page_actions"("action_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An override belongs to exactly one member: a dealer employee OR an agent staff user.
ALTER TABLE "member_permission_overrides" ADD CONSTRAINT "member_permission_overrides_one_member_check"
  CHECK (("dwu_id" IS NULL) <> ("awu_id" IS NULL));

-- Every firm needs an owner (full access, manages roles). Logins created before the owner flag
-- existed, or by the super admin, were never marked. For each dealer with no owner, mark one login:
-- the one whose email matches the dealer's email, else one without a legacy role, else the oldest.
UPDATE "dealer_wise_user" AS d
SET "is_owner" = true
FROM (
  SELECT DISTINCT ON (dwu."dealer_id") dwu."dwu_id"
  FROM "dealer_wise_user" AS dwu
  JOIN "users" AS u ON u."user_id" = dwu."user_id"
  JOIN "dealers" AS dl ON dl."dealerId" = dwu."dealer_id"
  ORDER BY dwu."dealer_id",
           (LOWER(u."email_id") = LOWER(COALESCE(dl."email_id", ''))) DESC,
           (dwu."role_id" IS NULL) DESC,
           dwu."created_at", dwu."dwu_id"
) AS pick
WHERE d."dwu_id" = pick."dwu_id"
  AND NOT EXISTS (
    SELECT 1 FROM "dealer_wise_user" AS o WHERE o."dealer_id" = d."dealer_id" AND o."is_owner"
  );

-- Same for agents (the owner flag is new): the login whose email matches the agent's email, else the oldest.
UPDATE "agent_wise_user" AS a
SET "is_owner" = true
FROM (
  SELECT DISTINCT ON (awu."agent_id") awu."awu_id"
  FROM "agent_wise_user" AS awu
  JOIN "users" AS u ON u."user_id" = awu."user_id"
  JOIN "agents" AS ag ON ag."agentId" = awu."agent_id"
  ORDER BY awu."agent_id",
           (LOWER(u."email_id") = LOWER(COALESCE(ag."email_id", ''))) DESC,
           awu."created_at", awu."awu_id"
) AS pick
WHERE a."awu_id" = pick."awu_id";
