-- Team member access switch: an owner (or the super admin) can turn a login's access off and on.
-- Every existing login stays on.
ALTER TABLE "dealer_wise_user"
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "deactivated_at" TIMESTAMP(6);

ALTER TABLE "agent_wise_user"
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "deactivated_at" TIMESTAMP(6);
