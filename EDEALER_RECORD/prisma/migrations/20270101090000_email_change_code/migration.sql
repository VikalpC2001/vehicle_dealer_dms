-- A signed-in user changes their own sign-in email: the code goes to the new address.
-- AlterEnum
ALTER TYPE "OtpPurpose" ADD VALUE 'EMAIL_CHANGE';
