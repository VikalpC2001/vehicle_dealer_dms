import bcrypt from 'bcrypt';
import { config } from '../config';
import { AppError } from '../utils/app-error';
import { StatusCodes } from 'http-status-codes';
import type { User } from '@prisma/client';
import * as userRepository from '../repositories/user.repository';
import { isSessionVersionCurrent, recordSessionVersion } from './session-version.service';
import { looksLikeEmail, normalizeMobile } from '../utils/mobile';

/**
 * Hashes a plain-text password using bcrypt.
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, config.BCRYPT_SALT_ROUNDS);
}

/**
 * Verifies a plain-text password against a bcrypt hash.
 */
export async function verifyPassword(plainPassword: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, hash);
}

/**
 * Finds a user by email (emailId). Used for login and passkey options.
 */
export async function findUserByEmail(email: string): Promise<User | null> {
  return userRepository.findUserByEmail(email);
}

/** How many accounts sharing one mobile number a login tries (older data may have repeats). */
const MOBILE_LOGIN_CANDIDATES = 5;

/**
 * Finds the user for a password login. The login name is an email or a mobile number.
 *
 * A mobile number should belong to one login (new and changed numbers are checked), but older
 * accounts may share one. Then the password picks the account; if it fits more than one, the
 * person must use their email.
 *
 * @param identifier - Email or mobile number, as typed.
 * @param password - Plain password.
 * @returns The user, or `null` when no account has this login name and password.
 * @throws AppError 409 (4024) when the mobile number and password fit more than one account.
 */
export async function findUserForLogin(identifier: string, password: string): Promise<User | null> {
  const name = identifier.trim();
  if (looksLikeEmail(name)) {
    const user = await userRepository.findUserByEmail(name);
    return user && (await verifyPassword(password, user.password)) ? user : null;
  }
  const mobile = normalizeMobile(name);
  if (!mobile) return null;
  const candidates = await userRepository.findUsersByMobile(mobile, MOBILE_LOGIN_CANDIDATES);
  const checks = await Promise.all(candidates.map((u) => verifyPassword(password, u.password)));
  const matches = candidates.filter((_, i) => checks[i]);
  if (matches.length > 1) {
    throw new AppError(
      'More than one account uses this mobile number. Please log in with your email.',
      StatusCodes.CONFLICT,
      4024,
    );
  }
  return matches[0] ?? null;
}

/**
 * Refuses a mobile number that another login already uses, so a mobile number can be used to log
 * in. Text that is not a 10-digit mobile number is not checked.
 *
 * @param mobileNo - The new or changed mobile number.
 * @param exceptUserId - The user being changed (their own number does not count).
 * @throws AppError 409 (4096) when another login has this mobile number.
 */
export async function assertMobileNotTaken(
  mobileNo: string | null | undefined,
  exceptUserId?: string,
): Promise<void> {
  const mobile = normalizeMobile(mobileNo);
  if (!mobile) return;
  // Unconfirmed accounts are left out: they are usually a sign-up that was never finished.
  const users = await userRepository.findUsersByMobile(mobile, MOBILE_LOGIN_CANDIDATES);
  if (users.some((u) => u.userId !== exceptUserId && u.emailVerified)) {
    throw new AppError(
      'This mobile number is already used by another login',
      StatusCodes.CONFLICT,
      4096,
    );
  }
}

/**
 * Finds a user by ID. Used for passkey registration and auth.
 */
export async function findUserById(userId: string): Promise<User | null> {
  return userRepository.findUserById(userId);
}

/**
 * Input for user registration. Matches User table fields that can be set at signup.
 */
export interface RegisterUserInput {
  email: string;
  password: string;
  userName?: string;
  mobileNo?: string;
  gender?: string | null;
}

/**
 * Registers a new user with all provided fields matching the User table.
 * Password is hashed before storage. userName defaults to email if not provided.
 * mobileNo defaults to empty string (required by schema).
 */
export async function registerUser(input: RegisterUserInput): Promise<User> {
  const existing = await userRepository.findUserByEmail(input.email);
  if (existing) {
    throw new AppError('An account with this email already exists', StatusCodes.CONFLICT, 4091);
  }
  await assertMobileNotTaken(input.mobileNo);
  const hashedPassword = await hashPassword(input.password);
  return userRepository.createUser({
    emailId: input.email,
    password: hashedPassword,
    userName: input.userName ?? input.email,
    mobileNo: input.mobileNo ?? '',
    gender: input.gender ?? null,
  });
}

/**
 * Sets a new password with a password-reset JWT, and signs the user out everywhere (the session
 * version goes up in the same update, so every older access/refresh token stops working).
 *
 * The reset token carries the session version it was issued at, so it works once: after the
 * reset (or any other password change) the version has moved on and the same token is refused
 * with `401`/`4016`.
 *
 * @param userId - User id from JWT `sub`.
 * @param newPassword - Plain password (min length enforced by route validation).
 * @param tokenVersion - The reset token's `tv` claim (missing in tokens issued before this check).
 */
export async function resetPasswordForUser(
  userId: string,
  newPassword: string,
  tokenVersion: number | undefined,
): Promise<void> {
  const user = await userRepository.findUserById(userId);
  if (!user || !isSessionVersionCurrent(tokenVersion, user.tokenVersion)) {
    throw new AppError('Invalid or expired password reset session', StatusCodes.UNAUTHORIZED, 4016);
  }
  const hashed = await hashPassword(newPassword);
  const updated = await userRepository.updateUserPasswordAndEndSessions(userId, hashed);
  recordSessionVersion(userId, updated.tokenVersion);
}
