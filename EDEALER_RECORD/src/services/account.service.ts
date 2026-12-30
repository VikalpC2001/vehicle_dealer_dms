import { StatusCodes } from 'http-status-codes';
import type { User } from '@prisma/client';
import * as userRepository from '../repositories/user.repository';
import type { UpdateUserProfileData } from '../repositories/user.repository';
import { assertMobileNotTaken, hashPassword, verifyPassword } from './password-auth.service';
import { recordSessionVersion } from './session-version.service';
import { AppError } from '../utils/app-error';

/**
 * Self-service account changes for the signed-in user (their own `User` row only): name, mobile
 * number and password. The email is the login id and is not changed here.
 */

/** Loads the signed-in user or throws 404 (the account was removed while the token was alive). */
async function getUserOrThrow(userId: string): Promise<User> {
  const user = await userRepository.findUserById(userId);
  if (!user) throw new AppError('User not found', StatusCodes.NOT_FOUND, 4040);
  return user;
}

/**
 * Updates the signed-in user's own name and/or mobile number.
 *
 * @param userId - User id from the JWT `sub`.
 * @param data - Validated fields to change.
 * @returns The updated user.
 */
export async function updateOwnProfile(userId: string, data: UpdateUserProfileData): Promise<User> {
  await getUserOrThrow(userId);
  // The mobile number is also a login name, so it must not belong to another login (409/4096).
  if (data.mobileNo !== undefined) await assertMobileNotTaken(data.mobileNo, userId);
  return userRepository.updateUserProfile(userId, data);
}

/**
 * Changes the signed-in user's password after checking the current one.
 * Throws `400`/`4018` when the current password is wrong and `400`/`4019` when the new one is the
 * same as the current one. (400, not 401, so clients don't treat it as an expired session.)
 *
 * It also signs the user out everywhere: the session version goes up in the same update, so every
 * older access/refresh token stops working. The caller issues fresh tokens for this device from
 * the returned user.
 *
 * @param userId - User id from the JWT `sub`.
 * @param currentPassword - The password the user signs in with today.
 * @param newPassword - The new password (min length enforced by validation).
 * @returns The updated user (with the new `tokenVersion`).
 */
export async function changeOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<User> {
  const user = await getUserOrThrow(userId);
  if (!(await verifyPassword(currentPassword, user.password))) {
    throw new AppError('Current password is incorrect', StatusCodes.BAD_REQUEST, 4018);
  }
  if (await verifyPassword(newPassword, user.password)) {
    throw new AppError(
      'New password must be different from the current password',
      StatusCodes.BAD_REQUEST,
      4019,
    );
  }
  const updated = await userRepository.updateUserPasswordAndEndSessions(
    userId,
    await hashPassword(newPassword),
  );
  recordSessionVersion(userId, updated.tokenVersion);
  return updated;
}
