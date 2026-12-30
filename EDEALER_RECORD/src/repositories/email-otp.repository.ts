import type { EmailOtp, OtpPurpose } from '@prisma/client';

import { prisma } from '../config/prisma';

/**
 * Replaces any existing OTP for the same email and purpose, then inserts a new row.
 */
export const createEmailOtp = async (params: {
  email: string;
  userId: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
}): Promise<EmailOtp> => {
  await prisma.emailOtp.deleteMany({
    where: { email: params.email, purpose: params.purpose },
  });
  return prisma.emailOtp.create({
    data: {
      email: params.email,
      userId: params.userId,
      purpose: params.purpose,
      otpHash: params.otpHash,
      expiresAt: params.expiresAt,
    },
  });
};

/**
 * Returns the latest non-expired OTP row for email + purpose, if any.
 */
export const findLatestActiveOtp = async (
  email: string,
  purpose: OtpPurpose,
): Promise<EmailOtp | null> => {
  return prisma.emailOtp.findFirst({
    where: {
      email,
      purpose,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });
};

/**
 * Deletes an OTP row by id (after successful verification).
 */
export const deleteEmailOtpById = async (emailOtpId: string): Promise<void> => {
  await prisma.emailOtp.delete({ where: { emailOtpId } });
};

const MEMBER_PURPOSE: OtpPurpose = 'MEMBER_EMAIL_VERIFICATION';

/**
 * Stores a new team-member email code, replacing the same person's earlier code for that email.
 * Codes of other people adding the same email (another firm) are left alone.
 *
 * @param params - The email being checked, who is checking it, the code hash and expiry.
 */
export const replaceMemberEmailOtp = async (params: {
  email: string;
  userId: string;
  otpHash: string;
  expiresAt: Date;
}): Promise<EmailOtp> => {
  return prisma.$transaction(async (tx) => {
    await tx.emailOtp.deleteMany({
      where: { email: params.email, purpose: MEMBER_PURPOSE, userId: params.userId },
    });
    return tx.emailOtp.create({
      data: {
        email: params.email,
        userId: params.userId,
        purpose: MEMBER_PURPOSE,
        otpHash: params.otpHash,
        expiresAt: params.expiresAt,
      },
    });
  });
};

/**
 * The latest team-member email code this person asked for, expired or not (for the resend wait).
 *
 * @param email - The email being checked.
 * @param userId - The person checking it.
 */
export const findLatestMemberEmailOtp = async (
  email: string,
  userId: string,
): Promise<EmailOtp | null> => {
  return prisma.emailOtp.findFirst({
    where: { email, purpose: MEMBER_PURPOSE, userId },
    orderBy: { createdAt: 'desc' },
  });
};

/**
 * Counts one more wrong code on a row.
 *
 * @param emailOtpId - The code row.
 * @returns The wrong codes so far.
 */
export const incrementOtpAttempts = async (emailOtpId: string): Promise<number> => {
  const row = await prisma.emailOtp.update({
    where: { emailOtpId },
    data: { attempts: { increment: 1 } },
    select: { attempts: true },
  });
  return row.attempts;
};
