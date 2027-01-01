import crypto from 'crypto';
import type { OtpPurpose, User } from '@prisma/client';
import { StatusCodes } from 'http-status-codes';
import { config } from '../config';
import * as emailOtpRepository from '../repositories/email-otp.repository';
import * as userRepository from '../repositories/user.repository';
import { AppError } from '../utils/app-error';
import { renderEmailHtml } from '../utils/email-template';
import { logUnknownError } from '../utils/logger';
import { generateSixDigitOtp, hashOtp } from './otp-auth.service';
import { sendTransactionalEmail } from './email.service';

/**
 * A signed-in user changes their own sign-in email. The email is a login name, so it changes only
 * after the user proves they own the new address: a 6-digit code goes to the NEW email, and the
 * change is saved when the right code comes back. The old address then gets a notice.
 */

/** Seconds before the same user can ask for another code for the same new email. */
const RESEND_WAIT_SECONDS = 30;
/** Wrong codes allowed before the code is thrown away. */
const MAX_WRONG_CODES = 5;

const PURPOSE: OtpPurpose = 'EMAIL_CHANGE';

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

async function getUserOrThrow(userId: string): Promise<User> {
  const user = await userRepository.findUserById(userId);
  if (!user) throw new AppError('User not found', StatusCodes.NOT_FOUND, 4040);
  return user;
}

/** Refuses the user's own email and an email another login already uses. */
async function assertEmailFree(user: User, emailId: string): Promise<void> {
  if (normalizeEmail(user.emailId) === emailId) {
    throw new AppError('This is already your sign-in email', StatusCodes.BAD_REQUEST, 4271);
  }
  const other = await userRepository.findUserByEmailIgnoringCase(emailId);
  if (other && other.userId !== user.userId) throw emailTaken();
}

/**
 * Emails a 6-digit code to the new address the signed-in user wants to sign in with.
 *
 * @param userId - The signed-in user (JWT `sub`).
 * @param email - The new email.
 * @throws 400/4271 for their current email; 409/4091 when another login uses it; 429/4266 within
 *   30 seconds of the last code for the same email.
 */
export async function sendEmailChangeCode(
  userId: string,
  email: string,
): Promise<{ emailId: string; expiresInMinutes: number }> {
  const user = await getUserOrThrow(userId);
  const emailId = normalizeEmail(email);
  await assertEmailFree(user, emailId);

  const last = await emailOtpRepository.findLatestUserEmailOtp(PURPOSE, emailId, userId);
  if (last && Date.now() - last.createdAt.getTime() < RESEND_WAIT_SECONDS * 1000) {
    throw new AppError(
      'Please wait a moment before asking for a new code.',
      StatusCodes.TOO_MANY_REQUESTS,
      4266,
    );
  }

  const code = generateSixDigitOtp();
  await emailOtpRepository.replaceUserEmailOtp(PURPOSE, {
    email: emailId,
    userId,
    otpHash: hashOtp(emailId, PURPOSE, code),
    expiresAt: new Date(Date.now() + config.OTP_EXPIRES_MINUTES * 60 * 1000),
  });

  const intro = `${user.userName} wants to sign in to ${config.APP_NAME} with this email.`;
  await sendTransactionalEmail({
    to: emailId,
    subject: `Confirm your new email — ${config.APP_NAME}`,
    text: `${intro} Your code is ${code}. It expires in ${config.OTP_EXPIRES_MINUTES} minutes. If you did not ask for this, ignore this email.`,
    html: renderEmailHtml({
      preheader: 'Enter this code to confirm your new email.',
      title: 'Confirm your new email',
      message: `${intro} Enter this code to confirm it.`,
      code,
      hint: `This code expires in ${config.OTP_EXPIRES_MINUTES} minutes. If you did not ask for this, ignore this email.`,
    }),
  });
  return { emailId, expiresInMinutes: config.OTP_EXPIRES_MINUTES };
}

/** Tells the old address that the sign-in email changed. A failed send does not undo the change. */
async function notifyOldEmail(oldEmail: string, newEmail: string): Promise<void> {
  const message = `The sign-in email of your ${config.APP_NAME} account was changed to ${newEmail}. You can no longer sign in with this address.`;
  const hint = 'If you did not do this, contact your firm owner straight away.';
  try {
    await sendTransactionalEmail({
      to: oldEmail,
      subject: `Your sign-in email was changed — ${config.APP_NAME}`,
      text: `${message} ${hint}`,
      html: renderEmailHtml({
        preheader: 'Your sign-in email was changed.',
        title: 'Your sign-in email was changed',
        message,
        hint,
      }),
    });
  } catch (err) {
    logUnknownError('email-change: notice to the old email failed', err);
  }
}

/**
 * Checks the code from the new inbox and, when it is right, makes the new email the user's sign-in
 * email. The code is used up. The old address gets a notice.
 *
 * @param userId - The signed-in user (JWT `sub`).
 * @param email - The new email (the one the code was sent to).
 * @param code - The 6 digits.
 * @returns The updated user.
 * @throws 400/4006 for a wrong or expired code; 400/4267 after 5 wrong codes; 400/4271 or 409/4091
 *   when the email is no longer free.
 */
export async function confirmEmailChange(
  userId: string,
  email: string,
  code: string,
): Promise<User> {
  const user = await getUserOrThrow(userId);
  const emailId = normalizeEmail(email);
  const row = await emailOtpRepository.findLatestUserEmailOtp(PURPOSE, emailId, userId);
  if (!row || row.expiresAt.getTime() <= Date.now()) throw wrongCode();

  if (!sameHash(hashOtp(emailId, PURPOSE, code), row.otpHash)) {
    const attempts = await emailOtpRepository.incrementOtpAttempts(row.emailOtpId);
    if (attempts >= MAX_WRONG_CODES) {
      await emailOtpRepository.deleteEmailOtpById(row.emailOtpId);
      throw new AppError('Too many wrong codes. Ask for a new code.', StatusCodes.BAD_REQUEST, 4267);
    }
    throw wrongCode();
  }

  // Someone may have taken the email since the code was sent.
  await assertEmailFree(user, emailId);
  await emailOtpRepository.deleteEmailOtpById(row.emailOtpId);
  const updated = await userRepository.updateUserEmail(userId, emailId);
  await notifyOldEmail(user.emailId, emailId);
  return updated;
}
