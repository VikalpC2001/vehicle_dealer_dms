import crypto from 'crypto';
import type { OtpPurpose } from '@prisma/client';
import { StatusCodes } from 'http-status-codes';
import { config } from '../config';
import type { AccessApp } from '../config/access-catalog';
import * as emailOtpRepository from '../repositories/email-otp.repository';
import * as userRepository from '../repositories/user.repository';
import * as dealerRepository from '../repositories/dealer.repository';
import * as agentRepository from '../repositories/agent.repository';
import { AppError } from '../utils/app-error';
import { renderEmailHtml } from '../utils/email-template';
import {
  MEMBER_EMAIL_TOKEN_MINUTES,
  signMemberEmailToken,
  verifyMemberEmailToken,
} from '../utils/jwt';
import { generateSixDigitOtp, hashOtp } from './otp-auth.service';
import { sendTransactionalEmail } from './email.service';

/**
 * Checking a new team member's email before adding them: the person adding them asks for a code,
 * the code goes to the new member's inbox, and the member reads it out. A right code gives a
 * short-lived token that `POST /access/members` (and the super admin's add-login route) require.
 */

/** Seconds before the same person can ask for another code for the same email. */
const RESEND_WAIT_SECONDS = 30;
/** Wrong codes allowed before the code is thrown away. */
const MAX_WRONG_CODES = 5;

const PURPOSE: OtpPurpose = 'MEMBER_EMAIL_VERIFICATION';

/** The firm the member is being added to (named in the email), or `null` for the super admin. */
export interface MemberEmailFirm {
  app: AccessApp;
  firmId: string;
}

/** The result of a right code. */
export interface VerifiedMemberEmail {
  emailId: string;
  /** Send this as `emailToken` when adding the member. */
  emailToken: string;
  /** Minutes the token stays valid. */
  expiresInMinutes: number;
}

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const emailTaken = (): AppError =>
  new AppError('An account with this email already exists', StatusCodes.CONFLICT, 4091);

const wrongCode = (): AppError =>
  new AppError('Invalid or expired verification code', StatusCodes.BAD_REQUEST, 4006);

/** Compares two hex HMACs without leaking where they differ. */
const sameHash = (a: string, b: string): boolean => {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

async function firmName(firm: MemberEmailFirm | null): Promise<string | null> {
  if (!firm) return null;
  if (firm.app === 'DEALER') {
    return (await dealerRepository.findDealerById(firm.firmId))?.firmName ?? null;
  }
  return (await agentRepository.findAgentById(firm.firmId))?.firmName ?? null;
}

/**
 * Emails a 6-digit code to the new member's address.
 *
 * @param addedByUserId - The person adding the member (owner, staff with `team.add-member`, or super admin).
 * @param email - The new member's email.
 * @param firm - The firm they are being added to (`null` when the super admin asks).
 * @throws 409/4091 when a login with this email already exists; 429/4266 within 30 seconds of the last code.
 */
export async function sendMemberEmailCode(
  addedByUserId: string,
  email: string,
  firm: MemberEmailFirm | null,
): Promise<{ emailId: string; expiresInMinutes: number }> {
  const emailId = normalizeEmail(email);
  if (await userRepository.findUserByEmail(emailId)) throw emailTaken();

  const last = await emailOtpRepository.findLatestMemberEmailOtp(emailId, addedByUserId);
  if (last && Date.now() - last.createdAt.getTime() < RESEND_WAIT_SECONDS * 1000) {
    throw new AppError(
      'Please wait a moment before asking for a new code.',
      StatusCodes.TOO_MANY_REQUESTS,
      4266,
    );
  }

  const code = generateSixDigitOtp();
  await emailOtpRepository.replaceMemberEmailOtp({
    email: emailId,
    userId: addedByUserId,
    otpHash: hashOtp(emailId, PURPOSE, code),
    expiresAt: new Date(Date.now() + config.OTP_EXPIRES_MINUTES * 60 * 1000),
  });

  const name = await firmName(firm);
  const joining = name
    ? `${name} is adding you to their team on ${config.APP_NAME}.`
    : `You are being added to a team on ${config.APP_NAME}.`;
  await sendTransactionalEmail({
    to: emailId,
    subject: `Confirm your email — ${config.APP_NAME}`,
    text: `${joining} Your code is ${code}. Give it to the person adding you. It expires in ${config.OTP_EXPIRES_MINUTES} minutes. If you were not expecting this, ignore this email.`,
    html: renderEmailHtml({
      preheader: 'Give this code to the person adding you.',
      title: 'Confirm your email',
      message: `${joining} Give this code to the person adding you.`,
      code,
      hint: `This code expires in ${config.OTP_EXPIRES_MINUTES} minutes. If you were not expecting this, ignore this email.`,
    }),
  });
  return { emailId, expiresInMinutes: config.OTP_EXPIRES_MINUTES };
}

/**
 * Checks the code the new member read out. A right code is used up and gives the email token.
 *
 * @param addedByUserId - The person who asked for the code.
 * @param email - The new member's email.
 * @param code - The 6 digits.
 * @throws 400/4006 for a wrong or expired code; 400/4267 after 5 wrong codes (ask for a new one).
 */
export async function verifyMemberEmailCode(
  addedByUserId: string,
  email: string,
  code: string,
): Promise<VerifiedMemberEmail> {
  const emailId = normalizeEmail(email);
  const row = await emailOtpRepository.findLatestMemberEmailOtp(emailId, addedByUserId);
  if (!row || row.expiresAt.getTime() <= Date.now()) throw wrongCode();

  if (!sameHash(hashOtp(emailId, PURPOSE, code), row.otpHash)) {
    const attempts = await emailOtpRepository.incrementOtpAttempts(row.emailOtpId);
    if (attempts >= MAX_WRONG_CODES) {
      await emailOtpRepository.deleteEmailOtpById(row.emailOtpId);
      throw new AppError(
        'Too many wrong codes. Ask for a new code.',
        StatusCodes.BAD_REQUEST,
        4267,
      );
    }
    throw wrongCode();
  }

  await emailOtpRepository.deleteEmailOtpById(row.emailOtpId);
  return {
    emailId,
    emailToken: signMemberEmailToken(addedByUserId, emailId),
    expiresInMinutes: MEMBER_EMAIL_TOKEN_MINUTES,
  };
}

/**
 * Makes sure the caller checked this email with a code in the last 30 minutes.
 *
 * @param emailToken - From {@link verifyMemberEmailCode}.
 * @param addedByUserId - The caller now adding the member.
 * @param email - The email of the member being added.
 * @throws 400/4265 when the token is missing, expired, someone else's or for another email.
 */
export function assertMemberEmailVerified(
  emailToken: string,
  addedByUserId: string,
  email: string,
): void {
  const claims = verifyMemberEmailToken(emailToken);
  if (!claims || claims.sub !== addedByUserId || claims.email !== normalizeEmail(email)) {
    throw new AppError(
      'Confirm the email with a code first. The check may have expired.',
      StatusCodes.BAD_REQUEST,
      4265,
    );
  }
}
