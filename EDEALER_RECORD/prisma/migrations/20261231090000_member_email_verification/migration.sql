-- A firm owner (or the super admin) confirms a new team member's email with a code before adding them.
-- The code row belongs to the person adding the member (the new member has no login yet).
ALTER TYPE "OtpPurpose" ADD VALUE 'MEMBER_EMAIL_VERIFICATION';

-- Wrong codes entered so far: a team-member code is deleted after 5 wrong tries.
ALTER TABLE "email_otps" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
